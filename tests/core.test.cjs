'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const c=require('../src/core.cjs');
test('gateway addresses must be canonical private IPv4 origins',()=>{
  assert.equal(c.gatewayOrigin('192.168.12.1'),'http://192.168.12.1');
  assert.equal(c.gatewayOrigin('https://10.1.2.3:443/'),'https://10.1.2.3');
  for(const addr of ['8.8.8.8','localhost','127.0.0.1','169.254.169.254','http://user@192.168.12.1','http://192.168.12.1/admin','192.168.012.1','http://192.168.12.1:0','http://192.168.12.1?x=y','ftp://192.168.12.1','http://3232238593'])
    assert.throws(()=>c.gatewayOrigin(addr),addr);
  assert.notEqual(c.gatewayId('http://192.168.12.1'),c.gatewayId('http://10.0.0.1'));
});
test('only local setup and the exact monitor origin may navigate',()=>{
  const setup='file:///app/setup.html', origin='http://127.0.0.1:12345';
  assert.equal(c.allowedNavigation(setup,setup,origin),true);
  assert.equal(c.allowedNavigation(origin+'/login',setup,origin),true);
  for(const url of ['file:///etc/passwd','https://evil.example','http://127.0.0.1:12346/','javascript:alert(1)'])
    assert.equal(c.allowedNavigation(url,setup,origin),false);
});
test('Linux insecure storage fallback is never accepted',()=>{
  const storage=backend=>({isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=>backend});
  assert.equal(c.secureBackend(storage('basic_text'),'linux'),false);
  assert.equal(c.secureBackend(storage('unknown'),'linux'),false);
  assert.equal(c.secureBackend(storage('gnome_libsecret'),'linux'),true);
  assert.equal(c.secureBackend({isEncryptionAvailable:()=>false},'win32'),false);
});
test('preferences contain only the origin and encrypted value',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mint-prefs-'));
  try{
    const file=path.join(dir,'prefs.json');
    assert.equal((await c.readPrefs(file)).secret,null);
    await c.writePrefs(file,{gateway:'http://10.0.0.1',secret:'encrypted-example'});
    assert.deepEqual(await c.readPrefs(file),{gateway:'http://10.0.0.1',secret:'encrypted-example'});
    await c.writePrefs(file,{gateway:'http://10.0.0.1',secret:null});
    assert.equal((await c.readPrefs(file)).secret,null);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('login verifies the upstream outcome and accepts only the opaque session cookie',async()=>{
  const token='A'.repeat(43);
  const server=http.createServer(async(req,res)=>{
    const chunks=[];for await(const data of req)chunks.push(data);
    const body=JSON.parse(Buffer.concat(chunks).toString());
    assert.equal(req.url,'/api/v1/auth/login');
    assert.equal(req.headers['x-mint-action'],'confirmed');
    if(body.password!=='test-only'){res.writeHead(401);res.end();return;}
    assert.equal(body.username,'admin');
    res.writeHead(200,{'Set-Cookie':'mint_session='+token+'; HttpOnly; SameSite=Strict'});res.end('{}');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const origin='http://127.0.0.1:'+server.address().port;
    await assert.rejects(c.login(origin,'wrong'),/rejected/);
    assert.equal(await c.login(origin,'test-only'),token);
    assert.throws(()=>c.sessionToken('mint_session=bad'));
    await assert.rejects(c.localRequest('http://192.168.12.1:80','/healthz'),/Invalid local monitor/);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
test('backend startup handshake and shutdown over the parent pipe',async()=>{
  const {proc,origin}=await c.startBackend(process.execPath,['-e','console.log("MINT_DESKTOP_READY=43121");process.stdin.resume();process.stdin.on("end",()=>process.exit(0))']);
  assert.equal(origin,'http://127.0.0.1:43121');
  await c.stopBackend(proc);
  assert.equal(proc.exitCode,0);
});
