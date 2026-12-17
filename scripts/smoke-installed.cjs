'use strict';
// Launch an installed or packaged build and require it to report a working UI.
const {spawnSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const executable=process.argv[2];
if(!executable)throw new Error('usage: smoke-installed.cjs EXECUTABLE');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mint-smoke-'));
const result=path.join(dir,'result.json');
const run=spawnSync(path.resolve(executable),['--user-data-dir='+path.join(dir,'profile')],{
  env:{...process.env,MINT_SMOKE_FILE:result,APPIMAGE_EXTRACT_AND_RUN:'1'},stdio:'inherit',timeout:120000});
if(run.error)throw run.error;
if(run.status!==0)throw new Error('Application exited with '+(run.status??run.signal));
const report=JSON.parse(fs.readFileSync(result,'utf8'));
const expected=require('../package.json').version;
if(!report.ok||!report.packaged||report.version!==expected)throw new Error('Unexpected report: '+JSON.stringify(report));
console.log('Installed application verified: '+JSON.stringify(report));
fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:500});
