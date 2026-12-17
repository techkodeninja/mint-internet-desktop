'use strict';
const {app,BrowserWindow,Menu,Tray,Notification,dialog,ipcMain,safeStorage,session,nativeImage,shell,nativeTheme,screen}=require('electron');
const path=require('node:path');
const fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
const core=require('./core.cjs');
const updates=require('./updates.cjs');
const wifiControls=require('./wifi.cjs');
const monitoring=require('./monitoring.cjs');
const desktop=require('./desktop.cjs');
const startup=require('./startup.cjs');
const integration=require('./integration.cjs');
const settingsPath=path.join(__dirname,'settings.html');
const settingsURL=pathToFileURL(settingsPath).href;
let settingsWindow=null,desktopSettings=desktop.normalize(),desktopSettingsPath,windowStatePath,windowState=null;
let loginItem,menuEntry,
  desktopSave=Promise.resolve(),windowSave=Promise.resolve(),boundsTimer=null;
const setupPath=path.join(__dirname,'setup.html');
const setupURL=pathToFileURL(setupPath).href;
let window,tray,prefsPath,prefs,backend=null,origin=null,token=null,partition=null,quitting=false,busy=false,pollBusy=false,logoutRequested=false;
let state={busy:false,message:'',error:false};
let updateBusy=false,availableUpdate=null,downloadedUpdate=null;
let startHidden=false;
let updateSettingsPath=null,updateSettings={automaticChecks:true};
let monitorSettingsPath,monitorSettings=monitoring.normalize(),monitorState=monitoring.emptyState();
let monitorStatus={route:'Not connected',gateway:'Not connected'},pollTimer=null,monitorGeneration=0;
let monitorSave=Promise.resolve(),historyBusy=false;
const iconPath=path.join(__dirname,'../assets/icon.b64');
let icon;

