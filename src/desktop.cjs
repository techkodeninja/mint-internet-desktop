'use strict';
// Pure desktop-shell helpers, kept free of Electron so they can be unit tested.
const path=require('node:path');

const DEFAULTS=Object.freeze({minimizeToTray:false,closeToTray:true,startMinimized:false,theme:'dark'});
const THEMES=Object.freeze(['system','light','dark']);
function normalize(input){
  const result={...DEFAULTS};
  for(const key of ['minimizeToTray','closeToTray','startMinimized']){
    if(typeof input?.[key]==='boolean')result[key]=input[key];
  }
  if(THEMES.includes(input?.theme))result.theme=input.theme;
  return result;
}

const MIN_WIDTH=760,MIN_HEIGHT=580;
// Restore saved bounds only while enough of the title bar is still on a screen.
function restoreBounds(saved,workAreas){
  const fallback={width:1280,height:850};
  const whole=v=>Number.isInteger(v)&&Math.abs(v)<100000;
  if(!saved||!whole(saved.width)||!whole(saved.height))return fallback;
  const size={width:Math.max(MIN_WIDTH,saved.width),height:Math.max(MIN_HEIGHT,saved.height)};
  if(!whole(saved.x)||!whole(saved.y))return size;
  const visible=workAreas.some(a=>
    Math.min(saved.x+size.width,a.x+a.width)-Math.max(saved.x,a.x)>=100&&
    saved.y>=a.y&&saved.y<a.y+a.height-40);
  return visible?{...size,x:saved.x,y:saved.y}:size;
}

// One overall state for the tray icon; "offline" outranks everything measured.
function indicator(status){
  const {route,gateway}=status;
  if(route==='Paused')return {level:'idle',label:'Monitoring paused'};
  if(route==='Not connected')return {level:'idle',label:'Not connected'};
  if(route==='Offline')return {level:'bad',label:'Computer internet offline'};
  if(gateway==='Unavailable')return {level:'warn',label:'Gateway telemetry unavailable'};
  if(gateway==='Weak signal')return {level:'warn',label:'Weak gateway signal'};
  if(route==='Online'&&gateway==='Available')return {level:'good',label:'Online'};
  return {level:'idle',label:'Waiting for data'};
}
const COLORS=Object.freeze({good:[0x66,0xdf,0xb4],warn:[0xf6,0xb8,0x4a],bad:[0xf0,0x5d,0x68],idle:[0x9a,0xa5,0xa0]});
// Paint a status dot in the lower right of a BGRA bitmap (copy; input untouched).
function paintDot(bitmap,width,height,level){
  const out=Buffer.from(bitmap),[r,g,b]=COLORS[level]||COLORS.idle;
  const radius=Math.min(width,height)*0.24,cx=width-radius-0.5,cy=height-radius-0.5;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const d=Math.hypot(x-cx,y-cy);
    if(d>radius+1)continue;
    const offset=(y*width+x)*4;
    const [pb,pg,pr]=d>radius?[255,255,255]:[b,g,r];
    out[offset]=pb;out[offset+1]=pg;out[offset+2]=pr;out[offset+3]=255;
  }
  return out;
}

// Turn a connection failure into a message that says what to do next.
function friendlyError(error){
  const message=String(error?.message||error||'').replace(/^Error invoking remote method .*?: (?:Error: )?/,'');
  const hints=[
    [/rejected your admin password/i,'Use the gateway admin password, not the Wi-Fi password.'],
    [/unreachable|does not support/i,'Confirm this computer is on the gateway network and press Check.'],
    [/did not start|stopped before|Could not launch/i,'Try Reconnect. If it keeps failing, reinstall the app.'],
    [/timed out|ECONNREFUSED|ECONNRESET|socket hang up/i,'The local monitor stopped responding. Try Reconnect.']
  ];
  if(/ECONNREFUSED|ECONNRESET|socket hang up/i.test(message))return 'Could not talk to the local monitor. Try Reconnect.';
  const hint=hints.find(([pattern])=>pattern.test(message));
  if(!message)return 'Connection failed. Try Reconnect.';
  return hint?message+' '+hint[1]:message;
}

// Linux login items (XDG autostart).
function autostartPath(env,home){
  const base=env.XDG_CONFIG_HOME&&path.posix.isAbsolute(env.XDG_CONFIG_HOME)?env.XDG_CONFIG_HOME:path.posix.join(home,'.config');
  return path.posix.join(base,'autostart','mint-internet-desktop.desktop');
}
function autostartEntry(executable){
  if(typeof executable!=='string'||!path.posix.isAbsolute(executable)||/[\r\n\0]/.test(executable))
    throw new Error('Cannot determine the application path for startup.');
  // Exec quoting first, then the desktop-file string escaping, per the XDG spec.
  const quoted='"'+executable.replace(/["`$\\]/g,'\\$&')+'"';
  const exec=quoted.replace(/\\/g,'\\\\').replace(/%/g,'%%');
  return ['[Desktop Entry]','Type=Application','Name=Mint Internet Desktop',
    'Comment=Monitor your Mint Internet gateway','Exec='+exec,'Terminal=false',''].join('\n');
}
function autostartEnabled(content){
  return typeof content==='string'&&content.includes('[Desktop Entry]')&&
    !/^\s*(Hidden\s*=\s*true|X-GNOME-Autostart-enabled\s*=\s*false)\s*$/im.test(content);
}
module.exports={DEFAULTS,THEMES,MIN_WIDTH,MIN_HEIGHT,normalize,restoreBounds,indicator,paintDot,friendlyError,autostartPath,autostartEntry,autostartEnabled};
