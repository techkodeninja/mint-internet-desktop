'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const updates=require('../src/updates.cjs');

test('compares three-part release versions',()=>{
  assert.equal(updates.newer('v0.0.3','0.0.2'),true);
  assert.equal(updates.newer('v0.0.2','0.0.3'),false);
  assert.equal(updates.newer('v0.0.3','0.0.3'),false);
  assert.equal(updates.newer('v0.1.0','0.0.9'),true);
  assert.equal(updates.newer('bad','0.0.2'),false);
});
test('only selects matching trusted installer',()=>{
  const assets=[
    {name:'Mint Internet Desktop-0.0.3-win-x64.exe',browser_download_url:'https://github.com/techkodeninja/mint-internet-desktop/releases/download/v0.0.3/app.exe'},
    {name:'Mint Internet Desktop-0.0.3-mac-arm64.dmg',browser_download_url:'https://github.com/techkodeninja/mint-internet-desktop/releases/download/v0.0.3/app.dmg'},
    {name:'Mint Internet Desktop-0.0.3-linux-x64.AppImage',browser_download_url:'https://github.com/techkodeninja/mint-internet-desktop/releases/download/v0.0.3/app.AppImage'}
  ];
  assert.equal(updates.selectAsset(assets,'win32','x64'),assets[0]);
  assert.equal(updates.selectAsset(assets,'darwin','arm64'),assets[1]);
  assert.equal(updates.selectAsset(assets,'linux','x64'),assets[2]);
  assert.equal(updates.selectAsset(assets,'linux','arm64'),null);
  assert.equal(updates.selectAsset([{...assets[0],browser_download_url:'https://evil.example/app.exe'}],'win32','x64'),null);
});

test('versions in 0.0.x are ordered correctly',()=>{
  assert.equal(updates.newer('v0.0.5','0.0.4'),true);
  assert.equal(updates.newer('v0.0.4','0.0.5'),false);
  assert.equal(updates.newer('v0.0.10','0.0.9'),true);
});
