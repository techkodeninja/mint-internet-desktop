'use strict';
// Loads the real main process against a minimal stand-in for Electron, to check
// wiring (menus, window behaviour, settings IPC) without a display.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const Module=require('node:module');
const {EventEmitter}=require('node:events');
const {pathToFileURL}=require('node:url');

const pause=(ms=50)=>new Promise(resolve=>setTimeout(resolve,ms));
async function launch(saved){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mint-main-'));
  if(saved)await fs.writeFile(path.join(dir,'desktop-settings.json'),JSON.stringify(saved));
  const handlers={},windows=[],app=new EventEmitter();
  let menu=[],quits=0;
  class Window extends EventEmitter{
    constructor(options){
      super();this.options=options;this.visible=false;this.minimized=false;this.url='';
      this.webContents=Object.assign(new EventEmitter(),{send(){},setWindowOpenHandler(){},getURL:()=>this.url,executeJavaScript:async()=>{}});
      windows.push(this);
    }
    loadFile(file){this.url=pathToFileURL(file).href;setImmediate(()=>this.emit('ready-to-show'));return Promise.resolve();}
    show(){this.visible=true;}
    showInactive(){this.visible=true;}
    hide(){this.visible=false;}
    focus(){}
    restore(){this.minimized=false;}
    minimize(){this.minimized=true;}
    maximize(){}
    setMenu(){}
    isDestroyed(){return false;}
    isVisible(){return this.visible;}
    isMinimized(){return this.minimized;}
    isMaximized(){return false;}
    getNormalBounds(){return {x:5,y:5,width:900,height:700};}
  }
  const image={resize:()=>image,toBitmap:()=>Buffer.alloc(22*22*4),toPNG:()=>Buffer.alloc(8)};
  const electron={
    app:Object.assign(app,{isPackaged:false,requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),isReady:()=>true,
      getPath:()=>dir,getName:()=>'mint-internet-desktop',getVersion:()=>'0.1.0',setAppUserModelId(){},quit:()=>{quits++;}}),
    BrowserWindow:Window,
    Menu:{buildFromTemplate:t=>t,setApplicationMenu:t=>{menu=t;}},
    Tray:class extends EventEmitter{setImage(){}setToolTip(){}setContextMenu(){}},
    Notification:Object.assign(class{},{isSupported:()=>false}),
    dialog:{showMessageBox:async()=>({response:0})},
    ipcMain:{handle:(name,fn)=>{handlers[name]=fn;}},
    safeStorage:{isEncryptionAvailable:()=>false},
    session:{fromPartition:()=>({setProxy:async()=>{},setPermissionRequestHandler(){},setPermissionCheckHandler(){},
      webRequest:{onBeforeRequest(){},onCompleted(){}},clearStorageData:async()=>{}})},
    nativeImage:{createFromBuffer:()=>image,createFromBitmap:()=>image},
    nativeTheme:Object.assign(new EventEmitter(),{themeSource:'system',shouldUseDarkColors:true}),
    screen:{getAllDisplays:()=>[{workArea:{x:0,y:0,width:1920,height:1080}}]},
    shell:{}
  };
  const original=Module._load,realTimeout=global.setTimeout;
  Module._load=function(request,...rest){return request==='electron'?electron:original.call(this,request,...rest);};
  // Skip the delayed update check so the test never contacts GitHub.
  global.setTimeout=(fn,ms,...args)=>ms===12000?{unref(){}}:realTimeout(fn,ms,...args);
  const main=require.resolve('../src/main.cjs');
  try{delete require.cache[main];require(main);await pause(150);}
  finally{Module._load=original;global.setTimeout=realTimeout;}
  const item=label=>menu[0].submenu.find(x=>x.label===label);
  const event=w=>({sender:w.webContents,senderFrame:{parent:null,url:w.url}});
  return {dir,app,windows,handlers,item,event,quits:()=>quits,theme:electron.nativeTheme,
    async cleanup(){app.emit('before-quit',{preventDefault(){}});await pause();await fs.rm(dir,{recursive:true,force:true});}};
}
function closeEvent(){const e={prevented:false,preventDefault(){e.prevented=true;}};return e;}

test('settings window saves preferences and rejects other senders',async()=>{
  const run=await launch();
  try{
    const main=run.windows[0];
    assert.equal(main.visible,true);
    run.item('Settings…').click();await pause();
    const settings=run.windows[1],call=(name,...args)=>run.handlers['settings:'+name](run.event(settings),...args);
    let state=await call('get');
    assert.equal(state.version,'0.1.0');
    assert.equal(state.general.closeToTray,true);
    assert.equal(state.general.startupSupported,false);
    state=await call('set','general','theme','light');
    assert.equal(run.theme.themeSource,'light');
    state=await call('set','monitoring','intervalSeconds',60);
    assert.equal(state.monitoring.intervalSeconds,60);
    state=await call('set','updates','automaticChecks',false);
    assert.equal(state.updates.automaticChecks,false);
    const stored=JSON.parse(await fs.readFile(path.join(run.dir,'desktop-settings.json'),'utf8'));
    assert.equal(stored.theme,'light');
    await assert.rejects(call('set','general','unknown',true),/Unknown setting/);
    assert.throws(()=>run.handlers['settings:get'](run.event(main)),/Access denied/);
    assert.throws(()=>run.handlers['desktop:state'](run.event(settings)),/Access denied/);
  }finally{await run.cleanup();}
});
test('close and minimize follow the tray preferences',async()=>{
  const run=await launch({minimizeToTray:true});
  try{
    const main=run.windows[0];
    main.emit('minimize');assert.equal(main.visible,false);
    main.show();
    const close=closeEvent();main.emit('close',close);
    assert.equal(close.prevented,true);assert.equal(main.visible,false);assert.equal(run.quits(),0);
  }finally{await run.cleanup();}
});
test('closing quits when close-to-tray is off',async()=>{
  const run=await launch({closeToTray:false});
  try{
    run.windows[0].emit('close',closeEvent());
    assert.equal(run.quits(),1);
  }finally{await run.cleanup();}
});
test('start minimized keeps the window hidden until opened',async()=>{
  const run=await launch({startMinimized:true});
  try{
    assert.equal(run.windows[0].visible,false);
    run.item('Open Mint Internet').click();
    assert.equal(run.windows[0].visible,true);
  }finally{await run.cleanup();}
});
