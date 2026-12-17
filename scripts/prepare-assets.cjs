const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const icon=Buffer.from(fs.readFileSync(path.join(root,'assets','icon.b64'),'utf8').trim(),'base64');
// electron-builder requires a source icon of at least 512×512 for macOS.
if(icon.length<24||!icon.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))||
   icon.readUInt32BE(16)<512||icon.readUInt32BE(20)<512||icon.readUInt32BE(16)!==icon.readUInt32BE(20)){
  throw new Error('The application icon must be a square PNG of at least 512×512 pixels.');
}
fs.mkdirSync(path.join(root,'build'),{recursive:true});
fs.writeFileSync(path.join(root,'build','icon.png'),icon);
