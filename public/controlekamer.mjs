import {controlekamerSections} from './controlekamer-model.mjs';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const integer=new Intl.NumberFormat('nl-NL',{maximumFractionDigits:0});
const decimal=new Intl.NumberFormat('nl-NL',{maximumFractionDigits:1});
const currency=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
const day=new Intl.DateTimeFormat('nl-NL',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const time=new Intl.DateTimeFormat('nl-NL',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Amsterdam'});
const shortDay=new Intl.DateTimeFormat('nl-NL',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const weekday=new Intl.DateTimeFormat('nl-NL',{weekday:'short',timeZone:'UTC'});
const count=value=>Number.isFinite(Number(value))?Math.max(0,Number(value)):0;
const format=value=>integer.format(count(value));
const amount=cents=>currency.format(cents/100);
const share=value=>value>0&&value<.1?'<0,1%':decimal.format(value||0)+'%';
const plural=(value,one,many)=>format(value)+' '+(value===1?one:many);
const color=value=>/^#[0-9a-f]{6}$/i.test(value)?value:'#1F4FD8';
const paths={
 phone:'M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3.1 5.2 2 2 0 0 1 5.1 3h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L9 11a16 16 0 0 0 4 4l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2z',
 note:'M6 3h9l4 4v14H6z M15 3v5h4 M9 12h7 M9 16h5',status:'M4 8h13l-3-3 M20 16H7l3 3',
 arrow:'M5 12h14 M13 6l6 6-6 6',chevron:'m9 6 6 6-6 6',refresh:'M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7',
 users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',
 check:'m5 12 4 4 10-10',warn:'M12 3 2 21h20L12 3ZM12 9v5m0 3v.1',
 back:'M19 12H5m6-6-6 6 6 6',email:'M3 5h18v14H3z M3 6l9 7 9-7',
 missed:'M3 4h4l3 5-2 2c1 3 2 4 5 5l2-2 5 3v4C11 22 2 13 3 4z M16 4l5 5m0-5-5 5',
};
const icon=name=>'<svg class="ck-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
const dot=value=>'<span class="ck-company-dot" style="--company-color:'+color(value)+'" aria-hidden="true"></span>';
const keyAttrs=['companyId','userId','leadId','columnId','sourceId','phase'];
const action=(item,label=item.label,extra='')=>'<button type="button" class="ck-cta '+extra+'" data-action="ck-action" data-kind="'+escape(item.kind)+'"'+keyAttrs.filter(key=>item[key]).map(key=>' data-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+'="'+escape(item[key])+'"').join('')+'>'+escape(label)+icon('arrow')+'</button>';
const heading=(title,detail='')=>'<div class="ck-card-heading"><h2>'+title+'</h2>'+detail+'</div>';
const empty=text=>'<p class="ck-empty">'+escape(text)+'</p>';
const numeric=(key,value)=>'<span class="ck-number" data-ck-number="'+key+'" data-value="'+count(value)+'">'+format(value)+'</span>';
const animatedBar=width=>'<span class="ck-bar-track" aria-hidden="true"><span class="ck-bar" data-ck-width="'+width+'" style="width:'+width+'%"></span></span>';
const active=(value,choice)=>value===choice?' is-selected':'';

function header(data,options){
 const remaining=Math.min(30,count(options.seconds??30));
 return '<header class="ck-heading"><div><p class="ck-eyebrow">'+(data.viewer?.role==='hoofdbeheerder'?'Hoofdbeheer · ':'')+escape(data.dateLabel)+'</p><h1>Controlekamer</h1><p class="ck-muted ck-intro">Acties, belactiviteit en offertes in één overzicht.</p></div>'+
  '<div class="ck-live-controls"><span class="ck-updated" data-ck-updated role="status" '+(!options.updated?'hidden':'')+'>'+icon('check')+'Bijgewerkt</span>'+
  '<div class="ck-live"><span class="ck-live-dot" data-ck-live-dot aria-hidden="true"></span><strong data-ck-live-label>Live</strong><span>ververst elke 30 s</span>'+
  '<span class="sr-only" data-ck-seconds>'+remaining+'</span><span class="ck-live-track" aria-hidden="true"><span data-ck-live-progress style="--ck-start:'+(1-remaining/30)+';--ck-duration:'+remaining+'s"></span></span></div>'+
  '<button type="button" class="ck-chip ck-refresh" data-action="ck-refresh" '+(options.busy?'disabled aria-busy="true"':'')+'>'+icon('refresh')+'Nu vernieuwen</button></div>'+
  '<p class="ck-refresh-error" data-ck-refresh-error role="status" '+(!options.error?'hidden':'')+'>'+escape(options.error)+'</p></header>';
}

function companyFilters(data){
 const overview={id:'all',name:'Alle bedrijven',color:'#1F4FD8',callsToday:data.companies.reduce((sum,c)=>sum+c.callsToday,0)};
 return '<div class="ck-company-filters" role="group" aria-label="Filter op bedrijf">'+[overview,...data.companies].map(company=>
  '<button type="button" class="ck-chip'+active(data.companyId,company.id)+'" data-action="ck-company" data-company-id="'+escape(company.id)+'" aria-pressed="'+(data.companyId===company.id)+'">'+
  dot(company.color)+'<strong>'+escape(company.name)+'</strong><span class="ck-chip-count">'+plural(company.callsToday,'belmoment','belmomenten')+'</span></button>').join('')+'</div>';
}

function statusLabels(data,actionCount){
 const statuses=[{key:'actions',title:'Nu doen',status:actionCount?'warn':'ok',value:plural(actionCount,'actie','acties')},...data.health];
 return '<div class="ck-health" data-ck-section="health">'+statuses.map(item=>{
  const tone=item.status, mark=tone==='ok'?'check':tone==='warn'?'warn':'status';
  const label=item.key==='team'?format(item.activeCallers)+' van '+format(item.teamSize)+' gebeld':tone==='ok'?'op orde':item.value;
  return '<div class="ck-health-label ck-health-'+tone+'" data-ck-health="'+escape(item.key)+'"'+(item.key==='sources'&&item.visible===false?' title="Alleen zichtbaar bij Alle bedrijven."':'')+'>'+icon(mark)+'<span>'+escape(item.title)+'</span><strong>'+escape(label)+'</strong></div>';
 }).join('')+'</div>';
}

function actionRows(data){
 const of=kind=>data.actions.filter(item=>item.kind===kind);
 const sum=rows=>rows.reduce((total,row)=>total+row.count,0);
 const buttonGroup=(rows,multiLabels=false)=>rows.map(row=>action(row,multiLabels&&rows.length>1?row.label+' · '+data.companies.find(c=>c.id===row.companyId)?.name:row.label)).join('');
 const rows=[], callbacks=of('callbacks'), priorities=of('lead'), signals=of('callback'), pipeline=of('kanban'), deadlines=of('preparations');
 const followup=data.health.find(item=>item.key==='followup');
 if(callbacks.length||priorities.length){
  const scope=callbacks.length>1?'all':callbacks[0]?.companyId;
  const companies=[...new Set([...callbacks,...priorities].map(item=>data.companies.find(c=>c.id===item.companyId)?.name).filter(Boolean))].join(', ');
  const prioritiesText=plural(followup.unassigned,'hoge prioriteit zonder eigenaar','hoge prioriteiten zonder eigenaar');
  rows.push({id:'follow-up',title:callbacks.length?plural(followup.overdue,'verlopen terugbelafspraak','verlopen terugbelafspraken'):prioritiesText,
   text:[companies,callbacks.length?prioritiesText:null].filter(Boolean).join(' · '),
   buttons:(scope?action({kind:'callbacks',companyId:scope},'Opvolgen'):'')+buttonGroup(priorities,true)});
 }
 rows.push(...of('logbook').map(row=>({...row,buttons:action(row)})),...of('report').map(row=>({...row,buttons:action(row)})));
 if(signals.length)rows.push({id:'callback-signals',title:plural(sum(signals),'terugbelsignaal zonder afspraak','terugbelsignalen zonder afspraak'),text:signals.map(row=>row.text).join(' · '),buttons:buttonGroup(signals,true)});
 if(pipeline.length){
  // De sectie Nu doen werkt ook als Pijplijn voor deze gebruiker uitstaat.
  const title=data.pipeline?.newCount?plural(data.pipeline.newCount,'lead in kolom Nieuw','leads in kolom Nieuw'):plural(sum(pipeline),'lead in de eerste kolom','leads in de eerste kolom');
  rows.push({id:'pipeline-new',title,text:data.pipeline?share(data.pipeline.newPercent)+' van de pijplijn staat nog op Nieuw':'Bekijk de eerste kolom per bedrijf.',buttons:pipeline.map(row=>
   '<button type="button" class="ck-cta" data-action="ck-action" data-kind="kanban" data-column-id="'+escape(row.columnId)+'" data-company-id="'+escape(row.companyId)+'">'+dot(row.color)+escape(row.text)+' '+format(row.count)+icon('arrow')+'</button>').join('')});
 }
 if(deadlines.length)rows.push({id:'preparations-overdue',title:plural(sum(deadlines),'offerte te laat','offertes te laat'),text:deadlines.map(row=>row.text).join(', '),buttons:action({kind:'preparations'},'Open Nieuw')});
 return rows;
}

function nowActions(data,options){
 const rows=actionRows(data);
 return '<section class="ck-card" data-ck-section="actions">'+heading('Nu doen','<span class="ck-muted">'+plural(rows.length,'actie','acties')+'</span>')+'<div class="ck-stage-body">'+
  (options.callCounter||'')+(options.preparationAttention||'')+statusLabels(data,rows.length)+'<div class="ck-actions">'+(rows.map(row=>'<div class="ck-action ck-stage-entry" data-ck-action-id="'+escape(row.id)+'"><span class="ck-action-mark">'+icon('warn')+'</span><div><h3>'+escape(row.title)+'</h3><p>'+
  escape(row.text)+'</p></div><div class="ck-action-buttons">'+row.buttons+'</div></div>').join('')||empty('Niets dat nu aandacht vraagt voor deze selectie.'))+'</div></div></section>';
}

function kpis(values){
 const presets=[['calls','Telefoontjes vandaag','Geregistreerde belmomenten'],['notes','Gespreksnotities','Vandaag vastgelegd'],['status','Statuswijzigingen','Vandaag vastgelegd']];
 const ratio=values.teamSize?Math.min(1,values.activeCallers/values.teamSize):0;
 const ring='<svg class="ck-caller-ring" viewBox="0 0 104 104" aria-hidden="true"><circle class="ck-ring-track" cx="52" cy="52" r="49"/><circle class="ck-ring-progress" cx="52" cy="52" r="49" pathLength="100" data-ck-ring="callers" data-ratio="'+ratio+'" stroke-dasharray="'+ratio*100+' 100"/></svg>';
 return '<section class="ck-card" data-ck-section="kpis">'+heading('Kerncijfers vandaag','<span class="ck-muted">vandaag</span>')+
  '<div class="ck-stage-kpis"><div class="ck-active-kpi" data-ck-kpi="active"><div class="ck-ring-wrap" role="img" aria-label="'+values.activeCallers+' van '+values.teamSize+' medewerkers heeft vandaag gebeld">'+ring+
  '<strong aria-hidden="true">'+numeric('kpi-active',values.activeCallers)+' / '+format(values.teamSize)+'</strong></div><div><h3>Actieve bellers</h3><p>medewerkers met een belmoment</p></div></div>'+
  '<div class="ck-kpis">'+presets.map(([id,label,subtitle])=>'<article class="ck-kpi" data-ck-kpi="'+id+'"><h3>'+label+'</h3><div class="ck-kpi-value">'+numeric('kpi-'+id,values[id])+'</div><p>'+subtitle+'</p></article>').join('')+'</div></div></section>';
}

function chart(rows,{className='',description=''}={}){
 const maximum=Math.max(1,...rows.map(row=>row.count));
 return '<div class="ck-hour-chart '+className+'" role="group" aria-label="'+escape(description)+'" style="--ck-bars:'+rows.length+'">'+rows.map(({label,count},index)=>{
  const height=count/maximum*100,id='ck-chart-'+index,tip=label+' · '+plural(count,'registratie','registraties');
  return '<div class="ck-hour" data-ck-hour="'+escape(label)+'" data-count="'+count+'"><button type="button" class="ck-hour-trigger" aria-describedby="'+id+'" aria-label="'+escape(tip)+'">'+
   '<span class="ck-hour-space">'+(count?'<span class="ck-hour-stack" data-ck-height="'+height+'" style="height:'+height+'%"><span class="ck-hour-value">'+format(count)+'</span></span>':'<span class="ck-hour-zero"></span>')+
   '</span><span class="ck-hour-label">'+escape(label)+'</span></button><span class="ck-hour-tooltip" id="'+id+'" role="tooltip">'+escape(tip)+'</span></div>';
 }).join('')+'</div>';
}

function busiest(hours){
 return hours.reduce((best,row)=>row.count>(best?.count||0)?row:best,null);
}

function hourly(data){
 const peak=busiest(data.hours);
 return '<section class="ck-card" data-ck-section="hours">'+heading('Activiteit per uur','<span class="ck-muted">Notities en statuswijzigingen</span>')+
  '<div class="ck-stage-body">'+chart(data.hours.map(({hour,count})=>({label:String(hour).padStart(2,'0')+'u',count})),{description:'Activiteit vandaag van 08 tot en met 17 uur'})+
  '<p class="ck-footnote">'+(peak?'Drukste uur: '+String(peak.hour).padStart(2,'0')+'u ('+format(peak.count)+')':'Vandaag nog geen activiteit')+'</p></div></section>';
}

function filterButtons(actions,items,selected,counts,label){
 return '<div class="ck-type-filters" role="group" aria-label="'+escape(label)+'">'+items.map(([id,text])=>
  '<button type="button" class="ck-chip'+active(selected,id)+'" data-action="'+actions+'" data-type="'+id+'" aria-pressed="'+(selected===id)+'">'+text+' <span>'+format(counts[id])+'</span></button>').join('')+'</div>';
}

function more(action,expanded,total){
 return total>6?'<button type="button" class="ck-chip" data-action="'+action+'" aria-expanded="'+expanded+'">'+(expanded?'Toon minder':'Toon alle '+format(total))+'</button>':'';
}

function timeline(data,options){
 const selected=options.type||'all',rows=data.timeline.items.filter(item=>selected==='all'||item.type===selected);
 const visible=options.showAll?rows:rows.slice(0,6);
 return '<section class="ck-card" data-ck-section="timeline">'+heading('Wat gebeurt er?','<span class="ck-muted">vandaag</span>')+'<div class="ck-stage-body">'+
  filterButtons('ck-type',[['all','Alles'],['note','Notities'],['status','Statuswijzigingen']],selected,data.timeline.counts,'Filter op soort gebeurtenis')+
  '<div class="ck-feed" data-ck-feed>'+(visible.map(item=>{
   const kind=item.type==='note'?'Leadnotitie':'Statuswijziging';
   return '<article class="ck-stage-entry ck-presentation-feed" data-ck-event-id="'+escape(item.id)+'" data-ck-event-type="'+escape(item.type)+'">'+
    '<span class="ck-entry-icon">'+icon(item.type==='note'?'note':'status')+'</span><div><h3>'+kind+' <span class="ck-muted">· '+escape(item.actorName)+'</span></h3>'+
    '<p class="ck-entry-text">'+escape(item.detail||item.title)+'</p><p class="ck-feed-meta">'+escape([item.companyName,item.leadTitle].filter(Boolean).join(' · '))+'</p>'+
    (item.leadId?action({...item,kind:'lead'},'Bekijk lead','ck-link'):item.archivedLead?'<span class="ck-muted">Lead verwijderd · historie bewaard</span>':'')+
    '</div><time datetime="'+escape(item.at)+'">'+time.format(new Date(item.at))+'</time></article>';
  }).join('')||empty(selected==='status'?'Vandaag zijn er geen statuswijzigingen.':selected==='note'?'Vandaag zijn er geen notities.':'Vandaag is er bij dit bedrijf nog niets vastgelegd.'))+'</div>'+
  '<div class="ck-timeline-links">'+more('ck-more',options.showAll===true,rows.length)+(data.canHistory?action({kind:'history'},'Alle activiteit in het logboek','ck-link'):'')+'</div></div></section>';
}

const noteTypes={
 spoken:['Gebeld · gesproken','phone'], 'no-answer':['Gebeld · geen gehoor','missed'],email:['E-mail','email'],note:['Notitie','note'],
};

function offerNotes(data,options){
 const feed=data.offerNotes, selected=options.noteType||'all';
 const rows=feed.entries.filter(row=>selected==='all'||(selected==='contact'?!!row.kind:!row.kind));
 const visible=options.showAllNotes?rows:rows.slice(0,6);
 return '<section class="ck-card" data-ck-section="offer-notes">'+heading('Offertenotities','<span class="ck-muted">Laatste zeven dagen</span>')+'<div class="ck-stage-body">'+
  '<div class="ck-note-toolbar">'+filterButtons('ck-note-type',[['all','Alles'],['contact','Contactmomenten'],['log','Logregels']],selected,feed.counts,'Filter op offertegeschiedenis')+
  '<div class="ck-note-chart"><h3>Contactmomenten, laatste 7 dagen</h3>'+chart(feed.days.map(({day,count})=>({label:weekday.format(new Date(day+'T00:00:00Z')),count})),{description:'Contactmomenten, laatste 7 dagen'})+'</div></div>'+
  '<div class="ck-feed">'+(visible.map(row=>{
   const when=(row.day===feed.today?'':shortDay.format(new Date(row.day+'T00:00:00Z'))+', ')+time.format(row.saved);
   const offer=[row.number,row.name].filter(Boolean).join(' · ');
   const [label,shape]=noteTypes[row.kind]||[];
   const content=label?'<span class="ck-entry-icon ck-entry-'+row.kind+'">'+icon(shape)+'</span><span class="ck-note-text"><strong>'+label+' <span class="ck-muted">· '+escape(row.actor)+'</span></strong>'+
     '<span class="ck-entry-text">'+escape(row.note)+'</span><span class="ck-feed-meta">'+escape(offer)+'</span></span><time>'+escape(when)+'</time>':
     '<span class="ck-entry-log-mark" aria-hidden="true"></span><span>'+escape([when,row.actor,row.event,offer].join(' · '))+'</span>';
   return '<button type="button" class="ck-stage-entry ck-note-row '+(label?'ck-presentation-feed':'ck-note-log')+'" data-action="ck-open-offer" data-job-id="'+escape(row.job)+'" data-company-id="'+escape(row.company)+'">'+content+'</button>';
  }).join('')||empty('Geen '+(selected==='log'?'logregels':selected==='contact'?'contactmomenten':'offerteactiviteit')+' in de laatste zeven dagen.'))+'</div>'+
  '<div class="ck-timeline-links">'+more('ck-note-more',options.showAllNotes===true,rows.length)+'</div></div></section>';
}

function calls(data){
 const maxTeam=Math.max(1,...data.team.map(item=>item.callsToday));
 const maxCompany=Math.max(1,...data.selectedCompanies.map(item=>item.callsToday));
 return '<section class="ck-card" data-ck-section="team">'+heading('Belactiviteit team',data.canReport?action({kind:'report',companyId:data.companyId},'Belrapport openen','ck-link'):'')+'<div class="ck-stage-body">'+
  '<div class="ck-calls-group">'+(data.team.map(item=>'<div class="ck-team-member ck-stage-entry" data-ck-user="'+escape(item.id)+'">'+
  '<span class="ck-avatar" aria-hidden="true">'+escape(item.initials)+'</span><div class="ck-team-content"><div class="ck-row-label"><strong>'+
  escape(item.name)+'</strong><span class="ck-team-company">'+dot(item.color)+escape(item.callsToday&&item.callCompanyNames.length?item.callCompanyNames.join(', '):item.companyName)+(item.eligible===false?' · Buiten huidig team':'')+'</span></div>'+
  animatedBar(item.callsToday/maxTeam*100)+(item.callsToday?'<p>'+plural(item.callsToday,'belmoment','belmomenten')+'</p>':'<p class="ck-zero-badge">Nog geen belmoment</p>')+'</div>'+
  '<strong class="ck-team-total">'+numeric('team-'+escape(item.id),item.callsToday)+'</strong>'+
  (data.canReport?action({kind:'report',companyId:data.companyId,userId:item.id},'Rapport','ck-team-report'):'')+'</div>').join('')||empty('Bij dit bedrijf zijn geen bellers ingedeeld.'))+'</div>'+
  '<details class="ck-calls-group" data-ck-section="companies"><summary>Per bedrijf</summary>'+(data.selectedCompanies.map(item=>'<button type="button" class="ck-company-row" data-ck-company="'+escape(item.id)+'" data-action="ck-company" data-toggle-company data-company-id="'+escape(item.id)+'" aria-pressed="'+(data.companyId===item.id)+'">'+
  '<span class="ck-row-label"><strong>'+dot(item.color)+escape(item.name)+'</strong><strong>'+format(item.callsToday)+'</strong></span>'+animatedBar(item.callsToday/maxCompany*100)+'</button>').join('')||empty('Er zijn nog geen bedrijven.'))+'</details></div></section>';
}

function signals(data){
 return '<section class="ck-card" data-ck-section="signals">'+heading('Signalen uit gesprekken','<span class="ck-muted">Uit notities vandaag</span>')+
  '<div class="ck-stage-body ck-signals">'+data.signals.map(item=>'<div class="ck-signal ck-stage-entry" data-ck-signal="'+escape(item.key)+'"><strong>'+numeric('signal-'+item.key,item.count)+'</strong><div><h3>'+escape(item.title)+'</h3><p>'+escape(item.text)+'</p></div></div>').join('')+
  '<p class="ck-footnote">Tekstsignalen zijn aanwijzingen uit notities, geen bevestigde uitkomsten.</p></div></section>';
}

function pipeline(data){
 const {columns,newPercent,newCount,total}=data.pipeline;
 const phases=columns.filter(column=>!column.isNew), maximum=Math.max(1,...phases.map(column=>column.count));
 return '<section class="ck-card" data-ck-section="pipeline">'+heading('Pijplijn','<span class="ck-muted">Kanban-statussen</span>')+
  '<div class="ck-stage-body"><p class="ck-lead-total"><strong>'+numeric('pipeline-new',newCount)+'</strong> leads op Nieuw · '+escape(share(newPercent))+' van de pijplijn</p>'+
  '<h3>Verder in de pijplijn: '+plural(total-newCount,'lead','leads')+'</h3><div class="ck-stage-phases">'+(phases.map(column=>{
   const id=column.companyColumns[0]?.columnId;
   const attributes='data-action="ck-action" data-kind="phase" data-phase="'+escape(column.id)+'" data-company-id="'+escape(data.companyId)+'" data-column-id="'+escape(id)+'"';
   const label='<strong>'+escape(column.name)+'</strong>'+animatedBar(column.count/maximum*100)+'<strong>'+numeric('phase-'+escape(column.id),column.count)+'</strong>';
   return data.canKanban?'<a href="#kanban" class="ck-stage-phase" '+attributes+'>'+label+'</a>':'<div class="ck-stage-phase">'+label+'</div>';
  }).join('')||empty('Er zijn nog geen Kanban-kolommen.'))+'</div>'+
  '<p class="ck-footnote">Telt per bedrijfswerkplek; dezelfde centrale lead kan bij meerdere bedrijven meetellen.</p></div></section>';
}

const offerAmount=row=>row.count&&row.unpriced===row.count?'—':amount(row.cents);
const offerUnknown=row=>row.unpriced?'<small>'+format(row.unpriced)+' zonder bedrag</small>':'';
function applicantGroups(rows,options){
 const groups=rows.filter(row=>row.offers?.applicants.length).map(({id,name,color:shade,offers})=>
  '<details class="ck-offer-applicants" data-ck-offer-applicants="'+escape(id)+'"'+(options.openApplicantGroups?.has(id)?' open':'')+'><summary data-ck-offer-group="'+escape(id)+'">'+dot(shade)+
  '<strong>'+escape(name)+'</strong><span>· '+plural(offers.applicants.length,'aanvrager','aanvragers')+'</span>'+icon('chevron')+'</summary>'+
  '<div class="ck-offer-scroll" tabindex="0" aria-label="Openstaande offertes per aanvrager bij '+escape(name)+'"><table class="ck-numeric-table"><thead><tr><th scope="col">Aanvrager</th><th scope="col">Aantal</th><th scope="col">Bedrag excl. btw</th></tr></thead><tbody>'+offers.applicants.map(item=>
    '<tr><th scope="row">'+escape(item.name)+'</th><td>'+format(item.count)+'</td><td>'+offerAmount(item)+offerUnknown(item)+'</td></tr>').join('')+'</tbody></table></div></details>').join('');
 return '<h3>Openstaande offertes per aanvrager</h3><div class="ck-applicant-groups">'+(groups||empty('Geen openstaande offertes voor deze selectie.'))+'</div>';
}

function overdueOffers(rows){
 const overdue=rows.flatMap(row=>(row.preparations?.overdue??[]).map(entry=>({...entry,company:row.name})))
   .sort((a,b)=>a.deadline.localeCompare(b.deadline)||a.name.localeCompare(b.name,'nl'));
 return '<h3>Verstreken indieningsdatum</h3><p class="ck-muted">Open voorbereidingen in Nieuw. Na koppeling aan een offerte loopt de bewaking door onder <button type="button" class="ck-link" data-action="open-notification-center">Meldingen</button>.</p>'+(overdue.length?'<div class="ck-offer-scroll" tabindex="0" aria-label="Offertes met verstreken indieningsdatum"><table><thead><tr><th scope="col">Indieningsdatum</th><th scope="col">Project</th><th scope="col">Bedrijf</th><th scope="col">Aanvrager</th></tr></thead><tbody>'+overdue.map(item=>
    '<tr><td class="ck-offer-overdue"><time datetime="'+escape(item.deadline)+'">'+day.format(new Date(item.deadline+'T00:00:00Z'))+(item.deadlineTime?' · '+escape(item.deadlineTime):'')+'</time></td><th scope="row">'+escape(item.name)+' <small>'+escape(item.kind)+'</small></th><td>'+escape(item.company)+'</td><td>'+escape(item.applicant)+'</td></tr>').join('')+
    '</tbody></table></div>'+action({kind:'preparations'},'Open Nieuw','ck-link'):empty('Geen offertes over de indieningsdatum.'));
}

function offersByCompany(data,options){
 const companies=data.offerMonitor??[], type=options.offerType??'all';
 if(!companies.length)return empty('Geen offertegegevens voor deze selectie.');
 const rows=type==='all'?companies:companies.map(row=>({
  ...row,offers:row.offers?.byType?.[type],preparations:row.preparations?.byType?.[type],
 }));
 const showOffers=rows.some(row=>row.offers), showNew=rows.some(row=>row.preparations);
 const filters='<div class="ck-type-filters ck-offer-filters" role="group" aria-label="Filter op offertesoort">'+[['all','Alle'],['ST','ST'],['DV','DV']].map(([key,label])=>
  '<button type="button" class="ck-chip'+active(type,key)+'" data-action="ck-offer-type" data-type="'+key+'" aria-pressed="'+(type===key)+'">'+label+'</button>').join('')+'</div>';
 const cell=(value,label=format(value),extra='')=>'<td class="'+(value===0?'ck-offer-zero ':'')+extra+'">'+label+'</td>';
 const cells=(offers,preparations)=> (showOffers?cell(offers.count)+cell(offers.cents,offerAmount(offers)+offerUnknown(offers)):'')+
   (showNew?cell(preparations.count)+cell(preparations.overdue,format(preparations.overdue),preparations.overdue?'ck-offer-overdue':''):'');
 const total={count:0,cents:0,unpriced:0}, backlog={count:0,overdue:0};
 const body=rows.map(({id,name,color:shade,offers,preparations})=>{
  if(offers)for(const key of Object.keys(total))total[key]+=offers[key];
  const pending=preparations?{count:preparations.count,overdue:preparations.overdue.length}:null;
  if(pending)for(const key of Object.keys(backlog))backlog[key]+=pending[key];
  return '<tr data-ck-offer-company="'+escape(id)+'"><th scope="row">'+dot(shade)+escape(name)+'</th>'+cells(offers,pending)+'</tr>';
 }).join('');
 const groups=[['overdue','Te laat'],['today','Contact vandaag'],['week','Komende 7 dagen'],['later','Later']];
 const summary=showOffers?'<p class="ck-lead-total"><strong>'+numeric('offers-open',total.count)+'</strong> openstaande offertes · '+amount(total.cents)+' excl. btw</p>'+
  '<div class="ck-contact-tiles">'+groups.map(([id,label])=>{
   const aggregate=rows.reduce((result,row)=>{
    const bucket=row.offers?.contactGroups?.[id];
    return {count:result.count+(bucket?.count??0),cents:result.cents+(bucket?.cents??0)};
   },{count:0,cents:0});
   return '<div class="ck-contact-tile"><span>'+label+'</span><strong>'+numeric('offers-'+id,aggregate.count)+'</strong><small>'+amount(aggregate.cents)+'</small></div>';
  }).join('')+'</div>':'';
 return filters+summary+'<div class="ck-offer-scroll" tabindex="0" aria-label="Offertes per bedrijf"><table class="ck-numeric-table"><thead><tr><th scope="col">Bedrijf</th>'+
  (showOffers?'<th scope="col">Openstaand</th><th scope="col">Open bedrag excl. btw</th>':'')+(showNew?'<th scope="col">Nog te maken</th><th scope="col">Te laat</th>':'')+'</tr></thead><tbody>'+body+
  '</tbody><tfoot><tr><th scope="row">Totaal</th>'+cells(total,backlog)+'</tr></tfoot></table></div>'+
  (showOffers?applicantGroups(rows,options):'')+(showNew?overdueOffers(rows):'');
}

function offers(data,options){
 const selected=options.offerTab==='steel'?'steel':'company';
 const tabs=[['company','Per bedrijf'],['steel','Staaltraject']];
 const link=data.canOpenOffers?'<a class="ck-cta ck-link ck-offer-link" href="#offers" data-route="offers">Naar het offerteoverzicht'+icon('arrow')+'</a>':'';
 return '<section class="ck-card ck-offer-monitor" data-ck-section="offer-monitor"><div class="ck-card-heading ck-offer-heading"><h2>Offertes per bedrijf</h2>'+
  '<div class="ck-offer-tabs" role="tablist" aria-label="Offertes">'+tabs.map(([id,label])=>
   '<button type="button" class="ck-chip'+active(selected,id)+'" id="ck-offer-tab-'+id+'" role="tab" data-action="ck-offer-tab" data-tab="'+id+'" aria-controls="ck-offer-panel-'+id+'" aria-selected="'+(selected===id)+'" tabindex="'+(selected===id?0:-1)+'">'+label+'</button>').join('')+'</div>'+link+'</div><div class="ck-stage-body">'+
  '<div id="ck-offer-panel-company" role="tabpanel" aria-labelledby="ck-offer-tab-company"'+(selected==='company'?'':' hidden')+'>'+offersByCompany(data,options)+'</div>'+
  '<div id="ck-offer-panel-steel" role="tabpanel" aria-labelledby="ck-offer-tab-steel"'+(selected==='steel'?'':' hidden')+'>'+(selected==='steel'?options.steelPanel??'':'')+'</div></div></section>';
}

function editingBar(data,options){
 if(!data.users)return '';
 const selected=data.viewer.id;
 const status=options.pending?'Nog niet opgeslagen':options.saved?'Opgeslagen':'';
 return '<div class="ck-editing-bar"><div class="ck-view-as" role="group" aria-label="Weergave van"><strong>Weergave van</strong>'+data.users.map(user=>
  '<button type="button" class="ck-chip'+active(selected,user.id)+'" data-action="ck-view-as" data-user-id="'+escape(user.id)+'" aria-pressed="'+(selected===user.id)+'">'+escape(user.name)+' <small>'+escape(options.roleName(user.role))+'</small></button>').join('')+'</div>'+
  '<div class="ck-editing-tools"><span class="'+(options.pending?'ck-unsaved':'ck-saved')+'" role="status">'+status+'</span><span class="ck-muted">'+data.visible.length+' van '+controlekamerSections.length+' secties zichtbaar</span>'+
  (options.pending?'<button type="button" class="ck-chip ck-save" data-action="ck-save-sections" '+(options.saving?'disabled':'')+'>Opslaan</button>':'')+
  '<button type="button" class="ck-chip'+(options.editing?' is-selected':'')+'" data-action="ck-edit-sections" aria-pressed="'+!!options.editing+'">'+(options.editing?'Klaar met instellen':'Secties instellen')+'</button></div></div>';
}

function sectionSummary(id,data,options){
 const summaries={
  actions:()=>plural(actionRows(data).length,'actie','acties'), kpis:()=>plural(data.kpis.calls,'telefoontje','telefoontjes'),
  hours:()=>{const peak=busiest(data.hours);return peak?'Drukste uur '+String(peak.hour).padStart(2,'0')+'u':'Nog geen activiteit';},
  timeline:()=>plural(data.timeline.counts.note,'notitie','notities'), 'offer-notes':()=>format(data.offerNotes.todayCount)+' vandaag',
  team:()=>format(data.activeCallers)+' van '+format(data.teamSize)+' gebeld',
  signals:()=>plural(data.signals.reduce((sum,row)=>sum+row.count,0),'signaal','signalen'),
  pipeline:()=>share(data.pipeline.newPercent)+' op Nieuw', offers:()=>format(data.offerMonitor.reduce((sum,row)=>{
   const offers=options.offerType==='all'?row.offers:row.offers?.byType?.[options.offerType];
   return sum+(offers?.count??0);
  },0))+' open',
 };
 return summaries[id]();
}

function sectionList(data,options,selected){
 const ids=new Set(data.visible), shown=controlekamerSections.filter(([id])=>options.editing||ids.has(id));
 return '<div class="ck-section-list" role="group" aria-label="Secties">'+shown.map(([id,label])=>{
  const enabled=ids.has(id),picked=selected===id, headline='<strong>'+label+'</strong><small>'+escape(enabled?sectionSummary(id,data,options):'Verborgen voor '+data.viewer.name)+'</small>';
  const progress=picked&&options.playing?'<span class="ck-section-progress" aria-hidden="true" style="--ck-start:'+options.progress+';--ck-duration:'+options.remaining+'ms"></span>':'';
  const item=enabled?'<button type="button" class="ck-section-choice'+(picked?' is-selected':'')+'" data-action="ck-section" data-section="'+id+'" aria-pressed="'+picked+'">'+headline+progress+'</button>':
   '<div class="ck-section-choice ck-hidden-choice">'+headline+'</div>';
  const toggle=options.editing?'<button type="button" class="ck-switch" role="switch" aria-checked="'+enabled+'" aria-label="'+escape(label+' tonen voor '+data.viewer.name)+'" data-action="ck-toggle-section" data-section="'+id+'"><span></span></button>':'';
  return '<div class="ck-section-row">'+item+toggle+'</div>';
 }).join('')+'</div>';
}

const alertTime=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
function scraperAlerts(alerts){
 if(!alerts?.length)return '';
 return '<section class="ck-scraper-alerts" aria-label="Scraperstoringen" role="status">'+alerts.map(item=>{
  const when=Date.parse(item.at);
  const stamp=Number.isFinite(when)?'<time datetime="'+escape(item.at)+'">'+(item.kind==='offline'?'Laatste contact ':'')+escape(alertTime.format(when))+'</time>':'';
  return '<div class="ck-scraper-alert">'+icon('warn')+'<div><strong>Scraper uitgevallen · '+escape(item.name)+'</strong>'+stamp+
   '<p>'+escape(item.message)+'</p></div>'+action({kind:'logbook',sourceId:item.sourceId},'Open logboek')+'</div>';
 }).join('')+'</section>';
}

export function renderControlekamer(data,options={}){
 if(!data.viewer)return '<div class="controlekamer" data-controlekamer>'+header(data,options)+empty(options.error||'Controlekamer laden…')+'</div>';
 const selected=data.visible.includes(options.section)?options.section:data.visible[0], index=data.visible.indexOf(selected);
 const sections={actions:()=>nowActions(data,options),kpis:()=>kpis(data.kpis),hours:()=>hourly(data),timeline:()=>timeline(data,options),
  'offer-notes':()=>offerNotes(data,options),team:()=>calls(data),signals:()=>signals(data),pipeline:()=>pipeline(data),offers:()=>offers(data,options)};
 const disabled=data.visible.length<2?' disabled':'';
 const controls=selected?'<div class="ck-stage-controls"><p class="ck-muted">Sectie '+(index+1)+' van '+data.visible.length+
  (options.playing?' · wisselt elke 8 seconden':'')+'</p><div class="ck-stage-buttons"><button type="button" class="ck-chip ck-stage-arrow" data-action="ck-previous" aria-label="Vorige sectie"'+disabled+'>'+icon('back')+'</button>'+
  (!options.reduced?'<button type="button" class="ck-chip" data-action="ck-play"'+disabled+'>'+(options.playing?'Pauzeren':'Afspelen')+'</button>':'')+
  '<button type="button" class="ck-chip ck-stage-arrow" data-action="ck-next" aria-label="Volgende sectie"'+disabled+'>'+icon('arrow')+'</button></div></div>':'';
 return '<div class="controlekamer" data-controlekamer>'+header(data,options)+scraperAlerts(data.scraperAlerts)+companyFilters(data)+(options.projectOverview||'')+editingBar(data,options)+
  '<div class="ck-presentation">'+sectionList(data,options,selected)+'<div class="ck-stage-area">'+controls+
  (selected?'<div class="ck-stage" data-ck-stage="'+selected+'">'+sections[selected]()+'</div>':empty(data.viewer.name+' ziet nu geen enkele sectie.'))+'</div></div></div>';
}

export function updateControlekamerClock(root,{seconds=30,busy=false,updated=false,error=''}={}){
 if(!root?.isConnected)return;
 const remaining=Math.min(30,Math.ceil(count(seconds)));
 const bar=root.querySelector('[data-ck-live-progress]'), button=root.querySelector('[data-action="ck-refresh"]'),badge=root.querySelector('[data-ck-updated]'),errorNode=root.querySelector('[data-ck-refresh-error]');
 const text=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value;};
 const secondsNode=root.querySelector('[data-ck-seconds]');
 if(bar&&secondsNode&&remaining>Number(secondsNode.textContent)){
  const reset=bar.cloneNode();
  reset.style.setProperty('--ck-start',1-remaining/30);
  reset.style.setProperty('--ck-duration',remaining+'s');
  bar.replaceWith(reset);
 }
 text(secondsNode,String(remaining));
 text(root.querySelector('[data-ck-live-label]'),busy?'Vernieuwen':error?'Verbinding controleren':'Live');
 if(button){button.disabled=busy;button.setAttribute('aria-busy',String(busy));}
 if(badge)badge.hidden=!updated;
 if(errorNode){errorNode.hidden=!error;text(errorNode,error);}
 root.querySelector('[data-ck-live-dot]')?.classList.toggle('ck-live-error',!!error);
}

export function enhanceControlekamer(root,{replay=false}={}){
 const window=root.ownerDocument.defaultView;
 const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
 const stage=root.querySelector('[data-ck-stage]');
 if(!replay||motion.matches||!stage)return{dispose(){}};
 const numbers=[...stage.querySelectorAll('[data-ck-number]')];
 const ring=stage.querySelector('[data-ck-ring="callers"]');
 for(const [selector,delay] of [['[data-ck-width]',100],['[data-ck-height]',50],['.ck-stage-entry',70]]){
  stage.querySelectorAll(selector).forEach((node,index)=>node.style.setProperty('--ck-delay',Math.min(index,12)*delay+'ms'));
 }
 stage.classList.add('ck-stage-animate');
 let frame,disposed=false;
 const paint=progress=>{
  for(const node of numbers)node.textContent=format(Number(node.dataset.value)*progress);
  ring?.setAttribute('stroke-dasharray',Number(ring.dataset.ratio)*100*progress+' 100');
 };
 const finish=()=>{window.cancelAnimationFrame(frame);paint(1);motion.removeEventListener('change',finish);};
 motion.addEventListener('change',finish,{once:true});
 paint(0);
 const start=window.performance.now();
 const step=now=>{
  if(disposed||!root.isConnected)return;
  const progress=Math.min(1,(now-start)/1100);
  if(progress<1){paint(1-(1-progress)**3);frame=window.requestAnimationFrame(step);}
  else finish();
 };
 frame=window.requestAnimationFrame(step);
 return{dispose(){disposed=true;finish();}};
}
