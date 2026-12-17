'use strict';

// Desktop reads existing backend samples; it never issues its own internet probes.
const DEFAULTS=Object.freeze({
  enabled:true, intervalSeconds:30, outageAlerts:true, signalAlerts:false,
  rsrpThreshold:-110, sinrThreshold:0, cooldownMinutes:5
});
const OPTIONS=Object.freeze({
  intervalSeconds:[15,30,60,120], rsrpThreshold:[-100,-105,-110,-115,-120],
  sinrThreshold:[-5,0,5,10], cooldownMinutes:[0,1,5,15,30,60]
});
function normalize(input){
  const result={...DEFAULTS};
  for(const key of ['enabled','outageAlerts','signalAlerts']){
    if(typeof input?.[key]==='boolean')result[key]=input[key];
  }
  for(const [key,values] of Object.entries(OPTIONS)){
    if(values.includes(input?.[key]))result[key]=input[key];
  }
  return result;
}
function finite(v){return typeof v==='number'&&Number.isFinite(v);}
function emptyState(){return {lastTs:null,online:null,weak:{},sent:{}};}
function signalReadings(data,settings){
  if(data?.latest?.gateway?.status!=='available')return [];
  const signal=data.latest.gateway.signal;
  return ['5g','4g'].flatMap(band=>{
    const info=signal?.[band], metrics=[];
    if(finite(info?.rsrp))metrics.push({name:'RSRP',value:info.rsrp,unit:'dBm',limit:settings.rsrpThreshold});
    if(finite(info?.sinr))metrics.push({name:'SINR',value:info.sinr,unit:'dB',limit:settings.sinrThreshold});
    return metrics.length?[{band:band.toUpperCase(),metrics,weak:metrics.some(m=>m.value<m.limit)}]:[];
  });
}
function summarize(data,settings){
  if(!settings.enabled)return {route:'Paused',gateway:'Paused'};
  if(!data||data.stale!==false||!finite(data.latest?.ts)||typeof data.latest?.online!=='boolean')
    return {route:'Unknown',gateway:'Unknown'};
  const readings=signalReadings(data,settings);
  return {route:data.latest.online?'Online':'Offline',
    gateway:data.latest.gateway?.status!=='available'?'Unavailable':readings.some(r=>r.weak)?'Weak signal':'Available'};
}
function evaluate(previous,data,settings,now=Date.now()){
  const status=summarize(data,settings);
  if(!settings.enabled||status.route==='Unknown'||(previous.lastTs!==null&&data.latest.ts<=previous.lastTs)){
    return {state:previous,status,alerts:[]};
  }
  const state={lastTs:data.latest.ts,online:data.latest.online,weak:{...previous.weak},sent:{...previous.sent}};
  const alerts=[];
  function emit(key,title,body){
    const last=state.sent[key];
    if(last!==undefined&&now-last<settings.cooldownMinutes*60000)return;
    state.sent[key]=now;
    alerts.push({key,title,body});
  }
  if(settings.outageAlerts&&previous.online!==null&&previous.online!==state.online){
    if(state.online)emit('recovered','Computer internet probes restored','Internet probes over the computer’s current outbound route are responding again.');
    else emit('outage','Computer internet probes offline','Internet probes over the computer’s current outbound route failed. This alone does not establish a Mint gateway outage.');
  }
  const readings=signalReadings(data,settings);
  for(const {band,metrics,weak} of readings){
    // Track each observed metric separately. Missing metrics cannot clear a
    // previously weak measurement or produce a false recovery/re-alert.
    const old=previous.weak[band]||{};
    const next={...old};
    for(const metric of metrics)next[metric.name]=metric.value<metric.limit;
    if(weak&&!Object.values(old).some(Boolean)&&settings.signalAlerts){
      const detail=metrics.filter(m=>m.value<m.limit).map(m=>m.name+' '+m.value+' '+m.unit+' (threshold '+m.limit+' '+m.unit+')').join(', ');
      emit('signal-'+band,'Mint gateway '+band+' weak signal',detail);
    }
    state.weak[band]=next;
  }
  return {state,status,alerts};
}
function historySummary(data,events){
  const percent=data?.uptime_24h?.percent;
  const samples=data?.uptime_24h?.samples;
  const uptime=finite(percent)&&Number.isInteger(samples)&&samples>0?percent.toFixed(2)+'% ('+samples+' samples)':'Not available';
  const rows=(Array.isArray(events)?events:[]).filter(e=>e&&['outage','recovered'].includes(e.kind)&&finite(e.ts)&&Math.abs(e.ts)<=8640000000000)
    .sort((a,b)=>b.ts-a.ts).slice(0,20);
  return {uptime,rows};
}
module.exports={DEFAULTS,OPTIONS,normalize,emptyState,signalReadings,summarize,evaluate,historySummary};
