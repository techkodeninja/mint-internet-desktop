'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const m=require('../src/monitoring.cjs');
const settings=m.normalize({signalAlerts:true});
function sample(ts,online=true,signal={'5g':{rsrp:-90,sinr:12}},gatewayStatus='available'){
  return {stale:false,latest:{ts,online,gateway:{status:gatewayStatus,signal}}};
}
test('defaults and settings validation keep safe enumerated values',()=>{
  assert.deepEqual(m.normalize(null),m.DEFAULTS);
  assert.deepEqual(m.normalize({enabled:false,signalAlerts:true,intervalSeconds:60,rsrpThreshold:-115,sinrThreshold:'0',cooldownMinutes:-1,unknown:1}),
    {...m.DEFAULTS,enabled:false,signalAlerts:true,intervalSeconds:60,rsrpThreshold:-115});
});
test('initial sample establishes route baseline; transitions alert independently of gateway',()=>{
  let r=m.evaluate(m.emptyState(),sample(1,false),settings,0);
  assert.equal(r.status.route,'Offline');assert.equal(r.status.gateway,'Available');assert.deepEqual(r.alerts,[]);
  r=m.evaluate(r.state,sample(2,true,{},'unavailable'),settings,100);
  assert.equal(r.status.gateway,'Unavailable');assert.deepEqual(r.alerts.map(a=>a.key),['recovered']);
  r=m.evaluate(r.state,sample(3,false),settings,200);
  assert.deepEqual(r.alerts.map(a=>a.key),['outage']);
});
test('stale, missing, duplicate, and out-of-order samples do not trigger notifications',()=>{
  let r=m.evaluate(m.emptyState(),sample(10),settings,0);
  for(const s of [null,{...sample(11,false),stale:true},sample(10,false),sample(9,false)]){
    const next=m.evaluate(r.state,s,settings,100);
    assert.equal(next.state,r.state);assert.deepEqual(next.alerts,[]);
  }
  assert.equal(m.summarize(null,settings).route,'Unknown');
});
test('RSRP and SINR threshold alerts distinguish bands and ignore missing telemetry',()=>{
  let r=m.evaluate(m.emptyState(),sample(1,true,{'5g':{rsrp:-111,sinr:4},'4g':{rsrp:-90,sinr:-2}}),settings,0);
  assert.equal(r.status.gateway,'Weak signal');assert.deepEqual(r.alerts.map(a=>a.key),['signal-5G','signal-4G']);
  assert.match(r.alerts[0].body,/RSRP -111 dBm/);assert.match(r.alerts[1].body,/SINR -2 dB/);
  r=m.evaluate(r.state,sample(2,true,{},'unavailable'),settings,600000);
  assert.deepEqual(r.alerts,[]);
  r=m.evaluate(r.state,sample(3,true,{'5g':{rsrp:-120},'4g':{sinr:-1}}),settings,600001);
  assert.deepEqual(r.alerts,[]);
});
test('cooldown suppresses repeated flaps per alert type and allows later transitions',()=>{
  let r=m.evaluate(m.emptyState(),sample(1),settings,0);
  r=m.evaluate(r.state,sample(2,false),settings,100);assert.equal(r.alerts[0].key,'outage');
  r=m.evaluate(r.state,sample(3,true),settings,200);assert.equal(r.alerts[0].key,'recovered');
  r=m.evaluate(r.state,sample(4,false),settings,300);assert.deepEqual(r.alerts,[]);
  r=m.evaluate(r.state,sample(5,true),settings,300200);assert.equal(r.alerts[0].key,'recovered');
  r=m.evaluate(r.state,sample(6,false),settings,300201);assert.equal(r.alerts[0].key,'outage');
});
test('settings independently disable alerts or pause monitoring',()=>{
  const off=m.normalize({outageAlerts:false,signalAlerts:false});
  let r=m.evaluate(m.emptyState(),sample(1),off,0);
  r=m.evaluate(r.state,sample(2,false,{'5g':{rsrp:-120}}),off,1);
  assert.deepEqual(r.alerts,[]);assert.equal(r.status.route,'Offline');
  const paused=m.evaluate(r.state,sample(3),{...settings,enabled:false},2);
  assert.equal(paused.state,r.state);assert.equal(paused.status.route,'Paused');
});
test('outage history filters and sorts existing persistent events, and reports sample uptime',()=>{
  const r=m.historySummary({uptime_24h:{percent:99.5,samples:120}},[
    {kind:'outage',ts:1},{kind:'ip_changed',ts:4},{kind:'recovered',ts:3},{kind:'outage',ts:NaN}
  ]);
  assert.equal(r.uptime,'99.50% (120 samples)');
  assert.deepEqual(r.rows.map(x=>x.kind),['recovered','outage']);
  assert.equal(m.historySummary(null,null).uptime,'Not available');
  assert.equal(m.historySummary(null,Array.from({length:25},(_,ts)=>({ts,kind:'outage'}))).rows.length,20);
});

test('missing one metric does not reset a previously weak band',()=>{
  let r=m.evaluate(m.emptyState(),sample(1,true,{'5g':{rsrp:-120,sinr:12}}),settings,0);
  assert.equal(r.alerts.length,1);
  r=m.evaluate(r.state,sample(2,true,{'5g':{sinr:12}}),settings,600000);
  assert.deepEqual(r.alerts,[]);
  r=m.evaluate(r.state,sample(3,true,{'5g':{rsrp:-120,sinr:12}}),settings,600001);
  assert.deepEqual(r.alerts,[]);
  r=m.evaluate(r.state,sample(4,true,{'5g':{rsrp:-90,sinr:12}}),settings,600002);
  r=m.evaluate(r.state,sample(5,true,{'5g':{rsrp:-120,sinr:12}}),settings,600003);
  assert.equal(r.alerts.length,1);
});
test('monitor preferences round-trip via atomic local storage',async()=>{
  const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'mint-monitor-'));
  try{
    const file=path.join(dir,'monitor-settings.json');
    const prefs=m.normalize({enabled:false,intervalSeconds:120,cooldownMinutes:15,signalAlerts:true});
    await require('../src/core.cjs').writePrefs(file,prefs);
    assert.deepEqual(m.normalize(JSON.parse(await fs.readFile(file,'utf8'))),prefs);
    assert.deepEqual(await fs.readdir(dir),['monitor-settings.json']);
  }finally{await fs.rm(dir,{recursive:true,force:true});}
});
