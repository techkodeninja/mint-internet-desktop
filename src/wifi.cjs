'use strict';
const BANDS=['2.4ghz','5.0ghz'];
function radioState(wifi) {
  if(!wifi || typeof wifi.revision!=='string' || !/^[0-9a-f]{64}$/.test(wifi.revision) || !wifi.radios || typeof wifi.radios!=='object') throw new Error('Gateway did not return compatible Wi-Fi settings.');
  return BANDS.map(band=>({band,enabled:typeof wifi.radios[band]==='boolean'?wifi.radios[band]:null}));
}
function desiredRadios(wifi,mode) {
  const states=radioState(wifi), changes={};
  if(!['on','off','2.4ghz','5.0ghz'].includes(mode))throw new Error('Invalid Wi-Fi action.');
  const targets=mode==='on'||mode==='off'?states:states.filter(x=>x.band===mode);
  if(targets.some(x=>x.enabled===null))throw new Error('Gateway firmware does not expose all requested radio controls.');
  for(const state of targets) {
    const wanted=mode==='on'?true:mode==='off'?false:!state.enabled;
    if(wanted!==state.enabled)changes[state.band]=wanted;
  }
  return changes;
}
function updatePayload(wifi,mode) {
  return {revision:wifi.revision,confirm:true,ssids:[],radios:desiredRadios(wifi,mode),powers:{}};
}
module.exports={radioState,desiredRadios,updatePayload};
