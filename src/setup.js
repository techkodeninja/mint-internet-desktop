'use strict';
const $=id=>document.getElementById(id);
const api=window.mintDesktop;
let busy=false,checking=false;
function status(message='',error=false){
  $('status').textContent=message;
  $('status').hidden=!message;
  $('status').classList.toggle('error',error);
}
function setBusy(value){
  busy=value;
  for(const id of ['gateway','password','detect','connect','reveal','forget','reconnect'])$(id).disabled=value;
  $('connect').textContent=value?'Connecting…':'Connect gateway';
  $('connect').classList.toggle('loading',value);
  $('connect-form').setAttribute('aria-busy',String(value));
}
function apply(state){setBusy(!!state.busy);status(state.message,state.error);}
async function init(){
  try{
    const state=await api.state();
    $('gateway').value=state.gateway.replace(/^http:\/\//,'');
    $('remember').disabled=!state.rememberAvailable;
    $('remember').checked=!!state.saved&&state.rememberAvailable;
    $('forget').hidden=!state.saved;
    $('reconnect').hidden=!state.saved||!state.rememberAvailable;
    if(!state.rememberAvailable)$('remember-hint').textContent='Protected password storage is unavailable on this device. Password will not be saved.';
    apply(state);
  }catch{status('The desktop connection service is unavailable.',true);}
}
api.onState(apply);init();
$('reveal').addEventListener('click',()=>{
  const show=$('password').type==='password';
  $('password').type=show?'text':'password';
  $('reveal').textContent=show?'Hide':'Show';
  $('reveal').setAttribute('aria-label',show?'Hide password':'Show password');
});
$('detect').addEventListener('click',async()=>{
  if(busy||checking)return;
  checking=true;$('detect').disabled=true;status('Checking the gateway…');
  try{
    const result=await api.discover($('gateway').value);
    status(result.found?'Gateway signal API responded. You can sign in now.':'No signal response. Verify the address and network, or try signing in.',!result.found);
  }catch(error){status(error.message,true);}
  finally{checking=false;$('detect').disabled=busy;}
});
$('connect-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(busy)return;
  const password=$('password').value;
  $('password').value='';$('password').type='password';$('reveal').textContent='Show';$('reveal').setAttribute('aria-label','Show password');
  setBusy(true);status('Connecting…');
  try{await api.connect($('gateway').value,password,$('remember').checked);}
  catch(error){status(error.message.replace(/^Error invoking remote method .*?: (Error: )?/,''),true);$('password').focus();}
  finally{setBusy(false);}
});
$('forget').addEventListener('click',async()=>{try{await api.forget();}catch(error){status(error.message,true);}});
$('reconnect').addEventListener('click',async()=>{
  if(busy)return;
  setBusy(true);status('Reconnecting…');
  try{await api.reconnect();}
  catch{status('Could not reconnect. Enter your password and try again.',true);}
  finally{setBusy(false);}
});
