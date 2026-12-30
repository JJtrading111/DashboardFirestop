const esc=v=>String(v??'').replace(/[<>&"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const at=(list,id)=>list.find(r=>r.id===id);
const stamp=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'medium',timeStyle:'short'});
const clock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const local=ms=>clock.format(ms).replace(' ','T');
export function dutchTimestamp(input){
 const utc=Date.parse(input+':00Z');
 if(Number.isFinite(utc))for(const hours of [2,1]){
  const value=utc-hours*3600000;
  if(local(value)===input)return value;
 }
 throw Error('Dit tijdstip bestaat niet in Nederland. Kies een ander tijdstip.');
}
const deadline=r=>r.deadline?r.deadline.split('-').reverse().join('-')+(r.deadlineTime?' om '+r.deadlineTime:' · hele dag'):'';
const label=r=>[r.companyName,r.kind==='project'?'Project':r.kind].filter(Boolean).join(' · ');
const options=list=>list.map(u=>'<option value="'+esc(u.id)+'">'+esc(u.name)+'</option>').join('');
const labels={pickup:'Ik pak dit op',assign:'Toewijzen',note:'Actie vastleggen',delay:'Uitstel vastleggen',external:'Extern ingediend',receipt:'Ontvangstbewijs',decline:'Afzien van inschrijving'};
const button=(key,text,variant='secondary')=>'<button type="button" class="button '+variant+'" data-mn="'+esc(key)+'">'+esc(text)+'</button>';
const opener=r=>r.projectId?'Project openen':r.offerId?'Offerte openen':r.preparationId?'Traject openen':'';
const openButton=(r,style='primary')=>opener(r)?button('open',opener(r),style):'';
const flag=r=>r.status==='closed'?'<span class="mn-flag mn-picked">Afgehandeld</span>':r.urgent?'<span class="mn-flag">Urgent</span>':r.status==='picked'?'<span class="mn-flag mn-picked">Opgepakt</span>':'';
const close='<button type="button" data-mn="close" class="mn-close" aria-label="Sluiten">×</button>';
function popupHTML(r){
 return '<header><span>'+esc(label(r))+'</span>'+flag(r)+close+'</header><h2>'+esc(r.title)+'</h2><strong>'+esc(r.name)+'</strong><p>'+esc(r.body)+'</p>'+
  (r.deadline?'<p>Uiterste indiening · '+esc(deadline(r))+'</p>':'')+
  '<footer>'+openButton(r)+(r.actions.includes('pickup')?button('pickup',labels.pickup):button('details','Bekijken'))+'</footer><p class="mn-error" role="alert"></p>';
}
const note=(name,title)=>'<label>'+title+'<textarea name="'+name+'" required maxlength="2000" rows="3"></textarea></label>';
export function notificationForm(r,action){
 if(!r.actions.includes(action))return '';
 let fields='';
 const receipt='<label>Vindplaats of kenmerk van het ontvangstbewijs<input name="receipt" maxlength="2000" '+(action==='receipt'?'required':'')+'></label>';
 switch(action){
  case 'assign':fields='<label>Verantwoordelijke<select required name="userId"><option value="">Kies een medewerker</option>'+options(r.candidates)+'</select></label>';break;
  case 'delay':fields='<label>Nieuwe datum<input type="date" min="'+esc(r.deadline)+'" required name="deadline"></label><label>Nieuw tijdstip in Nederland (optioneel)<input type="time" name="deadlineTime" value="'+esc(r.deadlineTime)+'"></label>'+note('reason','Reden voor uitstel');break;
  case 'decline':fields=note('reason','Reden om af te zien van inschrijving')+'<label class="nr-check"><input type="checkbox" required name="confirmed"> Ik bevestig dat wij voor dit traject geen prijs meer indienen.</label>';break;
  case 'external':
  case 'receipt':{
   const people=r.recipients.filter(u=>action==='receipt'?u.submitted&&!u.receipt:!u.submitted);
   fields='<p>Registratie voor '+esc(r.version?'offerteversie '+r.version:'het huidige traject')+'.</p><label>Ontvanger<select required name="recipientId">'+options(people)+'</select></label>'+
    (action==='receipt'?receipt:'<label>Ingediend op (Nederlandse tijd)<input type="datetime-local" required name="submittedAt" max="'+local(Date.now())+'"></label>'+note('proof','Vindplaats of kenmerk van het indieningsbewijs')+(r.requireReceipt?receipt:''));
   break;
  }
  case 'note':fields=note('note','Welke actie is afgesproken?')+'<label>Volgende controle (Nederlandse tijd, optioneel)<input type="datetime-local" name="nextAt"></label>';break;
  default:return '';
 }
 return '<form data-mn-form="'+action+'" data-revision="'+esc(r.revision)+'" data-version="'+esc(r.version)+'"><h3>'+labels[action]+'</h3>'+fields+'<footer>'+button('cancel','Annuleren')+'<button type="submit" class="button primary">'+(action==='decline'?'Inschrijving beëindigen':'Opslaan')+'</button></footer></form>';
}
function detail(r,action){
 const row=(term,text)=>'<div><dt>'+term+'</dt><dd>'+esc(text||'—')+'</dd></div>';
 const recipients=r.recipients?.length?'<section class="mn-recipients"><h3>Indiening'+(r.version?' · versie '+esc(r.version):'')+'</h3>'+r.recipients.map(u=>'<div><span>'+esc(u.name)+'</span><b>'+(!u.submitted?'Nog indienen':r.requireReceipt&&!u.receipt?'Ontvangstbewijs ontbreekt':'Ingediend')+'</b></div>').join('')+'</section>':'';
 const log=r.log?.length?'<details><summary>Geschiedenis ('+r.log.length+')</summary><ol>'+r.log.map(l=>'<li><span>'+esc(l.author)+' · '+stamp.format(l.at)+'</span>'+esc(l.text)+'</li>').join('')+'</ol></details>':'';
 return '<article class="mn-detail"><span class="mn-meta">'+esc(label(r))+'</span>'+flag(r)+'<h3>'+esc(r.name)+'</h3><strong>'+esc(r.title)+'</strong><p>'+esc(r.body)+'</p>'+
  '<dl>'+row('Verantwoordelijk',r.ownerName||'Nog toe te wijzen')+(r.deadline?row('Uiterste indiening',deadline(r)):'')+(r.nextAt?row('Volgende controle',stamp.format(r.nextAt)):'')+'</dl>'+recipients+
  (action?notificationForm(r,action):'<div class="mn-actions">'+openButton(r)+r.actions.filter(k=>labels[k]).map(k=>button(k,labels[k])).join('')+'</div>')+log+'</article>';
}
export function createNotificationCenter({api,open,notify,settings}){
 const blank=()=>({count:0,rows:[],managed:[],upcoming:[],history:[]});
 let viewer='',report=blank(),slot,dialog,toast,timer,selected='',tab='rows',filter='',action='',busy=false,loading=false,generation=0,request=0,offline=false;
 const list=()=>report[tab]||[];
 const visible=()=>list().filter(r=>!filter||r.company===filter);
 const all=()=>[...report.rows,...report.managed,...report.upcoming,...(report.history||[])];
 const post=body=>api('/api/notifications',{method:'POST',body});
 const current=id=>at(all(),id);
 function status(message,error=true){
  const area=dialog?.querySelector('[data-mn-feedback]');
  if(area){area.classList.toggle('mn-error',error);area.textContent=message;}
 }
 function dismiss(){
  clearTimeout(timer);
  if(toast){toast.remove();toast=null;}
 }
 function closeList(){dialog?.remove();dialog=null;action='';selected='';}
 function reset(){
  generation++;request++;closeList();dismiss();slot=null;viewer='';report=blank();
  tab='rows';filter='';busy=loading=offline=false;
 }
 function badge(){
  if(!slot?.isConnected)return;
  const n=report.count,urgent=report.rows.some(r=>r.urgent);
  slot.setAttribute('aria-label',offline?'Meldingen niet bijgewerkt':'Meldingen, '+n+' open'+(urgent?', waaronder urgente meldingen':''));
  slot.title=offline?'Niet bijgewerkt. Open om opnieuw te proberen.':'Meldingen en indieningen';
  slot.classList.toggle('mn-urgent',urgent);
  const number=slot.querySelector('b');
  if(number){number.textContent=offline?'!':n>99?'99+':String(n);number.hidden=!n&&!offline;}
 }
 function paint(){
  if(!dialog?.isConnected)return;
  const previous=dialog.querySelector('.mn-rows')?.scrollTop||0;
  const tabs=[['rows','Voor mij'],['upcoming','Indieningen']];
  if(settings?.canManage()||report.managed.length)tabs.push(['managed','Beheer'],['history','Afgehandeld']);
  const companies=new Map(all().map(r=>[r.company,r.companyName]));
  if(!companies.has(filter))filter='';
  const rows=visible(),chosen=at(rows,selected);
  const caption=tab==='history'?'Laatste 50 afgesloten dossiers met de bijbehorende acties.':tab==='upcoming'?'Nog in te dienen, vóór de eerste herinnering.':tab==='managed'?'Andere open taken binnen jouw beheer.':'Open taken die aan jou zijn gemeld.';
  dialog.innerHTML='<header><h2 id="mn-title">Meldingen</h2>'+(settings?.canManage()?button('settings','Regels instellen'):'')+close+'</header>'+
   '<div class="mn-tabs" role="group" aria-label="Meldingen weergeven">'+tabs.map(([key,title])=>'<button type="button" data-mn-tab="'+key+'" aria-pressed="'+(key===tab)+'">'+title+' <b>'+(report[key]||[]).length+'</b></button>').join('')+
   (companies.size>1?'<select aria-label="Bedrijf filteren" data-mn-company><option value="">Alle bedrijven</option>'+[...companies].map(([id,name])=>'<option value="'+esc(id)+'"'+(filter===id?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select>':'')+
   '<button type="button" data-mn="reload">Vernieuwen</button></div><p class="mn-caption">'+caption+'</p>'+
   '<p role="status" data-mn-feedback></p><div class="mn-split'+(chosen?' mn-selected':'')+'"><div class="mn-rows">'+
   (rows.map(r=>'<button type="button" data-mn-row="'+esc(r.id)+'" aria-pressed="'+(chosen===r)+'">'+flag(r)+'<small>'+esc(label(r))+'</small><strong>'+esc(r.name)+'</strong><span>'+esc(r.title)+'</span><small>'+esc([r.ownerName,r.deadline?deadline(r):stamp.format(r.updatedAt)].filter(Boolean).join(' · '))+'</small></button>').join('')||
    '<p class="mn-blank">'+(loading?'Meldingen laden…':offline?'Ophalen mislukt. Vernieuw het overzicht.':'Geen open taken in dit overzicht.')+'</p>')+
   '</div><div class="mn-info">'+(chosen?button('back','Terug naar de lijst')+detail(chosen,action):'<p class="mn-blank">'+(rows.length?'Kies een melding om de details te bekijken.':'Nieuwe meldingen verschijnen hier automatisch.')+'</p>')+'</div></div>';
  dialog.querySelector('.mn-rows').scrollTop=previous;
  if(offline)status('Geen actuele gegevens. Vernieuw het overzicht.');
 }
 function canDiscard(){return !busy&&(!action||confirm('Wil je deze actie zonder opslaan verlaten?'));}
 function showList(id=''){
  dismiss();
  if(!dialog){
   dialog=document.createElement('dialog');dialog.className='mn-dialog';dialog.setAttribute('aria-labelledby','mn-title');
   document.body.append(dialog);
   dialog.onclick=onClick;dialog.onsubmit=onSubmit;
   dialog.onchange=e=>{if(e.target.hasAttribute('data-mn-company')){if(!canDiscard()){e.target.value=filter;return;}filter=e.target.value;selected=action='';paint();}};
   dialog.oncancel=e=>{e.preventDefault();if(canDiscard())closeList();};
   dialog.onkeydown=e=>e.stopPropagation();
  }
  tab='rows';filter='';selected=id;action='';paint();
  if(!dialog.open)dialog.showModal();
  void refresh();
 }
 async function mutate(id,body){
  if(busy)return;
  const token=generation;
  request++;loading=false;busy=true;
  const host=dialog||toast;
  if(host)host.inert=true;
  try{
   const result=await post({id,...body});
   if(generation!==token)return;
   report=result;offline=false;action='';dismiss();badge();paint();
   const message=body.action==='pickup'?'Je hebt de taak opgepakt.':'Wijziging opgeslagen.';
   if(dialog)status(message,false);else notify(message);
  }catch(error){
   if(generation!==token)return;
   if(dialog)status(error.message);else if(toast){clearTimeout(timer);toast.querySelector('[role=alert]').textContent=error.message;}else notify(error.message,'amber');
  }finally{if(generation===token){busy=false;if(host)host.inert=false;}}
 }
 function onSubmit(e){
  e.preventDefault();e.stopPropagation();
  const r=current(selected);
  if(!action||!r||busy||e.target.dataset.mnForm!==action)return;
  // Bevestig uitsluitend de versie die de medewerker bij het openen zag.
  const {revision,version}=e.target.dataset;
  if(revision!==r.revision||!r.actions.includes(action)){
   status('De melding is intussen gewijzigd. Annuleer deze actie en controleer de actuele gegevens.');return;
  }
  const values=Object.fromEntries(new FormData(e.target));
  if(action==='decline')values.confirmed=values.confirmed==='on';
  if(action==='external'||action==='receipt')values.version=Number(version);
  if(action==='note'){
   try{if(values.nextAt)values.nextAt=dutchTimestamp(values.nextAt);else delete values.nextAt;}
   catch(error){status(error.message);return;}
  }
  void mutate(r.id,{...values,action,revision});
 }
 function onClick(e){
  const b=e.target.closest('button');
  if(!b||busy)return;
  e.stopPropagation();
  if(b.type==='submit')return;
  const key=b.dataset.mn,id=dialog?selected:toast?.dataset.mnToast;
  if(key==='close'){if(dialog){if(canDiscard())closeList();}else dismiss();return;}
  if(key==='cancel'){action='';paint();return;}
  if(!canDiscard())return;
  action='';
  if(key==='reload'){void refresh();return;}
  if(key==='settings'){if(settings.open()!==false)closeList();return;}
  if(key==='back'){selected='';paint();return;}
  if(b.dataset.mnTab){tab=b.dataset.mnTab;selected='';paint();return;}
  if(b.dataset.mnRow){selected=b.dataset.mnRow;paint();markSeen(selected);return;}
  if(key==='details'){showList(id);return;}
  const row=current(id);
  if(!row)return;
  if(key==='open'){if(open(row)!==false){dismiss();closeList();}return;}
  if(key==='pickup'){void mutate(id,{action:'pickup',revision:dialog?row.revision:toast.dataset.revision});return;}
  if(row.actions.includes(key)){action=key;paint();dialog.querySelector('form :is(select,input,textarea)')?.focus();}
 }
 function markSeen(id){
  const row=current(id);
  if(!row?.popup)return;
  row.popup=false;
  void post({id,action:'claim'}).catch(()=>{row.popup=true;});
 }
 function present(row){
  const el=document.createElement('aside');
  el.className='mn-toast';el.setAttribute('role',row.urgent?'alert':'status');
  el.dataset.mnToast=row.id;el.dataset.urgent=String(row.urgent);el.dataset.revision=row.revision;
  el.innerHTML=popupHTML(row);el.onclick=onClick;
  if(typeof el.showPopover==='function')el.setAttribute('popover','manual');
  // Gebruik de bovenste laag van de browser zodat een open venster de melding niet vervaagt.
  const modals=[...document.querySelectorAll('dialog[open]')];
  const parent=modals.at(-1)||document.body;
  parent.append(el);toast=el;
  try{el.showPopover?.();}catch{el.removeAttribute('popover');}
  const schedule=()=>{clearTimeout(timer);timer=setTimeout(()=>{if(!busy){dismiss();void claimNext();}},18000);};
  el.onmouseenter=el.onfocusin=()=>clearTimeout(timer);
  el.onmouseleave=el.onfocusout=schedule;
  schedule();
 }
 async function claimNext(){
  if(!viewer||busy||dialog||toast||document.hidden||offline)return;
  const row=report.rows.find(r=>r.popup);
  if(!row)return;
  const token=generation;
  row.popup=false;
  try{
   const reply=await post({action:'claim',id:row.id});
   if(generation!==token||busy||toast||dialog)return;
   const fresh=at(reply.rows,row.id);
   if(reply.claimed&&fresh&&current(row.id))present(fresh);
  }catch{if(generation===token)row.popup=true;}
 }
 async function refresh(){
  if(!viewer||loading||busy||document.hidden)return;
  const rev=++request;
  loading=true;
  try{
   const result=await api('/api/notifications');
   if(rev!==request)return;
   report=result;offline=false;loading=false;
   if(toast&&(!toast.isConnected||at(report.rows,toast.dataset.mnToast)?.revision!==toast.dataset.revision))dismiss();
   if(action&&!at(visible(),selected)){action='';selected='';}
   if(dialog&&!action)paint();
   badge();void claimNext();
  }catch(error){if(rev===request){offline=true;badge();if(dialog)status(error.message);}}
  finally{if(rev===request)loading=false;}
 }
 let lastStamp;
 function mount(node,user,stamp){
  if(!node){reset();return;}
  if(user!==viewer){reset();viewer=user;lastStamp=null;}
  slot=node;slot.onclick=()=>showList();badge();
  if(stamp!==lastStamp){lastStamp=stamp;void refresh();}
 }
 return {mount,reset,refresh,showList};
}
