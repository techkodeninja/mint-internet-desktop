'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const d=require('../src/desktop.cjs');
const startup=require('../src/startup.cjs');

test('desktop settings keep previous behaviour by default and reject bad values',()=>{
  assert.deepEqual(d.normalize(null),{minimizeToTray:false,closeToTray:true,startMinimized:false,theme:'dark'});
  assert.deepEqual(d.normalize({closeToTray:false,theme:'system',startMinimized:'yes',extra:1}),
    {minimizeToTray:false,closeToTray:false,startMinimized:false,theme:'system'});
  assert.equal(d.normalize({theme:'blue'}).theme,'dark');
});
test('window bounds are restored only when still on a connected screen',()=>{
  const screens=[{x:0,y:0,width:1920,height:1080}];
  assert.deepEqual(d.restoreBounds({x:100,y:50,width:900,height:700},screens),{x:100,y:50,width:900,height:700});
  assert.deepEqual(d.restoreBounds({x:3000,y:50,width:900,height:700},screens),{width:900,height:700});
  assert.deepEqual(d.restoreBounds({x:10,y:10,width:10,height:10},screens),{x:10,y:10,width:760,height:580});
  assert.deepEqual(d.restoreBounds({width:'900'},screens),{width:1280,height:850});
});
test('tray indicator separates computer route from gateway state',()=>{
  const level=(route,gateway)=>d.indicator({route,gateway}).level;
  assert.equal(level('Online','Available'),'good');
  assert.equal(level('Online','Unavailable'),'warn');
  assert.equal(level('Online','Weak signal'),'warn');
  assert.equal(level('Offline','Available'),'bad');
  assert.equal(level('Paused','Paused'),'idle');
  assert.equal(level('Unknown','Unknown'),'idle');
});
test('status dot paints a copy of the bitmap',()=>{
  const blank=Buffer.alloc(22*22*4),painted=d.paintDot(blank,22,22,'bad');
  assert.equal(blank.some(Boolean),false);
  const at=(16*22+16)*4;
  assert.deepEqual([...painted.subarray(at,at+4)],[0x68,0x5d,0xf0,255]);
  assert.equal(painted[3],0);
});
test('connection errors say what to do next without leaking IPC noise',()=>{
  assert.match(d.friendlyError(new Error('The gateway rejected your admin password.')),/not the Wi-Fi password/);
  assert.equal(d.friendlyError(new Error('connect ECONNREFUSED 127.0.0.1:5000')),'Could not talk to the local monitor. Try Reconnect.');
  assert.equal(d.friendlyError("Error invoking remote method 'desktop:x': Error: Something else."),'Something else.');
  assert.equal(d.friendlyError(),'Connection failed. Try Reconnect.');
});
test('autostart entry quotes paths and honours desktop-disabled entries',()=>{
  assert.match(d.autostartEntry('/home/a/My Apps/Mint 100%.AppImage'),/^Exec="\/home\/a\/My Apps\/Mint 100%%\.AppImage"$/m);
  assert.match(d.autostartEntry('/tmp/a$b'),/^Exec="\/tmp\/a\\\\\$b"$/m);
  assert.throws(()=>d.autostartEntry('/tmp/a\nExec=evil'));
  assert.throws(()=>d.autostartEntry('relative'));
  assert.equal(d.autostartPath({},'/home/a'),'/home/a/.config/autostart/mint-internet-desktop.desktop');
  assert.equal(d.autostartEnabled('[Desktop Entry]\nHidden=true\n'),false);
  assert.equal(d.autostartEnabled(null),false);
});
test('Linux startup toggles an autostart file and follows a renamed AppImage',{skip:process.platform==='win32'},async()=>{
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'mint-startup-'));
  try{
    const app={isPackaged:true,getPath:()=>home};
    const make=image=>startup.create({app,platform:'linux',env:{APPIMAGE:image}});
    const first=make('/opt/Mint-0.0.8.AppImage');
    assert.equal(await first.enabled(),false);
    await first.set(true);
    assert.equal(await first.enabled(),true);
    const next=make('/opt/Mint-0.0.9.AppImage');
    await next.refresh();
    assert.match(await fs.readFile(d.autostartPath({},home),'utf8'),/0\.0\.9/);
    await next.set(false);
    await next.refresh();
    assert.equal(await next.enabled(),false);
  }finally{await fs.rm(home,{recursive:true,force:true});}
});
test('Windows and macOS startup report a rejected login item',async()=>{
  const app={isPackaged:true,getLoginItemSettings:()=>({openAtLogin:false}),setLoginItemSettings:()=>{}};
  await assert.rejects(startup.create({app,platform:'darwin'}).set(true),/did not accept/);
  await assert.rejects(startup.create({app:{isPackaged:false},platform:'win32'}).set(true),/installed builds/);
});
