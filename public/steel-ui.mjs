import {reminderKinds,offerMailHtml,mailText} from './offer-mail.mjs';
import {showOfferDetail} from './offer-dialog.mjs';
import {initialOfferView,nextOfferSort,offerRow,offersShell,archiveSections,renderOfferResults,offerLink} from './offers-overview.mjs';

const escape=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format((c||0)/100);
const offerDate=j=>j.movedAt??j.registeredAt??j.offerCreated??j.created;
const formatDate=new Intl.DateTimeFormat('nl-NL',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Amsterdam'});
const ratio=(part,total)=>total?part+' / '+total+' ('+Math.round(part*100/total)+'%)':'—';
const hours=m=>new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format((m||0)/60);
const roles=['verkoper','calculator','projectleider','bedrijfsbeheerder'];
const perms=['aanvragen','calculeren','verzenden','gunnen','plannen','melding'];
const option=(id,name,selected)=>'<option value="'+escape(id)+'" '+(String(id)===String(selected)?'selected':'')+'>'+escape(name)+'</option>';
const btn=(value,label)=>'<button class="button secondary small" '+(value==='catalog'?'formnovalidate':'')+' name="action" value="'+value+'">'+label+'</button>';
const hidden=(key,val)=>'<input type="hidden" name="'+key+'" value="'+escape(val)+'">';
const field=(label,key,value='',type='text',extra='required')=>'<label>'+label+'<input '+extra+' type="'+type+'" name="'+key+'" value="'+escape(value)+'"></label>';
const routeLabels={smtp:'Eigen mailserver (SMTP)',service:'Verzenddienst (geverifieerd domein)',graph:'Microsoft 365 van MS Group'};
const securityLabels={starttls:'STARTTLS (poort 587)',tls:'Directe TLS (poort 465)',geen:'Geen versleuteling'};
const checks=(key,choices,enabled)=>choices.map(([id,n])=>'<label class="tick"><input type="checkbox" name="'+escape(key)+'" value="'+escape(id)+'" '+(enabled.includes(id)?'checked':'')+'>'+escape(n)+'</label>').join('');
const stylesheet=`:host{display:block;color:#112d3c;font:14px/1.45 Inter,system-ui,sans-serif}:host([view=lead]){display:inline-block}article,section.card{padding:18px;border:1px solid #d5e0ed;background:white;border-radius:14px;margin:12px 0}article h3,h2,h3,h4,p{margin:0 0 8px}article p{color:#40566a}.grid,.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:end}.grid>*{flex:1 1 155px}.grid label{margin:0}.tick{display:inline-flex!important;align-items:center;gap:5px;margin:3px 12px 3px 0!important}.tick input{width:auto}.muted{color:#475d6f}label{display:block;font-weight:600;margin:8px 0}input,select,textarea{display:block;padding:8px;width:100%;border:1px solid #b6c8dd;border-radius:6px;color:#183346;background:#fff}button{cursor:pointer}.actions button{margin:5px 0}summary{cursor:pointer;font-weight:650}fieldset{border:1px solid #d4dfeb;margin:8px 0;border-radius:8px}.alert{background:#fff1d2;padding:12px;border-radius:9px;color:#614800}#message:empty{display:none}#message{padding:8px 12px;background:#edf3ff;border-radius:6px;margin:8px 0}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:7px}.scroll{overflow:auto}form{margin:7px 0}.stats strong{font-size:20px;display:block}details>div{padding:9px 0}.button{white-space:normal}`;
let draft=null;
const followupStyles=`
.followup{max-width:56rem}.followup ul{padding:0;list-style:none;margin:12px 0}.followup li{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0;border-bottom:1px solid #d5e0ed}.followup li:first-child{border-top:1px solid #d5e0ed}.followup li label{margin:0}.followup p{color:#475d6f;margin:4px 0 8px}.followup .term{display:flex;align-items:center;gap:8px}.followup input{box-sizing:border-box;width:5rem}.followup button{margin-top:8px}@media(max-width:400px){.followup li{align-items:flex-start;flex-direction:column;gap:4px}}
`;
const projectStyles=`
.projects-page .offers-header { flex-wrap: wrap; }
.projects-page .offers-header h1 { margin: 0; }
.projects-page article { background: white; border: 1px solid var(--offer-border); border-radius: 10px; padding: 18px 20px; margin: 0 0 12px; }
.projects-page article h3 { font: 700 20px/1.25 "Space Grotesk", Inter, sans-serif; overflow-wrap: anywhere; }
.projects-page article[hidden] { display: none; }
.projects-page .offers-tabs { flex-wrap: wrap; }
.projects-page .offers-filters :is(label,input,select) { max-width: 100%; }
.projects-page .offers-filters input[type=search] { width: 264px; }
.projects-page article p { color: var(--offer-muted); }
.projects-page details { margin-top: 14px; border-top: 1px solid var(--offer-border); }
.projects-page summary { color: var(--offer-accent); padding-top: 12px; }
.projects-page form :is(input,select) { min-height: 44px; border: 1px solid #cdd4df; border-radius: 8px; }
.projects-page form .offers-primary { margin-top: 12px; }
.projects-page summary:focus-visible { outline: 2px solid var(--offer-accent); outline-offset: 3px; }
`;
function cacheKey(el){return ['viewer','view','company','lead'].map(k=>el.getAttribute(k)||'').join(':');}
class SteelWorkspace extends HTMLElement{
  constructor(){super();this.attachShadow({mode:'open'});}
  connectedCallback(){
    this.key=cacheKey(this);this.view=this.getAttribute('view');this.cid=this.getAttribute('company')||'';
    this.isOfferPage=['offers','archive'].includes(this.view);
    this.preparation=JSON.parse(this.dataset.preparationOffer||'null');
    if(this.preparation)this.offerDialogId='new';
    this.offerView=initialOfferView();
    if(this.view==='archive')Object.assign(this.offerView,{archive:true,reason:'',sort:'number',direction:'desc'});
    const projects=this.view==='projects';
    this.projectFilters={company:'',query:'',status:'all',sort:'name'};
    this.shadowRoot.innerHTML='<link rel="stylesheet" href="/styles.css">'+(this.isOfferPage||projects?'<link rel="stylesheet" href="/offers-overview.css">':'')+'<style>'+stylesheet+(this.view==='offer-settings'?followupStyles:'')+(projects?projectStyles:'')+'</style><div id="body"></div><p id="message" aria-live="polite"></p>';
    this.shadowRoot.addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();void this.submit(e.target,e.submitter);});
    this.shadowRoot.addEventListener('change',e=>{e.stopPropagation();if(e.target.dataset.projectFilter){this.projectFilters[e.target.dataset.projectFilter]=e.target.value;this.filterProjects();return;}if(e.target.name==='chooseCompany'){this.cid=e.target.value;this.pickedUser=null;this.catalog=null;this.draw();}if(e.target.dataset.senderRoute!==undefined){this.senderRoute=e.target.value;this.draw();return;}if(e.target.name==='chooseUser'){this.pickedUser=e.target.value;this.draw();const details=this.shadowRoot.querySelector('[name="chooseUser"]')?.closest('details');if(details)details.open=true;}
      const filter={offerCompanyFilter:'companyId',offerPriorityFilter:'priority',offerRequestFilter:'requestType',offerDensity:'density',offerReasonFilter:'reason',archiveFrom:'from',archiveTo:'to'}[e.target.name];
      if(this.isOfferPage&&filter){this.offerView[filter]=e.target.value;if(filter==='companyId')this.draw();else this.drawOfferResults();}
      if(e.target.name==='reminderCompany'){
        this.reminderCompany=e.target.value;
        const target=this.shadowRoot.querySelector('[data-reminder-editor]');
        target.innerHTML=this.reminderForm();this.updateMailPreview(target.querySelector('form'));
      }
      if(e.target.closest('[data-mail-profile]'))this.updateMailPreview(e.target.form);
      if(e.target.name==='customerId'&&this.isOfferPage&&!e.target.closest('.offer-detail'))this.reflectOfferCustomer(e.target.form);
    });
    this.shadowRoot.addEventListener('input',e=>{
      if(e.target.closest('[data-mail-profile]'))this.updateMailPreview(e.target.form);
      if(e.target.name==='projectQuery'){this.projectFilters.query=e.target.value;this.filterProjects();return;}
      if(this.isOfferPage&&e.target.name==='offerQuery'){this.offerView.query=e.target.value;this.drawOfferResults();}
      else this.editing=true;
    });
    this.shadowRoot.addEventListener('click',e=>{e.stopPropagation();if(this.onSenderClick(e))return;const tab=e.target.closest('[data-project-status]');if(tab){this.projectFilters.status=tab.dataset.projectStatus;this.filterProjects();}if(this.isOfferPage)this.offerClick(e);});
    void this.load();
  }
  disconnectedCallback(){
    if(!this.editing||!this.isConnected&&this.busy)return;
    const active=this.shadowRoot.activeElement;
    draft={key:this.key,values:[...this.shadowRoot.querySelectorAll('input:not([type=hidden]),textarea,select')].map(e=>[e.name,e.value,e.checked]),open:[...this.shadowRoot.querySelectorAll('details')].map(e=>e.open),focus:active?.name,cid:this.cid,user:this.pickedUser,reminderCompany:this.reminderCompany,projectFilters:this.projectFilters,at:Date.now()};
  }
  async api(path,body){
    const r=await fetch('/api/'+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'content-type':'application/json','x-csrf-token':this.csrf}:{},body:body?JSON.stringify(body):undefined});
    const result=await r.json();if(!r.ok)throw Error(result.error||'Verzoek mislukt.');return result;
  }
  msg(s){(this.shadowRoot.querySelector('dialog[open] [data-offers-message]')||this.shadowRoot.querySelector('#message')).textContent=s;}
  async load(){
    try{
      const [session,state]=await Promise.all([this.api('session'),this.api(this.isOfferPage?'steel/state?view=offers':'steel/state')]);if(!this.isConnected)return;
      if(!session.authenticated||session.user.id!==this.getAttribute('viewer'))throw Error('Meld je opnieuw aan.');
      this.csrf=session.csrfToken;this.data=state;
      const d=draft?.key===this.key&&Date.now()-draft.at<60000?draft:null;
      if(d){this.cid=d.cid;this.pickedUser=d.user;this.reminderCompany=d.reminderCompany;if(d.projectFilters)this.projectFilters=d.projectFilters;}
      this.draw();
      if(d){const controls=[...this.shadowRoot.querySelectorAll('input:not([type=hidden]),textarea,select')];controls.forEach((c,i)=>{const a=d.values[i];if(c.name===a?.[0]){c.value=a[1];c.checked=a[2];}});this.shadowRoot.querySelectorAll('details').forEach((el,i)=>el.open=!!d.open[i]);this.editing=true;draft=null;this.updateMailPreview(this.shadowRoot.querySelector("[data-mail-profile]"));}
    }catch(e){if(this.isConnected)this.msg(e.message);}
  }
  draw(){
    const d=this.data,view=this.view;
    const companies=d.companies.filter(c=>view==='calculator'?c.allowed.includes('calculeren'):view==='settings'?d.admin:view==='hours'||view==='dashboard'||view==='lead'||Object.hasOwn(c,'threshold'));
    if(!companies.some(c=>c.id===this.cid))this.cid=companies[0]?.id||'';
    const co=companies.find(c=>c.id===this.cid);
    this.co=co;let html='';
    const choose=companies.length>1?'<label>Bedrijf<select name="chooseCompany">'+companies.map(c=>option(c.id,c.name,this.cid)).join('')+'</select></label>':'';
    const jobs=d.jobs.filter(j=>j.company===this.cid);
    if(view==='lead')html=co?.allowed.includes('aanvragen')?'<form>'+btn('request','Staalcalculatie aanvragen')+'</form>':'';
    if(view==='calculator'){
      const visible=d.jobs.filter(j=>(j.lead||!j.sentCalc)&&companies.some(c=>c.id===j.company));
      html=visible.length?'<details><summary>Staalcalculaties uit leads ('+visible.length+')</summary>'+this.jobCards(visible,true)+'</details>':'';
    }
    if(view==='archive'&&this.archiveSection==='completed'){
      this.shadowRoot.querySelector('#body').innerHTML='<section class="offers-page"><header class="offers-header"><h1>Archief</h1></header>'+archiveSections('completed')+'<div class="offers-table-frame"><p class="offers-empty">Er zijn nog geen afgeronde projecten.</p></div></section>';
      return;
    }
    // Zonder toegewezen calculatiebedrijf is er niets te tonen; zeg dat erbij.
    if(!companies.length&&['offers','archive','projects'].includes(view)){
      this.shadowRoot.querySelector('#body').innerHTML='<section class="offers-page"><header class="offers-header"><h1>'+
        (view==='projects'?'Projecten':view==='archive'?'Archief':'Offertes')+'</h1></header><div class="offers-table-frame">'+
        '<p class="offers-empty">Je bent nog niet toegewezen aan een bedrijf om voor te calculeren. Vraag je hoofdbeheerder om toegang bij Beheer → Gebruikers.</p></div></section>';
      return;
    }
    if(this.isOfferPage){
      this.drawOffers(companies);
      return;
    }
    if(view==='projects'){
      this.drawProjects(companies);
      return;
    }
    if(view==='hours'&&co)html=choose+'<a class="button secondary" href="/uren/bedrijf/'+encodeURIComponent(co.id)+'/index.html" target="_blank" rel="noopener">Open Uren voor staalprojecten</a>';
    if(view==='offer-settings'&&d.firstFollowup){
      const rules=[
        ['Aanbesteding','Eerste contact na verzending van de offerte.','aanbesteding',d.firstFollowup.aanbesteding],
        ['Opdracht','Eerste contact na verzending van de offerte.','opdracht',d.firstFollowup.opdracht],
        ['DV-upsell','Belafspraak voor doorvoeringen zodra de ST-offerte een project wordt.','upsellDays',d.upsellDays]
      ];
      html='<section class="card followup"><h1>Offertes</h1><h2>Opvolgtermijnen</h2><form><ul>'+rules.map(([title,description,key,value])=>
        '<li><div><label for="days-'+key+'">'+title+'</label><p>'+description+'</p></div><div class="term"><input id="days-'+key+'" aria-label="Termijn '+title+' in kalenderdagen" type="number" name="'+key+'" min="0" max="3650" step="1" '+(key==='upsellDays'?'required':'')+' value="'+escape(value??'')+'"> dagen</div></li>'
      ).join('')+'</ul><p>Termijnen zijn in kalenderdagen. Laat Aanbesteding of Opdracht leeg om de eerste contactdatum zelf te plannen.</p>'+btn('firstFollowup','Opslaan')+'</form></section>';
    }
    if(view==='offer-settings'&&d.mailCompanies?.length){
      if(!d.mailCompanies.some(c=>c.id===this.reminderCompany))this.reminderCompany=d.mailCompanies[0].id;
      html+='<section class="card followup"><h2>Automatische herinneringen en e-mailopmaak</h2><label>Bedrijf<select name="reminderCompany" aria-label="Bedrijf">'+d.mailCompanies.map(c=>option(c.id,c.name,this.reminderCompany)).join('')+'</select></label><div data-reminder-editor>'+this.reminderForm()+'</div></section>';
    }
    if(view==='offer-settings'&&d.mailCompanies?.length){
      html+='<section class="card followup"><h2>Offertenummers per bedrijf</h2>'+d.mailCompanies.filter(c=>c.series).map(c=>{
        const s=c.series;
        return '<details><summary>'+escape(c.name)+'</summary><form>'+hidden('company',c.id)+hidden('seriesKey',s.key)+hidden('originalNext',s.next)+hidden('originalFormats',JSON.stringify(s.formats))+
          field('Volgend volgnummer','next',s.next,'number','required min="1" max="999999999"')+
          '<label>Nummerformaten (één per regel)<textarea name="formats" required>'+escape(s.formats.join('\n'))+'</textarea></label><p>De eerste regel geldt voor nieuwe trajecten. Gebruik {0000} voor het volgnummer en eventueel {jaar} en {type}.</p>'+
          btn('saveOfferSeries','Nummering opslaan')+'</form></details>';
      }).join('')+'</section>';
    }
    if(view==='offer-settings'&&d.senders)html+=this.sendersCard();
    if(view==='settings'&&d.admin&&co)html='<section class="card"><h2>Staaltraject</h2>'+choose+this.settings(co)+'</section>';
    if(view==='dashboard'){
      const scope=this.getAttribute('scope')||'',list=companies.filter(c=>Object.hasOwn(c,'threshold')&&(!scope||c.id===scope));
      const alerts=d.jobs.filter(j=>j.alert&&!j.handled&&list.some(c=>c.id===j.company));
      html='<section class="card"><h2>Staaltraject</h2>'+alerts.map(j=>'<div class="alert"><strong>Urenbudgetgrens bereikt · '+escape(j.name)+'</strong><p>'+hours(j.used)+' van '+hours(j.minutes)+' uur bij '+escape(companies.find(c=>c.id===j.company)?.name)+'</p><form>'+hidden('job',j.id)+hidden('company',j.company)+field('Afhandelnotitie','note')+btn('handle','Afhandelen')+'</form></div>').join('')+((d.reports||[]).length?'<div class="scroll"><table><caption>Staaloffertes sinds de start van het staaltraject. Iedere aanbesteding telt één keer.</caption><thead><tr><th>Bedrijf</th><th>Verzonden dossiers</th><th>Open</th><th>Open bedrag excl. btw</th><th>Offerte / opgevolgde leads</th><th>Gewonnen / beslist</th></tr></thead><tbody>'+d.reports.filter(r=>list.some(c=>c.id===r.company)).map(r=>'<tr><td>'+escape(list.find(c=>c.id===r.company).name)+'</td><td>'+r.sent+'</td><td>'+r.open+'</td><td>'+money(r.openCents)+'</td><td>'+ratio(r.sentFromLeads??r.sent,r.processed)+'</td><td>'+ratio(r.won,r.decided)+'</td></tr>').join('')+'</tbody></table></div>':'')+'</section>';
    }
    this.shadowRoot.querySelector('#body').innerHTML=html;
    this.updateMailPreview(this.shadowRoot.querySelector('[data-mail-profile]'));
  }
  reminderForm(){
    const c=this.data.mailCompanies.find(c=>c.id===this.reminderCompany),p=c.profile,d=p.design;
    const rules=reminderKinds.map(key=>{
      const [kind,type]=key.split('-'),label=kind+' · '+(type==='opdracht'?'Opdracht':'Aanbesteding');
      const follow=p.followups?.[key]||{};
      const inputs=[[key,'Eerste (dagen)',p.rules[key],3650],[key+'-second','Tweede (dagen)',follow.second,3650],[key+'-third','Derde (dagen)',follow.third,3650],[key+'-weeks','Herhaal elke (weken)',follow.weeks,520]];
      return '<fieldset><legend>'+label+'</legend><div class="grid">'+inputs.map(([name,title,value,max])=>'<label>'+title+'<input type="number" min="1" max="'+max+'" step="1" name="'+name+'" placeholder="Uit" value="'+escape(value??'')+'"></label>').join('')+'</div></fieldset>';
    }).join('');
    const area=(name,label,value,max)=>'<label>'+label+'<textarea name="'+name+'" rows="3" maxlength="'+max+'" '+(name==='footer'?'':'required')+'>'+escape(value)+'</textarea></label>';
    return '<form data-mail-profile>'+hidden('company',c.id)+'<h3>Herinnering na verzending</h3><p>De eerste termijn begint bij verzending van de offerte. De tweede en derde beginnen bij de vorige verzonden herinnering. Vul weken in om daarna te blijven herhalen zolang de offerte openstaat. Vul alleen weken in voor een vaste herhaling vanaf de offerte. Een leeg veld slaat die stap over.</p>'+rules+'<p>Afzender: '+escape(c.sender||'Nog niet ingesteld')+(!this.data.mailReady?' · E-mailverzending nog niet gekoppeld':'')+'</p>'+
      '<h3>E-mailsjabloon</h3><p>Gebruik {bedrijf} en {project} in de teksten.</p><div class="grid"><label>Opmaak<select name="layout" aria-label="Opmaak">'+[['plain','Eenvoudig'],['line','Gekleurde lijn'],['banner','Gekleurde kopbalk']].map(([k,v])=>option(k,v,d.layout)).join('')+'</select></label>'+
      field('Huisstijlkleur','color',d.color,'color','required')+'</div>'+field('Koptekst','heading',d.heading,'text','required maxlength="150"')+area('footer','Ondertekening',d.footer,1000)+
      '<h4>Offerte</h4>'+field('Onderwerp offerte','subject',p.subject,'text','required maxlength="180"')+area('message','Offertetekst',p.message,4000)+
      '<h4>Herinnering</h4>'+field('Onderwerp herinnering','reminderSubject',p.reminderSubject,'text','required maxlength="180"')+area('reminder','Herinneringstekst',p.reminder,4000)+
      '<h4>Voorbeeld</h4><label>E-mail bekijken<select name="previewKind"><option value="reminder">Herinnering</option><option value="message">Offerte</option></select></label><div data-preview></div>'+btn('saveReminderProfile','Instellingen opslaan')+'</form>';
  }
  updateMailPreview(form){
    if(!form)return;
    const c=this.data.mailCompanies.find(c=>c.id===form.elements.company.value);
    if(!c)return;
    const values=Object.fromEntries(new FormData(form)),reminder=values.previewKind==='reminder';
    const subject=mailText(reminder?values.reminderSubject:values.subject,'Voorbeeldproject',c.name);
    form.querySelector('[data-preview]').innerHTML='<p><strong>'+escape(subject)+'</strong></p>'+offerMailHtml(values,mailText(reminder?values.reminder:values.message,'Voorbeeldproject',c.name),'Voorbeeldproject',c.name);
  }
  drawOffers(companies){
    const root=this.shadowRoot, active=root.activeElement, scroll=root.querySelector('.offers-scroll')?.scrollLeft??0;
    const permitted=new Set(companies.map(company=>company.id));
    if(this.offerView.companyId&&!permitted.has(this.offerView.companyId))this.offerView.companyId='';
    this.offerJobs=this.data.jobs.filter(job=>permitted.has(job.company));
    const archive=this.offerView.archive;
    const done=this.offerJobs.filter(job=>(job.won||job.closed)&&!job.lossReason&&(!this.offerView.companyId||job.company===this.offerView.companyId));
    this.offerRows=this.offerJobs.filter(job=>archive?!!job.lossReason:!job.won&&!job.closed).map(offerRow);
    this.offerCompanies=companies.filter(company=>company.allowed.includes('aanvragen'));
    const pending=(this.offerView.companyId?[]:this.data.pendingOffers||[]).map(x=>'<article><h3>'+escape(x.name)+'</h3><p>'+escape(x.companyName||'Onbekend calculatorbedrijf')+' · Offerte verzonden</p><p>Koppel dit Calculator-bedrijf onder <a href="#settings">Beheer → Instellingen → Staaltraject</a> om de opvolging toe te wijzen.</p></article>').join('');
    root.querySelector('#body').innerHTML=offersShell(this.offerView,!archive&&this.offerCompanies.length>0,this.offerRows,companies)
      +(this.data.offerSyncDelayed?'<p class="offers-status" role="status">Ophalen uit de Calculator is vertraagd. De opgeslagen offertes staan in het overzicht.</p>':'')
      +(pending&&!archive?'<details class="offers-extra"><summary>Nog te koppelen offertes</summary>'+pending+'</details>':'')
      +(done.length&&!archive?'<details class="offers-extra"><summary>Afgeronde offertes ('+done.length+')</summary><ul>'+done.map(job=>'<li>'+offerLink(offerRow(job))+' · '+escape(job.name)+'</li>').join('')+'</ul></details>':'')
      +'<dialog class="offers-dialog" aria-labelledby="offer-dialog-title"></dialog>';
    this.drawOfferResults();
    root.querySelector('.offers-scroll').scrollLeft=scroll;
    if(active?.name){
      const next=[...root.querySelectorAll('.offers-toolbar [name]')].find(input=>input.name===active.name);
      next?.focus({preventScroll:true});
      if(active.name==='offerQuery')next?.setSelectionRange(active.selectionStart,active.selectionEnd);
    }
    if(this.offerDialogId)this.openOffer(this.offerDialogId);
    const calc=Number(new URLSearchParams(location.search).get('acceptCalc'));
    if(calc>0 && this.view==='offers' && !this.acceptanceOpened)this.showAcceptance(calc);
  }
  showAcceptance(calc,parentDialog=null){
    const job=this.offerJobs.find(j=>j.sentCalc===calc);
    const dialog=parentDialog?document.createElement('dialog'):this.shadowRoot.querySelector('.offers-dialog');
    if(parentDialog){
      dialog.className='offers-dialog';
      dialog.setAttribute('aria-labelledby','acceptance-title');
      parentDialog.after(dialog);
    }
    const canAward=job&&this.data.companies.find(c=>c.id===job.company)?.allowed.includes('gunnen');
    const issue=!job?'Het offertedossier is nog niet gekoppeld of je hebt geen toegang.':job.won?'Deze offerte is al geaccepteerd.':job.closed?'Deze offerte is afgesloten.':!canAward?'Je hebt geen rechten om deze offerte te accepteren.':!job.sentVersion||job.sentAmountCents==null?'De verzonden offerte wordt nog opgehaald. Open het venster straks opnieuw.':'';
    dialog.innerHTML='<h2 id="'+(parentDialog?'acceptance-title':'offer-dialog-title')+'">Maak project aan</h2>'+(job?'<p>'+escape(job.name)+'</p>':'')+
      (issue?'<p>'+escape(issue)+'</p>':'<form><a class="button secondary" target="_blank" rel="noopener" href="/api/steel/pdf?job='+encodeURIComponent(job.id)+'&amp;version='+job.sentVersion+'&amp;open=1">Offerte openen</a><label>Opdrachtbedrag excl. btw (€)<input required type="number" min="0.01" step="0.01" name="price" value="'+(job.sentAmountCents/100).toFixed(2)+'"></label><button class="offers-primary">Offerte accepteren</button></form>')+
      '<p aria-live="polite" data-status></p><button type="button" data-finish>Sluiten</button>';
    if(!parentDialog)this.acceptanceOpened=true;
    let outcome='';
    const finish=dialog.querySelector('[data-finish]');
    finish.onclick=()=>{dialog.close();if(!parentDialog)window.close();};
    dialog.addEventListener('close',()=>{
      if(parentDialog)dialog.remove();
      if(outcome){
        this.offerDialogId=null;
        parentDialog?.close();
        this.editing=false;
        this.msg(outcome);
        void this.load();
      }
    },{once:true});
    dialog.oncancel=e=>{if(finish.disabled)e.preventDefault();};
    const form=dialog.querySelector('form');
    if(form)form.onsubmit=async e=>{
      e.preventDefault();e.stopPropagation();
      const button=form.querySelector('button');button.disabled=true;finish.disabled=true;
      const status=dialog.querySelector('[data-status]');
      try{
        const result=await this.api('steel/action',{action:'acceptSentOffer',company:job.company,job:job.id,calc,version:job.sentVersion,cents:Math.round(form.elements.price.valueAsNumber*100)});
        outcome='Geaccepteerd voor '+money(result.cents)+'. Het project staat in Nog uit te voeren en bij Projecten.';
        dialog.close();
        if(!parentDialog)window.close();
      }catch(error){
        if(['Deze offerte staat niet meer in Verzonden.','Deze offerte is al afgehandeld.'].includes(error.message)){
          outcome=error.message;
          dialog.close();
        }else{
          status.textContent=error.message;
          button.disabled=false;
        }
      }finally{finish.disabled=false;}
    };
    dialog.showModal();
  }
  drawOfferResults(){
    renderOfferResults(this.shadowRoot,this.offerRows,this.offerView);
  }
  offerClick(event){
    const section=event.target.closest('[data-archive-section]');
    if(section){
      this.archiveSection=section.dataset.archiveSection;
      this.draw();
      this.shadowRoot.querySelector('[data-archive-section="'+this.archiveSection+'"]').focus();
      return;
    }
    const control=event.target.closest('[data-offer-tab],[data-offer-sort],[data-offer-open],[data-offer-new],[data-offer-close]');
    if(!control)return;
    if(control.hasAttribute('data-offer-new')){this.openOffer('new');return;}
    if(control.hasAttribute('data-offer-close')){this.shadowRoot.querySelector('.offers-dialog').close();return;}
    if(control.dataset.offerOpen){event.preventDefault();this.openOffer(control.dataset.offerOpen);return;}
    const key=control.dataset.offerSort?'offer-sort':'offer-tab',value=control.getAttribute('data-'+key);
    if(key==='offer-sort')Object.assign(this.offerView,nextOfferSort(this.offerView,value));
    else this.offerView.type=value;
    this.drawOfferResults();
    this.shadowRoot.querySelector('[data-'+key+'="'+value+'"]').focus({preventScroll:true});
  }
  newOfferForm(){
    const prepared=this.preparation;
    const companyOptions=this.offerCompanies.filter(c=>!prepared||c.id===prepared.company).map(c=>option(c.id,c.name,prepared?.company??this.cid)).join('');
    return `<form class="new-offer-form">
      ${prepared?hidden('preparationId',prepared.id):''}
      <div class="new-offer-body"><section class="new-offer-project" aria-labelledby="new-project-heading">
        <h3 id="new-project-heading">Projectgegevens</h3>
        ${field('Projectnaam','name',prepared?.name??'','text',prepared?'readonly':'required maxlength="180" placeholder="Naam van het project" autofocus')}
        <div class="new-offer-pair"><label>Eigen bedrijf<select name="company">${companyOptions}</select></label>
        <label>Offertesoort<select name="offerType" required>${prepared?option(prepared.kind,prepared.kind,prepared.kind):'<option value="">Kies ST of DV</option><option>ST</option><option>DV</option>'}</select></label></div>
        <div class="new-offer-pair">${field('Offertenummer','offerNumber',prepared?.offerNumber??'','text',prepared?.offerNumber?'readonly':'maxlength="80" placeholder="Automatisch"')}
        <label>Offertebedrag (€)<input name="manualAmount" inputmode="decimal" placeholder="0,00" aria-describedby="new-amount-tax"></label></div>
        <small id="new-amount-tax">Bedrag exclusief btw</small>
      </section>
      <section class="new-offer-client" aria-labelledby="new-client-heading"><h3 id="new-client-heading">Klant</h3>
        ${prepared?'':'<div data-offer-crm data-customer-ref=""></div>'}
        ${field('Bedrijf (klant)','customer',prepared?.applicant??'','text',prepared?'readonly':'required maxlength="180" placeholder="Bedrijfsnaam"')}
      </section>
      <section class="new-offer-follow" aria-labelledby="new-follow-heading"><h3 id="new-follow-heading">Opvolging en planning</h3>
        <div class="new-offer-pair"><label>Aanbesteding / opdracht<select name="requestType" required><option value="">Kies een optie</option><option value="aanbesteding">Aanbesteding</option><option value="opdracht">Opdracht</option></select></label>
        <label>Prioriteit<select name="priority" aria-label="Prioriteit"><option value="">Onbekend</option><option value="laag">Laag</option><option value="gemiddeld">Gemiddeld</option><option value="hoog">Hoog</option></select></label>
        ${field('Contactdatum','contactDate','','date','')}
        ${field('Uitvoerweek','executionWeek','','week','pattern="[0-9]{4}-W[0-9]{2}" placeholder="2027-W04"')}</div>
      </section></div>
      <footer><button type="button" class="new-offer-cancel" data-offer-close>Annuleren</button><button class="offers-primary" name="action" value="createOffer">Offerte opslaan</button></footer>
    </form>`;
  }
  async loadOfferCustomers(dialog,placeholder){
    try{
      const directory=await this.api('customers');
      if(!dialog.open||!placeholder.isConnected)return;
      this.offerDirectory=directory;
      this.showOfferCustomerOptions(placeholder.closest('form'));
    }catch{ /* Offertes blijven beschikbaar voor gebruikers zonder klantenrechten. */ }
  }
  showOfferCustomerOptions(form){
    const placeholder=form?.querySelector('[data-offer-crm]');
    if(!placeholder||!this.offerDirectory)return;
    const customers=[...this.offerDirectory.customers]
      .sort((a,b)=>a.values.name.localeCompare(b.values.name,'nl'));
    placeholder.innerHTML='<label>Klant uit klantenbestand<select name="customerId">'+option('','Handmatig invullen',placeholder.dataset.customerRef)
      +customers.map(customer=>option(customer.id,customer.values.name,placeholder.dataset.customerRef)).join('')+'</select></label><div data-offer-crm-values></div>';
    this.reflectOfferCustomer(form);
  }
  reflectOfferCustomer(form){
    const selected=form.elements.namedItem('customerId')?.value;
    const customer=this.offerDirectory?.customers.find(item=>item.id===selected),name=form.elements.namedItem('customer');
    if(customer)name.value=customer.values.name;
    name.readOnly=!!customer;
    const detail=form.querySelector('[data-offer-crm-values]');
    detail.innerHTML=customer?'<details><summary>Klantgegevens</summary><dl>'+this.offerDirectory.definitions.customer.filter(field=>field.key!=='name'&&customer.values[field.key])
      .map(field=>'<div><dt>'+escape(field.label)+'</dt><dd>'+escape(customer.values[field.key])+'</dd></div>').join('')
      +'</dl><a href="#customers">Open Klanten bestand</a></details>':'';
  }
  openOffer(id){
    const dialog=this.shadowRoot.querySelector('.offers-dialog'), job=this.offerJobs.find(j=>j.id===id);
    if(!dialog||(!job&&id!=='new')||(id==='new'&&!this.offerCompanies.length)){this.offerDialogId=null;return;}
    if(id==='new'&&this.preparation&&!this.offerCompanies.some(c=>c.id===this.preparation.company)){
      this.offerDialogId=null;this.preparation=null;this.msg('Je hebt geen toegang meer tot het bedrijf van deze aanvraag.');return;
    }
    this.offerDialogId=id;
    const canEdit=job&&this.offerCompanies.some(c=>c.id===job.company);
    dialog.classList.toggle('offer-detail',!!job);
    dialog.classList.toggle('new-offer-dialog',!job);
    if(job){showOfferDetail(this,dialog,job,canEdit);return;}
    const details=this.newOfferForm();
    dialog.innerHTML='<header><h2 id="offer-dialog-title">'+escape(job?offerRow(job).number:'Nieuwe offerte')+'</h2><button type="button" class="offers-dismiss" data-offer-close aria-label="Sluiten">×</button></header>'
      +details+'<p data-offers-message aria-live="polite"></p>';
    if(!dialog.open){
      dialog.addEventListener('close',()=>{if(this.shadowRoot.querySelector('.offers-dialog')===dialog){this.offerDialogId=null;this.preparation=null;}},{once:true});
      dialog.showModal();
    }
    const placeholder=dialog.querySelector('[data-offer-crm]');
    if(placeholder)void this.loadOfferCustomers(dialog,placeholder);
  }
  jobCards(jobs,calc){
    const companies=new Map(this.data.companies.map(c=>[c.id,c]));
    return jobs.map(j=>{
      const company=companies.get(j.company),allowed=company?.allowed||[];
      const f=hidden('company',j.company)+hidden('job',j.id)+hidden('version',j.version);
      const date=offerDate(j);
      const context=calc?'':'<p class="muted"><strong>'+escape(company?.name)+'</strong>'+(date?' · '+(j.movedAt?'Verplaatst op ':j.registeredAt?'Geregistreerd op ':j.offerCreated?'Offerte van ':'Aangevraagd op ')+'<time datetime="'+new Date(date).toISOString()+'">'+formatDate.format(date)+'</time>':'')+'</p>'+(j.customer?'<p>Klant · '+escape(j.customer)+'</p>':'');
      const pdf=j.version?'<a class="button secondary small" href="/api/steel/pdf?job='+encodeURIComponent(j.id)+'&amp;version='+j.version+'">Offerte-pdf · versie '+j.version+'</a>':'';
      let controls='';
      if(calc&&!j.won)controls='<form>'+f+btn('createCalc','Open dossier in Calculator')+btn('list','Kies een berekening')+(this.calcJob===j.id?'<label>Berekening<select name="calc">'+(this.calcs||[]).map(x=>option(x.id,x.name,j.calc)).join('')+'</select></label>'+btn('snapshot','Offerte en uren vastleggen'):'')+ '</form>';
      if(!calc&&!j.won&&j.version&&j.sentVersion!==j.version&&allowed.includes('verzenden'))controls+='<form>'+f+field('Inschrijvers (e-mailadressen, gescheiden door komma’s)','to')+btn('send','Offerte verzenden')+'</form>';
      if(!calc&&j.sentCalc){
        if(!j.won&&allowed.includes('aanvragen'))controls+='<form>'+f+field('Opvolgnotitie','note','','text','required maxlength="2000"')+btn('followNote','Notitie opslaan')+'</form><details><summary>Inschrijver toevoegen</summary><form>'+f+field('E-mailadres','to','','email')+btn('followRecipient','Toevoegen voor opvolging')+'</form></details>';
        controls+=(j.events||[]).filter(e=>!e.email).map(e=>'<p>'+formatDate.format(e.at)+' · '+escape(e.actor)+' · '+escape(e.event)+'</p>').join('');
      }
      if(!calc)controls+=(j.contacts||[]).map(ct=>'<details><summary>'+escape(ct.email)+' · '+(ct.closed?'Afgewezen':ct.email===j.winner?'Akkoord':'Opvolgen')+'</summary><div>'+(!j.won&&!ct.closed?'<form>'+f+hidden('to',ct.email)+(allowed.includes('aanvragen')?field('Belnotitie of e-mailreactie','note','','text','')+btn('note','Contact vastleggen')+btn('lost','Afgewezen'):'')+(allowed.includes('verzenden')&&(j.deliveries||[]).some(m=>m.email===ct.email&&m.v===j.version&&m.kind==='offerte'&&m.status==='aangeboden')?btn('remind','Herinnering sturen'):'')+(allowed.includes('gunnen')?btn('award','Akkoord vastleggen'):'')+'</form>':'')+(j.events||[]).filter(e=>e.email===ct.email).map(e=>'<p>'+escape(e.actor)+' · '+escape(e.event)+'</p>').join('')+'</div></details>').join('')+(j.deliveries||[]).map(m=>'<p>'+escape(m.email)+' · '+escape(m.kind)+' v'+m.v+' · '+escape(m.status)+' '+escape(m.error)+'</p>'+(['onzeker','fout'].includes(m.status)&&allowed.includes('verzenden')?'<form>'+f+hidden('delivery',m.id)+hidden('status',m.status)+btn('retry','Opnieuw proberen')+'</form>':'')).join('');
      return '<article><h3>'+escape(j.name)+'</h3>'+context+'<p>'+(j.won?'Opdracht gegund':j.sentCalc?(j.closed?'Offerte afgewezen':'Offerte verzonden · opvolgen'):j.version?'Offerte v'+j.version:'Calculatie aangevraagd')+(j.cents?' · '+money(j.cents)+' excl. btw · '+hours(j.minutes)+' begrote uren':'')+'</p>'+pdf+controls+'</article>';
    }).join('')||'<p class="muted">Er zijn nog geen offertedossiers.</p>';
  }
  drawProjects(companies){
    const byId=new Map(companies.map(c=>[c.id,c]));
    const filters=this.projectFilters;
    if(!byId.has(filters.company))filters.company='';
    this.projectRows=this.data.jobs.filter(j=>j.won&&byId.has(j.company));
    const tabs=[['all','Alle'],['pending','Aan te maken'],['planned','Ingepland']];
    const body=this.shadowRoot.querySelector('#body');
    body.innerHTML='<section class="offers-page projects-page"><header class="offers-header"><h1>Projecten</h1></header>'+
      '<div class="offers-toolbar"><div class="offers-tabs" role="group" aria-label="Projectstatus">'+
      tabs.map(([key,label])=>'<button type="button" data-project-status="'+key+'">'+label+' <span></span></button>').join('')+
      '</div><div class="offers-filters"><label>Bedrijf<select aria-label="Bedrijf" name="projectCompany" data-project-filter="company">'+
      option('','Alle bedrijven',filters.company)+companies.map(c=>option(c.id,c.name,filters.company)).join('')+'</select></label>'+
      '<label><input type="search" name="projectQuery" aria-label="Zoek project, opdrachtgever of bedrijf" placeholder="Zoek project, opdrachtgever of bedrijf" value="'+escape(filters.query)+'"></label>'+
      '<label>Sorteren op<select name="projectSort" data-project-filter="sort">'+
      option('name','Projectnaam A–Z',filters.sort)+option('amount','Hoogste opdrachtbedrag',filters.sort)+'</select></label></div></div>'+
      '<div data-project-list>'+this.projectRows.map(job=>this.project(job,byId.get(job.company))).join('')+'</div>'+
      '<p data-project-empty class="muted" role="status"></p></section>';
    this.filterProjects();
  }
  filterProjects(){
    const root=this.shadowRoot, filters=this.projectFilters, query=filters.query.trim().toLocaleLowerCase('nl');
    const list=root.querySelector('[data-project-list]');
    const cards=new Map([...list.children].map(card=>[card.dataset.job,card]));
    const companyNames=new Map(this.data.companies.map(c=>[c.id,c.name]));
    const counts={all:0,pending:0,planned:0};
    const rows=[...this.projectRows].sort((a,b)=>
      (filters.sort==='amount'?(b.acceptedCents??-1)-(a.acceptedCents??-1):0)||a.name.localeCompare(b.name,'nl',{numeric:true}));
    for(const [index,job] of rows.entries()){
      const card=cards.get(String(job.id)), status=job.planned?'planned':'pending';
      const match=(!filters.company||job.company===filters.company)&&
        [job.name,job.winner,companyNames.get(job.company)].some(value=>String(value??'').toLocaleLowerCase('nl').includes(query));
      if(match){counts.all++;counts[status]++;}
      card.hidden=!match||(filters.status!=='all'&&filters.status!==status);
      if(list.children[index]!==card)list.insertBefore(card,list.children[index]);
    }
    for(const tab of root.querySelectorAll('[data-project-status]')){
      const status=tab.dataset.projectStatus;
      tab.setAttribute('aria-pressed',String(status===filters.status));
      tab.querySelector('span').textContent=counts[status];
    }
    root.querySelector('[data-project-empty]').textContent=counts[filters.status]?'':'Geen projecten gevonden.';
  }
  project(j,co){
    const f=hidden('job',j.id)+hidden('company',j.company);
    const workers=this.data.workers.filter(w=>w.company===co.id);
    return '<article data-job="'+escape(j.id)+'"><h3>'+escape(j.name)+'</h3><p>'+escape(co.name)+' · Opdrachtgever '+escape(j.winner)+' · '+hours(j.used)+' van '+hours(j.minutes)+' uur'+(j.acceptedCents!=null?' · Opdrachtbedrag '+money(j.acceptedCents)+' excl. btw':'')+' · '+(j.planned?'Ingepland':'Aan te maken')+'</p>'+(co.allowed.includes('plannen')?'<details><summary>Medewerker inplannen</summary><form>'+f+'<label>Medewerker<select name="worker">'+workers.map(w=>option(w.id,w.name)).join('')+'</select></label><div class="grid">'+field('Werkdag','day','','date')+field('Straat','street')+field('Huisnummer','number')+field('Postcode','zip')+field('Plaats','city')+field('Breedtegraad','lat','','number','required step="any"')+field('Lengtegraad','lng','','number','required step="any"')+'</div>'+'<button class="offers-primary" name="action" value="plan">Publiceer in Uren</button>'+'</form></details>':'')+'</article>';
  }
  /**
   * Afzenders voor e-mail: welk adres gaat de deur uit, via welke route, en
   * voor welke bedrijven en gebruikers. Eén adres kan bij meerdere gebruikers
   * horen; per bedrijf en per gebruiker is er één standaard.
   */
  sendersCard(){
    const d=this.data,lijst=d.senders||[],bedrijven=(d.companies||[]).map(c=>[c.id,c.name]);
    const gebruikers=(d.users||[]).map(u=>[u.id,u.name+(d.companies.find(c=>c.id===u.company)?' · '+d.companies.find(c=>c.id===u.company).name:'')]);
    const bewerkt=lijst.find(s=>s.id===this.editSender)||null;
    const nieuw=this.editSender==='nieuw';
    const naam=id=>(d.companies.find(c=>c.id===id)||{}).name||(d.users||[]).find(u=>u.id===id)?.name||id;
    const status=s=>s.lastError?'Laatste test mislukt: '+escape(s.lastError):s.tested?'Getest op '+formatDate.format(new Date(s.tested)):'Nog niet getest';
    const opzet=d.mailSetup||{};
    const rijen=lijst.map(s=>'<tr><td><strong>'+escape(s.name)+'</strong><br>'+escape(s.email)+(s.replyTo?'<br>antwoord naar '+escape(s.replyTo):'')+'</td>'+
      '<td>'+escape(routeLabels[s.route]||s.route)+(s.route==='smtp'?'<br>'+escape(s.host)+':'+s.port:'')+'</td>'+
      '<td>'+(s.companies.map(id=>escape(naam(id))+(s.defaultFor.includes('company:'+id)?' (standaard)':'')).join('<br>')||'—')+'</td>'+
      '<td>'+(s.users.map(id=>escape(naam(id))+(s.defaultFor.includes('user:'+id)?' (standaard)':'')).join('<br>')||'—')+'</td>'+
      '<td>'+status(s)+'</td>'+
      '<td><form>'+hidden('sender',s.id)+btn('sender.test','Testmail')+' '+btn('sender.delete','Verwijderen')+'</form>'+
      '<button type="button" class="button secondary small" data-edit-sender="'+escape(s.id)+'">Wijzigen</button></td></tr>').join('');
    const formulier=(bewerkt||nieuw)?this.senderForm(bewerkt,bedrijven,gebruikers):
      '<button type="button" class="button secondary small" data-edit-sender="nieuw">Afzender toevoegen</button>';
    return '<section class="card"><h2>Afzenders voor e-mail</h2>'+
      '<p>Van welk adres gaan offertes en herinneringen de deur uit. Eén afzender kan bij meerdere bedrijven en gebruikers horen; de standaard staat voorgevuld bij het verzenden.</p>'+
      '<p class="muted">'+(opzet.service?'Verzenddienst gekoppeld.':'Verzenddienst nog niet gekoppeld (RESEND_API_KEY).')+' '+
      (opzet.graph?'Microsoft 365 gekoppeld.':'Microsoft 365 nog niet gekoppeld.')+' '+
      (opzet.secrets?'Wachtwoorden worden versleuteld opgeslagen.':'Voor een eigen mailserver ontbreekt nog MAIL_ENCRYPTION_KEY.')+'</p>'+
      (lijst.length?'<div class="scroll"><table><thead><tr><th>Afzender</th><th>Route</th><th>Bedrijven</th><th>Gebruikers</th><th>Test</th><th></th></tr></thead><tbody>'+rijen+'</tbody></table></div>':'<p>Er is nog geen afzender ingesteld. Offertes gaan dan via het Microsoft 365-adres bij de bedrijfsinstellingen.</p>')+
      formulier+'</section>';
  }
  senderForm(sender,bedrijven,gebruikers){
    const s=sender||{route:'service',port:587,security:'starttls',companies:[],users:[],defaultFor:[],name:'',email:'',replyTo:'',host:'',username:'',hasSecret:false};
    const route=this.senderRoute||s.route;
    const standaard=[...bedrijven.map(([id,naam])=>['company:'+id,naam]),...gebruikers.map(([id,naam])=>['user:'+id,naam])];
    return '<form class="sender-form">'+(sender?hidden('sender',sender.id):'')+
      '<div class="grid">'+field('Naam die de klant ziet','name',s.name)+field('Afzenderadres','email',s.email,'email')+
      field('Antwoorden naar (optioneel)','replyTo',s.replyTo,'email','')+'</div>'+
      '<label>Hoe wordt er verstuurd?<select name="route" data-sender-route>'+Object.entries(routeLabels).map(([k,v])=>option(k,v,route)).join('')+'</select></label>'+
      (route==='smtp'?'<div class="grid">'+field('Mailserver','host',s.host)+field('Poort','port',s.port,'number')+
        '<label>Beveiliging<select name="security">'+Object.entries(securityLabels).map(([k,v])=>option(k,v,s.security)).join('')+'</select></label>'+
        field('Gebruikersnaam','username',s.username)+
        field(s.hasSecret?'Wachtwoord (leeg laten = ongewijzigd)':'Wachtwoord','password','','password','')+'</div>'
        :route==='service'?'<p class="muted">Het domein van dit adres moet eenmalig geverifieerd zijn bij de verzenddienst (DKIM- en SPF-records in DNS).</p>'
        :'<p class="muted">Het adres moet een postbus zijn in de Microsoft 365-omgeving van MS Group.</p>')+
      '<fieldset><legend>Bedrijven</legend>'+(checks('companies',bedrijven,s.companies)||'<p class="muted">Geen bedrijven.</p>')+'</fieldset>'+
      '<fieldset><legend>Gebruikers</legend>'+(checks('users',gebruikers,s.users)||'<p class="muted">Geen gebruikers.</p>')+'</fieldset>'+
      '<fieldset><legend>Standaardafzender voor</legend>'+checks('defaultFor',standaard,s.defaultFor)+
      '<p class="muted">Alleen wat hierboven is aangevinkt telt mee. Per bedrijf en per gebruiker geldt één standaard.</p></fieldset>'+
      btn('sender.save',sender?'Afzender opslaan':'Afzender toevoegen')+
      ' <button type="button" class="button secondary small" data-edit-sender="">Annuleren</button></form>';
  }
  settings(co){
    const g=co.config,u=this.data.users.filter(u=>u.role!=='hoofdbeheerder'),person=u.find(x=>x.id===this.pickedUser)||u[0];
    const cs=this.data.companies;
    return '<details><summary>Afzender, Calculator en urenmelding</summary><form>'+btn('catalog','Calculator-bedrijven ophalen')+'<label>Gekoppeld Calculator-bedrijf<select name="nativeId"><option value="">Kies een bedrijf</option>'+(this.catalog|| (g.nativeId?[{id:g.nativeId,name:'Bedrijf '+g.nativeId}]:[])).map(x=>option(x.id,x.name,g.nativeId)).join('')+'</select></label><div class="grid">'+field('Microsoft 365-afzender','sender',g.sender,'email','')+field('Mensuren per werkdag','hoursPerDay',g.hoursPerDay,'number','step="any" required')+field('Meldgrens (%)','threshold',g.threshold,'number')+'</div><p>'+(!this.data.mailReady?'Microsoft 365 moet nog worden gekoppeld.':'Microsoft 365 is geconfigureerd.')+'</p>'+'<p>E-mailteksten, huisstijl en automatische herinneringen beheer je onder <a href="#offer-settings">Beheer → Offertes</a>.</p>'+'<label>Redenen offerte niet gekregen (één per regel)<textarea name="lossReasons" rows="4">'+escape(g.lossReasons.join('\n'))+'</textarea></label><h4>Handelingen per rol</h4>'+roles.map(r=>'<fieldset><legend>'+r+'</legend>'+checks(r,perms.map(k=>[k,k]),g.roles[r]||[])+'</fieldset>').join('')+btn('settings','Bedrijfsinstellingen opslaan')+'</form></details>'+
    (person?'<details><summary>Werkrollen in het eigen bedrijf</summary><form><label>Gebruiker<select name="chooseUser">'+u.map(x=>option(x.id,x.name+' · '+(cs.find(c=>c.id===x.company)?.name||''),person.id)).join('')+'</select></label>'+hidden('user',person.id)+'<fieldset><legend>Werkrollen in het eigen bedrijf</legend>'+checks('roles',roles.map(r=>[r,r]),person.roles||[person.role])+'</fieldset><p class="muted">Voor welke bedrijven iemand mag calculeren stel je in bij Beheer → Gebruikers.</p>'+btn('access','Gebruiker opslaan')+'</form></details>':'');
  }
  onSenderClick(event){
    const knop=event.target.closest('[data-edit-sender]');
    if(knop){this.editSender=knop.dataset.editSender;this.senderRoute='';this.draw();return true;}
    return false;
  }
  async submit(form,button){
    if(this.busy||!button)return;
    const action=button.value,fd=new FormData(form),p={...Object.fromEntries(fd),action,company:fd.get('company')||this.cid};
    if(action==='saveOfferSeries')p.formats=p.formats.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(action==='saveReminderProfile'){
      p.rules=Object.fromEntries(reminderKinds.map(key=>[key,p[key]===''?null:Number(p[key])]));
      const interval=name=>p[name]===''?null:Number(p[name]);
      p.followups=Object.fromEntries(reminderKinds.map(key=>[key,{second:interval(key+'-second'),third:interval(key+'-third'),weeks:interval(key+'-weeks')}]));
      p.design={layout:p.layout,color:p.color,heading:p.heading,footer:p.footer};
    }
    if(action==='request')p.lead=this.getAttribute('lead');
    if(action==='settings'){for(const k of ['nativeId','hoursPerDay','threshold'])p[k]=p[k]?Number(p[k]):null;p.roles=Object.fromEntries(roles.map(r=>[r,fd.getAll(r)]));}
    if(action==='access')p.roles=fd.getAll('roles');
    if(action.startsWith('sender.')){
      p.companies=fd.getAll('companies');p.users=fd.getAll('users');p.defaultFor=fd.getAll('defaultFor');
      p.port=p.port?Number(p.port):null;delete p.company;
      if(action==='sender.delete'&&!confirm('Deze afzender verwijderen?'))return;
    }
    if(action==='send'||action==='remind')p.to=String(p.to||'').split(/[,;\s]+/).filter(Boolean);
    for(const k of ['version','calc','lat','lng'])if(k in p)p[k]=Number(p[k]);
    if(action==='retry'&&p.status==='onzeker'){if(!confirm('Gecontroleerd in Verzonden items dat deze mail niet is verstuurd?'))return;p.checked=true;}
    if(['award','lost','send','remind'].includes(action)&&!confirm({award:'Akkoord definitief vastleggen?',lost:'Deze inschrijver afsluiten?',send:'Deze offerte afzonderlijk naar de gekozen inschrijvers versturen?',remind:'Deze inschrijver een herinnering sturen?'}[action]))return;
    if(action==='createCalc')p.embedded=true;
    this.busy=true;button.disabled=true;
    try{
      const result=await this.api('steel/action',p);
      if(action==='createCalc'){document.querySelector('ms-calculator')?.open(result);return;}
      if(action==='catalog'){this.catalog=result;this.draw();this.shadowRoot.querySelector('details').open=true;return;}
      if(action==='list'){this.calcs=result;this.calcJob=p.job;this.draw();return;}
      if(action==='updateOffer'&&this.offerDialogId===p.job){
        this.offerDialogId=null;
        form.closest('dialog[open]')?.close();
      }
      if(action==='createOffer'){
        this.preparation=null;
        this.offerDialogId=result.id;
        Object.assign(this.offerView,initialOfferView(),{density:this.offerView.density});
      }
      if(action.startsWith('sender.')){this.editSender='';this.senderRoute='';}
      this.editing=false;draft=null;await this.load();this.msg(action==='request'?'Aangevraagd. Je vindt het dossier onder Offertes en Calculator.':action==='send'||action==='remind'?'Bekijk de verzendstatus per inschrijver.':action==='sender.test'?'Testmail verstuurd naar '+result.to+'.':'Opgeslagen.');
    }catch(e){this.msg(e.message);}finally{this.busy=false;button.disabled=false;}
  }
}
customElements.define('steel-workspace',SteelWorkspace);

