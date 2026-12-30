const esc=v=>String(v??'').replace(/[<>&"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const option=(value,label,current)=>'<option value="'+esc(value)+'"'+(value===current?' selected':'')+'>'+esc(label)+'</option>';
const kinds=[['ST','Staalbekleding'],['DV','Doorvoeringen'],['project','Projectbewaking']];
const at=(list,id)=>list.find(r=>r.id===id);
const people=(list,value,empty)=>option('',empty,value)+list.map(item=>option(item.id,item.name,value)).join('')+
 (value&&!at(list,value)?option(value,'Niet meer beschikbaar',value):'');
const check=value=>value?' checked':'';
function audience(rule,company,roles){
 if(rule.recipient==='owner')return rule.kind==='project'?'Projectleider':'Verantwoordelijke';
 if(rule.recipient==='management')return 'Bedrijfsbeheer';
 return at(rule.recipient==='role'?roles:company.users,rule.targetId)?.name||'Kies een ontvanger';
}
function editor(rule,company,roles,event){
 const target=rule.recipient==='role'||rule.recipient==='user';
 const due=rule.event==='due',escalation=['ready','overdue'].includes(rule.event);
 return '<form class="nr-form"><header><h2>'+esc(event.name)+'</h2><label class="nr-check"><input name="enabled" type="checkbox"'+check(rule.enabled)+'> Actief</label></header>'+
  '<p>'+esc(event.description)+'</p><div class="nr-fields">'+
  '<label>Ontvanger<select name="recipient">'+[['owner',rule.kind==='project'?'Projectleider':'Verantwoordelijke op het traject'],['management','Bedrijfsbeheer'],['user','Specifieke gebruiker'],['role','Gebruikersrol']].map(([value,label])=>option(value,label,rule.recipient)).join('')+'</select></label>'+
  (target?'<label>'+(rule.recipient==='role'?'Rol':'Gebruiker')+'<select name="targetId" required>'+people(rule.recipient==='role'?roles:company.users,rule.targetId,'Kies een ontvanger')+'</select></label>':'')+
  '<label>Vervanger<select name="substituteId">'+people(company.users.filter(u=>rule.recipient!=='user'||u.id!==rule.targetId),rule.substituteId,'Geen vaste vervanger')+'</select></label>'+
  (due?'<label>Werkdag vooraf om<input type="time" required name="time" value="'+esc(rule.time)+'"></label>':'')+
  '<label>Herhalen na (uren)<input name="repeatHours" type="number" step="1" min="0" max="168" required value="'+esc(rule.repeatHours)+'"><small>0 voor geen herhaling</small></label>'+
  (escalation?'<label>Escaleren na (werkuren)<input name="escalateHours" type="number" step="1" min="0" max="40" required value="'+esc(rule.escalateHours)+'"><small>0 voor geen escalatie</small></label>':'')+'</div>'+
  (due?'<label class="nr-check"><input name="requireReceipt" type="checkbox"'+check(rule.requireReceipt)+'> Ontvangstbewijs verplicht bij alle indieningen voor '+esc(rule.kind)+' van '+esc(company.name)+'</label>':'')+
  (due||escalation?'<p class="nr-help">Werkuren zijn maandag t/m vrijdag van 09.00 tot 17.00 uur in Nederland.</p>':'')+
  '<section class="nr-preview" aria-live="polite"><h3>Wie krijgt deze melding?</h3><div data-nr-preview></div></section>'+
  '<p role="status" data-nr-feedback></p><footer><button type="button" class="button secondary" data-nr-revert>Herstellen</button><button type="submit" class="button primary">Regel opslaan</button></footer></form>';
}
export function createNotificationRules({api,onSave,discard=()=>confirm('Wil je de wijzigingen aan deze meldingsregel weggooien?')}){
 let root,data,companyId,kind='ST',eventId='ready',current,dirty=false,busy=false,rev=0,previewId=0,timer;
 const company=()=>at(data.companies,companyId);
 const events=()=>data.events.filter(e=>e.kinds.includes(kind));
 const original=()=>company().rules.find(r=>r.kind===kind&&r.event===eventId);
 const active=()=>root?.isConnected;
 function reset(){clearTimeout(timer);rev++;previewId++;root=data=current=null;busy=dirty=false;kind='ST';eventId='ready';}
 function feedback(message,error=false){
  const area=root?.querySelector('[data-nr-feedback]');
  if(area){area.classList.toggle('mn-error',error);area.textContent=message;}
 }
 function render(){
  if(!active()||!data)return;
  if(!data.companies.length){root.innerHTML='<p>Er zijn geen bedrijven beschikbaar.</p>';return;}
  if(!company())companyId=data.companies[0].id;
  if(!at(events(),eventId))eventId=events()[0].id;
  current??={...original()};
  const co=company(),event=at(events(),eventId);
  root.innerHTML='<div class="nr"><header class="nr-head"><div><h1>Meldingen</h1><p>Kies per bedrijf wanneer iemand een melding krijgt en wie de opvolging bewaakt.</p></div><label>Bedrijf<select data-nr-company>'+data.companies.map(c=>option(c.id,c.name,companyId)).join('')+'</select></label></header>'+
   '<div class="nr-tabs" role="group" aria-label="Trajectsoort">'+kinds.map(([id,label])=>'<button type="button" data-nr-kind="'+id+'" aria-pressed="'+(kind===id)+'">'+(id==='project'?'':id+' · ')+label+'</button>').join('')+'</div>'+
   '<div class="nr-body"><nav aria-label="Meldingsregels">'+events().map(e=>{
    const rule=co.rules.find(r=>r.kind===kind&&r.event===e.id);
    return '<button type="button" data-nr-event="'+esc(e.id)+'" aria-pressed="'+(e.id===eventId)+'"><strong>'+esc(e.name)+'</strong><span><i class="nr-state" data-on="'+rule.enabled+'"></i>'+esc(rule.enabled?audience(rule,co,data.roles):'Uitgeschakeld')+'</span></button>';
   }).join('')+'</nav><div data-nr-editor>'+editor(current,co,data.roles,event)+'</div></div></div>';
  if(busy)root.inert=true;
  queuePreview(0);
 }
 function queuePreview(ms=180){
  clearTimeout(timer);
  const stamp=++previewId;
  const area=root.querySelector('[data-nr-preview]'),save=root.querySelector('button[type=submit]');
  save.disabled=true;
  if(['role','user'].includes(current.recipient)&&!current.targetId){area.textContent='Selecteer eerst een ontvanger.';return;}
  area.textContent='Ontvangers controleren…';
  timer=setTimeout(async()=>{
   try{
    const reply=await api('/api/notifications/preview',{method:'POST',body:{...current}});
    if(stamp!==previewId||!active())return;
    area.innerHTML=(current.enabled?'<strong>'+esc((reply.users||[]).map(u=>u.name).join(', ')||'Geen vaste ontvanger')+'</strong><p>'+esc(reply.note)+'</p>':'<p>Deze regel is uitgeschakeld.</p>')+
     '<small>Bij elke melding controleert het systeem ook de actuele toegang tot het dossier.</small>';
    save.disabled=!dirty||busy;
   }catch(error){if(stamp===previewId){area.textContent=error.message;}}
  },ms);
 }
 function edit(e){
  const input=e.target,key=input.name;
  if(!key||!current||busy||!Object.hasOwn(current,key))return;
  current[key]=input.type==='checkbox'?input.checked:input.type==='number'?input.valueAsNumber:input.value;
  if(key==='recipient')current.targetId='';
  if(current.recipient==='user'&&current.substituteId===current.targetId)current.substituteId='';
  dirty=JSON.stringify(original())!==JSON.stringify(current);
  feedback('');
  if(key==='recipient'||key==='targetId'){
   const slot=root.querySelector('[data-nr-editor]');
   slot.innerHTML=editor(current,company(),data.roles,at(events(),eventId));
   slot.querySelector('[name="'+key+'"]')?.focus({preventScroll:true});
  }
  queuePreview();
 }
 function navigate(next){
  if(busy||dirty&&!discard())return false;
  next();current=null;dirty=false;render();return true;
 }
 async function save(e){
  e.preventDefault();
  if(!dirty||busy||root.querySelector('button[type=submit]').disabled)return;
  const stamp=rev;
  busy=true;root.inert=true;feedback('Regel opslaan…');
  try{
   const next=await api('/api/notifications/settings',{method:'POST',body:current});
   if(stamp!==rev||!active())return;
   data=next;current=null;dirty=false;render();feedback('Meldingsregel opgeslagen voor '+company().name+'.');onSave?.();
  }catch(error){if(stamp===rev)feedback(error.message,true);}
  finally{if(stamp===rev){busy=false;if(root)root.inert=false;}}
 }
 async function mount(slot,companyHint){
  if(slot===root)return;
  const stamp=++rev;root=slot;
  root.onclick=e=>{
   const b=e.target.closest('button');
   if(!b||busy)return;
   if(b.hasAttribute('data-nr-retry')){root=null;void mount(slot,companyHint);}
   if(b.hasAttribute('data-nr-revert')){current=null;dirty=false;render();}
   if(b.dataset.nrKind&&kind!==b.dataset.nrKind)navigate(()=>{kind=b.dataset.nrKind;eventId='';});
   if(b.dataset.nrEvent&&eventId!==b.dataset.nrEvent)navigate(()=>{eventId=b.dataset.nrEvent;});
  };
  root.onchange=e=>{
   if(e.target.hasAttribute('data-nr-company')){
    if(!navigate(()=>{companyId=e.target.value;}))e.target.value=companyId;
   }else if(e.target.matches('select,input[type=checkbox]'))edit(e);
  };
  root.oninput=e=>{if(e.target.matches('input:not([type=checkbox])'))edit(e);};
  root.onsubmit=save;
  slot.innerHTML='<p role="status">Meldingsregels laden…</p>';
  try{
   const reply=await api('/api/notifications/settings');
   if(stamp!==rev||!active())return;
   data=reply;companyId=companyHint;render();
  }catch(error){if(stamp===rev&&active())slot.innerHTML='<p role="alert">'+esc(error.message)+'</p><button type="button" class="button secondary" data-nr-retry>Opnieuw proberen</button>';}
 }
 return {mount,reset,isEditing:()=>dirty||busy,mayLeave:()=>!busy&&(!dirty||discard())};
}
