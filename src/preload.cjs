'use strict';
const {contextBridge,ipcRenderer}=require('electron');
// The bridge is never exposed to the upstream dashboard or any remote document.
if(location.protocol==='file:'&&location.pathname.endsWith('/setup.html')){
  contextBridge.exposeInMainWorld('mintDesktop',{
    state:()=>ipcRenderer.invoke('desktop:state'),
    discover:gateway=>ipcRenderer.invoke('desktop:discover',gateway),
    connect:(gateway,password,remember)=>ipcRenderer.invoke('desktop:connect',gateway,password,remember),
    forget:()=>ipcRenderer.invoke('desktop:forget'),
    reconnect:()=>ipcRenderer.invoke('desktop:reconnect'),
    onState:callback=>{ipcRenderer.on('desktop:state',(_event,state)=>callback(state));}
  });
}
if(location.protocol==='file:'&&location.pathname.endsWith('/settings.html')){
  contextBridge.exposeInMainWorld('mintSettings',{
    get:()=>ipcRenderer.invoke('settings:get'),
    set:(section,key,value)=>ipcRenderer.invoke('settings:set',section,key,value),
    action:name=>ipcRenderer.invoke('settings:action',name),
    onChange:callback=>{ipcRenderer.on('settings:changed',(_event,state)=>callback(state));}
  });
}
