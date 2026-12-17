'use strict';
const api=window.mintSettings;
const tabs=[...document.querySelectorAll('[role=tab]')];
const controls=[...document.querySelectorAll('[data-key]')];
const status=(message,error=false)=>{
  const node=document.getElementById('status');
  node.textContent=message;node.classList.toggle('error',error);
};
function selectTab(tab,focus=false){
  for(const item of tabs){
    const active=item===tab;
    item.setAttribute('aria-selected',String(active));item.tabIndex=active?0:-1;
    document.getElementById(item.getAttribute('aria-controls')).hidden=!active;
  }
  if(focus)tab.focus();
}
tabs.forEach((tab,index)=>{
  tab.addEventListener('click',()=>selectTab(tab));
  tab.addEventListener('keydown',event=>{
    const step={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1}[event.key];
    if(!step)return;
    event.preventDefault();selectTab(tabs[(index+step+tabs.length)%tabs.length],true);
  });
});
function render(state){
  for(const control of controls){
    const {section,key,unit}=control.dataset,value=state[section][key];
    if(control.type==='checkbox')control.checked=!!value;
    else{
      if(unit!==undefined&&!control.options.length){
        for(const option of state.options[key])control.add(new Option(key==='cooldownMinutes'&&option===0?'Off':option+unit,option));
      }
      control.value=String(value);
    }
  }
  const startup=document.querySelector('[data-key=launchAtStartup]');
  startup.disabled=!state.general.startupSupported;
  document.getElementById('startup-hint').hidden=state.general.startupSupported;
  document.getElementById('tray-hint').hidden=state.general.trayAvailable;
  document.getElementById('menu-entry').hidden=!state.general.menuEntrySupported;
  document.getElementById('version').textContent=state.version;
}
for(const control of controls)control.addEventListener('change',async()=>{
  const {section,key,unit}=control.dataset;
  const value=control.type==='checkbox'?control.checked:unit!==undefined?Number(control.value):control.value;
  status('Saving…');
  try{render(await api.set(section,key,value));status('Saved.');}
  catch{
    status('Could not save that setting.',true);
    api.get().then(render).catch(()=>{});
  }
});
for(const button of document.querySelectorAll('[data-action]'))button.addEventListener('click',async()=>{
  button.disabled=true;button.setAttribute('aria-busy','true');status('Working…');
  try{await api.action(button.dataset.action);status('');}
  catch{status('That action could not be completed.',true);}
  finally{button.disabled=false;button.removeAttribute('aria-busy');}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape')window.close();});
api.onChange(render);
api.get().then(state=>{render(state);status('');}).catch(()=>status('Settings are unavailable.',true));
