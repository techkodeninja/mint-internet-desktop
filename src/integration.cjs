'use strict';
// Optional applications-menu entry for the Linux AppImage, which installs nothing itself.
const fs=require('node:fs/promises');
const path=require('node:path');
const desktop=require('./desktop.cjs');

function create({app,icon,platform=process.platform,env=process.env}){
  const supported=app.isPackaged&&platform==='linux'&&Boolean(env.APPIMAGE);
  const data=()=>env.XDG_DATA_HOME&&path.posix.isAbsolute(env.XDG_DATA_HOME)?env.XDG_DATA_HOME:path.posix.join(app.getPath('home'),'.local','share');
  const entryFile=()=>path.posix.join(data(),'applications','mint-internet-desktop.desktop');
  const iconFile=()=>path.posix.join(data(),'mint-internet-desktop','icon.png');
  const read=()=>fs.readFile(entryFile(),'utf8').catch(error=>{if(error.code==='ENOENT')return null;throw error;});
  const content=()=>desktop.autostartEntry(env.APPIMAGE)+'Icon='+iconFile().replace(/\\/g,'\\\\')+'\nCategories=Network;\n';
  async function write(){
    await fs.mkdir(path.dirname(iconFile()),{recursive:true});
    await fs.writeFile(iconFile(),icon());
    await fs.mkdir(path.dirname(entryFile()),{recursive:true});
    await fs.writeFile(entryFile(),content());
  }
  async function enabled(){return supported&&(await read().catch(()=>null))!==null;}
  async function set(value){
    if(!supported)throw new Error('This option applies to the Linux AppImage only.');
    if(value)await write();
    else{await fs.rm(entryFile(),{force:true});await fs.rm(iconFile(),{force:true});}
  }
  // A new version has a new file name, so repoint an existing entry.
  async function refresh(){
    if(!supported)return;
    const current=await read();
    if(current!==null&&current!==content())await write();
  }
  return {supported,enabled,set,refresh};
}
module.exports={create};
