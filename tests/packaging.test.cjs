'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const updates=require('../src/updates.cjs');
const integration=require('../src/integration.cjs');

const base='https://github.com/techkodeninja/mint-internet-desktop/releases/download/v1/';
const assets=['Mint.Internet.Desktop-0.0.8-linux-x86_64.AppImage','Mint.Internet.Desktop-0.0.9-linux-amd64.deb','Mint.Internet.Desktop-0.0.9-linux-x86_64.rpm']
  .map(name=>({name,browser_download_url:base+name}));

test('Linux updates match the architecture names packages really use',()=>{
  for(const format of ['AppImage','deb','rpm'])
    assert.equal(updates.selectAsset(assets,'linux','x64',format).name.split('.').pop(),format);
  assert.equal(updates.selectAsset(assets,'linux','arm64','AppImage'),null);
});
test('published AppImage name is one that already-installed versions can find',()=>{
  const pattern=require('../package.json').build.appImage.artifactName;
  assert.ok(pattern.includes('-x64.'));
});
test('installed package format is detected',()=>{
  const at=(options)=>updates.installedFormat({platform:'linux',env:{},execPath:'/opt/Mint Internet Desktop/x',exists:()=>true,...options});
  assert.equal(at({}),'deb');
  assert.equal(at({exists:()=>false}),'rpm');
  assert.equal(at({env:{APPIMAGE:'/a.AppImage'}}),'AppImage');
  assert.equal(at({execPath:'/opt/node/bin/node'}),'AppImage');
});
test('checksums are parsed and mismatches rejected',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mint-sum-'));
  try{
    const file=path.join(dir,'a.exe');await fs.writeFile(file,'installer');
    const sum=crypto.createHash('sha256').update('installer').digest('hex');
    assert.equal(updates.checksumFor(sum+'  a.exe\n','a.exe'),sum);
    assert.equal(updates.checksumFor(sum+'  a.exe\n','b.exe'),null);
    await updates.verify(file,sum);
    await assert.rejects(updates.verify(file,'0'.repeat(64)),/checksum/);
    await assert.rejects(updates.verify(file,null),/checksum/);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
test('AppImage menu entry is added, repointed and removed',{skip:process.platform==='win32'},async()=>{
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'mint-menu-'));
  try{
    const app={isPackaged:true,getPath:()=>home};
    const make=image=>integration.create({app,icon:()=>Buffer.from('png'),platform:'linux',env:{APPIMAGE:image}});
    const entry=path.join(home,'.local/share/applications/mint-internet-desktop.desktop');
    await make('/opt/a.AppImage').set(true);
    await make('/opt/b.AppImage').refresh();
    assert.match(await fs.readFile(entry,'utf8'),/b\.AppImage[\s\S]*Icon=.*icon\.png/);
    await make('/opt/b.AppImage').set(false);
    assert.equal(await make('/opt/b.AppImage').enabled(),false);
  }finally{await fs.rm(home,{recursive:true,force:true});}
});
