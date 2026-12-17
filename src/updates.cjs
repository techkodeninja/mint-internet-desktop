'use strict';
const https = require('node:https');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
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
function selectAsset(assets, platform=process.platform, arch=process.arch) {
  const extension = platform==='win32' ? '.exe' : platform==='darwin' ? '.dmg' : platform==='linux' ? '.AppImage' : null;
  if (!extension) return null;
  return (assets || []).find(asset => {
    const name=asset.name || '';
    return name.endsWith(extension) && name.includes('-'+arch+'.') &&
      /^https:\/\/github\.com\/techkodeninja\/mint-internet-desktop\/releases\/download\//.test(asset.browser_download_url || '');
  }) || null;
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
  const response=await request(API);
  let text='';
  for await(const chunk of response) {
    text+=chunk.toString();
    if(text.length>1024*1024) throw new Error('Release metadata too large.');
  }
  const release=JSON.parse(text);
  if(release.draft || release.prerelease || !parseVersion(release.tag_name)) return null;
  return release;
}
async function download(asset,onProgress=()=>{}) {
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
    if(platformIsLinux()) await fsp.chmod(destination,0o700);
    return destination;
  } catch(error) {
    await fsp.rm(dir,{recursive:true,force:true}).catch(()=>{});
    throw error;
  }
}
function platformIsLinux(){return process.platform==='linux';}
module.exports={parseVersion,newer,selectAsset,latest,download};
