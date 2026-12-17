'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const wifi=require('../src/wifi.cjs');
const revision='a'.repeat(64);
const sample=()=>({revision,radios:{'2.4ghz':true,'5.0ghz':true}});
test('Wi-Fi stays enabled by default until user explicitly changes radios',()=>{
  const state=sample();
  assert.deepEqual(wifi.radioState(state).map(x=>x.enabled),[true,true]);
  assert.deepEqual(wifi.desiredRadios(state,'on'),{});
  assert.deepEqual(state.radios,{'2.4ghz':true,'5.0ghz':true});
});
test('Disable both turns off both radios only when explicitly requested',()=>{
  const payload=wifi.updatePayload(sample(),'off');
  assert.deepEqual(payload,{revision,confirm:true,ssids:[],radios:{'2.4ghz':false,'5.0ghz':false},powers:{}});
});
test('radio toggles affect only the selected band',()=>{
  assert.deepEqual(wifi.desiredRadios(sample(),'2.4ghz'),{'2.4ghz':false});
  assert.deepEqual(wifi.desiredRadios({...sample(),radios:{'2.4ghz':false,'5.0ghz':false}},'on'),{'2.4ghz':true,'5.0ghz':true});
});
test('unsupported firmware cannot be toggled by accident',()=>{
  assert.throws(()=>wifi.desiredRadios({...sample(),radios:{'2.4ghz':null,'5.0ghz':true}},'off'),/firmware/);
  assert.throws(()=>wifi.desiredRadios(sample(),'invalid'),/Invalid/);
  assert.throws(()=>wifi.radioState({revision:'bad',radios:{}}),/compatible/);
});