function describe(message='',error=false){
  state={busy,message,error};
  if(window&&!window.isDestroyed()) window.webContents.send('desktop:state',state);
  if(app.isReady()&&icon&&prefs)refreshMenus();
}
function setupOpen(visible=true){
  if(window&&!window.isDestroyed()){window.loadFile(setupPath).catch(()=>{});if(visible)window.show();}
}
function validSender(event){
  return window&&event.sender===window.webContents&&event.senderFrame?.parent===null&&event.senderFrame.url===setupURL;
}
function secureAvailable(){try{return core.secureBackend(safeStorage,process.platform);}catch{return false;}}
async function resetBackend(){
  const old=backend;backend=null;origin=null;token=null;logoutRequested=false;resetMonitoring();
  if(partition) await partition.clearStorageData({storages:['cookies']}).catch(()=>{});
  await core.stopBackend(old);
}
function backendCommand(gateway,data){
  if(app.isPackaged)return [path.join(process.resourcesPath,'mint-backend',process.platform==='win32'?'mint-backend.exe':'mint-backend'),[gateway,data]];
  const launch=path.join(__dirname,'../backend/launch.py');
  return process.platform==='win32'?['py',['-3',launch,gateway,data]]:['python3',[launch,gateway,data]];
}
async function connect(gateway,password,remember){
  if(busy)throw new Error('A connection is already in progress.');
  gateway=core.gatewayOrigin(gateway);
  if(typeof password!=='string'||password.length<1||password.length>256)throw new Error('Enter your gateway admin password.');
  busy=true;describe('Starting the local monitor…');
  try{
    await resetBackend();
    const data=path.join(app.getPath('userData'),'gateways',core.gatewayId(gateway));
    await fs.mkdir(data,{recursive:true,mode:0o700});
    const [command,args]=backendCommand(gateway,data);
    const child=await core.startBackend(command,args,{cwd:data,onExit:proc=>{
      if(backend!==proc)return;
      backend=null;origin=null;token=null;resetMonitoring();
      if(!quitting){describe('The local monitor stopped. Reconnect to restart it.',true);setupOpen();}
    }});
    backend=child.proc;origin=child.origin;
    if(monitorSettings.enabled)updateMonitorStatus({route:'Waiting for data',gateway:'Waiting for data'});
    describe('Verifying your gateway password…');
    token=await core.login(origin,password);
    await setSession(token);
    // Store the password only after live gateway authentication and explicit opt-in.
    prefs={gateway,secret:null};
    let storageWarning='';
    if(remember){
      try{
        if(!secureAvailable())throw new Error();
        prefs.secret=safeStorage.encryptString(password).toString('base64');
      }catch{storageWarning='Could not use the OS password store. You will be asked for your password next time.';}
    }
    try{await core.writePrefs(prefsPath,prefs);}catch{storageWarning='Could not save desktop preferences.';}
    if(storageWarning&&Notification.isSupported()) new Notification({title:'Mint Internet',body:storageWarning}).show();
    // Leave visibility alone so an automatic sign-in respects "Start minimized".
    await window.loadURL(origin+'/');
    return {ok:true,warning:storageWarning};
  }catch(error){
    await resetBackend();
    describe(desktop.friendlyError(error),true);
    throw error;
  }finally{busy=false;describe(state.error?state.message:'',state.error);if(origin&&token)poll();}
}
async function setSession(value){
  await partition.cookies.set({url:origin,name:'mint_session',value,path:'/',httpOnly:true,sameSite:'strict'});
}
async function handleLoginPage(){
  if(busy||!origin)return;
  const visible=window.isVisible();
  if(logoutRequested){
    busy=true;logoutRequested=false;
    try{
      prefs={gateway:prefs.gateway,secret:null};
      await core.writePrefs(prefsPath,prefs).catch(()=>{});
      await resetBackend();
      describe('Signed out.');setupOpen(visible);
    }finally{busy=false;describe(state.message,state.error);}
    return;
  }
  // An expired local dashboard session is not a request to stop monitoring or
  // erase the saved key. Renew it only with an explicitly remembered password.
  busy=true;describe('Renewing the gateway session…');
  try{
    if(!prefs.secret||!secureAvailable())throw new Error();
    const password=safeStorage.decryptString(Buffer.from(prefs.secret,'base64'));
    token=await core.login(origin,password);
    await setSession(token);
    await window.loadURL(origin+'/');
    describe();
  }catch{
    token=null;resetMonitoring();
    describe('Session expired. Sign in again to manage the gateway.',true);
    setupOpen(visible);
  }finally{busy=false;describe(state.message,state.error);}
}
async function forget(){
  if(busy)throw new Error('Wait for the connection to finish.');
  prefs={gateway:prefs.gateway,secret:null};
  await core.writePrefs(prefsPath,prefs);
  await resetBackend();
  describe('Saved password removed.');setupOpen();
}
function externalURL(url){
  try{const p=new URL(url);return p.protocol==='https:'&&(['www.speedtest.net','speedtest.net','www.ookla.com','ookla.com','github.com'].includes(p.hostname));}catch{return false;}
}
function createWindow(){
  window=new BrowserWindow({...desktop.restoreBounds(windowState,screen.getAllDisplays().map(d=>d.workArea)),
    minWidth:desktop.MIN_WIDTH,minHeight:desktop.MIN_HEIGHT,show:false,
    title:'Mint Internet Desktop',backgroundColor:backgroundColor(),icon,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),session:partition,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  window.webContents.setWindowOpenHandler(({url})=>{if(externalURL(url))shell.openExternal(url).catch(()=>{});return{action:'deny'};});
  const guard=(event,url)=>{if(!core.allowedNavigation(event.url||url,setupURL,origin)){event.preventDefault();}};
  window.webContents.on('will-navigate',guard);
  window.webContents.on('will-redirect',guard);
  window.webContents.on('will-attach-webview',event=>event.preventDefault());
  window.webContents.on('did-navigate',(_event,url)=>{
    if(!busy&&origin&&url===origin+'/login')handleLoginPage().catch(()=>setupOpen());
  });
  window.on('page-title-updated',event=>event.preventDefault());
  window.webContents.on('did-finish-load',applyDashboardTheme);
  for(const name of ['resize','move','maximize','unmaximize'])window.on(name,()=>{
    clearTimeout(boundsTimer);boundsTimer=setTimeout(saveWindowState,500);
  });
  window.on('minimize',()=>{if(desktopSettings.minimizeToTray&&tray)window.hide();});
  window.on('close',event=>{
    saveWindowState();
    if(quitting)return;
    event.preventDefault();
    if(desktopSettings.closeToTray&&tray)window.hide();else app.quit();
  });
  window.on('closed',()=>{window=null;});
  window.loadFile(setupPath);
  const created=window;
  window.once('ready-to-show',()=>{
    if(windowState?.maximized&&!startHidden){created.maximize();}
    if(!startHidden)created.show();
    else if(!tray){created.showInactive();created.minimize();}
    startHidden=false;
  });
}
function show(){
  startHidden=false;
  if(!window){createWindow();return;}
  if(window.isMinimized())window.restore();
  window.show();window.focus();
}
function saveWindowState(){
  clearTimeout(boundsTimer);
  if(!window||window.isDestroyed()||window.isMinimized()||!window.isVisible())return;
  windowState={...window.getNormalBounds(),maximized:window.isMaximized()};
  const snapshot=windowState;
  windowSave=windowSave.then(()=>core.writePrefs(windowStatePath,snapshot)).catch(()=>{});
}
function backgroundColor(){return nativeTheme.shouldUseDarkColors?'#101c19':'#f1f7f4';}
function applyDashboardTheme(){
  if(!window||window.isDestroyed()||!origin||!window.webContents.getURL().startsWith(origin+'/'))return;
  const theme=nativeTheme.shouldUseDarkColors?'dark':'light';
  // The dashboard's own toggle keeps its button label right. Its port changes
  // every launch, so the desktop preference is the one that persists.
  window.webContents.executeJavaScript(`(()=>{const t=${JSON.stringify(theme)};
    try{localStorage.setItem('mint-theme',t);}catch{}
    const root=document.documentElement,button=document.getElementById('toggle-theme');
    if(button&&root.dataset.theme!==t)button.click();root.dataset.theme=t;})()`).catch(()=>{});
}
function openSettings(){
  if(settingsWindow){if(settingsWindow.isMinimized())settingsWindow.restore();settingsWindow.show();settingsWindow.focus();return;}
  settingsWindow=new BrowserWindow({width:680,height:520,minWidth:560,minHeight:420,show:false,
    title:'Settings — Mint Internet Desktop',backgroundColor:backgroundColor(),icon,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),session:partition,contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  settingsWindow.setMenu(null);
  settingsWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  for(const name of ['will-navigate','will-redirect','will-attach-webview'])settingsWindow.webContents.on(name,event=>event.preventDefault());
  settingsWindow.on('closed',()=>{settingsWindow=null;});
  settingsWindow.once('ready-to-show',()=>settingsWindow?.show());
  settingsWindow.loadFile(settingsPath).catch(()=>{});
}
async function settingsSnapshot(){
  return {version:app.getVersion(),options:monitoring.OPTIONS,monitoring:{...monitorSettings},updates:{...updateSettings},
    general:{...desktopSettings,launchAtStartup:await loginItem.enabled(),startupSupported:loginItem.supported,menuEntry:await menuEntry.enabled(),menuEntrySupported:menuEntry.supported,trayAvailable:!!tray}};
}
async function publishSettings(){
  if(!settingsWindow)return;
  const snapshot=await settingsSnapshot();
  settingsWindow?.webContents.send('settings:changed',snapshot);
}
function saveError(message,error){
  return dialog.showMessageBox(settingsWindow||window||undefined,{type:'warning',message,detail:error.message});
}
async function changeSetting(section,key,value){
  if(section==='monitoring'&&Object.hasOwn(monitoring.DEFAULTS,key)){await changeMonitorSetting(key,value);}
  else if(section==='updates'&&key==='automaticChecks'&&typeof value==='boolean'){
    try{await core.writePrefs(updateSettingsPath,{...updateSettings,automaticChecks:value});updateSettings.automaticChecks=value;}
    catch(error){await saveError('Unable to save update preference',error);}
  }else if(section==='general'&&key==='launchAtStartup'&&typeof value==='boolean'){
    try{await loginItem.set(value);}catch(error){await saveError('Unable to change launch at startup',error);}
  }else if(section==='general'&&key==='menuEntry'&&typeof value==='boolean'){
    try{await menuEntry.set(value);}catch(error){await saveError('Unable to change the applications menu entry',error);}
  }else if(section==='general'&&Object.hasOwn(desktop.DEFAULTS,key)){
    desktopSave=desktopSave.then(async()=>{
      const updated=desktop.normalize({...desktopSettings,[key]:value});
      await core.writePrefs(desktopSettingsPath,updated);
      desktopSettings=updated;
      nativeTheme.themeSource=updated.theme;
    }).catch(error=>saveError('Unable to save settings',error));
    await desktopSave;
  }else throw new Error('Unknown setting.');
  return settingsSnapshot();
}
async function reconnect(){
  if(busy)return;
  if(!prefs.secret||!secureAvailable()){
    await resetBackend();describe('Enter your gateway admin password to reconnect.');setupOpen();show();return;
  }
  try{
    if(window&&window.webContents.getURL()!==setupURL)setupOpen(false);
    await connect(prefs.gateway,safeStorage.decryptString(Buffer.from(prefs.secret,'base64')),true);
  }catch(error){describe(desktop.friendlyError(error),true);setupOpen(false);show();}
}
async function checkForUpdates(manual=false) {
  if(!manual && !updateSettings.automaticChecks) return;
  if(updateBusy) return;
  updateBusy=true;
  try {
    const release=await updates.latest();
    if(!release || !updates.newer(release.tag_name,app.getVersion())) {
      if(manual) await dialog.showMessageBox(window || undefined,{type:'info',title:'Mint Internet Desktop',message:'You are up to date.',detail:'Installed version: '+app.getVersion()});
      return;
    }
    const asset=updates.selectAsset(release.assets);
    if(!asset) {
      if(manual) await dialog.showMessageBox(window || undefined,{type:'info',message:'Update '+release.tag_name+' is available.',detail:'No installer is available for this operating system. Visit GitHub Releases to download it.'});
      return;
    }
    availableUpdate={release,asset};
    if(!manual && Notification.isSupported()) {
      const notification=new Notification({title:'Mint Internet Desktop update available',body:'Version '+release.tag_name+' is ready. Click to download.'});
      notification.on('click',()=>promptForUpdate().catch(()=>{}));
      notification.show();
    } else await promptForUpdate();
  } catch(error) {
    if(manual) await dialog.showMessageBox(window || undefined,{type:'warning',message:'Unable to check for updates',detail:error.message});
  } finally { updateBusy=false; }
}
async function promptForUpdate() {
  if(!availableUpdate)return;
  const {release,asset}=availableUpdate;
  const choice=await dialog.showMessageBox(window || undefined,{
    type:'info',buttons:['Download Update','Later'],defaultId:0,cancelId:1,
    title:'Update available',message:'Mint Internet Desktop '+release.tag_name+' is available',
    detail:'Installed: '+app.getVersion()+'\n\n'+(release.body||'No release notes.') .slice(0,1800)
  });
  if(choice.response!==0)return;
  try {
    let lastPercent=-1;
    if(window && !window.isDestroyed()) window.setProgressBar(0.01);
    const destination=await updates.download(asset,progress=>{
      if(progress.percent!==null && progress.percent!==lastPercent) {
        lastPercent=progress.percent;
        if(window && !window.isDestroyed()) window.setProgressBar(progress.percent/100);
      }
    },release.assets);
    downloadedUpdate=destination;
    const result=await dialog.showMessageBox(window || undefined,{
      type:'question',buttons:['Install Now','Later'],defaultId:0,cancelId:1,
      message:'Update downloaded',detail:'The installer is ready. Install now? Your current app will close.'
    });
    if(result.response===0) {
      if(process.platform==='linux') {
        shell.showItemInFolder(destination);
        await dialog.showMessageBox(window || undefined,{type:'info',message:'Installer ready',detail:destination.endsWith('.AppImage')?'The AppImage is selected in your file manager. Run it when ready.':'The package is selected in your file manager. Install it with your software installer, then restart the app.'});
      } else {
        const error=await shell.openPath(destination);
        if(error)throw new Error(error);
        app.quit();
      }
    } else shell.showItemInFolder(destination);
  } catch(error) {
    await dialog.showMessageBox(window || undefined,{type:'error',message:'Could not download or open the update',detail:error.message});
  } finally {
    if(window && !window.isDestroyed()) window.setProgressBar(-1);
  }
}
async function manageGatewayWifi(){
  if(!origin||!token||busy){
    await dialog.showMessageBox(window || undefined,{type:'info',message:'Connect to the gateway first',detail:'Sign in with the gateway admin password to manage Wi-Fi.'});
    return;
  }
  const activeOrigin=origin,activeToken=token;
  try{
    const route='/api/v1/connections/mint/wifi';
    const headers={Cookie:'mint_session='+activeToken};
    const response=await core.localRequest(activeOrigin,route,{headers,timeout:15000});
    if(response.status!==200)throw new Error(response.status===403?'Gateway Wi-Fi management is not available for this connection.':'Unable to read gateway Wi-Fi settings (HTTP '+response.status+').');
    const current=JSON.parse(response.body);
    const states=wifiControls.radioState(current);
    const label=states.map(x=>(x.band==='2.4ghz'?'2.4 GHz':'5 GHz')+': '+(x.enabled===null?'Unsupported':x.enabled?'On':'Off')).join('\n');
    const choice=await dialog.showMessageBox(window || undefined,{
      type:'question',title:'Gateway Wi-Fi / UniFi mode',message:'Gateway Wi-Fi radio settings',
      detail:label+'\n\nWi-Fi stays as configured until you explicitly apply a change. For UniFi access points, you can turn off both gateway radios while keeping Ethernet connected. This does not enable bridge mode.',
      buttons:['Cancel','Enable both','Disable both (UniFi)','Toggle 2.4 GHz','Toggle 5 GHz'],defaultId:0,cancelId:0,noLink:true
    });
    const mode=[null,'on','off','2.4ghz','5.0ghz'][choice.response];
    if(!mode)return;
    const payload=wifiControls.updatePayload(current,mode);
    if(!Object.keys(payload.radios).length){
      await dialog.showMessageBox(window || undefined,{type:'info',message:'No changes needed',detail:'The requested radio settings are already active.'});
      return;
    }
    const confirmation=await dialog.showMessageBox(window || undefined,{
      type:'warning',title:'Confirm gateway Wi-Fi change',message:'Apply changes to the gateway radios?',
      detail:'Changing Wi-Fi can disconnect wireless clients. Verify your computer has Ethernet access through UniFi before disabling the gateway radios.\n\n'+Object.entries(payload.radios).map(([band,on])=>band+': '+(on?'Enable':'Disable')).join('\n'),
      buttons:['Cancel','Apply changes'],defaultId:0,cancelId:0,noLink:true
    });
    if(confirmation.response!==1)return;
    if(origin!==activeOrigin||token!==activeToken)throw new Error('Gateway session changed. Reopen Wi-Fi settings.');
    const result=await core.localRequest(activeOrigin,route,{method:'POST',headers:{...headers,'Content-Type':'application/json','X-Mint-Action':'confirmed'},body:JSON.stringify(payload),timeout:25000});
    const body=JSON.parse(result.body);
    if(result.status!==200)throw new Error(body.error||'Gateway rejected Wi-Fi changes (HTTP '+result.status+').');
    if(body.status!=='verified')throw new Error('Gateway did not confirm radio settings. Reload settings before retrying.');
    const actual=wifiControls.radioState(body.wifi);
    if(Object.entries(payload.radios).some(([band,enabled])=>actual.find(x=>x.band===band)?.enabled!==enabled))throw new Error('Gateway readback does not match the requested radio settings.');
    await dialog.showMessageBox(window || undefined,{type:'info',message:'Gateway Wi-Fi changes verified',detail:'The gateway confirmed the new radio settings.'});
  }catch(error){
    await dialog.showMessageBox(window || undefined,{type:'warning',message:'Gateway Wi-Fi settings unavailable',detail:error.message});
  }
}
function updateMonitorStatus(status){
  if(status.route===monitorStatus.route&&status.gateway===monitorStatus.gateway)return;
  monitorStatus=status;
  refreshMenus();
}
function resetMonitoring(){
  monitorGeneration++;
  monitorState=monitoring.emptyState();
  updateMonitorStatus({route:monitorSettings.enabled?'Not connected':'Paused',gateway:monitorSettings.enabled?'Not connected':'Paused'});
}
function scheduleMonitoring(){
  clearInterval(pollTimer);
  pollTimer=null;
  if(monitorSettings.enabled&&!quitting){
    pollTimer=setInterval(poll,monitorSettings.intervalSeconds*1000);
    pollTimer.unref();
  }
}
function changeMonitorSetting(key,value){
  // Serialize atomic writes and apply only a successfully saved preference.
  monitorSave=monitorSave.then(async()=>{
    const updated=monitoring.normalize({...monitorSettings,[key]:value});
    if(updated[key]===monitorSettings[key])return;
    await core.writePrefs(monitorSettingsPath,updated);
    monitorSettings=updated;
    monitorGeneration++;
    if(key==='enabled'){
      monitorState=monitoring.emptyState();
      const label=!updated.enabled?'Paused':origin&&token?'Waiting for data':'Not connected';
      updateMonitorStatus({route:label,gateway:label});
    }else if(['rsrpThreshold','sinrThreshold','signalAlerts'].includes(key)){
      monitorState={...monitorState,lastTs:null,weak:{}};
    }
    scheduleMonitoring();refreshMenus();
    if(monitorSettings.enabled)poll();
    publishSettings().catch(()=>{});
  }).catch(async error=>{
    refreshMenus();
    await dialog.showMessageBox(window || undefined,{type:'warning',message:'Unable to save monitoring settings',detail:error.message});
  });
  return monitorSave;
}
async function viewOutageHistory(){
  if(historyBusy)return;
  if(!origin||!token||busy){
    await dialog.showMessageBox(window || undefined,{type:'info',message:'Connect to a gateway first',detail:'Sign in to view its stored outage history.'});
    return;
  }
  historyBusy=true;
  const currentOrigin=origin,currentToken=token;
  try{
    const headers={Cookie:'mint_session='+currentToken};
    const [status,events]=await Promise.all([
      core.localRequest(currentOrigin,'/api/v1/connections/mint/status',{headers,timeout:5000}),
      core.localRequest(currentOrigin,'/api/v1/connections/mint/events?limit=1000',{headers,timeout:5000})
    ]);
    if(origin!==currentOrigin||token!==currentToken)return;
    if(status.status!==200||events.status!==200)throw new Error('The monitor could not return history. Sign in again if your session expired.');
    const summary=monitoring.historySummary(JSON.parse(status.body),JSON.parse(events.body).items);
    const rows=summary.rows.map(e=>new Date(e.ts*1000).toLocaleString()+' — '+(e.kind==='outage'?'Probes offline':'Probes restored'));
    const result=await dialog.showMessageBox(window || undefined,{type:'info',title:'Internet outage history',
      message:'Computer internet probe history',detail:'24-hour sample uptime: '+summary.uptime+'\n\n'+
        (rows.length?rows.join('\n'):'No outage or recovery events recorded.')+
        '\n\nLast 20 outage / recovery events, from the latest 1,000 stored events. These reflect the computer’s outbound route, not exclusively the Mint gateway.',
      buttons:['Close','Open dashboard'],defaultId:0,cancelId:0,noLink:true});
    if(result.response===1)show();
  }catch(error){
    if(origin===currentOrigin&&token===currentToken)await dialog.showMessageBox(window || undefined,{type:'warning',message:'Outage history unavailable',detail:error.message});
  }finally{historyBusy=false;}
}
function menuTemplate(){
  const connected=Boolean(origin&&token);
  const actions=[
    {label:'Open Mint Internet',accelerator:'CmdOrCtrl+D',click:show},
    {type:'separator'},
    {label:'Status: '+desktop.indicator(monitorStatus).label,enabled:false},
    {label:'Computer internet: '+monitorStatus.route,enabled:false},
    {label:'Mint gateway: '+monitorStatus.gateway,enabled:false},
    {type:'separator'},
    {label:'Reconnect',accelerator:'CmdOrCtrl+Shift+R',enabled:!busy,click:()=>reconnect().catch(error=>describe(desktop.friendlyError(error),true))},
    {label:'Change gateway / sign in',enabled:!busy,click:async()=>{if(!busy){await resetBackend();describe();setupOpen();show();}}},
    {label:'Forget saved password',enabled:Boolean(prefs?.secret)&&!busy,click:()=>forget().catch(error=>describe(error.message,true))},
    {type:'separator'},
    {label:'Desktop status monitoring',type:'checkbox',checked:monitorSettings.enabled,click:item=>changeMonitorSetting('enabled',item.checked)},
    {label:'View outage history…',enabled:connected,click:()=>viewOutageHistory()},
    {label:'Gateway Wi-Fi / UniFi mode…',enabled:connected,click:()=>manageGatewayWifi()},
    {type:'separator'},
    {label:'Settings…',accelerator:'CmdOrCtrl+,',click:openSettings},
    {label:'Check for Updates…',accelerator:'CmdOrCtrl+U',click:()=>checkForUpdates(true)},
    {label:'About Mint Internet Desktop',click:()=>dialog.showMessageBox(window || undefined,{
      type:'info',title:'About Mint Internet Desktop',message:'Mint Internet Desktop',detail:'Version '+app.getVersion()+'\nUpdates are distributed through GitHub Releases.'
    })},
    {type:'separator'},
    {label:'Quit Mint Internet Desktop',accelerator:'CmdOrCtrl+Q',click:()=>app.quit()}
  ];
  return actions;
}
function trayImage(){
  const size=22,base=icon.resize({width:size,height:size});
  const bitmap=desktop.paintDot(base.toBitmap(),size,size,desktop.indicator(monitorStatus).level);
  return nativeImage.createFromBitmap(bitmap,{width:size,height:size});
}
function refreshMenus(){
  if(tray){
    try{
      tray.setImage(trayImage());
      tray.setToolTip('Mint Internet — Computer: '+monitorStatus.route+' | Gateway: '+monitorStatus.gateway);
      tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
    }catch{try{tray.destroy();}catch{}tray=null;}
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Mint Internet',submenu:menuTemplate()},{role:'editMenu'},
    {label:'View',submenu:[{role:'reload'},{role:'resetZoom'},{role:'zoomIn'},{role:'zoomOut'}]},
    {label:'Window',submenu:[{role:'minimize'},{role:'close'}]}]));
}
function initTray(){
  try{
    tray=new Tray(icon.resize({width:22,height:22}));
    tray.on('click',show);
  }catch{tray=null;}
  refreshMenus();
}
async function poll(){
  if(!monitorSettings.enabled||!origin||!token||pollBusy||busy||quitting)return;
  pollBusy=true;
  const currentOrigin=origin,currentToken=token,generation=monitorGeneration;
  const isCurrent=()=>origin===currentOrigin&&token===currentToken&&monitorGeneration===generation&&!quitting;
  try{
    const r=await core.localRequest(currentOrigin,'/api/v1/connections/mint/status',{headers:{Cookie:'mint_session='+currentToken},timeout:5000});
    if(!isCurrent())return;
    if(r.status===401){
      updateMonitorStatus({route:'Unknown',gateway:'Unknown'});
      await handleLoginPage();return;
    }
    if(r.status!==200)throw new Error('Status unavailable');
    const result=monitoring.evaluate(monitorState,JSON.parse(r.body),monitorSettings);
    monitorState=result.state;
    updateMonitorStatus(result.status);
    if(Notification.isSupported()){
      for(const alert of result.alerts){
        try{new Notification({title:alert.title,body:alert.body}).show();}catch{/* OS notifications may be unavailable. */}
      }
    }
  }catch{
    if(isCurrent())updateMonitorStatus({route:'Unknown',gateway:'Unknown'});
  }finally{pollBusy=false;}
}
function installIPC(){
  const handle=(name,fn)=>ipcMain.handle('desktop:'+name,(event,...args)=>{
    if(!validSender(event))throw new Error('Access denied.');
    return fn(...args);
  });
  handle('state',()=>({...state,gateway:prefs.gateway,rememberAvailable:secureAvailable(),saved:!!prefs.secret}));
  handle('discover',async input=>{const gateway=core.gatewayOrigin(input||prefs.gateway);return {gateway,found:await core.discover(gateway)};});
  handle('connect',(gateway,password,remember)=>connect(gateway,password,remember===true));
  handle('forget',forget);
  handle('reconnect',reconnect);
  const settings=(name,fn)=>ipcMain.handle('settings:'+name,(event,...args)=>{
    if(!settingsWindow||event.sender!==settingsWindow.webContents||event.senderFrame?.parent!==null||event.senderFrame.url!==settingsURL)
      throw new Error('Access denied.');
    return fn(...args);
  });
  settings('get',settingsSnapshot);
  settings('set',changeSetting);
  settings('action',async name=>{
    if(name==='checkUpdates')await checkForUpdates(true);
    else if(name==='history')await viewOutageHistory();
    else if(name==='reconnect')await reconnect();
    else throw new Error('Unknown action.');
  });
}
// Release verification: prove the installed app renders both pages and that the
// settings IPC answers, write the result, and exit. Makes no network requests.
async function smokeCheck(file){
  const deadline=setTimeout(()=>app.exit(1),45000);
  const loaded=w=>new Promise(resolve=>w.webContents.isLoading()?w.webContents.once('did-finish-load',resolve):resolve());
  try{
    await loaded(window);
    openSettings();await loaded(settingsWindow);
    let shown='';
    for(let i=0;i<100&&shown!==app.getVersion();i++){
      shown=await settingsWindow.webContents.executeJavaScript("document.getElementById('version').textContent");
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    const setup=await window.webContents.executeJavaScript('Boolean(window.mintDesktop&&document.getElementById("connect-form"))');
    const backendFile=path.join(process.resourcesPath,'mint-backend',process.platform==='win32'?'mint-backend.exe':'mint-backend');
    await fs.access(backendFile);
    if(!setup||shown!==app.getVersion())throw new Error('User interface did not load.');
    await fs.writeFile(file,JSON.stringify({ok:true,version:app.getVersion(),packaged:app.isPackaged,name:app.getName(),userData:app.getPath('userData')}),{flag:'wx'});
    clearTimeout(deadline);app.quit();
  }catch(error){console.error(error);app.exit(1);}
}
if(!app.requestSingleInstanceLock()){app.quit();}
else{
  app.on('second-instance',show);
  app.on('activate',show);
  app.on('window-all-closed',()=>{if(!tray)app.quit();});
  app.on('before-quit',event=>{
    if(quitting)return;
    event.preventDefault();saveWindowState();quitting=true;clearInterval(pollTimer);
    Promise.allSettled([windowSave,desktopSave,monitorSave,resetBackend()]).finally(()=>app.quit());
  });
  app.whenReady().then(async()=>{
    app.setAppUserModelId('com.techkodeninja.mintinternetdesktop');
    icon=nativeImage.createFromBuffer(Buffer.from((await fs.readFile(iconPath,'utf8')).trim(),'base64'));
    const dir=app.getPath('userData');await fs.mkdir(dir,{recursive:true,mode:0o700});
    prefsPath=path.join(dir,'desktop-prefs.json');prefs=await core.readPrefs(prefsPath);
    updateSettingsPath=path.join(dir,'update-settings.json');
    try {
      const saved=JSON.parse(await fs.readFile(updateSettingsPath,'utf8'));
      updateSettings.automaticChecks=saved.automaticChecks!==false;
    } catch { updateSettings.automaticChecks=true; }
    monitorSettingsPath=path.join(dir,'monitor-settings.json');
    try{monitorSettings=monitoring.normalize(JSON.parse(await fs.readFile(monitorSettingsPath,'utf8')));}
    catch{monitorSettings=monitoring.normalize();}
    if(!monitorSettings.enabled)monitorStatus={route:'Paused',gateway:'Paused'};
    desktopSettingsPath=path.join(dir,'desktop-settings.json');
    try{desktopSettings=desktop.normalize(JSON.parse(await fs.readFile(desktopSettingsPath,'utf8')));}
    catch{desktopSettings=desktop.normalize();}
    windowStatePath=path.join(dir,'window-state.json');
    try{windowState=JSON.parse(await fs.readFile(windowStatePath,'utf8'));}catch{windowState=null;}
    startHidden=desktopSettings.startMinimized;
    nativeTheme.themeSource=desktopSettings.theme;
    nativeTheme.on('updated',applyDashboardTheme);
    loginItem=startup.create({app});
    await loginItem.refresh().catch(()=>{});
    menuEntry=integration.create({app,icon:()=>icon.toPNG()});
    await menuEntry.refresh().catch(()=>{});
    partition=session.fromPartition('mint-desktop');
    await partition.setProxy({mode:'direct'});
    partition.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));
    partition.setPermissionCheckHandler(()=>false);
    // Only the setup page and the locally spawned monitor may perform network loads.
    const root=pathToFileURL(__dirname+path.sep).href;
    partition.webRequest.onBeforeRequest((details,callback)=>{
      let allowed=false;
      try{
        const url=new URL(details.url);
        allowed=Boolean(origin&&url.origin===origin)||url.protocol==='file:'&&details.url.startsWith(root);
      }catch{}
      callback({cancel:!allowed});
    });
    partition.webRequest.onCompleted(details=>{
      if(origin&&details.url===origin+'/api/v1/auth/logout'&&details.method==='POST'&&details.statusCode===200)logoutRequested=true;
    });
    installIPC();initTray();createWindow();
    if(process.env.MINT_SMOKE_FILE){smokeCheck(process.env.MINT_SMOKE_FILE);return;}
    scheduleMonitoring();
    setTimeout(()=>checkForUpdates(false),12000).unref();
    if(prefs.secret&&secureAvailable()){
      try{
        const password=safeStorage.decryptString(Buffer.from(prefs.secret,'base64'));
        await connect(prefs.gateway,password,true);
      }catch(error){
        describe('Automatic sign-in failed. '+desktop.friendlyError(error),true);
        if(window&&!window.isVisible()&&Notification.isSupported())
          new Notification({title:'Mint Internet Desktop',body:'Automatic sign-in failed. Open the app to reconnect.'}).show();
      }
    }
  }).catch(()=>{app.quit();});
}
