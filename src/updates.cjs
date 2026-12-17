'use strict';
const https = require('node:https');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {pipeline} = require('node:stream/promises');

const API = 'https://api.github.com/repos/techkodeninja/mint-internet-desktop/releases/latest';
function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(value || ''));
  return match ? match.slice(1).map(Number) : null;
}
function newer(remote, local) {
  const a = parseVersion(remote), b = parseVersion(local);
  if (!a || !b) return false;
  for (let i=0;i<3;i++) { if(a[i]!==b[i]) return a[i]>b[i]; }
  return false;
}
const CHECKSUMS='SHA256SUMS.txt';
function trusted(asset){
  return /^https:\/\/github\.com\/techkodeninja\/mint-internet-desktop\/releases\/download\//.test(asset.browser_download_url || '');
}
// Linux packages name the same architecture differently (x86_64, amd64).
const LINUX_ARCH={x64:['x64','x86_64','amd64']};
function selectAsset(assets, platform=process.platform, arch=process.arch, linuxFormat=installedFormat()) {
  const extension = platform==='win32' ? '.exe' : platform==='darwin' ? '.dmg' : platform==='linux' ? '.'+linuxFormat : null;
  if (!extension) return null;
  const names=platform==='linux' ? LINUX_ARCH[arch] || [arch] : [arch];
  return (assets || []).find(asset => {
    const name=asset.name || '';
    return name.endsWith(extension) && names.some(a=>name.includes('-'+a+'.')) && trusted(asset);
  }) || null;
}
// How this copy was installed, so a DEB or RPM user is not handed an AppImage.
function installedFormat({platform=process.platform,env=process.env,execPath=process.execPath,exists=fs.existsSync}={}){
  if(platform!=='linux'||env.APPIMAGE||!execPath.startsWith('/opt/Mint Internet Desktop/'))return 'AppImage';
  return exists('/var/lib/dpkg/info/mint-internet-desktop.list')?'deb':'rpm';
}
function checksumFor(text,name){
  for(const line of String(text).split('\n')){
    const match=/^([0-9a-f]{64}) [ *](.+?)\r?$/i.exec(line);
    if(match&&match[2]===name)return match[1].toLowerCase();
  }
  return null;
}
async function readText(url){
  const response=await request(url);
  let text='';
  for await(const chunk of response){
    text+=chunk.toString();
    if(text.length>1024*1024)throw new Error('Release metadata too large.');
  }
  return text;
}
async function verify(file,expected){
  const hash=crypto.createHash('sha256');
  for await(const chunk of fs.createReadStream(file))hash.update(chunk);
  if(!expected||hash.digest('hex')!==expected)throw new Error('The download failed its checksum. Nothing was installed.');
}
function request(url, redirects=0) {
  return new Promise((resolve,reject)=>{
    if(redirects>5) return reject(new Error('Too many redirects.'));
    const parsed=new URL(url);
    if(parsed.protocol!=='https:' || !['api.github.com','github.com','release-assets.githubusercontent.com','objects.githubusercontent.com'].includes(parsed.hostname))
      return reject(new Error('Untrusted download host.'));
    https.get(parsed,{headers:{'User-Agent':'mint-internet-desktop','Accept':'application/vnd.github+json'}},res=>{
      if([301,302,303,307,308].includes(res.statusCode)) {
        const next=new URL(res.headers.location,parsed).href;res.resume();request(next,redirects+1).then(resolve,reject);return;
      }
      if(res.statusCode!==200){res.resume();reject(new Error('GitHub returned HTTP '+res.statusCode));return;}
      resolve(res);
    }).on('error',reject);
  });
}
async function latest() {
  const release=JSON.parse(await readText(API));
  if(release.draft || release.prerelease || !parseVersion(release.tag_name)) return null;
  return release;
}
async function download(asset,onProgress=()=>{},releaseAssets=[]) {
  if(!selectAsset([asset])) throw new Error('No trusted installer for this platform.');
  const dir=await fsp.mkdtemp(path.join(os.tmpdir(),'mint-update-'));
  const filename=path.basename(asset.name);
  const destination=path.join(dir,filename);
  try {
    const response=await request(asset.browser_download_url);
    const max=600*1024*1024;
    if(Number(response.headers['content-length']||0)>max) throw new Error('Installer exceeds size limit.');
    let bytes=0;
    const total=Number(response.headers['content-length']||asset.size||0);
    response.on('data',chunk=>{
      bytes+=chunk.length;
      if(bytes>max)response.destroy(new Error('Installer exceeds size limit.'));
      else onProgress({bytes,total,percent:total>0?Math.min(100,Math.floor(bytes/total*100)):null});
    });
    await pipeline(response,fs.createWriteStream(destination,{flags:'wx',mode:0o600}));
    // Releases from v0.1.0 publish checksums; older ones have none to compare.
    const sums=releaseAssets.find(a=>a.name===CHECKSUMS&&trusted(a));
    if(sums) await verify(destination,checksumFor(await readText(sums.browser_download_url),filename));
    if(platformIsLinux()) await fsp.chmod(destination,0o700);
    return destination;
  } catch(error) {
    await fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});
    throw error;
  }
}
function platformIsLinux(){return process.platform==='linux';}
module.exports={parseVersion,newer,selectAsset,installedFormat,checksumFor,verify,latest,download};