class EmbeddedCalculator extends HTMLElement {
  onFrameMessage=event=>{
    if(event.origin==='https://firestop-calculatie-production.up.railway.app'&&event.source===this.querySelector('iframe')?.contentWindow&&event.data==='msgroup:calculator-opnieuw')this.start();
  };
  disconnectedCallback(){window.removeEventListener('message',this.onFrameMessage);}
  connectedCallback(){
    window.addEventListener('message',this.onFrameMessage);
    this.innerHTML='<p role="status">Calculator wordt geopend…</p><button type="button" class="button secondary" hidden>Opnieuw openen</button>';
    this.querySelector('button').onclick=()=>this.start();
    this.start();
  }
  async start(){
    const message=this.querySelector('p'),retry=this.querySelector('button');
    retry.hidden=true;message.hidden=false;message.textContent='Calculator wordt geopend…';
    try{
      const session=await (await fetch('/api/session',{cache:'no-store'})).json();
      if(session.user?.id!==this.getAttribute('viewer'))throw Error('Meld je opnieuw aan bij MSGroup System.');
      const response=await fetch('/api/steel/action',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrfToken},body:JSON.stringify({action:'openWorkspace'}),cache:'no-store'});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Openen van de calculator is mislukt.');
      if(this.isConnected)this.open(result);
    }catch(error){if(this.isConnected){message.textContent=error.message;retry.hidden=false;}}
  }
  open(result){
    if(result.url!=='https://firestop-calculatie-production.up.railway.app/api/dashboard/embedded-open')throw Error('Onbekend calculatoradres.');
    const frame=document.createElement('iframe');
    frame.title='Staalcalculator';frame.className='embedded-calculator';
    this.querySelector('iframe')?.remove();this.append(frame);
    const target=frame.contentDocument,policy=target.createElement('meta');
    policy.name='referrer';policy.content='strict-origin';target.head.append(policy);
    const form=target.createElement('form');
    form.method='POST';form.action=result.url;form.innerHTML=hidden('code',result.code);if(this.dataset.preparation)form.insertAdjacentHTML('beforeend',hidden('preparation',this.dataset.preparation));
    target.body.append(form);
    form.submit();this.querySelector('p').hidden=true;
  }
}
customElements.define('ms-calculator',EmbeddedCalculator);
