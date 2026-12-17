'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const net=require('node:net');
const crypto=require('node:crypto');
const http=require('node:http');
const {spawn}=require('node:child_process');

function gatewayOrigin(input) {
  if(typeof input!=='string'||input.length>128) throw new Error('Enter a local IPv4 gateway address.');
  let value=input.trim();
  if(!/^https?:\/\//i.test(value)) value='http://'+value;
  // Reject non-canonical IPs, credentials, paths, and arbitrary hostnames before URL normalization.
  const match=/^(https?):\/\/(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?\/?$/i.exec(value);
  if(!match||net.isIP(match[2])!==4) throw new Error('Use a literal private IPv4 address, such as 192.168.12.1.');
  const [a,b]=match[2].split('.').map(Number);
  if(!(a===10||a===192&&b===168||a===172&&b>=16&&b<=31)) throw new Error('Only private LAN gateway addresses are supported.');
  if(match[3]&&(+match[3]<1||+match[3]>65535)) throw new Error('Invalid gateway port.');
  return new URL(value).origin;
}
function gatewayId(origin){return crypto.createHash('sha256').update(origin).digest('hex').slice(0,24);}
function allowedNavigation(url,setupURL,origin){
  try{const parsed=new URL(url);return url===setupURL||Boolean(origin&&parsed.origin===origin&&['http:','https:'].includes(parsed.protocol));}
  catch{return false;}
}
function sessionToken(header){
  const m=/^mint_session=([A-Za-z0-9_-]{43})(?:;|$)/.exec(header||'');
  if(!m)throw new Error('The monitor did not issue a valid session.');
  return m[1];
}
function secureBackend(safeStorage,platform){
  if(!safeStorage.isEncryptionAvailable()) return false;
  if(platform==='linux') return ['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(safeStorage.getSelectedStorageBackend());
  return true;
}
async function readPrefs(file){
  try {
    const obj=JSON.parse(await fs.readFile(file,'utf8'));
    return {gateway:gatewayOrigin(obj.gateway),secret:typeof obj.secret==='string'&&obj.secret.length<8192?obj.secret:null};
  } catch {return {gateway:'http://192.168.12.1',secret:null};}
}
async function writePrefs(file,prefs){
  const tmp=file+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';
  try{await fs.writeFile(tmp,JSON.stringify(prefs),{mode:0o600,flag:'wx'});await fs.rename(tmp,file);}
  finally{await fs.rm(tmp,{force:true}).catch(()=>{});}
}
function localRequest(origin,route,{method='GET',headers={},body,timeout=10000}={}){
  const url=new URL(origin+route);
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.origin!==origin)
    return Promise.reject(new Error('Invalid local monitor address.'));
  return new Promise((resolve,reject)=>{
    const req=http.request(url,{method,headers:{...headers,...(body?{'Content-Length':Buffer.byteLength(body)}:{})},agent:false,timeout},res=>{
      let data=[],size=0;
      res.on('data',chunk=>{size+=chunk.length;if(size>1024*1024){req.destroy();reject(new Error('Monitor response too large.'));}else data.push(chunk);});
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(data).toString('utf8')}));
      res.on('error',reject);
    });
    req.on('timeout',()=>req.destroy(new Error('The local monitor timed out.')));
    req.on('error',reject);
    req.end(body);
  });
}
async function login(origin,password){
  const response=await localRequest(origin,'/api/v1/auth/login',{method:'POST',timeout:15000,
    headers:{'Content-Type':'application/json','X-Mint-Action':'confirmed'},body:JSON.stringify({username:'admin',password})});
  if(response.status!==200){
    if(response.status===401) throw new Error('The gateway rejected your admin password.');
    if(response.status===429) throw new Error('Too many attempts. Wait one minute before trying again.');
    if(response.status===503) throw new Error('Gateway is unreachable or does not support the TMI login API. Check the address and network.');
    throw new Error('Could not sign in to the local monitor.');
  }
  return sessionToken(response.headers['set-cookie']?.[0]);
}
function discover(origin){
  // Probe only the explicitly chosen private address; never scan other hosts.
  return new Promise(resolve=>{
    const url=new URL(origin+'/TMI/v1/gateway?get=signal');
    const transport=url.protocol==='https:'?require('node:https'):http;
    const req=transport.get(url,{agent:false,timeout:3000,headers:{Accept:'application/json'}},res=>{
      if(res.statusCode!==200){res.resume();resolve(false);return;}
      let data='',size=0;
      res.on('data',chunk=>{size+=chunk.length;if(size>65536){req.destroy();resolve(false);}else data+=chunk.toString('utf8');});
      res.on('end',()=>{try{const body=JSON.parse(data);resolve(Boolean(body&&body.signal&&typeof body.signal==='object'));}catch{resolve(false);}});
      res.on('error',()=>resolve(false));
    });
    req.on('timeout',()=>{req.destroy();resolve(false);});
    req.on('error',()=>resolve(false));
  });
}
function startBackend(command,args,{cwd,spawnImpl=spawn,timeout=15000,onExit=()=>{}}={}){
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^MINT_|^PYTHONPATH$|^PYTHONHOME$/i.test(k)));
  const proc=spawnImpl(command,args,{cwd,env,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let settled=false,buffer='',timer;
  proc.stdin.on('error',()=>{});
  proc.stderr.resume(); // Do not retain subprocess output, which could contain local network details.
  const ready=new Promise((resolve,reject)=>{
    const fail=error=>{if(!settled){settled=true;clearTimeout(timer);proc.kill();reject(error);}};
    timer=setTimeout(()=>fail(new Error('The local monitor did not start in time.')),timeout);
    proc.on('error',()=>fail(new Error('Could not launch the local monitor. Run npm run setup in development or reinstall the app.')));
    proc.on('exit',()=>{if(!settled)fail(new Error('The local monitor stopped before it was ready.'));onExit(proc);});
    proc.stdout.on('data',chunk=>{
      if(settled)return;
      buffer+=chunk.toString('utf8');
      if(buffer.length>16384){fail(new Error('Invalid response from the local monitor.'));return;}
      const m=/(?:^|\r?\n)MINT_DESKTOP_READY=(\d{1,5})\r?\n/.exec(buffer);
      if(m&&+m[1]>0&&+m[1]<=65535){settled=true;clearTimeout(timer);resolve({proc,origin:'http://127.0.0.1:'+m[1]});}
    });
  });
  return ready;
}
async function stopBackend(proc){
  if(!proc||proc.exitCode!==null||proc.signalCode!==null)return;
  await new Promise(resolve=>{
    let timer;
    const done=()=>{clearTimeout(timer);resolve();};
    proc.once('exit',done);
    timer=setTimeout(()=>{proc.kill();resolve();},3000);
    proc.stdin.end();
  });
}
module.exports={gatewayOrigin,gatewayId,allowedNavigation,sessionToken,secureBackend,readPrefs,writePrefs,login,localRequest,discover,startBackend,stopBackend};
