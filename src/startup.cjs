'use strict';
// "Launch at system startup" across Windows/macOS login items and Linux autostart.
const fs=require('node:fs/promises');
const path=require('node:path');
const desktop=require('./desktop.cjs');

function create({app,platform=process.platform,env=process.env}){
  const supported=app.isPackaged&&['win32','darwin','linux'].includes(platform);
  const file=()=>desktop.autostartPath(env,app.getPath('home'));
  // An AppImage runs from a temporary mount, so register the image itself.
  const executable=()=>env.APPIMAGE||process.execPath;
  const read=()=>fs.readFile(file(),'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  async function write(){
    await fs.mkdir(path.dirname(file()),{recursive:true});
    await fs.writeFile(file(),desktop.autostartEntry(executable()));
  }
  async function enabled(){
    if(!supported)return false;
    if(platform!=='linux')return app.getLoginItemSettings().openAtLogin;
    return desktop.autostartEnabled(await read().catch(()=>null));
  }
  async function set(value){
    if(!supported)throw new Error('Launch at startup is available in installed builds only.');
    if(platform!=='linux'){
      app.setLoginItemSettings({openAtLogin:value});
      if(app.getLoginItemSettings().openAtLogin!==value)throw new Error('The operating system did not accept the startup change. Check its login item settings.');
    }else if(value)await write();
    else await fs.rm(file(),{force:true});
  }
  // Updates arrive as a new AppImage file name; repoint an enabled entry at it.
  async function refresh(){
    if(!supported||platform!=='linux')return;
    const current=await read();
    if(desktop.autostartEnabled(current)&&current!==desktop.autostartEntry(executable()))await write();
  }
  return {supported,enabled,set,refresh};
}
module.exports={create};
