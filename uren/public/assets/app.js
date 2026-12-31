import {readInvoiceFile} from './invoice-file.js';
import {paintSignature,signaturePad} from './signature.js';
import {offlineHint,unlockOffline,saveOffline,clearOffline,gps,radiusDistance,withPending} from './clock.js';

const root=document.querySelector('#app');
const overlay=document.querySelector('#overlay');
const toastNode=document.querySelector('#toast');
const paths={
  dashboard:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  bell:'<path d="M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
  users:'<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4"/><circle cx="9" cy="7" r="4"/><path d="M17 3a4 4 0 0 1 0 8"/>',
  pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="m20 12 2-2-2-3-3 1-2-2V3h-6v3L7 8 4 7l-2 3 2 2-2 2 2 3 3-1 2 2v3h6v-3l2-2 3 1 2-3-2-2Z"/>',
  building:'<path d="M4 21V7h6V3h10v18M2 21h20M8 11h1m-1 4h1m5-8h2m-2 4h2m-2 4h2"/>',
  file:'<path d="M5 3h9l5 5v13H5Zm9 0v6h5M8 13h8m-8 4h8"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 3"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-12 5h6"/>',
  alert:'<path d="M10 4a2 2 0 0 1 4 0l8 14a2 2 0 0 1-2 3H4a2 2 0 0 1-2-3l8-14Zm2 5v4m0 4h.01"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',right:'<path d="m9 18 6-6-6-6"/>',left:'<path d="m15 18-6-6 6-6"/>',down:'<path d="m6 9 6 6 6-6"/>',x:'<path d="m6 6 12 12M18 6 6 18"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3"/>',
  logout:'<path d="M10 17l5-5-5-5m5 5H3m17 8h-5m5-16h-5m5 0v16"/>',
  shield:'<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
  play:'<path d="m8 5 12 7-12 7V5Z"/>',stop:'<rect x="6" y="6" width="12" height="12" rx="1"/>',
  phone:'<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
  check:'<path d="m4 12 5 5L20 6"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'
};
const icon=name=>'<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+(paths[name]||paths.dashboard)+'</svg>';
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const use=(action,id)=>'data-action="'+h(action)+'"'+(id==null?'':' data-id="'+h(id)+'"');
const btn=(label,action,cls='',symbol,id)=>'<button type="button" class="btn '+cls+'" '+use(action,id)+'>'+(symbol?icon(symbol):'')+h(label)+'</button>';
const ibtn=(label,action,symbol,id,cls='')=>'<button type="button" class="icon-btn '+cls+'" aria-label="'+h(label)+'" '+use(action,id)+'>'+icon(symbol)+'</button>';
const badge=(label,kind='')=>'<span class="badge '+kind+'">'+h(label)+'</span>';
const brand=()=>'<div class="brand"><span class="brand-icon">'+icon('building')+'</span><div><div class="brand-name">MSGroup System</div><small>Urenregistratie</small></div></div>';
const avatar=(name,n=0)=>'<span class="avatar" aria-hidden="true" data-color="'+(n%4)+'">'+h(name.trim().split(/\s+/).filter((_,i,all)=>i===0||i===all.length-1).map(part=>part[0]).join('').toUpperCase())+'</span>';
const roles={admin:'Beheerder',agency:'Bemiddelaar',worker:'Zzp’er'};
const opts={timeZone:'Europe/Amsterdam'};
const shortDate=new Intl.DateTimeFormat('nl-NL',{...opts,day:'numeric',month:'short'});
const longDate=new Intl.DateTimeFormat('nl-NL',{...opts,weekday:'long',day:'numeric',month:'long',year:'numeric'});
const hhmm=new Intl.DateTimeFormat('nl-NL',{...opts,hour:'2-digit',minute:'2-digit'});
const nlDay=new Intl.DateTimeFormat('sv-SE',{...opts,year:'numeric',month:'2-digit',day:'2-digit'});
const today=()=>nlDay.format();
const addDay=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
const msPerWeek=604800000;
function firstWeekMonday(year){
  const jan4=String(year).padStart(4,'0')+'-01-04';
  return addDay(jan4,-((new Date(jan4).getUTCDay()+6)%7));
}
function weekNumber(monday){
  const year=new Date(addDay(monday,3)).getUTCFullYear();
  const number=1+(Date.parse(monday)-Date.parse(firstWeekMonday(year)))/msPerWeek;
  return {year,number};
}
const date=v=>v?shortDate.format(new Date(v)):'—';
const time=v=>v?hhmm.format(new Date(v)):'—';
const mins=v=>v==null?'—':Math.floor(Math.round(v)/60)+' u '+String(Math.round(v)%60).padStart(2,'0')+' m';
const distance=v=>v==null?'—':v<1000?v+' m':new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format(v/1000)+' km';
const address=p=>[p.street+' '+p.number,[p.zip,p.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const active=p=>!!p.active&&(!p.from_day||p.from_day<=today())&&(!p.to_day||p.to_day>=today());
const total=(records,key)=>records.reduce((sum,r)=>sum+(r[key]||0),0);
const invoiceDelta=value=>value==null?'—':(value<0?'−':value>0?'+':'')+mins(Math.abs(value));
const euroFormat=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
const hourlyRate=cents=>cents==null?'—':euroFormat.format(cents/100)+' / uur';
const permitted=right=>!state.user?.rights||state.user.rights[right]===true;
const tabRight={week:'viewOthers',notices:'viewOthers',directory:'viewOthers',workers:'viewOthers',
  planning:'plan',projects:'plan',documents:'manage',agencies:'manage',corrections:'viewOthers',settings:'manage'};
const canTab=key=>permitted(tabRight[key]);
const ownView=new URLSearchParams(location.search).get('myHours')==='1';
const ownSuffix=ownView?'&myHours=1':'';
const switchView=()=>state.user?.rights?.worker&&state.user?.rights?.admin?
  (state.user.role==='worker'?'<a class="btn small" href="?myHours=0">Team</a>':'<a class="btn" href="?myHours=1">Mijn uren</a>'):'';
const reportLink=(label,type)=>!permitted('export')?'':'<a class="btn small" href="./api/export?format='+type+'&amp;week='+h(state.dash.week)+'">'+h(label)+'</a>';
const alerts=r=>[r.start_outside||r.stop_outside?'Buiten straal':null,r.start_drift||r.stop_drift?'Tijdsafwijking':null,r.auto_closed?'Niet afgemeld':null,r.pending_correction?'Open correctie':null,r.planning_projects?'Afwijking van planning':null].filter(Boolean);
const state={session:null,user:null,dash:null,documents:null,documentProject:null,documentPage:0,worker:null,tab:'week',workerTab:'clock',week:null,plan:null,planWeek:null,planDay:null,planMode:'worker',expanded:new Set(),sidebar:false,selected:null,unlock:null,queue:[],online:navigator.onLine,loginMode:'link',busy:false};
let dismiss,toastTimer,mapCounter=0;
let pendingEvent,installPrompt,syncing=false,syncError='';
let documentRequest=0;
let agreementPreview='';
const maps=new Map();

async function api(path,body){
  const pdf=body instanceof File;
  if(ownView)path+=(path.includes('?')?'&':'?')+'myHours=1';
  let response;
  try{
    response=await fetch('./api/'+path,{method:body==null?'GET':'POST',cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(pdf?40000:11000),
      ...(body==null?{}:{headers:{'content-type':pdf?'application/pdf':'application/json'},body:pdf?body:JSON.stringify(body)})});
  }catch(error){throw Object.assign(new Error('Geen verbinding met de server.'),{network:true,cause:error});}
  const result=await response.json().catch(()=>null);
  if(!result)throw Object.assign(new Error('De server gaf een onverwacht antwoord. Open de app opnieuw.'),{status:response.status});
  if(!response.ok)throw Object.assign(new Error(result.message||'De aanvraag is mislukt.'),{...result,status:response.status});
  return result;
}
function toast(message,error=false){
  clearTimeout(toastTimer);
  toastNode.className='toast'+(error?' error':'');
  toastNode.textContent=message;
  toastTimer=setTimeout(()=>{toastNode.textContent='';toastNode.className='';},5500);
}
function handleError(error){
  if(error.status===423&&state.user?.role==='worker'){
    state.user.locked=true;
    state.unlock=null;
    pendingEvent=null;closeModal();
    state.plan=null;state.planWeek=null;
    render();
  }
  toast(error.message,true);
}
function releaseAgreementPreview(){
  if(agreementPreview)URL.revokeObjectURL(agreementPreview);
  agreementPreview='';
}
function closeModal(){
  if(!overlay.innerHTML)return;
  releaseAgreementPreview();
  overlay.innerHTML='';
  const previous=dismiss;dismiss=null;previous?.focus();
  clearMaps();
}
function modal(title,html){
  if(!overlay.innerHTML)dismiss=document.activeElement;
  releaseAgreementPreview();
  overlay.innerHTML='<div class="backdrop"><section class="modal" role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabindex="-1"><div class="card-title"><h2 id="dialog-title">'+h(title)+'</h2>'+ibtn('Sluiten','close','x')+'</div>'+html+'</section></div>';
  overlay.querySelector('input:not([type="hidden"]), .modal').focus();
  hydrateMaps(overlay);
}
const pad=html=>'<div class="card-pad stack">'+html+'</div>';
const card=(title,html,action='',description='')=>'<section class="card"><div class="card-title"><div><h2>'+h(title)+'</h2>'+(description?'<p>'+h(description)+'</p>':'')+'</div>'+action+'</div>'+html+'</section>';
const form=(name,html)=>'<form data-form="'+name+'" class="form">'+html+'<p class="form-error" role="alert"></p></form>';
const fld=(label,key,value='',attrs='')=>'<label>'+h(label)+'<input name="'+key+'" value="'+h(value)+'" '+attrs+'></label>';
const pair=(a,b)=>'<div class="two">'+a+b+'</div>';
const check=(label,key,value)=>'<label class="check"><input type="checkbox" name="'+key+'" '+(value?'checked':'')+'> '+h(label)+'</label>';
const submit=label=>'<button type="submit" class="btn primary">'+h(label)+'</button>';
const heading=(title,sub,action='')=>'<div class="heading"><div><h1>'+h(title)+'</h1>'+(sub?'<p>'+h(sub)+'</p>':'')+'</div>'+action+'</div>';
const empty=text=>'<p class="empty">'+h(text)+'</p>';

function loginView(){
  const demo=state.session?.demo;
  const action=demo?'<p class="muted">Kies een rol om met voorbeeldgegevens te testen.</p><div class="demo-grid">'+state.session.accounts.map((u,i)=>'<button type="button" class="btn" '+use('demo',u.id)+'>'+avatar(u.name,i)+'<span>'+h(u.name)+'<small>'+roles[u.role]+'</small></span></button>').join('')+'</div>'
    :'<p class="muted">Gebruik het e-mailadres dat bij MSGroup bekend is.</p>'+form('login',fld('E-mailadres','email','','type="email" required autocomplete="username"')+
    (state.loginMode==='password'?fld('Wachtwoord','password','','type="password" required autocomplete="current-password"'):'')+
    submit(state.loginMode==='password'?'Inloggen':'Stuur inloglink'))+btn(state.loginMode==='password'?'Inloggen met e-maillink':'Inloggen met wachtwoord','login-mode','subtle');
  return loginFrame(demo?'Testomgeving':'Inloggen',action);
}
function loginFrame(title,body){
  return '<main class="login">'+brand()+'<section class="login-inner" aria-labelledby="login-title"><h1 id="login-title">'+h(title)+'</h1>'+body+
    '<div class="actions login-links">'+btn('Privacyverklaring','privacy','subtle','shield')+btn('App installeren','install','subtle','phone')+'</div></section></main>';
}
function pinView(){
  const first=state.user?.needsPin;
  return loginFrame(first?'Kies je pincode':'App ontgrendelen','<p class="muted">'+(first?'Kies zes cijfers om je sessie op dit toestel te beschermen.':'Voer je pincode van zes cijfers in.')+'</p>'+
    form('pin',fld('Pincode','pin','','type="password" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]{6}" required')+submit(first?'Pincode opslaan':'Ontgrendelen'))+(state.session?.integrated?switchView():btn('Uitloggen','logout','subtle','logout')));
}
function render(){
  if(!state.user)root.innerHTML=loginView();
  else if(state.user.role==='worker')root.innerHTML=!state.unlock||state.user.locked||state.user.needsPin?pinView():workerView();
  else if(state.dash)root.innerHTML=dashboardView();
  else root.innerHTML='<div class="boot" role="status">Overzicht laden…</div>';
  clearMaps();
  hydrateMaps(root);
  tick();
}

const tabs={directory:['Gebruikers','users'],week:['Weekoverzicht','dashboard'],notices:['Meldingen','bell'],workers:['Zzp’ers','users'],projects:['Projecten','pin'],documents:['Documenten','file'],planning:['Planning','calendar'],agencies:['Bemiddelaars','building'],corrections:['Correcties','check'],settings:['Instellingen','settings']};
function dashboardView(){
  const admin=state.user.role==='admin';
  const navKeys=admin?['week','planning','notices',...(state.session?.integrated?['directory']:[]),'workers','projects','documents','agencies','corrections','settings']:['week','planning','workers','projects'];
  const passwordLink=!state.user.demo&&!admin?'<button class="nav-button" '+use('account-password')+'>'+icon('lock')+'Wachtwoord instellen</button>':'';
  const sidebar='<aside class="sidebar '+(state.sidebar?'open':'')+'" aria-label="Hoofdnavigatie">'+brand()+'<div class="side-label">'+(admin?'MSGroup Beheer':h(state.dash.agencies[0]?.name||'Bemiddelaar'))+'</div><nav class="nav">'+navKeys.map(key=>
    '<button class="nav-button '+(key===state.tab?'current':'')+'" '+use('tab',key)+(key===state.tab?' aria-current="page"':'')+'>'+icon(tabs[key][1])+h(tabs[key][0])+(key==='notices'&&state.dash.unread?'<small>'+state.dash.unread+'</small>':'')+'</button>').join('')+'</nav><div class="side-bottom">'+
    passwordLink+'<button class="nav-button" '+use('privacy')+'>'+icon('shield')+'Privacyverklaring</button><button class="nav-button" '+use('logout')+'>'+icon('logout')+'Uitloggen</button></div></aside>';
  const banner=admin&&state.dash.unread&&state.tab!=='notices'?'<div class="alert-strip">'+icon('bell')+h(state.dash.unread===1?'1 ongelezen locatiemelding':state.dash.unread+' ongelezen locatiemeldingen')+btn('Bekijk meldingen','tab','small','right','notices')+'</div>':'';
  const views={directory:directoryView,week:weekView,planning:planningView,notices:noticesView,workers:workersView,projects:projectsView,documents:documentsView,agencies:agenciesView,corrections:correctionAdminView,settings:settingsView};
  if(state.session.integrated){
    const navigation=switchView()+hoursTabs(navKeys.filter(canTab));
    return '<main class="content hours-content"><nav class="hours-tabs" aria-label="Onderdelen urenregistratie">'+navigation+'</nav>'+banner+views[state.tab]()+'</main>';
  }
  return '<div class="shell">'+sidebar+'<div class="main"><header class="topbar"><div class="crumb">'+ibtn(state.sidebar?'Menu sluiten':'Menu openen','menu',state.sidebar?'x':'menu',null,'mobile-nav')+'<span>Urenregistratie</span>'+icon('right')+'<strong>'+h(tabs[state.tab][0])+'</strong></div><div class="profile">'+avatar(state.user.name)+'<div><strong>'+h(state.user.name)+'</strong><small>'+roles[state.user.role]+(state.user.demo?' · Demo':'')+'</small></div></div></header><main class="content">'+banner+views[state.tab]()+'</main></div></div>';
}
function stat(label,value,note,symbol,warm=false){
  return '<div class="stat"><div class="stat-top">'+h(label)+'<span class="stat-icon'+(warm?' warm':'')+'">'+icon(symbol)+'</span></div><div class="number">'+h(value)+'</div><small>'+h(note)+'</small></div>';
}
function weekView(){
  const {week,workers,records,agencies,projectHours,invoices}=state.dash;
  const end=addDay(week,6);
  const {year,number}=weekNumber(week);
  const startYear=week.slice(0,4);
  const endYear=end.slice(0,4);
  const range=date(week)+(startYear!==endYear?' '+startYear:'')+' t/m '+date(end)+' '+endYear;
  const picker='<div class="week" role="group" aria-label="Weekkiezer">'+ibtn('Vorige week','week-shift','left','-7')+
    '<button type="button" class="btn week-select" aria-haspopup="dialog" '+use('week-pick')+'>Week '+number+' · '+year+icon('calendar')+'</button>'+
    ibtn('Volgende week','week-shift','right','7')+'</div>';
  const done=records.filter(r=>r.stop_server&&r.work_minutes!=null);
  const work=total(done,'work_minutes'),travel=total(done,'travel_minutes');
  const billed=invoices.length?total(invoices,'minutes'):null;
  const compare=done.filter(r=>invoices.some(b=>b.user_id===r.user_id&&b.agency_id===r.agency_id));
  const metrics='<div class="stats">'+stat('Werkuren',mins(work),'Afgeronde registraties','clock')+
    stat('Reisuren',mins(travel),done.some(r=>r.travel_demo)?'Inclusief voorbeeldreisuren':'Vergoede reistijd','pin')+
    stat('Gefactureerd',mins(billed),'Ingevoerd door bemiddelaars','calendar')+
    stat('Verschil',invoiceDelta(billed==null?null:billed-total(compare,'work_minutes')-total(compare,'travel_minutes')),'Voor ingevoerde factuurregels','alert',true)+'</div>';
  const rows=workers.map((u,i)=>{
    const list=records.filter(r=>r.user_id===u.id);
    const group=[...new Set(list.map(r=>r.agency_name).filter(Boolean))].join(', ')||agencies.find(a=>a.id===currentAgency(u.id))?.name||(agencies.length===1?agencies[0].name:'—');
    const rowSignals=list.flatMap(alerts);
    const detail=state.expanded.has(u.id);
    const worked=total(list,'work_minutes'),trip=total(list,'travel_minutes');
    const bills=invoices.filter(b=>b.user_id===u.id);
    const invoice=bills.length?total(bills,'minutes'):null;
    const comparable=list.filter(r=>bills.some(b=>b.agency_id===r.agency_id));
    const delta=invoice==null?null:invoice-total(comparable,'work_minutes')-total(comparable,'travel_minutes');
    const edit=state.user.role==='agency'&&!state.dash.weeks.length?btn('Factuururen','invoice','small',null,u.id):'';
    const workedProjects=new Map();
    for(const item of projectHours.filter(p=>p.user_id===u.id)){
      const project=workedProjects.get(item.project_id)??{name:item.project_name,minutes:0};
      project.minutes+=item.work_minutes;
      workedProjects.set(item.project_id,project);
    }
    const projects=workedProjects.size?'<ul class="worked-projects">'+[...workedProjects.values()].map(p=>'<li>'+h(p.name)+' <small>'+mins(p.minutes)+'</small></li>').join('')+'</ul>':'—';
    return '<tr><td><div class="row">'+avatar(u.name,i)+'<strong>'+h(u.name)+'</strong></div></td><td>'+h(group)+'</td><td>'+projects+'</td><td>'+mins(worked)+'</td><td>'+mins(trip)+'</td><td><strong>'+mins(worked+trip)+'</strong></td><td>'+mins(invoice)+'</td><td>'+invoiceDelta(delta)+'</td><td>'+
      (rowSignals.length?badge(rowSignals.length+' '+(rowSignals.length===1?'signaal':'signalen'),'orange'):badge('Geen','green'))+'</td><td><div class="actions">'+edit+btn(detail?'Sluiten':'Dagen','days','small',detail?'down':'right',u.id)+'</div></td></tr>'+
      (detail?'<tr><td colspan="10" class="details">'+dayTable(list)+'</td></tr>':'');
  }).join('');
  const fields=['Zzp’er','Bemiddelaar','Gewerkte projecten','Werkuren','Reisuren','Totaal','Gefactureerd','Verschil','Signalen',''];
  const overview=card('Uren per zzp’er',rows?'<div class="scroll"><table class="table"><thead><tr>'+fields.map(v=>'<th scope="col">'+h(v)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table></div>':empty('Er zijn geen zzp’ers in dit overzicht.'),'<div class="actions">'+reportLink('Excel','xlsx')+reportLink('PDF','pdf')+'</div>');
  const projectPanel=projectHoursView(projectHours);
  return heading('Weekoverzicht',range,picker)+metrics+'<div class="stack">'+overview+'<div class="columns">'+weekApproval()+projectPanel+'</div></div>';
}
function projectHoursView(hours){
  const projects=new Map();
  for(const item of hours){
    const items=projects.get(item.project_id)??[];
    items.push(item);
    projects.set(item.project_id,items);
  }
  const rows=[...projects.values()].map(list=>{
    const work=total(list,'work_minutes'),travel=total(list,'travel_minutes');
    const count=new Set(list.map(r=>r.user_id)).size;
    return '<div class="row-item row"><span class="soft-icon">'+icon('building')+'</span><div class="grow"><h3>'+h(list[0].project_name)+'</h3>'+
      '<small>'+count+' zzp’er'+(count===1?'':'s')+' · '+mins(work)+' werk · '+mins(travel)+' reis</small></div><strong>'+mins(work+travel)+'</strong></div>';
  }).join('');
  return card('Uren per project',rows||empty('Geen afgeronde uren in deze week.'));
}
function weekModal(){
  const {year,number}=weekNumber(planningActive()?planningMonday():state.dash.week);
  modal('Kies een week',form('week',
    pair(fld('Weeknummer','number',number,'type="number" inputmode="numeric" min="1" max="53" required'),
      fld('Jaar','year',year,'type="number" inputmode="numeric" min="1" max="9998" required'))+
    submit('Toon week')));
}
function dayTable(records){
  if(!records.length)return empty('Geen registraties in deze week.');
  return '<div class="scroll"><table class="table detail-table"><thead><tr><th>Dag</th><th>Project</th><th>Start en adres</th><th>Stop en adres</th><th>Werk</th><th>Reis</th>'+(permitted('rates')?'<th>Uurtarief</th>':'')+'<th>Signalen</th></tr></thead><tbody>'+records.map(r=>'<tr><td>'+date(r.work_day)+'</td><td>'+h(r.project_name)+'</td><td>'+time(r.corrected_start||r.start_device)+'<br><small>'+h(r.start_address||'Adres onbekend')+'</small></td><td>'+time(r.corrected_stop||r.stop_device)+'<br><small>'+h(r.stop_device?(r.stop_address||'Adres onbekend'):'Lopend')+'</small></td><td>'+mins(r.work_minutes)+'</td><td>'+mins(r.travel_minutes)+'</td>'+(permitted('rates')?'<td class="rate-value">'+h(hourlyRate(r.rate_cents))+'</td>':'')+'<td>'+alerts(r).map(label=>badge(label,'orange')).join(' ')+
    (r.planning_reason?'<div class="plan-reason"><small><strong>Gepland</strong> '+h(JSON.parse(r.planning_projects).join(', '))+'<br><strong>Reden</strong> '+h(r.planning_reason)+'</small></div>':'')+
    (r.corrected_start?' '+badge('Gecorrigeerd','green'):'')+(state.user.role==='admin'&&permitted('approve')&&r.auto_closed&&!r.auto_confirmed?btn('Uren bevestigen','confirm-auto','small','check',r.id):'')+'</td></tr>').join('')+'</tbody></table></div>';
}
function noticesView(){
  const {notices,unread}=state.dash;
  return heading('Meldingen',unread+' ongelezen · Locatie buiten de projectstraal',unread?btn('Alles markeren als gelezen','read-all','','check'):'')+
    card('Locatiemeldingen',notices.length?notices.map(n=>'<article class="row-item stack '+(n.seen?'':'unread')+'"><div class="row spaced"><h3>'+h(n.worker_name)+' · '+(n.type==='start'?'Ingeklokt':'Uitgeklokt')+'</h3>'+badge(n.seen?'Gelezen':'Ongelezen',n.seen?'':'red')+'</div>'+
      '<p><strong>'+h(n.project_name)+'</strong> · '+h(n.project_address)+'</p><p>'+h(n.event_address||'Locatieadres onbekend')+' · '+distance(n.distance)+' van het project</p>'+
      '<p class="muted">'+date(n.event_time)+' om '+time(n.event_time)+' · '+h(n.agency_name||'Geen bemiddelaar')+(n.demo?' · Voorbeeldregistratie':'')+'</p><div class="actions">'+
      btn('Bekijk op kaart','notice-map','small','pin',n.id)+(n.seen?'':btn('Markeer als gelezen','mark','small','check',n.id))+'</div></article>').join(''):empty('Er zijn nog geen locatiemeldingen.'));
}
function assignmentHistory(id){return state.dash.assignments.filter(item=>item.user_id===id);}
function currentAgency(id){return assignmentHistory(id).find(item=>item.from_day<=today())?.agency_id;}
function directoryView(){
  const directory=state.directory;
  const rows=directory.users.map(user=>{
    const role=user.managed?'Via gebruikersrollen':user.role?roles[user.role]:'Geen rol';
    const agency=state.dash.agencies.find(a=>a.id===user.agency)?.name||'—';
    const edit=directory.canEdit&&!user.owner?(user.managed?'<a class="btn small" href="/#roles" target="_top">Gebruikersrollen</a>':btn('Koppeling wijzigen','directory-edit','small',null,user.id)):'';
    return '<tr><td><strong>'+h(user.name)+'</strong><br><small>'+h(user.email||'')+'</small></td><td>'+h(user.company||'—')+'</td><td>'+h(user.status)+'</td><td>'+h(role)+'</td><td>'+h(agency)+'</td><td>'+edit+'</td></tr>';
  }).join('');
  return heading('Gebruikers','Dashboardaccounts en hun rol binnen de urenregistratie.')+card('Dashboardgebruikers','<div class="scroll"><table class="table"><thead><tr><th>Gebruiker</th><th>Dashboardbedrijf</th><th>Accountstatus</th><th>Urenrol</th><th>Bemiddelaar</th><th>Actie</th></tr></thead><tbody>'+rows+'</tbody></table></div>');
}
function editDirectory(id){
  const u=state.directory.users.find(user=>user.id===id);
  if(!u||u.owner||u.managed||!state.directory.canEdit)return;
  modal('Koppeling wijzigen',form('directory','<input type="hidden" name="id" value="'+h(id)+'"><strong>'+h(u.name)+'</strong>'+select('Urenrol','role',[['','Geen rol'],['worker','Zzp’er'],['agency','Bemiddelaar'],['admin','Urenbeheerder']],u.role)+select('Bemiddelaar','agency',[['','Geen bemiddelaar'],...state.dash.agencies.map(a=>[a.id,a.name])],u.agency)+submit('Koppeling opslaan')));
}
function workersView(){
  const admin=state.user.role==='admin';
  const rows=state.dash.workers.map((u,i)=>{
    const group=admin?state.dash.agencies.find(a=>a.id===currentAgency(u.id))?.name||'—':state.dash.agencies[0]?.name||'—';
    const rate=state.dash.rates.find(r=>r.user_id===u.id);
    const actions=(rate?btn('Uurtarief','worker-rate','small',null,u.id):'')+(admin&&!state.session.integrated&&!u.anonymized?btn('Bewerken','edit-worker','small',null,u.id):'');
    return '<tr><td><div class="row">'+avatar(u.name,i)+'<div><strong>'+h(u.name)+'</strong>'+(admin&&u.email?'<br><small>'+h(u.email)+'</small>':'')+'</div></div></td><td>'+h(group)+'</td>'+(admin?'<td>'+h(u.phone||'—')+'</td>':'')+
      (permitted('rates')?'<td class="rate-value">'+h(hourlyRate(rate?.cents))+'</td>':'')+'<td>'+badge(u.anonymized?'Geanonimiseerd':u.active?'Actief':'Inactief',u.active?'green':'')+'</td><td><div class="actions">'+actions+'</div></td></tr>';
  }).join('');
  return heading('Zzp’ers',admin?(state.session.integrated?'Zzp’ers met een gekoppelde urenrol.':'Beheer accounts, uitnodigingen en koppelingen met bemiddelaars.'):'Zzp’ers die in deze periode aan je bedrijf zijn gekoppeld.',
    admin&&!state.session.integrated?btn('Zzp’er toevoegen','edit-worker','primary','plus'):'')+card('Zzp’ers',rows?'<div class="scroll"><table class="table"><thead><tr><th>Naam</th><th>Bemiddelaar</th>'+(admin?'<th>Mobiel</th>':'')+(permitted('rates')?'<th>Huidig uurtarief</th>':'')+'<th>Status</th><th>Actie</th></tr></thead><tbody>'+rows+'</tbody></table></div>':empty('Geen zzp’ers gevonden.'));
}
function projectsView(){
  const admin=state.user.role==='admin';
  return heading('Projecten',admin?'Projectadressen, kaartpins en de straal voor in- en uitklokken.':'Projecten met registraties van je bedrijf in deze week.',admin&&permitted('plan')?btn('Project toevoegen','edit-project','primary','plus'):'')+
    (state.dash.projects.length?'<div class="project-grid">'+state.dash.projects.map(p=>'<article class="card project-card"><div class="row spaced"><h3>'+h(p.name)+'</h3>'+badge(active(p)?'Actief':'Inactief',active(p)?'green':'')+'</div><p class="muted">'+h(address(p))+'</p>'+
      mapHTML({lat:p.lat,lng:p.lng,radius:p.radius,label:p.name})+'<div class="row spaced"><strong>'+p.radius+' m straal</strong>'+(admin&&permitted('plan')?btn('Bewerken','edit-project','small',null,p.id):'')+'</div></article>').join('')+'</div>':empty('Geen projecten gevonden.'));
}
const pdfUrl=id=>'./api/project-document?id='+encodeURIComponent(id)+ownSuffix;
const agreementTemplateUrl=id=>'./api/admin/agreement-template'+(id?'?id='+encodeURIComponent(id):'');
const signedAgreementUrl=id=>'./api/agreement-signed?registration='+encodeURIComponent(id)+ownSuffix;
const pdfAction=(url,label='PDF openen')=>'<a class="btn small" href="'+h(url)+'" target="_blank" rel="noopener">'+icon('file')+h(label)+'</a>';
const pdfLink=id=>pdfAction(pdfUrl(id));
function documentsView(){
  const projects=state.dash.projects;
  const title=heading('Documenten','Beheer de overeenkomst die zzp’ers bij ieder inklokmoment ondertekenen.');
  const selection=projects.length?'<div class="form"><label>Projectlocatie<select data-document-project>'+projects.map(project=>
    '<option value="'+h(project.id)+'" '+(project.id===state.documentProject?'selected':'')+'>'+h(project.name+' · '+address(project))+'</option>'
  ).join('')+'</select></label></div>':'';
  const data=state.documents;
  if(!data)return title+card('Algemene overeenkomst',pad('<p role="status">Overeenkomst ophalen…</p>'));
  if(data.error)return title+card('Algemene overeenkomst',pad('<p role="alert">'+h(data.error)+'</p>'+btn('Opnieuw proberen','documents-refresh')));
  const doc=data.agreement;
  const current=doc?'<div class="stack">'+badge('Actief voor alle projecten','green')+
    '<div class="actions"><strong class="document-filename">'+h(doc.filename)+'</strong>'+pdfAction(agreementTemplateUrl(doc.id))+'</div></div>':
    '<p>Er is nog geen algemene overeenkomst actief.</p>';
  const concept='<div class="stack"><h3>Flameworks-sjabloon</h3><div class="actions">'+
    pdfAction(agreementTemplateUrl(),'Sjabloon bekijken')+btn('Sjabloon activeren','agreement-activate','small')+'</div></div>';
  const upload=form('project-document',fld('Andere invulbare PDF','pdf','','type="file" accept="application/pdf,.pdf" required')+
    '<small>Maximaal 10 MB. Gebruik dezelfde invulvelden als in het Flameworks-sjabloon.</small>'+submit('PDF uploaden en activeren'));
  const oldRows=data.signatures.map(row=>({...row,legacy:true}));
  const rows=[...data.agreementSignatures,...(state.documentPage===0?oldRows:[])].sort((a,b)=>b.signed_at-a.signed_at);
  const history=rows.length?'<div class="scroll"><table class="table"><thead><tr><th>Zzp’er</th><th>Ondertekend op</th><th>Document</th><th></th></tr></thead><tbody>'+
    rows.map(row=>'<tr><td>'+h(row.name)+'</td><td>'+h(signatureDate(row.signed_at))+'</td><td>'+h(row.filename)+'</td><td>'+
      (row.legacy?btn('Bekijk handtekening','document-signature','small',null,row.user_id):pdfAction(signedAgreementUrl(row.registration_id),'Ondertekende PDF'))+'</td></tr>').join('')+'</tbody></table></div>':
    empty('Er zijn nog geen handtekeningen voor dit project.');
  const pages=state.documentPage||data.hasNext?pad('<div class="actions">'+
    (state.documentPage?btn('Vorige','documents-page','small','left',state.documentPage-1):'')+
    (data.hasNext?btn('Volgende','documents-page','small','right',state.documentPage+1):'')+'</div>'):'';
  return title+'<div class="documents-layout">'+card('Algemene overeenkomst',pad(current+concept+upload))+
    card('Ondertekeningen',(selection?pad(selection):'')+history+pages)+'</div>';
}
const signatureDate=value=>new Intl.DateTimeFormat('nl-NL',{...opts,dateStyle:'medium',timeStyle:'short'}).format(value);
async function refreshDocuments(project=state.documentProject,page=0){
  const projects=state.dash.projects;
  if(!projects.some(item=>item.id===project))project=(projects.find(active)||projects[0])?.id;
  const request=++documentRequest;
  state.documentProject=project;
  state.documentPage=page;
  state.documents=null;
  render();
  let data;
  try{data=await api('admin/documents?'+new URLSearchParams({project:project||'',page}));}
  catch(error){data={error:error.message};}
  if(request===documentRequest&&state.tab==='documents'&&state.user?.role==='admin'){
    state.documents=data;
    render();
  }
}
async function showProjectSignature(worker){
  const project=state.documentProject;
  const row=await api('admin/document-signature?'+new URLSearchParams({project,worker}));
  if(state.tab!=='documents'||state.documentProject!==project)return;
  modal('Ondertekening van '+row.name,pad('<p>'+h(signatureDate(row.signed_at))+'</p><div class="actions"><strong class="document-filename">'+
    h(row.filename)+'</strong>'+pdfLink(row.document_id)+'</div><canvas class="signature-pad" width="720" height="220" aria-label="Opgeslagen handtekening"></canvas>'));
  paintSignature(overlay.querySelector('canvas'),row.strokes);
}

function agenciesView(){
  const {agencies,accounts}=state.dash;
  return heading('Bemiddelaars','Beheer de bedrijven en hun afzonderlijke inlogaccounts.',btn('Bemiddelaar toevoegen','edit-agency','primary','plus'))+
    card('Bedrijven',agencies.length?agencies.map(a=>{
      const theirs=accounts.filter(u=>u.agency===a.id&&u.active);
      return '<article class="row-item stack"><div class="row spaced"><div class="row"><span class="soft-icon">'+icon('building')+'</span><div><h3>'+h(a.name)+'</h3><small>KvK '+h(a.kvk)+' · '+h(a.contact)+'</small></div></div>'+btn('Bewerken','edit-agency','small',null,a.id)+'</div>'+
        theirs.map(u=>'<div class="row spaced"><small>'+h(u.email)+'</small>'+(state.session.integrated?'':btn('Uitnodigen','invite','small','mail',u.id))+'</div>').join('')+'</article>';
    }).join(''):empty('Er zijn nog geen bemiddelaars.'));
}
function settingsView(){
  const password=state.user.demo||state.session.integrated?'':card('Wachtwoord',pad(form('password',fld('Nieuw wachtwoord','password','','type="password" minlength="12" autocomplete="new-password" required')+submit('Wachtwoord opslaan'))));
  return heading('Instellingen','Reisuren, weekrapporten en meldingen')+'<div class="stack">'+operationsView()+password+
    card('Privacy en bewaren',pad('<p>GPS-coördinaten worden na 12 maanden verwijderd. Afgeronde urenregistraties worden maximaal 7 jaar bewaard.</p>'+btn('Privacyverklaring','privacy','subtle','shield')))+'</div>';
}

let leaflet;
const mapHTML=options=>'<div class="map" id="map-'+(++mapCounter)+'" data-map="'+h(JSON.stringify(options))+'"><small>Kaart laden…</small></div>';
function loadLeaflet(){
  if(globalThis.L)return Promise.resolve(globalThis.L);
  if(!leaflet)leaflet=new Promise((resolve,reject)=>{
    const css=document.getElementById('map-style');
    if(css){css.rel='stylesheet';css.href=css.dataset.href;}
    const script=document.createElement('script');
    script.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
    script.crossOrigin='anonymous';
    script.onload=()=>globalThis.L?resolve(globalThis.L):reject(new Error('Kaart niet beschikbaar'));
    script.onerror=()=>{leaflet=null;script.remove();reject(new Error('Kaart niet beschikbaar'));};
    document.head.append(script);
  });
  return leaflet;
}
function clearMaps(){
  for(const [node,map] of maps){
    if(!node.isConnected){map.remove();maps.delete(node);}
  }
}
function hydrateMaps(scope){
  const nodes=[...scope.querySelectorAll('[data-map]:not([data-map-loading])')];
  if(!nodes.length)return;
  for(const node of nodes)node.dataset.mapLoading='1';
  loadLeaflet().then(L=>{
    for(const node of nodes){
      if(!node.isConnected)continue;
      const options=JSON.parse(node.dataset.map);
      node.replaceChildren();
      const map=L.map(node,{scrollWheelZoom:false,attributionControl:true}).setView([options.lat,options.lng],options.zoom||14);
      map.attributionControl.setPrefix(false);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{minZoom:4,maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap-bijdragers</a>'}).addTo(map);
      const style={className:'map-pin',iconSize:[20,20],iconAnchor:[10,10]};
      const marker=L.marker([options.lat,options.lng],{icon:L.divIcon({ ...style }),title:options.label||'Project',draggable:!!options.edit}).addTo(map);
      const circle=options.radius?L.circle([options.lat,options.lng],{radius:options.radius,color:'#C2410C',weight:2,fillOpacity:.14}).addTo(map):null;
      if(options.event){
        const other=L.marker(options.event,{icon:L.divIcon({...style,className:'map-pin event'}),title:'Kloklocatie'}).addTo(map);
        map.fitBounds(L.latLngBounds([marker.getLatLng(),other.getLatLng()]).pad(.2),{maxZoom:16,padding:[15,15]});
      }else if(circle&&!options.edit)map.fitBounds(circle.getBounds(),{maxZoom:16,padding:[9,9]});
      if(options.edit){
        const parent=node.closest('form');
        const updatePoint=point=>{
          parent.elements.lat.value=point.lat.toFixed(6);
          parent.elements.lng.value=point.lng.toFixed(6);
          marker.setLatLng(point);
          circle?.setLatLng(point);
        };
        marker.on('dragend',()=>updatePoint(marker.getLatLng()));
        map.on('click',e=>updatePoint(e.latlng));
        node.updatePosition=(lat,lng)=>{updatePoint(L.latLng(lat,lng));map.setView([lat,lng],15);};
        parent.elements.radius.addEventListener('input',()=>circle?.setRadius(Math.max(0,Number(parent.elements.radius.value))));
      }
      maps.set(node,map);
    }
  }).catch(()=>{
    for(const node of nodes){
      const o=JSON.parse(node.dataset.map);
      node.innerHTML='<small>Kaart tijdelijk niet beschikbaar. <a href="https://www.openstreetmap.org/?mlat='+o.lat+'&amp;mlon='+o.lng+'#map=15/'+o.lat+'/'+o.lng+'" target="_blank" rel="noopener">Open OpenStreetMap</a></small>';
    }
  });
}
function projectModal(id){
  const original=state.dash.projects.find(p=>p.id===id);
  const p=original||{radius:500,from_day:today(),active:1};
  modal(original?'Project bewerken':'Project toevoegen',form('project',
    '<input type="hidden" name="id" value="'+h(id)+'">'+fld('Projectnaam','name',p.name,'required maxlength="150"')+
    pair(fld('Straat','street',p.street,'required'),fld('Huisnummer','number',p.number,'required maxlength="16"'))+
    pair(fld('Postcode','zip',p.zip,'required maxlength="10"'),fld('Plaats','city',p.city,'required'))+
    '<div class="actions">'+btn('Zoek adres via PDOK','geocode','','pin')+'</div><div data-pdok role="status"></div>'+
    mapHTML({lat:Number.isFinite(p.lat)?p.lat:52.09,lng:Number.isFinite(p.lng)?p.lng:5.12,radius:p.radius,edit:true,label:'Projectpin'})+
    '<p class="muted small">Sleep de pin of klik op de kaart om de exacte projectlocatie te kiezen.</p>'+
    pair(fld('Breedtegraad','lat',p.lat,'type="number" step="any" min="-90" max="90" required'),fld('Lengtegraad','lng',p.lng,'type="number" step="any" min="-180" max="180" required'))+
    fld('Straal in meters','radius',p.radius,'type="number" min="1" max="50000" required')+
    pair(fld('Actief vanaf','from_day',p.from_day,'type="date" required'),fld('Actief tot en met','to_day',p.to_day,'type="date"'))+
    check('Project is actief','active',p.active)+submit('Project opslaan')));
}
let geoResults=[];
let lookupTimer;
async function geocode(formNode,quiet=false){
  if(!formNode?.isConnected)return;
  const {street,number,zip,city}=Object.fromEntries(new FormData(formNode));
  if(quiet&&!(street&&number&&(zip||city)))return;
  const query=[street,number,zip,city].filter(Boolean).join(' ');
  const resultNode=formNode.querySelector('[data-pdok]');
  resultNode.textContent='Adres zoeken…';
  try{
    const data=await api('admin/geocode',{query});
    if(!formNode.isConnected||[formNode.elements.street.value,formNode.elements.number.value,formNode.elements.zip.value,formNode.elements.city.value].filter(Boolean).join(' ')!==query)return;
    geoResults=data.results;
    if(!geoResults.length){resultNode.textContent='Geen adres gevonden.';return;}
    const norm=value=>String(value||'').toLowerCase().replace(/\s/g,'');
    const index=geoResults.findIndex(item=>norm(item.zip)===norm(zip)&&norm(item.number)===norm(number));
    if(index>=0){
      putAddress(formNode,geoResults[index]);
      resultNode.textContent=geoResults[index].label;
    }else resultNode.innerHTML='<div class="stack">'+geoResults.map((item,i)=>btn(item.label,'select-address','small','pin',i)).join('')+'</div>';
  }catch(error){if(formNode.isConnected)resultNode.textContent=error.message;}
}
function putAddress(formNode,item){
  for(const field of ['street','number','zip','city','lat','lng']){
    if(item[field]!=null)formNode.elements[field].value=item[field];
  }
  formNode.querySelector('[data-map]').updatePosition?.(item.lat,item.lng);
}
function workerModal(id){
  const w=state.dash.workers.find(u=>u.id===id);
  const assignments=assignmentHistory(id);
  const last=assignments[0];
  const options=state.dash.agencies.map(a=>'<option value="'+h(a.id)+'" '+(last?.agency_id===a.id?'selected':'')+'>'+h(a.name)+'</option>').join('');
  const company=w?.business?JSON.parse(w.business):null;
  const list=assignments.length?'<div class="stack"><strong>Koppelhistorie</strong>'+assignments.map(a=>'<small>'+date(a.from_day)+' '+a.from_day.slice(0,4)+' · '+h(a.name)+'</small>').join('')+'</div>':'';
  modal(w?'Zzp’er bewerken':'Zzp’er toevoegen',form('worker',
    '<input type="hidden" name="id" value="'+h(id)+'">'+fld('Naam','name',w?.name,'required')+
    pair(fld('E-mailadres','email',w?.email,'type="email" required'),fld('Mobiel','phone',w?.phone,'type="tel" required'))+
    businessFields(company,false)+
    '<label>Bemiddelaar<select name="agency" required><option value="">Kies een bemiddelaar</option>'+options+'</select></label>'+
    fld('Ingangsdatum koppeling','from_day',last?.from_day||today(),'type="date" required')+
    check('Account is actief','active',w?.active??true)+list+(w?btn('Huisadreshistorie','home-history','small',null,w.id):'')+'<div class="actions">'+submit('Zzp’er opslaan')+
    (w?.active?btn('Uitnodigen','invite','','mail',w.id):'')+(w?btn('Anonimiseren','anonymize-dialog','subtle',null,w.id):'')+'</div>'));
}
function agencyModal(id){
  const a=state.dash.agencies.find(item=>item.id===id);
  const accounts=state.dash.accounts.filter(item=>item.agency===id&&item.active).map(item=>item.email);
  modal(a?'Bemiddelaar bewerken':'Bemiddelaar toevoegen',form('agency','<input type="hidden" name="id" value="'+h(id)+'">'+fld('Bedrijfsnaam','name',a?.name,'required')+
    pair(fld('KvK-nummer','kvk',a?.kvk,'inputmode="numeric" pattern="[0-9]{8}" maxlength="8" required'),fld('Contactpersoon','contact',a?.contact,'required'))+
    (state.session.integrated?'':'<label>Inlog-e-mailadressen<textarea name="emails" placeholder="Een adres per regel">'+h(accounts.join('\n'))+'</textarea></label>'+
    '<p class="muted">Elk e-mailadres krijgt een eigen account voor dit bedrijf.</p>')+submit('Bemiddelaar opslaan')));
}
function privacy(){
  modal('Privacyverklaring',pad('<p>MSGroup gebruikt je registraties voor urenverantwoording en controle van de facturen van je bemiddelaar.</p>'+
    '<h3>Wanneer wordt GPS gebruikt?</h3><p>De app vraagt eenmalig je locatie op bij Start werk en Stop werk. Tussendoor volgt de app je locatie niet. PDOK zoekt bij de opgeslagen positie het dichtstbijzijnde adres.</p>'+
    '<h3>Overeenkomst bij het inklokken</h3><p>De app gebruikt je naam en bedrijfsgegevens om de overeenkomst in te vullen. Je handtekening en de ingevulde gegevens worden bij je inklokmoment bewaard. Jij en de beheerders van MSGroup kunnen de ondertekende PDF openen.</p>'+
    '<h3>Wie ziet de gegevens?</h3><p>Je ziet je eigen uren. Je bemiddelaar ziet alleen uren voor zijn bedrijf. Beheerders van MSGroup zien de registraties en krijgen een melding bij het klokken buiten de straal.</p>'+
    '<h3>Hoe lang bewaart MSGroup ze?</h3><p>GPS-coördinaten worden na 12 maanden verwijderd. Afgeronde urenregistraties worden maximaal 7 jaar bewaard. Klokacties zonder verbinding staan versleuteld op je toestel tot synchronisatie.</p>'+
    '<p>Vragen over je gegevens kun je stellen bij MSGroup.</p>'));
}
function install(){
  if(installPrompt){
    installPrompt.prompt();
    installPrompt=null;
    return;
  }
  modal('App installeren',pad('<h3>iPhone · Safari</h3><p>Open de app in Safari, tik op Deel en kies ‘Zet op beginscherm’. Tik daarna op ‘Voeg toe’.</p>'+
    '<h3>Android · Chrome</h3><p>Open het menu van Chrome en kies ‘App installeren’ of ‘Toevoegen aan startscherm’.</p>'));
}

function observed(){
  if(!state.worker)return null;
  const unsigned=state.worker.requiresAgreement?state.queue.findIndex(event=>event.kind==='start'):-1;
  return withPending(state.worker,unsigned<0?state.queue:state.queue.slice(0,unsigned));
}
function workerView(){
  const user=state.user;
  const header='<header class="worker-bar">'+brand()+'<div class="actions">'+switchView()+ibtn('App installeren','install','phone')+ibtn('App vergrendelen','lock','lock')+(state.session?.integrated?'':ibtn('Uitloggen','logout','logout'))+'</div></header>';
  const data=observed();
  const unread=(data?.planning?.messages||[]).filter(n=>!n.seen).length;
  const workerTabs='<nav class="worker-tabs" aria-label="Zzp-navigatie">'+[['clock','Klokken','clock'],['planning','Mijn planning','calendar'],['hours','Mijn uren','calendar'],['profile','Profiel','users']].filter(([key])=>key!=='clock'||permitted('register')).map(([key,label,symbol])=>
    '<button class="btn subtle" '+use('worker-tab',key)+(state.workerTab===key?' aria-current="page"':'')+'>'+icon(symbol)+h(label)+(key==='planning'&&unread?' <span class="plan-counter">'+unread+'</span>':'')+'</button>').join('')+'</nav>';
  if(!user.consent&&state.workerTab==='clock')return header+'<main class="worker-main">'+workerTabs+'<div class="worker-title"><h1>Locatie bij het klokken</h1></div>'+
    card('Eenmalige locatie per klokactie',pad('<p>Bij Start werk en Stop werk slaan we eenmalig je GPS-positie op en tonen we die als adres. We volgen je niet tussendoor.</p>'+
    '<div class="actions">'+btn('Privacyverklaring','privacy','subtle','shield')+'</div>'+btn('Ik begrijp het','consent','primary wide','check')))+(data?planningPreview(data):'')+'</main>';
  if(!data&&state.workerTab!=='planning')return header+'<div class="boot" role="status">Gegevens laden…</div>';
  const offline=!state.online||state.queue.length?'<div class="worker-warning" role="status">'+
    h(syncError||(!state.online?
      (data?.requiresAgreement&&state.queue.some(event=>event.kind==='start')?'Maak verbinding om je overeenkomst te lezen en te ondertekenen.':'Offline. Klokacties blijven op dit toestel staan tot de verbinding terug is.'):state.queue.length+' '+(state.queue.length===1?'actie wacht':'acties wachten')+' op synchronisatie.'))+
    (state.online&&state.queue.length?'<div class="actions">'+btn('Synchroniseren','sync','small')+'</div>':'')+'</div>':'';
  const screen=state.workerTab==='planning'?planningView():state.workerTab==='hours'?hoursView(data):state.workerTab==='profile'?profileView(data):clockView(data);
  return header+'<main class="worker-main">'+workerTabs+offline+screen+'</main>';
}
function scheduledClockProjects(data){
  const day=today();
  const active=new Map(data.projects.map(project=>[project.id,project]));
  const locations=new Map();
  for(const shift of data.planning?.shifts||[]){
    const project=active.get(shift.project_id);
    if(shift.day!==day||shift.status!=='published'||!project)continue;
    if(!locations.has(project.id))locations.set(project.id,{project,shifts:[]});
    locations.get(project.id).shifts.push(shift);
  }
  return [...locations.values()];
}
function selectedClockProject(locations){
  return (locations.find(({project})=>project.id===state.selected)||locations[0])?.project;
}
function clockView(data){
  const dateLabel=longDate.format(new Date());
  const firstName=state.user.name.split(' ')[0];
  if(data.open){
    const r=data.open;
    return '<div class="worker-title"><h1>Je bent ingeklokt</h1><p>'+h(dateLabel)+'</p></div><div class="stack">'+
      '<section class="card card-pad stack timer-card"><div class="row spaced"><h2>'+h(r.project_name)+'</h2>'+badge('Aan het werk','green')+'</div>'+
      '<div class="timer" data-timer="1" aria-label="Lopende werktijd">00:00:00</div><p>Gestart om <strong>'+time(r.start_device)+'</strong></p></section>'+
      card('Startlocatie',pad('<p>'+h(r.start_address||'Adres onbekend')+'</p>'+(r.start_lat==null?'':mapHTML({lat:r.start_lat,lng:r.start_lng,label:'Startlocatie'}))+
        (r.start_outside?'<div>'+badge('Buiten straal','red')+'</div>':'')))+
      btn('Stop werk','clock','wide stop','stop','stop')+planningPreview(data)+'</div>';
  }
  const title='<div class="worker-title"><h1>Hallo, '+h(firstName)+'</h1><p>'+h(dateLabel)+'</p></div>';
  const locations=scheduledClockProjects(data);
  if(!locations.length)return title+card(state.online?'Geen dienst gepland voor vandaag':'Geen planning op dit toestel',pad(
    (state.online?'':'<p>Maak verbinding om je planning voor vandaag op te halen.</p>')+
    '<div class="actions">'+btn('Bekijk mijn planning','plan-open','','calendar')+'</div>'));
  const selected=selectedClockProject(locations);
  const multiple=locations.length>1;
  const cards=locations.map(({project,shifts})=>{
    const content='<span class="soft-icon">'+icon('pin')+'</span><span class="clock-location-info grow"><strong>'+h(project.name)+
      '</strong><span class="muted">'+h(address(project))+'</span><small>'+h(shifts.map(planningHours).join(', '))+'</small></span>';
    if(!multiple)return '<div class="card worker-project row chosen">'+content+'</div>';
    const chosen=project.id===selected.id;
    return '<button type="button" class="card worker-project row'+(chosen?' chosen':'')+'" '+use('pick',project.id)+
      ' aria-pressed="'+chosen+'">'+content+'</button>';
  }).join('');
  return title+'<div class="stack"><h2>'+(multiple?'Kies je geplande locatie':'Jouw locatie vandaag')+'</h2>'+cards+
    btn('Start werk','clock','wide start','play','start')+'</div>';
}
function recordedWorkMinutes(r){
  if(r.auto_closed&&!r.auto_confirmed)return null;
  if(Object.hasOwn(r,'approved_work_minutes'))return r.approved_work_minutes??r.work_minutes;
  return state.worker?.corrections?.find(c=>c.registration_id===r.id&&c.status==='approved')?.minutes??r.work_minutes;
}
function hoursLabel(value){
  const rounded=Math.round(value);
  const hours=Math.floor(rounded/60);
  const minutes=rounded%60;
  if(!hours&&minutes)return minutes+' min';
  return hours+' uur'+(minutes?' '+minutes+' min':'');
}
function recordView(r){
  const outside=r.start_outside||r.stop_outside;
  const latest=state.worker?.corrections?.find(c=>c.registration_id===r.id);
  const approved=Object.hasOwn(r,'corrected_start')?null:state.worker?.corrections?.find(c=>c.registration_id===r.id&&c.status==='approved');
  const work=recordedWorkMinutes(r);
  return '<article class="workday-record stack"><div class="row spaced"><h3>'+h(r.project_name)+'</h3>'+
    (r.pending?badge('Offline opgeslagen','orange'):r.demo?badge('Voorbeeld'):badge('Afgerond','green'))+'</div>'+
    '<div class="summary"><div><small>Ingeklokt</small><strong>'+time(r.corrected_start??approved?.start_at??r.start_device)+'</strong></div><div><small>Uitgeklokt</small><strong>'+time(r.corrected_stop??approved?.stop_at??r.stop_device)+'</strong></div><div><small>Gewerkt</small><strong>'+(work==null?'In afwachting':hoursLabel(work))+'</strong></div></div>'+
    '<p class="muted"><strong>Startadres</strong> '+h(r.start_address||'Onbekend')+'<br><strong>Stopadres</strong> '+h(r.stop_address||'Onbekend')+'</p>'+
    (outside?'<p class="worker-warning">'+(r.pending?'Buiten straal. De melding wordt na synchronisatie opgeslagen.':'Buiten straal. Beheerders zijn op de hoogte.')+'</p>':'')+
    (r.start_drift||r.stop_drift?'<div>'+badge('Afwijking tussen toestel- en servertijd','orange')+'</div>':'')+
    (r.auto_closed?'<div>'+badge(r.auto_confirmed?'Niet afgemeld · bevestigd':'Niet afgemeld · wacht op bevestiging','orange')+'</div>':'')+
    (latest?'<p class="muted">Correctie '+correctionStatus(latest.status)+'</p>':'')+
    '<div class="actions">'+(r.agreement_signed?pdfAction(signedAgreementUrl(r.id),'Ondertekende overeenkomst'):'')+
    (permitted('editOwn')&&!r.pending&&latest?.status!=='open'?btn('Correctie aanvragen','request-correction','small',null,r.id):'')+'</div></article>';
}
function workdayView(day,records,open,detailsOpen){
  const work=records.reduce((sum,r)=>sum+(r.pending?0:recordedWorkMinutes(r)??0),0);
  const travel=records.find(r=>r.travel_calculated??(r.travel_demo!=null));
  const notes=[];
  if(open?.work_day===day)notes.push('Er loopt nog een dienst.');
  if(records.some(r=>r.pending))notes.push('Offline uren tellen pas mee nadat de app ze heeft verstuurd.');
  if(records.some(r=>r.auto_closed&&!r.auto_confirmed))notes.push('Een dienst wacht nog op goedkeuring.');
  const label=longDate.format(new Date(day));
  const dateLabel=(day===today()?'Vandaag, ':'')+label;
  const count=records.length+' '+(records.length===1?'dienst':'diensten');
  const row=(label,value,note='')=>'<div><dt>'+label+note+'</dt><dd>'+value+'</dd></div>';
  const travelRows=travel?row('Betaalde reistijd',hoursLabel(travel.travel_minutes),travel.travel_demo?'<small>Voorbeeld</small>':'')+
    row('Reistijd voor eigen rekening',travel.travel_own_minutes==null?'Onbekend':hoursLabel(travel.travel_own_minutes)):
    row('Reistijd','Nog niet berekend');
  return '<section class="card workday" aria-labelledby="workday-'+h(day)+'"><div class="workday-overview">'+
    '<h2 id="workday-'+h(day)+'">'+h(dateLabel)+'</h2>'+
    '<dl class="workday-pay"><dt>Uren voor uitbetaling</dt><dd>'+hoursLabel(work+(travel?.travel_minutes??0))+'</dd></dl>'+
    '<dl class="workday-breakdown">'+row('Gewerkt',hoursLabel(work))+travelRows+'</dl>'+
    (notes.length?'<p class="workday-note">'+h(notes.join(' '))+'</p>':'')+'</div>'+
    '<details class="workday-details" data-workday="'+h(day)+'"'+(detailsOpen?' open':'')+'><summary>'+
    '<span class="workday-see">Details bekijken</span><span class="workday-hide">Details verbergen</span>'+
    '<span class="workday-count">'+count+'</span>'+icon('down')+'</summary>'+
    '<div class="workday-records">'+records.map(recordView).join('')+'</div></details></section>';
}
function hoursView(data){
  const expanded=new Set([...root.querySelectorAll('.workday-details[open]')].map(details=>details.dataset.workday));
  const days=new Map();
  for(const record of data.records){
    if(!days.has(record.work_day))days.set(record.work_day,[]);
    days.get(record.work_day).push(record);
  }
  const list=[...days.keys()].sort().reverse().map(day=>workdayView(day,days.get(day),data.open,expanded.has(day))).join('');
  return '<div class="worker-title"><h1>Mijn uren</h1></div><div class="stack workdays">'+
    (list||empty('Je hebt nog geen afgeronde werkregistraties.'))+'</div>';
}
function businessFields(business,required){
  const attrs=required?' required':'';
  return '<fieldset class="contract-business"><legend>Bedrijfsgegevens voor de overeenkomst</legend>'+
    fld('Bedrijfsnaam','company',business?.company,'maxlength="100" autocomplete="organization"'+attrs)+
    fld('Vestigingsadres','businessAddress',business?.businessAddress,'maxlength="140" autocomplete="street-address"'+attrs)+
    fld('KvK-nummer','kvk',business?.kvk,'inputmode="numeric" pattern="[0-9]{8}" maxlength="8"'+attrs)+'</fieldset>';
}
function businessModal(business=state.user.business){
  modal('Bedrijfsgegevens invullen',form('agreement-profile',
    '<p>Deze gegevens komen samen met je naam in de overeenkomst.</p>'+businessFields(business,true)+submit('Bedrijfsgegevens opslaan')));
}
function businessCard(){
  const business=state.user.business;
  const info=business?[['Bedrijfsnaam',business.company],['Vestigingsadres',business.businessAddress],['KvK-nummer',business.kvk]]
    .map(([label,value])=>'<p><strong>'+h(label)+'</strong><br>'+h(value||'—')+'</p>').join(''):'<p>Voeg je bedrijfsgegevens toe voor de overeenkomst.</p>';
  return card('Bedrijfsgegevens',pad(info),btn('Bewerken','agreement-profile','small'));
}
function profileView(data){
  return '<div class="worker-title"><h1>Profiel</h1></div><div class="stack">'+card('Mijn gegevens',pad('<div class="row">'+avatar(state.user.name)+'<strong>'+h(state.user.name)+'</strong></div><hr class="divider"><p><strong>E-mailadres</strong><br>'+h(state.user.email||'—')+'</p><p><strong>Mobiel</strong><br>'+h(state.user.phone||'—')+'</p><p><strong>Bemiddelaar</strong><br>'+h(data.agency||'—')+'</p><div class="actions">'+btn('Privacyverklaring','privacy','subtle','shield')+btn('App installeren','install','subtle','phone')+'</div>'))+(permitted('register')?businessCard()+homeCard(data.home):'')+planningPreferenceCard(data.planning?.preferences)+subscriptionCard()+'</div>';
}
function tick(){
  const node=root.querySelector('[data-timer]');
  const r=observed()?.open;
  if(node&&r){
    const raw=Math.max(0,Math.floor((Date.now()-(r.effective_start||r.start_device)-r.break_minutes*60000)/1000));
    node.textContent=[Math.floor(raw/3600),Math.floor(raw/60)%60,raw%60].map(n=>String(n).padStart(2,'0')).join(':');
  }
}
function clockProject(kind){
  const data=observed();
  if(!data)return null;
  if(kind==='start')return data.open?null:selectedClockProject(scheduledClockProjects(data));
  const r=data.open;
  if(!r)return null;
  return data.projects.find(p=>p.id===r.project_id)||{id:r.project_id,name:r.project_name,lat:r.project_lat,lng:r.project_lng,radius:r.radius};
}
async function clockPrompt(kind){
  if(kind==='start'&&state.worker?.requiresAgreement&&state.queue.some(event=>event.kind==='start')){
    if(state.online)return synchronize();
    return toast('Maak verbinding om de overeenkomst te ondertekenen.',true);
  }
  if(state.busy||syncError)return;
  const project=clockProject(kind);
  if(!project){render();return;}
  if(kind==='start'){
    state.selected=project.id;
    state.busy=true;
    try{await refreshClockData();}finally{state.busy=false;}
    if(state.workerTab!=='clock'||!state.unlock||state.user?.locked)return;
    if(clockProject(kind)?.id!==project.id){
      render();toast('Je planning is bijgewerkt. Bekijk je locatie voor vandaag.');return;
    }
  }
  if(state.user.demo){
    modal(kind==='start'?'Start werk':'Stop werk',pad('<p>Kies GPS op dit toestel of een voorbeeldlocatie om de straalcontrole te testen.</p>'+
      btn('Gebruik mijn GPS','measure','primary','pin',kind+':gps:'+project.id)+
      btn('Test binnen straal','measure','','check',kind+':inside:'+project.id)+
      btn('Test buiten straal','measure','','alert',kind+':outside:'+project.id)));
  }else await measure(kind,'gps',project.id);
}
async function measure(kind,method,projectId){
  if(state.busy)return;
  const project=clockProject(kind);
  if(project?.id!==projectId){closeModal();render();return;}
  state.busy=true;
  let point;
  try{
    if(method==='gps'){
      modal('Je locatie wordt opgeslagen…',pad('<p role="status">Je toestel zoekt een GPS-positie. Dit duurt maximaal 15 seconden.</p>'));
      const progress=overlay.firstElementChild;
      point=await gps();
      if(overlay.firstElementChild!==progress)return;
    }else{
      const delta=method==='inside'?.00008:(project.radius+480)/111195*(project.lat>85?-1:1);
      point={lat:project.lat+delta,lng:project.lng,accuracy:8};
    }
    closeModal();
    if(kind==='start'&&clockProject(kind)?.id!==project.id){render();return;}
    const event={id:crypto.randomUUID(),kind,project:project.id,registration:kind==='stop'?observed()?.open?.id:null,
      device:Date.now(),...point,simulated:method!=='gps',queued:!state.online||state.queue.length>0,snapshot:project};
    const meters=radiusDistance(point,project);
    if(meters>project.radius)outsideDialog(event,{...project,meters});
    else await queueAction(event);
  }catch(error){closeModal();throw error;}
  finally{state.busy=false;}
}
function outsideDialog(event,details,inQueue=false){
  pendingEvent={event,inQueue};
  const starting=event.kind==='start';
  modal('Buiten de projectstraal',pad('<p>Je bent <strong>'+distance(details.meters)+'</strong> van <strong>'+h(details.project||details.name)+'</strong>. In- en uitklokken hoort binnen '+details.radius+' m. Je kunt toch doorgaan. De beheerders krijgen een melding zodra de registratie is opgeslagen.</p>'+
    '<div class="actions">'+btn(starting?'Toch starten':'Toch stoppen','confirm-clock','primary')+btn('Annuleren','cancel-clock')+'</div>'));
}
function signatureDialog(event,document){
  const personal=!!document.fingerprint;
  pendingEvent={event,inQueue:true,document:document.id,fingerprint:document.fingerprint};
  const filename=h(document.filename);
  const url=personal?'./api/worker/agreement-preview?'+new URLSearchParams({
    template:document.id,project:event.project,action:event.id,proof:document.fingerprint
  })+ownSuffix:pdfUrl(document.id);
  const details=personal?'<p><strong>'+h(document.details.name)+' · '+h(document.details.company)+'</strong><br>'+
    h(document.details.businessAddress)+' · KvK '+h(document.details.kvk)+'</p>':'';
  modal(personal?'Overeenkomst ondertekenen':'Projectdocument ondertekenen',form('project-signature',
    '<p><strong>'+h(document.details?.project||event.snapshot?.name)+'</strong> · '+filename+'</p>'+details+
    '<div class="actions">'+pdfAction(url,personal?'Ingevulde PDF openen':'PDF openen')+'</div>'+
    (personal?'<p data-agreement-status role="status">Ingevulde overeenkomst ophalen…</p>':'')+
    '<iframe class="project-pdf" title="'+filename+'" '+(personal?'hidden':'src="'+h(url)+'"')+' tabindex="-1"></iframe>'+
    '<div class="stack"><p id="signature-instructions">Lees de PDF en teken met je vinger of muis in het vak.</p>'+
    '<canvas class="signature-pad draw" width="720" height="220" aria-label="Handtekening" aria-describedby="signature-instructions"></canvas>'+
    '<div class="actions"><button type="button" class="btn small" data-clear-signature>Handtekening wissen</button></div></div>'+
    '<div class="actions"><button type="submit" class="btn primary" '+(personal?'disabled':'')+'>Ondertekenen en inklokken</button>'+
    btn('Annuleren','cancel-clock')+'</div>'));
  const signingForm=overlay.querySelector('form');
  signingForm.readSignature=signaturePad(signingForm.querySelector('canvas'),signingForm.querySelector('[data-clear-signature]'));
  if(personal)void loadAgreementPreview(signingForm,url);
}
async function loadAgreementPreview(signingForm,url){
  const status=signingForm.querySelector('[data-agreement-status]');
  try{
    const response=await fetch(url,{cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)});
    if(!response.ok||!response.headers.get('content-type')?.startsWith('application/pdf')){
      const error=await response.json().catch(()=>null);
      throw new Error(error?.message||'De overeenkomst kan momenteel niet worden geopend.');
    }
    const file=await response.blob();
    if(!signingForm.isConnected)return;
    agreementPreview=URL.createObjectURL(file);
    const preview=signingForm.querySelector('iframe');
    preview.src=agreementPreview;
    preview.hidden=false;
    status.hidden=true;
    signingForm.querySelector('[type="submit"]').disabled=false;
  }catch(error){
    if(signingForm.isConnected)status.textContent=error.name==='Error'?error.message:'De overeenkomst kan momenteel niet worden geopend.';
  }
}
async function persist(){
  if(state.unlock&&state.worker)await saveOffline(state.unlock,{user:state.user,worker:state.worker,queue:state.queue});
}
async function queueAction(event){
  state.queue.push(event);
  try{await persist();}catch(error){
    state.queue.pop();
    throw new Error('Dit toestel kan de klokactie niet veilig lokaal bewaren. Maak opslagruimte vrij en probeer het opnieuw.');
  }
  if(event.kind==='stop'){state.workerTab='hours';state.selected=null;}
  if(!state.online){render();toast('Klokactie op dit toestel opgeslagen.');return;}
  await synchronize();
}
async function synchronize(){
  if(syncing||!state.online||!state.unlock||!state.user?.consent)return;
  syncing=true;
  syncError='';
  let changed=false;
  try{
    while(state.queue.length){
      const event=state.queue[0];
      try{
        const {snapshot,...body}=event;
        await api('worker/clock',body);
        const cached=state.worker?.cachedPlanning;
        state.worker=await api('worker');
        if(cached)state.worker.cachedPlanning=cached;
        state.queue.shift();
        changed=true;
        await persist();
      }catch(error){
        if(error.code==='agreement-profile'){
          if(state.worker)state.worker.requiresAgreement=true;
          pendingEvent={event,inQueue:true};
          businessModal(error.business);
          syncError='Vul je bedrijfsgegevens in om in te klokken.';
          break;
        }
        if(error.code==='project-signature'||error.code==='agreement-signature'){
          if(error.code==='agreement-signature'&&state.worker)state.worker.requiresAgreement=true;
          signatureDialog(event,error.document);
          syncError='Onderteken de overeenkomst om in te klokken.';
          break;
        }
        if(error.code==='planning-reason'){
          pendingEvent={event,inQueue:true};
          planningReasonModal(error.projects,event.snapshot?.name);
          syncError='Geef een reden om de afwijkende klokactie te synchroniseren.';
          break;
        }
        if(error.code==='outside'){
          outsideDialog(event,error,true);
          syncError='Bevestig de locatie buiten de projectstraal om te synchroniseren.';
          break;
        }
        if(error.network){
          state.online=false;
          for(const item of state.queue)item.queued=true;
          await persist();
          break;
        }
        syncError=error.message;
        if(error.status===423)handleError(error);
        break;
      }
    }
  }finally{
    syncing=false;
    render();
    if(changed&&!state.queue.length)toast('Klokactie opgeslagen.');
  }
}
async function loadDashboard(day=state.week){
  const query=day?'?week='+encodeURIComponent(day):'';
  const directory=state.user?.role==='admin'&&state.session?.integrated&&canTab('directory');
  const [dash,users]=await Promise.all([api('dashboard'+query),directory?api('directory'):null]);
  state.dash=dash;
  if(directory)state.directory=users;
  state.week=state.dash.week;
}
async function loadWorker(){
  const cached=state.worker?.cachedPlanning;
  state.worker=await api('worker');
  if(cached)state.worker.cachedPlanning=cached;
  await persist();
}
async function refreshClockData(){
  if(!state.online||state.queue.length)return;
  try{await loadWorker();}catch(error){if(!error.network)throw error;state.online=false;}
}
async function useSession(user,planningDay){
  state.user=user;
  planningRequest++;
  state.plan=null;state.planWeek=null;state.planDay=null;state.planMode='worker';state.agendaProject=null;state.agendaWorker=null;state.selected=null;
  documentRequest++;
  state.documents=null;state.documentProject=null;state.documentPage=0;
  state.tab=user?.role==='admin'?['planning','week','agencies'].find(canTab):'week';
  state.workerTab=permitted('register')?'clock':'hours';
  if(user&&user.role!=='worker'){
    await Promise.all([loadDashboard(),state.tab==='planning'?refreshPlanning(planningDay,false):null]);
  }
  render();
}
async function startApp(){
  try{
    state.session=await api('session');
    state.online=true;
    const query=new URLSearchParams(location.search);
    const week=query.get('week');
    const requestedWeek=week&&/^\d{4}-\d{2}-\d{2}$/.test(week)?week:undefined;
    if(requestedWeek)state.week=requestedWeek;
    const hash=new URLSearchParams(location.hash.slice(1));
    const token=hash.get('inloggen');
    let user=state.session.user;
    if(token){
      history.replaceState(null,'',location.pathname+location.search);
      try{user=(await api('auth/redeem',{token})).user;}catch(error){toast(error.message,true);}
    }
    const openPlanning=query.get('tab')==='planning';
    await useSession(user,openPlanning?requestedWeek:undefined);
    if(openPlanning&&user?.role==='admin'&&canTab('planning')){
      const project=query.get('project');
      if(project){
        state.requestedProject=state.plan?.projects?.some(row=>row.id===project)?project:null;
        if(state.requestedProject)planningEdit();
        else toast('Vul eerst het werkadres van dit project in bij Projecten.',true);
      }
    }
    if(user?.role==='worker'&&query.get('tab')==='planning')state.workerTab='planning';
    if(user?.role==='admin'&&canTab('notices')&&query.get('tab')==='notices'){state.tab='notices';render();}
  }catch(error){
    const known=offlineHint();
    if(error.network&&known&&known.expires>Date.now()){
      state.online=false;state.user={id:known.id,role:'worker',locked:true,expires:known.expires};render();
    }else{
      root.innerHTML=loginFrame('App niet beschikbaar','<p class="muted">'+h(error.message)+'</p>'+btn('Opnieuw proberen','retry','primary'));
    }
  }
}
async function unlock(pin){
  const id=state.user.id;
  let local;
  if(state.online){
    const {user}=await api('auth/pin',{pin});
    local=await unlockOffline(pin,id,true);
    state.user=user;
  }else{
    local=await unlockOffline(pin,id);
    if(!local.data||local.data.user.expires<=Date.now())throw new Error('Je sessie is verlopen. Maak verbinding om opnieuw in te loggen.');
    state.user={...local.data.user,needsPin:false,locked:false,unlockedUntil:Date.now()+30*60000};
  }
  if(!permitted('register')&&state.workerTab==='clock')state.workerTab='hours';
  state.unlock=local;
  state.queue=(local.data?.queue||[]).filter(event=>event.kind==='start'||event.kind==='stop');
  state.worker=local.data?.worker||null;
  if(state.online){
    if(state.queue.length)await synchronize();
    else{
      try{await loadWorker();}catch(error){if(!error.network||!state.worker)throw error;state.online=false;}
    }
  }
  if(state.workerTab==='planning')await refreshPlanning();else render();
}
async function lock(){
  if(state.user?.role!=='worker')return;
  if(state.online)await api('auth/lock',{}).catch(error=>{if(!error.network)throw error;state.online=false;});
  pendingEvent=null;closeModal();
  state.user.locked=true;
  state.unlock=null;
  planningRequest++;
  state.worker=null;
  state.plan=null;state.planWeek=null;
  state.queue=[];
  state.selected=null;
  render();
}
async function logout(){
  if(state.user?.role==='worker'&&state.queue.length){
    toast('Synchroniseer de opgeslagen klokacties voordat je uitlogt.',true);
    return;
  }
  if(!state.online){toast('Maak verbinding om uit te loggen. Je kunt de app wel vergrendelen.',true);return;}
  if(state.session?.pushKey&&'serviceWorker' in navigator&&!state.user?.locked&&state.user?.id){
    const registration=await navigator.serviceWorker.getRegistration();
    const sub=await registration?.pushManager?.getSubscription();
    if(sub){await api('push/unsubscribe',{endpoint:sub.endpoint}).catch(()=>{});await sub.unsubscribe().catch(()=>{});}
  }
  await api('auth/logout',{});
  if(state.user?.role==='worker'&&state.unlock)clearOffline(state.user.id);
  Object.assign(state,{user:null,unlock:null,worker:null,dash:null,queue:[],expanded:new Set(),week:null,selected:null});
  syncError='';
  closeModal();
  await startApp();
}
async function refreshDash(){
  await loadDashboard();
  render();
}
async function selectWeek(day){
  await loadDashboard(day);
  state.expanded.clear();
  render();
}
async function buttonAction(action,id,node){
  switch(action){
    case 'retry':return startApp();
    case 'login-mode':state.loginMode=state.loginMode==='link'?'password':'link';return render();
    case 'demo':return useSession((await api('auth/demo',{id})).user);
    case 'logout':return logout();
    case 'lock':return lock();
    case 'close':if(pendingEvent)return cancelClock();return closeModal();
    case 'privacy':return privacy();
    case 'account-password':return modal('Wachtwoord instellen',form('password',fld('Nieuw wachtwoord','password','','type="password" minlength="12" autocomplete="new-password" required')+submit('Wachtwoord opslaan')));
    case 'install':return install();
    case 'menu':state.sidebar=!state.sidebar;return render();
    case 'tab':{
      if(!Object.hasOwn(tabs,id)||!canTab(id)||(!['week','planning','workers','projects'].includes(id)&&state.user?.role!=='admin'))return;
      state.tab=id;state.sidebar=false;
      if(id==='planning')await refreshPlanning();
      else if(id==='settings')await refreshOperations();
      else if(id==='documents')await refreshDocuments();
      else if(id==='directory'||id==='notices'||id==='corrections')await refreshDash();
      else render();
      return;
    }
    case 'documents-refresh':return refreshDocuments();
    case 'documents-page':return refreshDocuments(state.documentProject,Number(id));
    case 'agreement-profile':return businessModal();
    case 'agreement-activate':return modal('Flameworks-sjabloon activeren',form('agreement-activate',
      '<p>Zzp’ers krijgen deze overeenkomst bij elke start op ieder project.</p>'+
      '<p>Controleer het vaste tarief van € 45 per uur, de startdatum van 1 januari 2026 en de open velden voor btw en IBAN.</p>'+
      '<div class="actions">'+pdfAction(agreementTemplateUrl(),'Sjabloon bekijken')+btn('Annuleren','close')+submit('Overeenkomst activeren')+'</div>'));
    case 'document-signature':return showProjectSignature(id);
    case 'days':state.expanded.has(id)?state.expanded.delete(id):state.expanded.add(id);return render();
    case 'week-pick':return weekModal();
    case 'plan-shift':{
      await refreshPlanning(addDay(planningMonday(),Number(id)));
      root.querySelector('[data-action="plan-shift"][data-id="'+id+'"]')?.focus();
      return;
    }
    case 'plan-open':state.workerTab='planning';return refreshPlanning();
    case 'plan-add':return planningEdit();
    case 'plan-board-mode':state.planMode=id;return render();
    case 'agenda-week':return refreshPlanning(id);
    case 'agenda-choice':if(state.planMode==='project')state.agendaWorker=id;else state.agendaProject=id;return render();
    case 'agenda-add':return agendaPlace(node.closest('td'));
    case 'agenda-remove':await api('planning/cancel',{id});closeModal();return refreshPlanning();
    case 'agenda-location':await loadDashboard();return projectModal(id);
    case 'agenda-worker':{
      await loadDashboard();
      if(!state.session.integrated)return workerModal(id);
      const account=state.directory.users.find(u=>u.id===id);
      if(account&&state.directory.canEdit&&account.status==='actief')return editDirectory(id);
      const worker=state.dash.workers.find(u=>u.id===id);
      const help=account?.status==='uitgenodigd'?'Deze zzp’er activeert het account via de persoonlijke uitnodigingslink.':'De urenrol en accountstatus worden beheerd in het dashboard.';
      return modal('Zzp’er activeren',pad('<strong>'+h(worker?.name)+'</strong><p>'+help+'</p><a class="btn" target="_top" href="/#companies">Open bedrijfsbeheer</a>'));
    }
    case 'plan-edit':return planningEdit(id);
    case 'plan-copy':return planningCopyModal();
    case 'plan-publish':return planningPublishModal();
    case 'plan-cancel':return planningCancelModal(id);
    case 'plan-undo':await api('planning/cancel',{id,undo:true});closeModal();return refreshPlanning();
    case 'plan-read':await api('planning/read',{});await loadWorker();return refreshPlanning();
    case 'invoice':return invoiceModal(id);
    case 'directory-edit':return editDirectory(id);
    case 'worker-rate':return workerRateModal(id);
    case 'invoice-import':return invoiceImportModal();
    case 'week-sign':return signModal();
    case 'week-approve':await api('admin/approve-week',{week:state.dash.week,agency:id});return refreshDash();
    case 'home-history':return homeHistory(id);
    case 'home-select':return chooseHome(id);
    case 'request-correction':return correctionModal(id);
    case 'correction-decide':return decisionModal(id);
    case 'confirm-auto':await api('admin/confirm-auto',{id});return refreshDash();
    case 'travel-rule':return travelModal(id);
    case 'travel-rule-remove':return removeTravelModal(id);
    case 'report-recipient':return recipientModal(id);
    case 'recipient-remove':await api('admin/recipient-remove',{id});return refreshOperations();
    case 'push-rule':return pushRuleModal(id);
    case 'push-rule-remove':await api('admin/push-rule-remove',{id});closeModal();return refreshOperations();
    case 'subscription':return togglePush();
    case 'jobs-now':{
      const value=await api('admin/jobs',{});
      toast('Controle afgerond. '+value.reports+' rapport(en), '+value.reminders+' herinnering(en) en '+value.closed+' afsluiting(en).');
      return refreshOperations();
    }
    case 'week-shift':{
      await selectWeek(addDay(state.dash.week,Number(id)));
      if(document.activeElement===document.body)root.querySelector('[data-action="week-shift"][data-id="'+id+'"]')?.focus();
      return;
    }
    case 'edit-project':return projectModal(id);
    case 'edit-worker':return workerModal(id);
    case 'edit-agency':return agencyModal(id);
    case 'notice-map':{
      const n=state.dash.notices.find(item=>item.id===id);
      if(!n)return;
      return modal('Project en kloklocatie',pad('<p><strong>Oranje · Project</strong><br>'+h(n.project_name)+' · '+h(n.project_address)+'</p><p><strong>Donkerblauw · Kloklocatie</strong><br>'+
        h(n.event_address||'Locatieadres onbekend')+' · '+distance(n.distance)+'</p>'+
        mapHTML({lat:n.project_lat,lng:n.project_lng,event:n.event_lat==null?null:[n.event_lat,n.event_lng],label:n.project_name})+
        (n.event_lat==null?'<p class="muted">De coördinaten van de kloklocatie zijn niet meer beschikbaar.</p>':'')));
    }
    case 'mark':case 'read-all':await api('admin/read',action==='mark'?{id}:{all:true});return refreshDash();
    case 'geocode':return geocode(node.closest('form'));
    case 'select-address':{
      const result=geoResults[Number(id)];
      if(result){const f=node.closest('form');putAddress(f,result);f.querySelector('[data-pdok]').textContent=result.label;}
      return;
    }
    case 'invite':{
      if(state.user.demo){toast('E-mailuitnodigingen zijn beschikbaar in de productieomgeving.');return;}
      await api('admin/invite',{id});return toast('Uitnodiging verzonden.');
    }
    case 'anonymize-dialog':return modal('Zzp’er anonimiseren',pad('<p>Naam, e-mail, telefoon en kloklocaties worden permanent verwijderd. Uren blijven bewaard.</p>'+
      '<div class="actions">'+btn('Definitief anonimiseren','anonymize','danger',null,id)+btn('Annuleren','close')+'</div>'));
    case 'anonymize':await api('admin/anonymize',{id});closeModal();await refreshDash();return toast('Zzp’er geanonimiseerd.');
    case 'consent':await api('worker/consent',{});state.user.consent=true;await loadWorker();return render();
    case 'worker-tab':{
      if(id==='clock'&&!permitted('register'))return;
      state.workerTab=id;
      if(id==='planning')return refreshPlanning();
      if(id==='clock')await refreshClockData();
      if(id==='profile'&&state.online&&state.session?.pushKey&&'serviceWorker' in navigator){
        const registration=await navigator.serviceWorker.getRegistration();
        pushRegistered=!!await registration?.pushManager?.getSubscription();
      }
      return render();
    }
    case 'pick':if(!state.busy){state.selected=id;render();}return;
    case 'clock':return clockPrompt(id);
    case 'measure':return measure(...id.split(':'));
    case 'sync':return connection();
    case 'cancel-clock':return cancelClock();
    case 'confirm-clock':{
      const item=pendingEvent;
      if(!item)return;
      pendingEvent=null;closeModal();
      item.event.confirm=true;
      if(item.inQueue){await persist();return synchronize();}
      return queueAction(item.event);
    }
  }
}
async function cancelClock(){
  const item=pendingEvent;
  pendingEvent=null;
  closeModal();
  if(item?.inQueue){
    state.queue=state.queue.filter((other,index,all)=>index<all.indexOf(item.event));
    syncError='';
    await persist();
  }
  render();
}
document.addEventListener('click',event=>{
  const node=event.target.closest('[data-action]');
  if(!node||node.disabled)return;
  const {action,id}=node.dataset;
  event.preventDefault();
  node.disabled=true;
  Promise.resolve(buttonAction(action,id,node)).catch(handleError).finally(()=>{if(node.isConnected)node.disabled=false;});
});
document.addEventListener('submit',async event=>{
  const f=event.target;
  if(!f.dataset.form)return;
  event.preventDefault();
  const data=Object.fromEntries(new FormData(f));
  const errorNode=f.querySelector('.form-error');
  const button=f.querySelector('[type="submit"]');
  button.disabled=true;errorNode.textContent='';
  try{
    switch(f.dataset.form){
      case 'directory':await api('directory',data);await refreshDash();closeModal();toast('Koppeling opgeslagen.');break;
      case 'login':{
        const result=await api('auth/'+state.loginMode,data);
        if(result.user)await useSession(result.user);
        else toast(result.message);
        break;
      }
      case 'pin':await unlock(data.pin);break;
      case 'project-document':{
        if(!data.pdf.size)throw new Error('Kies een PDF-bestand.');
        if(data.pdf.size>10*1024*1024)throw new Error('Kies een PDF van maximaal 10 MB.');
        await api('admin/agreement?'+new URLSearchParams({filename:data.pdf.name}),data.pdf);
        if(state.tab==='documents')await refreshDocuments();
        toast('Algemene overeenkomst geactiveerd.');
        break;
      }
      case 'agreement-activate':{
        await api('admin/agreement-activate',{});
        closeModal();
        if(state.tab==='documents')await refreshDocuments();
        toast('Algemene overeenkomst geactiveerd.');
        break;
      }
      case 'agreement-profile':{
        const waiting=pendingEvent;
        const result=await api('worker/agreement-profile',data);
        state.user=result.user;
        await persist();
        if(waiting&&pendingEvent===waiting){
          pendingEvent=null;
          closeModal();
          await synchronize();
        }else if(!waiting){
          closeModal();
          render();
          toast('Bedrijfsgegevens opgeslagen.');
        }
        break;
      }
      case 'project-signature':{
        const queued=pendingEvent;
        if(!queued?.document||state.queue[0]!==queued.event)throw new Error('Open de klokactie opnieuw.');
        if(queued.fingerprint&&!agreementPreview)throw new Error('Open eerst de ingevulde overeenkomst.');
        const signature={document:queued.document,fingerprint:queued.fingerprint,strokes:f.readSignature()};
        const previous=queued.event.signature;
        queued.event.signature=signature;
        try{await persist();}catch(error){queued.event.signature=previous;throw error;}
        if(pendingEvent!==queued)break;
        pendingEvent=null;
        closeModal();
        await synchronize();
        break;
      }
      case 'travel-rule-remove':{
        await api('admin/travel-remove',{id:data.id});
        operations.travel=operations.travel.filter(rule=>rule.id!==data.id);
        const confirming=overlay.contains(f);
        if(confirming)closeModal();
        render();
        if(confirming)root.querySelector('[data-action="travel-rule"]:not([data-id])')?.focus();
        toast('Reisvergoedingsregel verwijderd.');
        break;
      }
      case 'home-search':await searchHome(f,data);break;
      case 'plan-save':case 'plan-copy':case 'plan-publish':case 'plan-cancel':
        await submitPlanning(f,data);break;
      case 'plan-confirm-move':{
        if(!pendingPlacement)throw new Error('Open de verplaatsing opnieuw.');
        await sendPlanning('save',pendingPlacement,f);break;
      }
      case 'plan-preferences':{
        const result=await api('planning/preferences',{enabled:f.elements.enabled.checked,days:data.days});
        state.worker.planning.preferences=result.preferences;
        await persist();
        render();toast('Planningsmeldingen opgeslagen.');break;
      }
      case 'plan-reason':{
        const reason=data.reason.trim();
        if(reason.length<3)throw new Error('Vul een korte reden in.');
        const queued=pendingEvent;
        if(!queued?.inQueue)throw new Error('Open de klokactie opnieuw.');
        pendingEvent=null;closeModal();
        queued.event.planningReason=reason;
        await persist();await synchronize();
        break;
      }
      case 'invoice':case 'invoice-import':case 'week-sign':case 'request-correction':case 'correction-decide':case 'worker-rate':
      case 'travel-rule':case 'report-config':case 'report-recipient':case 'push-rule':
        await submitOperations(f,data);break;
      case 'week':{
        const year=Number(data.year);
        const first=firstWeekMonday(year);
        const count=(Date.parse(firstWeekMonday(year+1))-Date.parse(first))/msPerWeek;
        if(Number(data.number)>count)throw new Error('Het jaar '+year+' heeft '+count+' weken.');
        const chosen=addDay(first,(Number(data.number)-1)*7);
        if(planningActive())await refreshPlanning(chosen);else await selectWeek(chosen);
        closeModal();
        root.querySelector('[data-action="week-pick"]')?.focus();
        break;
      }
      case 'project':case 'worker':case 'agency':{
        if(f.dataset.form!=='agency')data.active=f.elements.active.checked;
        await api('admin/'+f.dataset.form,data);
        closeModal();await refreshDash();if(state.tab==='planning')await refreshPlanning();toast('Wijzigingen opgeslagen.');
        break;
      }
      case 'password':await api('auth/set-password',data);f.reset();closeModal();toast('Wachtwoord opgeslagen.');break;
    }
  }catch(error){errorNode.textContent=error.message;if(error.status===423)handleError(error);}
  finally{button.disabled=false;}
});
document.addEventListener('change',event=>{
  const el=event.target;
  if(el.matches('[data-document-project]')){void refreshDocuments(el.value);return;}
  const f=el.closest('form');
  if(f?.dataset.overlap){
    delete f.dataset.overlap;
    f.querySelector('[type="submit"]').textContent=f.dataset.form==='plan-copy'?'Kopieer als concept':f.dataset.form==='plan-board-place'?'Indelen als concept':'Opslaan als concept';
    f.querySelector('.form-error').textContent='';
  }
  if(f&&['travel-rule','push-rule'].includes(f.dataset.form)&&['scope','kind','method'].includes(el.name))showRuleFields(f);
  if(f?.dataset.form==='worker'&&el.name==='agency'&&f.elements.from_day.value<today())f.elements.from_day.value=today();
  if(f?.dataset.form==='project'&&['street','number','zip','city'].includes(el.name)){
    clearTimeout(lookupTimer);
    lookupTimer=setTimeout(()=>geocode(f,true),400);
  }
});
document.addEventListener('keydown',event=>{
  const dialog=overlay.querySelector('.modal');
  if(event.key==='Escape'&&dialog){if(pendingEvent)void cancelClock().catch(handleError);else closeModal();}
  else if(event.key==='Escape'&&state.sidebar){state.sidebar=false;render();}
  if(event.key!=='Tab'||!dialog)return;
  const focusable=[...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([type="hidden"]), select, textarea, [tabindex="0"]')];
  if(!focusable.length)return;
  if(event.shiftKey&&document.activeElement===focusable[0]){event.preventDefault();focusable.at(-1).focus();}
  else if(!event.shiftKey&&document.activeElement===focusable.at(-1)){event.preventDefault();focusable[0].focus();}
});
async function connection(){
  if(!navigator.onLine)return;
  if(state.user?.role!=='worker')return;
  const profile=await api('session').catch(error=>{if(error.network)return null;throw error;});
  if(!profile)return;
  state.online=true;
  if(!state.unlock){
    state.session=profile;state.user=profile.user;render();return;
  }
  if(!profile.user||profile.user.locked){
    state.user.locked=true;state.unlock=null;render();return;
  }
  state.user=profile.user;
  if(state.queue.length)await synchronize();
  else{
    await loadWorker();
    if(state.workerTab==='planning')await refreshPlanning();else render();
  }
}
globalThis.addEventListener('online',()=>{if(!state.user)void startApp();else void connection().catch(handleError);});
globalThis.addEventListener('offline',()=>{state.online=false;render();});
globalThis.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
globalThis.addEventListener('pageshow',event=>{if(event.persisted&&state.user?.role==='worker')void lock().catch(handleError);});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden||state.user?.role!=='worker'||!state.unlock||overlay.innerHTML)return;
  if(!state.online){void connection().catch(handleError);return;}
  if(state.workerTab==='planning')void refreshPlanning().catch(handleError);
  if(state.workerTab==='clock'&&!state.busy)void refreshClockData().then(render).catch(handleError);
});
setInterval(()=>{
  if(!document.hidden&&state.user?.role==='admin'&&!overlay.innerHTML){
    const refresh=state.tab==='planning'?refreshPlanning:refreshDash;
    void refresh().catch(()=>{});
  }
  if(state.user?.role==='worker'&&!state.online)void connection().catch(()=>{});
},30000);
setInterval(()=>{
  if(state.user?.role==='worker'&&state.unlock&&state.user.unlockedUntil<=Date.now()){
    pendingEvent=null;closeModal();
    state.user.locked=true;state.unlock=null;state.worker=null;state.plan=null;state.planWeek=null;planningRequest++;state.queue=[];state.selected=null;render();
  }else tick();
},1000);
let operations;
let homeMatches=[];
let pushRegistered=false;
const weekdays=['Maandag','Dinsdag','Woensdag','Donderdag','Vrijdag','Zaterdag','Zondag'];
const travelMethods={route:'Berekende reistijd',fixed:'Vaste minuten per dag',tier:'Staffel op afstand'};
const reminderTypes={time:'Vast tijdstip',elapsed:'Na een periode',missing:'Niet ingeklokt',auto:'Automatisch afsluiten'};
const correctionStatus=status=>({open:'in behandeling',approved:'goedgekeurd',rejected:'afgewezen'}[status]||'onbekend');
const select=(label,key,choices,current)=>'<label>'+h(label)+'<select name="'+key+'">'+choices.map(([v,t])=>'<option value="'+h(v)+'"'+(String(v)===String(current)?' selected':'')+'>'+h(t)+'</option>').join('')+'</select></label>';
const memo=(label,key,value='',attrs='')=>'<label>'+h(label)+'<textarea name="'+key+'" '+attrs+'>'+h(value)+'</textarea></label>';
const numberField=(label,key,value,min,max)=>fld(label,key,value,'type="number" min="'+min+'" max="'+max+'" step="1" required inputmode="numeric"');
function weekApproval(){
  const {weeks,agencies,week}=state.dash;
  const agency=state.user.role==='agency';
  const now=today();
  const ended=addDay(week,6)<now;
  const rows=agencies.map(a=>{
    const w=weeks.find(x=>x.agency_id===a.id);
    return '<div class="row row-item spaced"><div><h3>'+h(a.name)+'</h3>'+
      (w?.approved_at||w?.signed_at?'<small>'+date(w.approved_at||w.signed_at)+'</small>':'')+
      '</div><div class="actions">'+badge(w?.approved_at?'Goedgekeurd':w?.signed_at?'Afgetekend':'Open',w?.approved_at?'green':w?.signed_at?'orange':'')+
      (agency?(w||!ended?'':btn('Week aftekenen','week-sign','small','check')):(permitted('approve')&&w&&!w.approved_at?btn('Week goedkeuren','week-approve','small','check',a.id):''))+'</div></div>';
  }).join('');
  const tools=agency&&!weeks.length?'<div class="actions">'+reportLink('Factuurblad','template')+btn('Excel uploaden','invoice-import','small')+'</div>':'';
  return card('Weekaftekening',rows||empty('Er zijn geen bemiddelaars.'),tools,agency&&!ended?'Je kunt de week na afloop aftekenen.':'');
}
function invoiceModal(id){
  const worker=state.dash.workers.find(w=>w.id===id);
  if(!worker)return;
  const invoice=state.dash.invoices.find(row=>row.user_id===id);
  const hours=invoice?Math.round(invoice.minutes/60*10000)/10000:'';
  modal('Factuururen · '+worker.name,form('invoice','<input type="hidden" name="user" value="'+h(id)+'">'+
    '<p class="muted">Laat het veld leeg om de invoer voor deze week te wissen.</p>'+
    fld('Gefactureerde uren','hours',hours,'type="number" min="0" max="168" step="any" inputmode="decimal"')+submit('Opslaan')));
}
async function workerRateModal(id){
  const worker=state.dash.workers.find(w=>w.id===id);
  const current=state.dash.rates.find(r=>r.user_id===id);
  if(!worker||!current)return;
  const schedule=await api('rates?user='+encodeURIComponent(id));
  const lastDay=schedule.next_day?' max="'+h(addDay(schedule.next_day,-1))+'"':'';
  const history=schedule.rates.map(r=>'<li><span>'+h(longDate.format(new Date(r.from_day)))+'</span><strong>'+h(r.cents==null?'Geen tarief':hourlyRate(r.cents))+'</strong></li>').join('');
  if(!permitted('editRates'))return modal('Uurtarief · '+worker.name,pad('<strong>'+h(hourlyRate(current.cents))+'</strong><ul class="rate-history">'+history+'</ul>'));
  modal('Uurtarief · '+worker.name,form('worker-rate','<input type="hidden" name="user" value="'+h(id)+'">'+
    '<input type="hidden" name="agency" value="'+h(schedule.agency_id)+'">'+
    '<p class="muted">'+h(current.agency_name)+' · Huidig tarief '+h(hourlyRate(current.cents))+'</p>'+
    pair(fld('Bedrag in euro per uur','amount',current.cents==null?'':(current.cents/100).toFixed(2).replace('.',','),
      'inputmode="decimal" placeholder="Bijv. 52,50" maxlength="9"'),
      fld('Geldig vanaf','from_day',today(),'type="date" min="'+h(schedule.assignment_from)+'"'+lastDay+' required'))+
    '<small>Laat het bedrag leeg om vanaf de gekozen datum geen tarief te rekenen.</small>'+
    (history?'<details class="rate-history"><summary>Tariefhistorie</summary><ul>'+history+'</ul></details>':'')+submit('Tarief opslaan')));
}
function invoiceImportModal(){
  modal('Factuururen uploaden',form('invoice-import','<p class="muted">Vul de uren in op het factuurblad. Laat de zzp-ID’s en de week staan.</p>'+
    '<div>'+reportLink('Download factuurblad','template')+'</div><label>Excel-bestand<input type="file" name="file" accept=".xlsx" required></label>'+submit('Importeren')));
}
function signModal(){
  const {number,year}=weekNumber(state.dash.week);
  modal('Week '+number+' · '+year+' aftekenen',form('week-sign','<p>MSGroup kan de week daarna goedkeuren. De factuururen worden vastgezet zodra je de week aftekent.</p>'+submit('Week aftekenen')));
}
function homeCard(home){
  return card('Huisadres',pad('<p>De app gebruikt dit adres voor je reisuren.</p>'+
    (home?'<div><strong>'+h(home.address)+'</strong><br><small>Ingevoerd '+date(home.valid_from)+'</small></div>':'')+
    (state.user.demo?'<small>Testadres 1234 AB, huisnummer 10.</small>':'')+
    form('home-search',pair(fld('Postcode','zip','','required maxlength="7" autocomplete="postal-code"'),fld('Huisnummer','number','','required maxlength="18"'))+
      submit(home?'Nieuw adres zoeken':'Adres zoeken'))+'<div data-home-results></div>'));
}
async function searchHome(f,data){
  const {addresses}=await api('worker/home-search',data);
  if(!f.isConnected)return;
  homeMatches=addresses;
  root.querySelector('[data-home-results]').innerHTML=addresses.length?'<div class="stack">'+addresses.map((item,i)=>btn(item.address,'home-select','small','pin',i)).join('')+'</div>':'<p class="muted">Geen adres gevonden.</p>';
}
async function chooseHome(id){
  const chosen=homeMatches[Number(id)];
  if(!chosen)return;
  await api('worker/home',{addressId:chosen.id});await loadWorker();render();toast('Huisadres opgeslagen.');
}
async function homeHistory(id){
  const {homes}=await api('admin/home?id='+encodeURIComponent(id));
  modal('Huisadreshistorie',pad(homes.length?homes.map(item=>'<div><strong>'+h(item.address)+'</strong><p class="muted">Vanaf '+h(longDate.format(item.valid_from))+' om '+time(item.valid_from)+'</p></div>').join(''):'<p>Er is nog geen huisadres opgegeven.</p>'));
}
const correctionClock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const stamp=value=>nlDay.format(value)+'T'+correctionClock.format(value);
function correctionInstant(value){
  const target=Date.parse(value+'Z');
  if(!Number.isFinite(target))throw new Error('Vul begin- en eindtijd in.');
  let current=target;
  for(let i=0;i<3;i++)current+=target-Date.parse(stamp(current)+'Z');
  if(stamp(current)!==value)throw new Error('Deze tijd bestaat niet door de overgang naar zomer- of wintertijd.');
  return current;
}
function correctionModal(id){
  const r=state.worker?.records.find(item=>item.id===id);
  if(!r)return;
  const approved=state.worker.corrections?.find(c=>c.registration_id===id&&c.status==='approved');
  modal('Correctie aanvragen',form('request-correction','<input type="hidden" name="id" value="'+h(id)+'">'+
    '<p>'+h(r.project_name)+' · '+h(longDate.format(new Date(r.work_day)))+'</p>'+
    fld('Voorgestelde start','start',stamp(approved?.start_at||r.start_device),'type="datetime-local" required')+
    fld('Voorgestelde stop','stop',stamp(approved?.stop_at||r.stop_device),'type="datetime-local" required')+
    memo('Reden','reason','','required minlength="5" maxlength="1200"')+submit('Verzoek versturen')));
}
function correctionAdminView(){
  const entries=state.dash.corrections;
  return heading('Correcties','Bekijk de oorspronkelijke tijden en de voorgestelde wijziging.')+card('Correctieverzoeken',entries.length?entries.map(c=>
    '<article class="row-item stack"><div class="row spaced"><h3>'+h(c.worker_name)+' · '+h(c.project_name)+'</h3>'+badge(correctionStatus(c.status),c.status==='approved'?'green':c.status==='open'?'orange':'')+
    '</div><p class="muted">'+date(c.work_day)+' · Oorspronkelijk '+time(c.start_device)+'–'+time(c.stop_device)+' · Voorstel '+time(c.start_at)+'–'+time(c.stop_at)+' ('+mins(c.minutes)+')</p><p>'+h(c.reason)+'</p>'+
    (c.status==='open'?(permitted('editOthers')?'<div>'+btn('Beoordelen','correction-decide','small',null,c.id)+'</div>':''):'<small>Beoordeeld door '+h(c.decided_by||'MSGroup')+'</small>')+'</article>').join(''):empty('Geen correctieverzoeken.'));
}
function decisionModal(id){
  const c=state.dash.corrections.find(item=>item.id===id);
  if(!c)return;
  modal('Correctie beoordelen',form('correction-decide','<input type="hidden" name="id" value="'+h(id)+'">'+
    '<p><strong>'+h(c.worker_name)+' · '+h(c.project_name)+'</strong><br>'+h(c.reason)+'</p>'+
    '<p>Oorspronkelijk '+time(c.start_device)+'–'+time(c.stop_device)+'<br>Voorgesteld '+time(c.start_at)+'–'+time(c.stop_at)+'</p>'+
    select('Beslissing','decision',[['approve','Goedkeuren'],['reject','Afwijzen']],'approve')+submit('Beslissing opslaan')));
}
async function refreshOperations(){
  operations=await api('admin/operations');
  if(state.session?.pushKey&&'serviceWorker' in navigator){
    const r=await navigator.serviceWorker.getRegistration();
    pushRegistered=!!await r?.pushManager?.getSubscription();
  }
  render();
}
function scopeName(scope,target){
  return scope==='agency'?state.dash.agencies.find(a=>a.id===target)?.name||'Onbekende bemiddelaar'
    :scope==='project'?state.dash.projects.find(p=>p.id===target)?.name||'Onbekend project':'Iedereen';
}
function operationsView(){
  if(!operations)return '<p class="muted">Instellingen laden…</p>';
  const {travel,report,rules,deliveries}=operations;
  const reimbursement=travel.map(r=>'<div class="row-item row spaced"><div><strong>'+h(scopeName(r.scope,r.target))+
    '</strong><br><small>'+h(travelRuleLabel(r))+'</small></div><div class="actions travel-rule-actions">'+
    btn('Bewerken','travel-rule','small',null,r.id)+btn('Verwijderen','travel-rule-remove','small',null,r.id)+'</div></div>').join('');
  const planning=form('report-config',pair(select('Verzenddag','weekday',weekdays.map((d,i)=>[i+1,d]),report.config.weekday),fld('Tijdstip','time',report.config.time,'type="time" required'))+
    check('Wekelijkse e-mail actief','enabled',report.config.enabled)+submit('Planning opslaan'));
  const recipients=report.recipients.map(r=>'<div class="row-item row spaced"><div><strong>'+h(r.email)+'</strong><br><small>'+h(r.agency_id?scopeName('agency',r.agency_id):'Alle bemiddelaars')+'</small></div><div class="actions">'+btn('Bewerken','report-recipient','small',null,r.id)+btn('Verwijderen','recipient-remove','small',null,r.id)+'</div></div>').join('');
  const reminder=rules.map(r=>'<div class="row-item row spaced"><div><strong>'+h(r.name)+'</strong><br><small>'+h(reminderTypes[r.kind])+' · '+h(scopeName(r.scope,r.target))+'</small></div><div class="actions">'+badge(r.enabled?'Aan':'Uit',r.enabled?'green':'')+btn('Bewerken','push-rule','small',null,r.id)+'</div></div>').join('');
  const recent=deliveries.map(d=>'<div class="row-item row spaced"><div><strong>'+h(d.subject)+'</strong><br><small>'+date(d.claimed)+' om '+time(d.claimed)+'</small></div>'+badge(({demo:'Voorbeeld',sent:'Verzonden',pending:'In behandeling',failed:'Mislukt'})[d.status],d.status==='failed'?'red':'')+'</div>').join('');
  return card('Reisvergoedingsregels',reimbursement||empty('Standaard geldt de berekende autorijtijd heen en terug.'),btn('Regel toevoegen','travel-rule','small','plus'),state.user.demo?'Routes in deze testomgeving zijn voorbeeldberekeningen.':'Projectregels gaan voor op bemiddelaarsregels.')+
    (permitted('export')?card('Wekelijkse e-mail',pad(planning)+recipients,btn('Ontvanger toevoegen','report-recipient','small','plus'),operations.mail?'Verzendt een overzicht van de vorige week.':'Voorbeeldmodus. Rapporten zijn downloadbaar en geplande verzending verschijnt in het log.'):'')+
    card('Klokherinneringen',reminder||empty('Er zijn nog geen herinneringsregels.'),btn('Regel toevoegen','push-rule','small','plus'),operations.push?'Web Push is ingesteld.':'Herinneringen verschijnen als voorbeeld in het log.')+
    subscriptionCard()+(permitted('export')?card('Achtergrondcontrole',pad('<p>Verwerk geplande rapporten, klokherinneringen en automatische afsluitingen.</p>'+btn('Nu controleren','jobs-now'))+recent):'');
}
function scopeFields(scope,target,all){
  return select('Bereik','scope',[[all,'Iedereen'],['agency','Bemiddelaar'],['project','Project']],scope)+
    '<div data-scope="agency">'+select('Bemiddelaar','agency',[['','Kies een bemiddelaar'],...state.dash.agencies.map(a=>[a.id,a.name])],target)+'</div>'+
    '<div data-scope="project">'+select('Project','project',[['','Kies een project'],...state.dash.projects.map(p=>[p.id,p.name])],target)+'</div>';
}
function showRuleFields(f){
  for(const field of f.querySelectorAll('[data-scope]'))field.hidden=field.dataset.scope!==f.elements.scope.value;
  for(const field of f.querySelectorAll('[data-method]'))field.hidden=field.dataset.method!==f.elements.method.value;
  for(const field of f.querySelectorAll('[data-kind]'))field.hidden=!field.dataset.kind.split(',').includes(f.elements.kind.value);
}
function travelRuleLabel(rule){
  return travelMethods[rule.rule.method]+' · vanaf '+date(rule.from_day)+' '+rule.from_day.slice(0,4);
}
function removeTravelModal(id){
  const rule=operations.travel.find(item=>item.id===id);
  if(!rule)return;
  modal('Reisvergoedingsregel verwijderen',form('travel-rule-remove',
    '<input type="hidden" name="id" value="'+h(id)+'"><p><strong>'+h(scopeName(rule.scope,rule.target))+'</strong><br>'+h(travelRuleLabel(rule))+'</p>'+
    '<p>Eerder berekende reisvergoedingen blijven bewaard. Voor nieuwe berekeningen gebruikt de app een andere toepasselijke regel of de standaardinstelling.</p>'+
    '<div class="actions">'+btn('Annuleren','close')+'<button type="submit" class="btn danger">Regel verwijderen</button></div>'));
}
function travelModal(id){
  const saved=operations.travel.find(r=>r.id===id);
  const r=saved?.rule||{method:'route',own:0,fixed:0,round:0,direction:'up',cap:0,return:true,tiers:[]};
  modal(saved?'Reisregel bewerken':'Reisregel toevoegen',form('travel-rule',
    scopeFields(saved?.scope||'default',saved?.target,'default')+
    pair(fld('Ingangsdatum','from_day',saved?.from_day||today(),'type="date" required'),select('Methode','method',Object.entries(travelMethods),r.method))+
    '<div data-method="fixed">'+numberField('Vaste minuten per dag','fixed',r.fixed,0,1440)+'</div>'+
    '<div data-method="tier">'+memo('Staffel · afstand in km en minuten per enkele reis','tiers',r.tiers.map(t=>t.km+';'+t.minutes).join('\n'),'placeholder="0;0&#10;20;30&#10;40;45"')+'</div>'+
    pair(numberField('Eigen rekening per enkele reis (minuten)','own',r.own,0,1440),numberField('Maximum per dag (0 = onbeperkt)','cap',r.cap,0,1440))+
    pair(select('Afronding','round',[[0,'Op hele minuten'],[5,'5 minuten'],[15,'15 minuten'],[30,'30 minuten']],r.round),select('Richting','direction',[['up','Omhoog'],['down','Omlaag']],r.direction))+
    check('Heen- en terugreis vergoeden','return',r.return)+submit('Regel opslaan')));
  showRuleFields(overlay.querySelector('form'));
}
function recipientModal(id){
  const r=operations.report.recipients.find(item=>item.id===id);
  modal(r?'Ontvanger bewerken':'Ontvanger toevoegen',form('report-recipient',fld('E-mailadres','email',r?.email,'type="email" required'+(r?' readonly':''))+
    select('Gegevens van','agency',[['','Alle bemiddelaars'],...state.dash.agencies.map(a=>[a.id,a.name])],r?.agency_id||'')+submit('Ontvanger opslaan')));
}
function pushRuleModal(id){
  const saved=operations.rules.find(r=>r.id===id);
  const r=saved||{kind:'time',scope:'all',name:'',time:'17:30',elapsed:540,repeat:30,max:3,escalate:0,enabled:true,days:[1,2,3,4,5],quietFrom:'',quietTo:''};
  modal(saved?'Herinneringsregel bewerken':'Herinneringsregel toevoegen',form('push-rule',
    '<input type="hidden" name="id" value="'+h(id)+'">'+fld('Naam','name',r.name,'required')+
    select('Type','kind',Object.entries(reminderTypes),r.kind)+scopeFields(r.scope,r.target,'all')+
    '<div data-kind="time,missing">'+fld('Tijdstip','time',r.time,'type="time" required')+'</div>'+
    '<div data-kind="auto"><p class="muted">Sluit om 23:59. De uren tellen mee nadat een beheerder ze bevestigt.</p></div>'+
    '<div data-kind="missing"><p class="muted">Bij bereik per project gebruikt de app het laatst geregistreerde project.</p></div>'+
    '<div data-kind="elapsed">'+numberField('Na minuten ingeklokt','elapsed',r.elapsed,5,2880)+'</div>'+
    '<div data-kind="time,elapsed,missing">'+pair(numberField('Herhaal na (minuten)','repeat',r.repeat,5,1440),numberField('Maximum aantal','max',r.max,1,12))+
    numberField('Escaleren na aantal (0 = uit)','escalate',r.escalate,0,12)+
    pair(fld('Stille uren vanaf','quietFrom',r.quietFrom,'type="time"'),fld('Stille uren tot','quietTo',r.quietTo,'type="time"'))+'</div>'+
    '<fieldset class="days-field"><legend>Weekdagen</legend><div class="actions">'+weekdays.map((name,i)=>check(name.slice(0,2),'day'+(i+1),r.days.includes(i+1))).join('')+'</div></fieldset>'+
    check('Regel is actief','enabled',r.enabled)+'<div class="actions">'+submit('Regel opslaan')+(saved?btn('Verwijderen','push-rule-remove','small',null,id):'')+'</div>'));
  showRuleFields(overlay.querySelector('form'));
}
function subscriptionCard(){
  return card('Pushmeldingen op dit toestel',pad('<p class="muted">Op iPhone open je de app vanaf het beginscherm. Hiervoor is iOS 16.4 of nieuwer nodig.</p>'+
    '<div class="actions">'+(state.session?.pushKey?btn(pushRegistered?'Push uitschakelen':'Push inschakelen','subscription','small','bell'):'')+btn('Installatie-uitleg','install','small','phone')+'</div>'));
}
async function togglePush(){
  if(!state.session?.pushKey||!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))return install();
  const registration=await navigator.serviceWorker.ready;
  const existing=await registration.pushManager.getSubscription();
  if(existing){
    await api('push/unsubscribe',{endpoint:existing.endpoint});await existing.unsubscribe();
    pushRegistered=false;render();toast('Pushmeldingen uitgeschakeld.');return;
  }
  if(await Notification.requestPermission()!=='granted')throw new Error('Geef toestemming voor meldingen in de browserinstellingen.');
  const key=Uint8Array.from(atob(state.session.pushKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
  try{await api('push/subscribe',subscription.toJSON());}catch(error){await subscription.unsubscribe().catch(()=>{});throw error;}
  pushRegistered=true;render();toast('Pushmeldingen ingeschakeld.');
}
async function submitOperations(f,data){
  const checked=name=>f.elements[name].checked;
  switch(f.dataset.form){
    case 'invoice':await api('agency/invoices',{week:state.dash.week,user:data.user,minutes:data.hours===''?null:Math.round(Number(data.hours)*60)});break;
    case 'worker-rate':{
      const amount=data.amount.trim();
      if(amount&&!/^\d{1,6}(?:[,.]\d{1,2})?$/.test(amount))throw new Error('Vul een bedrag in met maximaal twee decimalen.');
      const cents=amount?Math.round(Number(amount.replace(',','.'))*100):null;
      await api('rates/save',{user:data.user,agency:data.agency,from_day:data.from_day,cents});break;
    }
    case 'invoice-import':{
      const rows=await readInvoiceFile(f.elements.file.files[0],state.dash.week);
      await api('agency/invoices',{week:state.dash.week,rows});break;
    }
    case 'week-sign':await api('agency/sign',{week:state.dash.week});break;
    case 'request-correction':
      await api('worker/correction',{...data,start:correctionInstant(data.start),stop:correctionInstant(data.stop)});
      await loadWorker();closeModal();render();toast('Correctie aangevraagd.');return;
    case 'correction-decide':await api('admin/correction',{id:data.id,approve:data.decision==='approve'});break;
    case 'travel-rule':{
      const tiers=data.method==='tier'?data.tiers.trim().split(/\r?\n/).map(line=>{
        const [km,minutes,extra]=line.split(';').map(v=>v.trim().replace(',','.'));
        if(!km||!minutes||extra!==undefined)throw new Error('Gebruik per staffelregel afstand;minuten.');
        return {km,minutes};
      }):[];
      await api('admin/travel',{...data,target:data[data.scope],return:checked('return'),tiers});break;
    }
    case 'report-config':await api('admin/report',{...data,weekday:Number(data.weekday),enabled:checked('enabled')});break;
    case 'report-recipient':await api('admin/recipient',data);break;
    case 'push-rule':await api('admin/push-rule',{...data,target:data[data.scope],enabled:checked('enabled'),days:weekdays.map((_,i)=>i+1).filter(day=>checked('day'+day))});break;
  }
  closeModal();
  if(state.tab==='settings')await refreshOperations();else await refreshDash();
  toast('Opgeslagen.');
}

const planningActive=()=>state.user?.role==='worker'?state.workerTab==='planning':state.tab==='planning';
const planningMonday=()=>state.planWeek||addDay(today(),-((new Date(today()).getUTCDay()+6)%7));
const planningDay=day=>longDate.format(new Date(day));
const planningHours=s=>s.starts&&s.ends?s.starts+' – '+s.ends:s.starts?'Vanaf '+s.starts:s.ends?'Tot '+s.ends:'Hele dag';
const planningUnread=messages=>messages.filter(m=>!m.seen);
function planningBoardDay(week=planningMonday()){
  const selected=state.planDay;
  if(selected&&selected>=week&&selected<=addDay(week,6))return selected;
  const now=today();
  return now>=week&&now<=addDay(week,6)?now:week;
}
let planningRequest=0;

async function refreshPlanning(day=planningMonday(),paint=true){
  const request=++planningRequest;
  const week=addDay(day,-((new Date(day).getUTCDay()+6)%7));
  if(state.user?.role==='worker'&&!state.online){
    const cached=state.worker?.cachedPlanning;
    state.planWeek=week;
    state.plan=cached?.week===week?cached:null;
    render();
    return;
  }
  const result=await api('planning?week='+encodeURIComponent(week));
  if(request!==planningRequest)return;
  state.plan=result;
  state.planWeek=result.week;
  if(state.user?.role==='worker'&&state.worker){
    state.worker.cachedPlanning=result;
    if(state.worker.planning)state.worker.planning.messages=result.messages;
    await persist();
  }
  if(paint)render();
}

function planningNotes(messages){
  const unread=planningUnread(messages||[]);
  if(!unread.length)return '';
  return '<section class="card plan-notices">'+pad('<div class="row spaced"><h2>Nieuwe planningsmeldingen</h2>'+
    btn('Markeer als gelezen','plan-read','small','check')+'</div>'+
    '<ul>'+unread.map(n=>'<li>'+h(planningDay(n.day))+' · '+(n.moved?'projectlocatie gewijzigd':n.changed?'planning gewijzigd':'planning gepubliceerd')+'</li>').join('')+'</ul>')+'</section>';
}

function workDrawingLink(shift){
  return shift.workDrawing?pdfAction('./api/work-drawing?shift='+encodeURIComponent(shift.id)+ownSuffix,'Werktekening bekijken'):'';
}
function planningPreview(data){
  const info=data.planning;
  if(!info)return '';
  const days=[today(),addDay(today(),1)];
  const unread=planningUnread(info.messages||[]).length;
  return '<section class="card plan-preview"><div class="card-title"><h2>Vandaag en morgen</h2>'+
    btn(unread?'Mijn planning ('+unread+')':'Mijn planning','plan-open','small','calendar')+'</div><div class="plan-near">'+days.map((day,i)=>{
      const list=info.shifts.filter(s=>s.day===day);
      return '<div class="plan-near-day"><h3>'+(i?'Morgen':'Vandaag')+' <small>'+h(date(day))+'</small></h3>'+
        (list.length?list.map(s=>'<div class="plan-near-shift"><strong>'+h(s.project_name)+'</strong><p>'+h(address(s))+'</p><small>'+h(planningHours(s))+'</small>'+workDrawingLink(s)+'</div>').join(''):'<p class="muted">Geen dienst gepland</p>')+'</div>';
    }).join('')+'</div></section>';
}

function hoursTabs(keys){
  const primary=['planning','week','notices','corrections'].filter(k=>keys.includes(k));
  const management=['directory','workers','agencies','projects','documents','settings'].filter(k=>keys.includes(k));
  const tab=k=>`<button type="button" class="btn" ${use('tab',k)} ${state.tab===k?'aria-current="page"':''}>${h(k==='week'?'Uren':tabs[k][0])}</button>`;
  return primary.map(tab).join('')+(management.length?`<details class="hours-management"><summary class="btn ${management.includes(state.tab)?'selected':''}">Beheer ▾</summary><div>${management.map(tab).join('')}</div></details>`:'');
}

function monthWeeks(week){
  const first=week.slice(0,7)+'-01';
  let start=addDay(first,-((new Date(first).getUTCDay()+6)%7));
  const month=new Intl.DateTimeFormat('nl-NL',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(first));
  let rows='';
  while(start<=first||start.slice(0,7)===first.slice(0,7)){
    const days=Array.from({length:7},(_,i)=>addDay(start,i));
    const {number,year}=weekNumber(start);
    rows+=`<button type="button" ${use('agenda-week',start)} aria-label="Week ${number} van ${year}, vanaf ${h(date(start))}" aria-pressed="${week===start}"><strong class="mini-week-number">${number}</strong>${days.map(d=>`<span class="${d===today()?'now ':''}${d.slice(0,7)!==first.slice(0,7)?'other':''}">${Number(d.slice(-2))}</span>`).join('')}</button>`;
    start=addDay(start,7);
  }
  return `<section class="agenda-box mini-month"><h3>${h(month)}</h3><div class="letters"><strong class="mini-week-number">Wk</strong>${['ma','di','wo','do','vr','za','zo'].map(x=>`<span>${x}</span>`).join('')}</div>${rows}</section>`;
}

function agendaView(data,picker){
  const week=data.week,days=Array.from({length:7},(_,i)=>addDay(week,i)),end=days[6];
  const byProject=state.planMode==='project';
  const projects=data.projects.filter(p=>p.from_day<=end&&(!p.to_day||p.to_day>=week));
  const workers=data.workers;
  const shifts=data.shifts.filter(s=>!s.removed), drafts=data.shifts.filter(s=>s.status==='draft').length;
  const projectMap=new Map(data.projects.map(p=>[p.id,p]));
  const color=id=>'pc'+((projectMap.get(id)?.color_index??0)%10);
  const mark=(item,project)=>project?`<i aria-hidden="true" class="project-mark ${color(item.id)}"></i>`:avatar(item.name);
  const total=(item,project)=>shifts.filter(s=>s[project?'project_id':'user_id']===item.id).length;
  function caption(item,project,side){
    const n=total(item,project);
    return `<small class="${n?'':'attention'}">${n?n+(n===1?' dienst':' diensten')+(side?' deze week':''):project?'Geen diensten deze week':'Nog niet ingepland'}</small>`;
  }
  const choices=byProject?workers:projects;
  const selected=choices.find(p=>p.id===(byProject?state.agendaWorker:state.agendaProject))||choices[0];
  if(byProject)state.agendaWorker=selected?.id;else state.agendaProject=selected?.id;
  const choiceList=choices.map(p=>`<button type="button" ${use('agenda-choice',p.id)} ${byProject?`draggable="true" data-plan-drag="worker" data-item="${h(p.id)}"`:''} aria-pressed="${p===selected}">${mark(p,!byProject)}<span><strong>${h(p.name)}</strong>${caption(p,!byProject,true)}</span><i class="choice-dot"></i></button>`).join('');
  const missing=(data.missingLocations||[]).filter(p=>p.from_day<=end&&(!p.to_day||p.to_day>=week)).map(p=>[p,'Project heeft nog geen projectlocatie.','Locatie aanmaken','agenda-location']);
  for(const u of state.dash.workers.filter(u=>!u.active&&!u.anonymized))missing.push([u,'Zzp’er staat op inactief.','Activeren','agenda-worker']);
  const blockers=missing.length?`<section class="agenda-box blockers"><h3>Nog niet in te plannen</h3>${missing.map(([p,msg,label,action])=>`<div><strong>${h(p.name)}</strong><small>${msg}</small>${btn(label,action,'subtle',null,p.id)}</div>`).join('')}</section>`:'';
  const rows=[...(byProject?projects:workers)];
  const ids=new Set(rows.map(p=>p.id));
  for(const s of shifts){
    const id=byProject?s.project_id:s.user_id;
    if(!ids.has(id)){rows.push({id,name:byProject?s.project_name:s.worker_name});ids.add(id);}
  }
  const counts=new Map();
  for(const s of shifts){const key=s.user_id+'|'+s.day;counts.set(key,(counts.get(key)||0)+1);}
  function cell(row,day){
    const items=shifts.filter(s=>s.day===day&&s[byProject?'project_id':'user_id']===row.id);
    const person=byProject?selected:row,project=byProject?projectMap.get(row.id):selected;
    const enabled=person&&workers.some(w=>w.id===person.id)&&project&&project.from_day<=day&&(!project.to_day||project.to_day>=day);
    const label=`${person?.name||'Zzp’er'} inplannen op ${planningDay(day)} voor ${project?.name||'project'}`;
    const blocks=items.map(s=>{
      const double=counts.get(s.user_id+'|'+day)>1, draft=s.status==='draft';
      const time=s.starts&&s.ends?s.starts+'–'+s.ends:s.starts||s.ends?planningHours(s):'hele dag';
      const detail=time+(draft?' · concept':'')+(double?' · dubbel':'');
      return `<button type="button" draggable="true" data-plan-drag="shift" data-item="${h(s.id)}" ${use('plan-edit',s.id)} aria-label="${h(s.worker_name+' · '+s.project_name+' · '+planningDay(day)+' · '+detail)}" class="agenda-shift ${color(s.project_id)} ${draft?'draft':''} ${double?'double':''}"><strong>${h(byProject?s.worker_name:s.project_name)}</strong><small>${h(detail)}</small></button>`;
    }).join('');
    return `<td class="${dayClass(day)}" data-agenda-row="${h(row.id)}" data-agenda-day="${day}" data-plan-drop=""><div>${blocks}<button type="button" class="agenda-plus ${items.length?'compact':''}" ${use('agenda-add')} aria-label="${h(label)}" ${enabled?'':'disabled'}>+</button></div></td>`;
  }
  const body=rows.map(r=>`<tr><th scope="row"><div>${mark(r,byProject)}<span>${h(r.name)}${caption(r,byProject,false)}</span></div></th>${days.map(day=>cell(r,day)).join('')}</tr>`).join('');
  const head=days.map((day,i)=>`<th scope="col" class="${dayClass(day)}"><small>${weekdays[i].slice(0,2).toUpperCase()}</small><b>${Number(day.slice(-2))}</b> ${h(date(day).split(' ').slice(1).join(' '))}</th>`).join('');
  const foot=days.map(day=>{const n=workers.filter(w=>counts.has(w.id+'|'+day)).length;return `<td><strong>${n} van ${workers.length}</strong><small>${workers.length===0?'Geen actieve zzp’ers':n===workers.length?'iedereen ingepland':(workers.length-n)+' vrij'}</small></td>`}).join('');
  const tools=`<div class="agenda-actions">${btn('Vandaag','agenda-week','',null,today())}${picker}${btn('Dienst toevoegen','plan-add','','plus')}${btn('Week kopiëren','plan-copy','','calendar')}<div class="publish-state ${drafts?'pending':''}">${drafts?drafts+(drafts===1?' concept':' concepten'):'Alles gepubliceerd'} <button class="btn primary" ${use('plan-publish')} ${drafts?'':'disabled'}>Publiceren</button></div></div>`;
  return `<section class="agenda">${heading('Planning',date(week)+' t/m '+date(end)+' '+end.slice(0,4),tools)}<div class="agenda-mode"><div>${['worker','project'].map((key,i)=>`<button class="btn" ${use('plan-board-mode',key)} aria-pressed="${i===Number(byProject)}">${i?'Per project':'Per zzp’er'}</button>`).join('')}</div><p>Kies links een ${byProject?'zzp’er':'project'} en klik op een dag om in te plannen. Klik op een dienst om hem te wijzigen.</p></div><div class="agenda-layout"><aside>${monthWeeks(week)}<section class="agenda-box agenda-choices"><h3>${byProject?'Zzp’er inplannen':'Inplannen op project'}</h3><p>Gekozen: ${h(selected?.name||'—')}</p>${choiceList}</section>${blockers}</aside><div class="agenda-main"><div class="agenda-scroll" tabindex="0" aria-label="Weekrooster"><table><thead><tr><th scope="col">${byProject?'Project':'Zzp’er'}</th>${head}</tr></thead><tbody>${body||`<tr><td colspan="8">${byProject?'Geen projecten met een projectlocatie deze week.':'Geen actieve zzp’ers.'}</td></tr>`}</tbody><tfoot><tr><th>Bezetting<small>zzp’ers met een dienst</small></th>${foot}</tr></tfoot></table></div><div class="agenda-legend"><span>gepubliceerd</span><span>concept, nog niet zichtbaar voor de zzp’er</span><span>dubbel ingepland op dezelfde dag</span></div></div></div></section>`;
}

function dayClass(day){return day===today()?'current-day':[0,6].includes(new Date(day).getUTCDay())?'weekend':'';}

function shiftDialog(s){
  const options=state.plan.projects.filter(p=>p.id===s.project_id||(p.from_day<=s.day&&(!p.to_day||p.to_day>=s.day)));
  if(!options.some(p=>p.id===s.project_id))options.unshift({id:s.project_id,name:s.project_name});
  const draft=s.status==='draft';
  const selector=options.map(p=>`<label class="agenda-option"><i class="project-mark pc${(p.color_index??0)%10}"></i>${h(p.name)}<input type="radio" name="project" value="${h(p.id)}" ${p.id===s.project_id?'checked':''}></label>`).join('');
  modal('Dienst wijzigen',form('plan-save',`<p>${h(s.worker_name)} · ${h(new Intl.DateTimeFormat('nl-NL',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(s.day)))} ${badge(draft?'Concept':'Gepubliceerd',draft?'orange':'green')}</p><input type="hidden" name="id" value="${h(s.id)}"><input type="hidden" name="workers" value="${h(s.user_id)}"><input type="hidden" name="days" value="${s.day}"><fieldset class="agenda-options"><legend>Project</legend>${selector}</fieldset>${pair(fld('Begintijd','starts',s.starts,'type="time"'),fld('Eindtijd','ends',s.ends,'type="time"'))}<small>Tijden zijn optioneel. Zonder tijden geldt de dienst voor de hele dag.</small><div class="actions">${btn('Verwijderen','agenda-remove','agenda-remove',null,s.id)}${btn('Annuleren','close')}${submit('Opslaan als concept')}</div>`));
  overlay.querySelector('.modal').classList.add('agenda-dialog');
}

async function agendaPlace(cell,drag){
  if(!cell||!state.plan||state.user.role!=='admin')return;
  const {agendaDay:day,agendaRow:row}=cell.dataset;
  const byProject=state.planMode==='project';
  const shift=drag?.type==='shift'?state.plan.shifts.find(s=>s.id===drag.id&&!s.removed):null;
  if(drag?.type==='shift'&&!shift)return;
  const project=byProject?row:state.agendaProject;
  const worker=byProject?(drag?.type==='worker'?drag.id:shift?.user_id||state.agendaWorker):row;
  if(!project||!worker||!state.plan.projects.some(p=>p.id===project&&p.from_day<=day&&(!p.to_day||p.to_day>=day))||!state.plan.workers.some(w=>w.id===worker))return;
  if(state.plan.shifts.some(s=>!s.removed&&s.user_id===worker&&s.project_id===project&&s.day===day))return;
  const request={week:state.plan.week,project,days:[day],workers:[worker],starts:shift?.starts||'',ends:shift?.ends||''};
  if(shift)return sendPlanning('save',{...request,id:shift.id});
  if(drag)return sendPlanning('save',request);
  await api('planning/save',{...request,force:true,quick:true});
  await refreshPlanning();
  root.querySelector('[data-agenda-day="'+day+'"][data-agenda-row="'+CSS.escape(row)+'"] .agenda-plus')?.focus({preventScroll:true});
}

function planningView(){
  const admin=state.user.role==='admin';
  const worker=state.user.role==='worker';
  const week=planningMonday(),{number,year}=weekNumber(week);
  const picker='<div class="week" role="group" aria-label="Weekkiezer">'+ibtn('Vorige week','plan-shift','left','-7')+
    '<button type="button" class="btn week-select" aria-haspopup="dialog" '+use('week-pick')+'>Week '+number+' · '+year+icon('calendar')+'</button>'+
    ibtn('Volgende week','plan-shift','right','7')+'</div>';
  const title=worker?'Mijn planning':'Planning';
  const headingHtml=heading(title,date(week)+' t/m '+date(addDay(week,6)),picker);
  const data=state.plan;
  if(admin&&data)return agendaView(data,picker);
  const cached=(state.worker?.planning?.shifts||[]).filter(s=>s.day>=week&&s.day<=addDay(week,6));
  if(worker&&!state.online&&!data&&!cached.length)return headingHtml+empty('Deze week is offline niet beschikbaar.');
  if(!data&&!worker)return headingHtml+empty('Planning laden…');
  const shifts=data?.shifts||cached;
  const cells=Array.from({length:7},(_,i)=>{
    const day=addDay(week,i);
    const items=shifts.filter(s=>s.day===day);
    const label=day===today()?'<small class="plan-today-label">Vandaag</small>':'';
    return '<section class="plan-day'+(day===today()?' today':'')+'"><div class="plan-day-title"><div><h3>'+weekdays[i]+'</h3><small>'+h(date(day))+'</small></div>'+label+'</div>'+
      '<div class="plan-day-shifts">'+(items.length?items.map(s=>planningShift(s,admin,worker)).join(''):'<p class="plan-empty">Geen diensten</p>')+'</div></section>';
  }).join('');
  const inbox=worker?planningNotes(data?.messages||state.worker?.planning?.messages):'';
  return headingHtml+'<div class="stack">'+inbox+(worker&&!state.online&&!data?'<p class="muted">Je ziet de laatst opgehaalde diensten voor vandaag en morgen.</p>':'')+
    '<div class="plan-grid'+(worker?' plan-grid-worker':'')+'">'+cells+'</div></div>';
}

function planningShift(s,admin,worker){
  const label=s.removed?'Te verwijderen':s.status==='draft'?'Concept':'Gepubliceerd';
  const content='<small class="plan-hours">'+h(planningHours(s))+'</small><strong>'+h(s.project_name)+'</strong>'+
    (worker?'<p class="muted">'+h(address(s))+'</p>':'<p>'+h(s.worker_name)+'</p>')+
    (worker?workDrawingLink(s):'')+(admin?badge(label,s.status==='draft'?'orange':'green'):'');
  return admin?'<button type="button" class="plan-shift '+(s.status==='draft'?'draft':'')+'" '+use('plan-edit',s.id)+'>'+content+'</button>'
    :'<article class="plan-shift">'+content+'</article>';
}

function sameWeekChoices(week){
  return weekdays.map((name,i)=>[addDay(week,i),name+' '+date(addDay(week,i))]);
}

function planCheck(name,value,label,checked=false){
  return '<label class="check"><input type="checkbox" name="'+name+'" value="'+h(value)+'" '+(checked?'checked':'')+'>'+h(label)+'</label>';
}

function planningEdit(id){
  const s=state.plan.shifts.find(item=>item.id===id);
  if(s?.removed){
    modal('Verwijdering in concept',pad('<p>De dienst van '+h(s.worker_name)+' bij '+h(s.project_name)+' blijft zichtbaar tot je de week publiceert.</p>'+
      btn('Verwijdering terugdraaien','plan-undo','primary',null,id)));
    return;
  }
  if(s)return shiftDialog(s);
  const {workers,projects,week}=state.plan;
  const days=sameWeekChoices(week);
  const personOptions=workers.map(u=>[u.id,u.name]);
  const projectOptions=projects.map(p=>[p.id,p.name]);
  const workerPicker='<fieldset class="plan-fields"><legend>Zzp’ers</legend><div class="plan-worker-options">'+(personOptions.length?personOptions.map(([value,name])=>planCheck('workers',value,name)).join(''):'<p class="muted">Geen actieve zzp’ers</p>')+'</div></fieldset>';
  const dayPicker='<fieldset class="plan-fields"><legend>Dagen</legend><div class="plan-options">'+days.map(([value,label])=>planCheck('days',value,label,value===planningBoardDay(week))).join('')+'</div></fieldset>';
  modal('Diensten inplannen',form('plan-save',workerPicker+
    select('Project','project',[['','Kies een project'],...projectOptions],state.requestedProject||'')+dayPicker+
    pair(fld('Begintijd (optioneel)','starts','','type="time"'),fld('Eindtijd (optioneel)','ends','','type="time"'))+
    '<div class="actions">'+submit('Opslaan als concept')+'</div>'));
}

function planningCopyModal(){
  modal('Week kopiëren',form('plan-copy','<p>Kopieer de diensten naar dezelfde weekdagen in een andere week. De kopieën worden concepten. Bestaande diensten blijven staan.</p>'+
    fld('Kies een datum in de doelweek','target',addDay(planningMonday(),7),'type="date" required')+submit('Kopieer als concept')));
}

function planningPublishModal(){
  const {number,year}=weekNumber(planningMonday());
  const removed=state.plan.shifts.filter(s=>s.removed).map(s=>'<div>'+h(s.worker_name+' · '+date(s.day)+' · '+s.project_name)+' '+btn('Verwijdering terugdraaien','plan-undo','small',null,s.id)+'</div>').join('');
  modal('Week '+number+' · '+year+' publiceren',form('plan-publish',removed+'<p>Zzp’ers en bemiddelaars zien daarna de gepubliceerde diensten. Bij een gewijzigde projectlocatie geldt de pushvoorkeur van de zzp’er.</p>'+submit('Publiceer week')));
}

function planningCancelModal(id){
  const shift=state.plan.shifts.find(s=>s.id===id);
  if(!shift)return;
  modal('Dienst verwijderen',form('plan-cancel','<input type="hidden" name="id" value="'+h(id)+'">'+
    '<p>'+h(shift.worker_name)+' · '+h(shift.project_name)+' · '+h(planningDay(shift.day))+'</p>'+
    '<p>Een gepubliceerde dienst verdwijnt bij de volgende publicatie.</p>'+submit('Verwijderen')));
}

function planningReasonModal(projects,actual){
  modal('Afwijken van planning',form('plan-reason',
    '<p><strong>Gepland</strong> '+h(projects.join(', '))+(actual?'<br><strong>Gekozen</strong> '+h(actual):'')+'</p>'+
    memo('Waarom start je op een ander project?','reason','','required minlength="3" maxlength="400"')+
    submit('Synchroniseren')));
}

function planningPreferenceCard(preferences){
  if(!preferences)return '';
  return card('Planningsmeldingen',pad(form('plan-preferences',
    '<p class="muted">Krijg een pushmelding als een gepubliceerde dienst naar een andere projectlocatie verhuist.</p>'+
    check('Push bij gewijzigde projectlocatie','enabled',preferences.enabled)+
    numberField('Aantal dagen vooruit','days',preferences.days,0,365)+
    '<small>0 betekent alleen vandaag. Zet ook pushmeldingen aan op dit toestel.</small>'+submit('Voorkeur opslaan'))));
}

let pendingPlacement;
function moveApproval(request,details){
  const {previous,destination,originProject,destinationProject,worker}=details;
  pendingPlacement={...request,move:{from:previous.project_id,to:destination.project_id,day:previous.day,worker:previous.user_id,toDay:destination.day,toWorker:destination.user_id}};
  const person=state.plan?.workers?.find(w=>w.id===destination.user_id)?.name;
  const changedPerson=previous.user_id!==destination.user_id&&person;
  const summary='<p><strong>'+h(worker)+'</strong> · '+h(planningDay(previous.day))+
    (previous.day!==destination.day?'<br>Nieuwe dag '+h(planningDay(destination.day)):'')+
    (changedPerson?'<br>Nieuwe zzp’er '+h(person):'')+'</p>';
  modal('Verplaatsing bevestigen',form('plan-confirm-move',summary+
    '<div class="board-move"><div><small>Van</small><strong>'+h(originProject.name)+'</strong><p>'+h(address(originProject))+'</p></div>'+
    '<div><small>Naar</small><strong>'+h(destinationProject.name)+'</strong><p>'+h(address(destinationProject))+'</p></div></div>'+
    '<p class="muted">De wijziging wordt zichtbaar na publicatie. De zzp’er ontvangt een pushmelding als de dienst binnen de gekozen termijn valt.</p>'+
    '<div class="actions">'+submit('Ja, verplaatsen')+btn('Annuleren','close','subtle')+'</div>'));
}
let boardDrag;
function clearBoardDrag(){
  boardDrag=null;
  for(const node of root.querySelectorAll('.board-over,.board-dragging'))node.classList.remove('board-over','board-dragging');
}
document.addEventListener('dragstart',event=>{
  const source=event.target.closest('[data-plan-drag]');
  if(!source||!event.dataTransfer)return;
  boardDrag={type:source.dataset.planDrag,id:source.dataset.item};
  event.dataTransfer.effectAllowed='move';
  event.dataTransfer.setData('text/plain','MSGroup planning');
  source.classList.add('board-dragging');
});
document.addEventListener('dragover',event=>{
  const target=event.target.closest('[data-plan-drop]');
  if(!boardDrag||!target)return;
  event.preventDefault();
  event.dataTransfer.dropEffect='move';
  for(const node of root.querySelectorAll('.board-over'))if(node!==target)node.classList.remove('board-over');
  target.classList.add('board-over');
});
document.addEventListener('dragleave',event=>{
  const target=event.target.closest('[data-plan-drop]');
  if(target&&!target.contains(event.relatedTarget))target.classList.remove('board-over');
});
document.addEventListener('dragend',clearBoardDrag);
document.addEventListener('drop',event=>{
  const target=event.target.closest('[data-plan-drop]');
  if(!boardDrag||!target)return;
  event.preventDefault();
  const placement={...boardDrag};
  clearBoardDrag();
  void agendaPlace(target,placement).catch(handleError);
});

async function submitPlanning(f,data){
  const command=f.dataset.form.slice(5);
  const request={...data,week:planningMonday()};
  if(command==='save'){
    const values=new FormData(f);
    request.workers=values.getAll('workers');
    request.days=values.getAll('days');
    if(request.id){
      request.saveDraft=true;
      const previous=state.plan.shifts.find(s=>s.id===request.id);
      if(previous&&previous.project_id!==request.project){
        request.move={from:previous.project_id,to:request.project,day:previous.day,worker:previous.user_id,toDay:previous.day,toWorker:previous.user_id};
      }
    }
  }
  return sendPlanning(command,request,f);
}

async function sendPlanning(command,request,f){
  const force=JSON.stringify(request);
  let result;
  try{
    result=await api('planning/'+command,{...request,force:f?.dataset.overlap===force});
  }catch(error){
    if(error.code==='planning-confirm-move')return moveApproval(request,error);
    if(error.code!=='planning-overlap')throw error;
    const conflict=error.conflicts.map(c=>c.worker+' op '+date(c.day)+' bij '+c.project).join('; ');
    if(!f){
      pendingPlacement=request;
      modal('Overlappende dienst',form('plan-confirm-move','<p>Deze dienst overlapt met '+h(conflict)+'.</p>'+
        '<div class="actions">'+submit('Toch indelen')+btn('Annuleren','close','subtle')+'</div>'));
      overlay.querySelector('form').dataset.overlap=force;
      return;
    }
    f.dataset.overlap=force;
    f.querySelector('[type="submit"]').textContent=command==='copy'?'Toch kopiëren':request.move?'Toch verplaatsen':'Toch opslaan';
    throw new Error('Deze diensten overlappen met '+conflict+'. Kies andere tijden of ga toch door.');
  }
  pendingPlacement=null;
  closeModal();
  await refreshPlanning(result.week||planningMonday());
  if(command==='copy')toast(result.count+' gekopieerd'+(result.skipped?', '+result.skipped+' overgeslagen':'')+'.');
  else if(command==='save')toast(result.count?'Concept opgeslagen.':'Deze diensten staan al in de planning.');
  else if(command==='publish')toast(result.count?'Planning gepubliceerd.':'Er waren geen conceptwijzigingen.');
  else toast('Dienst bijgewerkt.');
}

if('serviceWorker' in navigator)void navigator.serviceWorker.register('./sw.js').catch(()=>{});
void startApp();
