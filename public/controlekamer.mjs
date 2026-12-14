const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const integer=new Intl.NumberFormat('nl-NL',{maximumFractionDigits:0});
const decimal=new Intl.NumberFormat('nl-NL',{maximumFractionDigits:1});
const currency=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
const day=new Intl.DateTimeFormat('nl-NL',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const time=new Intl.DateTimeFormat('nl-NL',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Amsterdam'});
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
};
const icon=name=>'<svg class="ck-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
const dot=value=>'<span class="ck-company-dot" style="--company-color:'+color(value)+'" aria-hidden="true"></span>';
const keyAttrs=['companyId','userId','leadId','columnId','sourceId','phase'];
const action=(item,label=item.label,extra='')=>'<button type="button" class="ck-cta '+extra+'" data-action="ck-action" data-kind="'+escape(item.kind)+'"'+keyAttrs.filter(key=>item[key]).map(key=>' data-'+key.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+'="'+escape(item[key])+'"').join('')+'>'+escape(label)+icon('arrow')+'</button>';
const heading=(title,detail='')=>'<div class="ck-card-heading"><h2>'+title+'</h2>'+detail+'</div>';
const empty=text=>'<p class="ck-empty">'+escape(text)+'</p>';
const numeric=(key,value)=>'<span class="ck-number" data-ck-number="'+key+'" data-value="'+count(value)+'">'+format(value)+'</span>';
const animatedBar=(width,shade)=>'<span class="ck-bar-track" aria-hidden="true"><span class="ck-bar" data-ck-width="'+width+'" style="--company-color:'+color(shade)+';width:'+width+'%"></span></span>';
const active=(value,choice)=>value===choice?' is-selected':'';

function header(data,options){
 const remaining=Math.min(30,count(options.seconds??30));
 return '<header class="ck-heading"><div><p class="ck-eyebrow">Hoofdbeheer · '+escape(data.dateLabel)+'</p><h1>Alles in één oogopslag</h1></div>'+
  '<div class="ck-live-controls"><span class="ck-updated" data-ck-updated role="status" '+(!options.updated?'hidden':'')+'>'+icon('check')+'Bijgewerkt</span>'+
  '<div class="ck-live"><span class="ck-live-dot" data-ck-live-dot aria-hidden="true"></span><strong data-ck-live-label>Live</strong><span>ververst elke 30 s</span>'+
  '<span class="sr-only" data-ck-seconds>'+remaining+'</span><svg class="ck-countdown-ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" class="ck-ring-track"/><circle data-ck-countdown-ring cx="18" cy="18" r="15" class="ck-ring-progress" pathLength="30" stroke-dasharray="'+remaining+' 30" style="--ck-progress-start:'+remaining+';--ck-progress-duration:'+remaining+'s"/></svg></div>'+
  '<button type="button" class="ck-chip ck-refresh" data-action="ck-refresh" '+(options.busy?'disabled aria-busy="true"':'')+'>'+icon('refresh')+'Nu vernieuwen</button></div>'+
  '<p class="ck-refresh-error" data-ck-refresh-error role="status" '+(!options.error?'hidden':'')+'>'+escape(options.error)+'</p></header>';
}

function companyFilters(data){
 const overview={id:'all',name:'Alle bedrijven',color:'#1F4FD8',callsToday:data.companies.reduce((sum,c)=>sum+c.callsToday,0)};
 return '<div class="ck-company-filters" role="group" aria-label="Filter op bedrijf">'+[overview,...data.companies].map(company=>
  '<button type="button" class="ck-chip'+active(data.companyId,company.id)+'" data-action="ck-company" data-company-id="'+escape(company.id)+'" aria-pressed="'+(data.companyId===company.id)+'">'+
  dot(company.color)+'<strong>'+escape(company.name)+'</strong><span class="ck-chip-count">'+plural(company.callsToday,'belmoment','belmomenten')+'</span></button>').join('')+'</div>';
}

function statusLabels(data){
 return '<div class="ck-health" data-ck-section="health">'+data.health.map(item=>{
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
  const title=data.pipeline.newCount?plural(data.pipeline.newCount,'lead in kolom Nieuw','leads in kolom Nieuw'):plural(sum(pipeline),'lead in de eerste kolom','leads in de eerste kolom');
  rows.push({id:'pipeline-new',title,text:share(data.pipeline.newPercent)+' van de pijplijn staat nog op Nieuw',buttons:pipeline.map(row=>
   '<button type="button" class="ck-cta" data-action="ck-action" data-kind="kanban" data-column-id="'+escape(row.columnId)+'" data-company-id="'+escape(row.companyId)+'">'+dot(row.color)+escape(row.text)+' '+format(row.count)+icon('arrow')+'</button>').join('')});
 }
 if(deadlines.length)rows.push({id:'preparations-overdue',title:plural(sum(deadlines),'offerte te laat','offertes te laat'),text:deadlines.map(row=>row.text).join(', '),buttons:action({kind:'preparations'},'Open Nieuw')});
 return rows;
}

function nowActions(data){
 const rows=actionRows(data);
 return '<section class="ck-card" data-ck-section="actions">'+heading('Nu doen','<span class="ck-muted">'+plural(rows.length,'actie','acties')+'</span>')+
  statusLabels(data)+'<div class="ck-actions">'+(rows.map(row=>'<div class="ck-action" data-ck-action-id="'+escape(row.id)+'"><div><h3>'+escape(row.title)+'</h3><p>'+
  escape(row.text)+'</p></div><div class="ck-action-buttons">'+row.buttons+'</div></div>').join('')||empty('Niets dat nu aandacht vraagt voor deze selectie.'))+'</div></section>';
}

function kpis(values){
 const presets=[['calls','Telefoontjes vandaag','Geregistreerde belmomenten','phone'],['notes','Gespreksnotities','Vandaag vastgelegd','note'],['status','Statuswijzigingen','Vandaag vastgelegd','status'],['active','Actieve bellers','medewerkers met belmoment','users']];
 const ratio=values.teamSize?Math.min(1,values.activeCallers/values.teamSize):0;
 return '<div class="ck-kpis" data-ck-section="kpis">'+presets.map(([id,label,subtitle,shape])=>{
  const activeKpi=id==='active', value=activeKpi?values.activeCallers:values[id];
  const ring=activeKpi?'<svg class="ck-caller-ring" viewBox="0 0 52 52" aria-hidden="true"><circle class="ck-ring-track" cx="26" cy="26" r="21"/><circle class="ck-ring-progress" cx="26" cy="26" r="21" pathLength="100" data-ck-ring="callers" data-ratio="'+ratio+'" stroke-dasharray="'+ratio*100+' 100"/></svg>':'';
  return '<article class="ck-card ck-kpi" data-ck-kpi="'+id+'"><div class="ck-kpi-heading"><h3>'+label+'</h3><span class="ck-kpi-icon">'+icon(shape)+'</span></div>'+
   '<div class="ck-kpi-value">'+ring+'<span>'+numeric('kpi-'+id,value)+(activeKpi?'<span class="ck-kpi-denominator"> / '+format(values.teamSize)+'</span>':'')+'</span></div><p>'+subtitle+'</p></article>';
 }).join('')+'</div>';
}

function hourly(data){
 const peak=data.hours.reduce((best,row)=>row.count>(best?.count||0)?row:best,null);
 const activeCompanies=data.selectedCompanies.filter(company=>data.hours.some(hour=>hour.breakdown.some(row=>row.id===company.id)));
 const axis=peak?'<div class="ck-hour-axis" aria-hidden="true"><span>'+format(peak.count)+'</span><span>0</span></div>':'';
 return '<section class="ck-card" data-ck-section="hours">'+heading('Activiteit per uur','<span class="ck-muted">notities + statuswijzigingen</span>')+
  '<div class="ck-hour-chart'+(peak?' ck-hour-with-axis':'')+'" role="group" aria-label="Activiteit vandaag van 08 tot en met 17 uur">'+axis+data.hours.map(hour=>{
   const label=String(hour.hour).padStart(2,'0'),range=label+':00 – '+label+':59',height=peak?hour.count/peak.count*100:0,id='ck-hour-'+hour.hour;
   const breakdown=data.selectedCompanies.map(company=>'<span>'+dot(company.color)+escape(company.name)+' <strong>'+format(hour.breakdown.find(row=>row.id===company.id)?.count)+'</strong></span>').join('');
   const segments=hour.breakdown.map(row=>'<span class="ck-hour-bar" style="--company-color:'+color(row.color)+';flex:'+row.count+'"></span>').join('');
   return '<div class="ck-hour '+(hour.current?'is-current':'')+'" data-ck-hour="'+hour.hour+'" data-count="'+hour.count+'" data-current="'+hour.current+'" data-future="'+hour.future+'">'+
    '<button type="button" class="ck-hour-trigger" aria-describedby="'+id+'" aria-label="'+range+' · '+plural(hour.count,'gebeurtenis','gebeurtenissen')+'">'+
    '<span class="ck-hour-space">'+(hour.count?'<span class="ck-hour-stack" data-ck-height="'+height+'" style="height:'+height+'%"><span class="ck-hour-value">'+format(hour.count)+'</span>'+segments+'</span>':'<span class="ck-hour-zero"><span class="ck-hour-value">0</span></span>')+'</span><span class="ck-hour-label">'+label+'u</span></button>'+
    '<div class="ck-hour-tooltip" id="'+id+'" role="tooltip"><strong>'+range+'</strong>'+(breakdown||'<span>0 gebeurtenissen</span>')+'</div></div>';
  }).join('')+'</div>'+
  (peak?'<div class="ck-hour-foot"><div class="ck-legend">'+activeCompanies.map(company=>'<span>'+dot(company.color)+escape(company.name)+'</span>').join('')+'</div><strong>Drukste uur: '+String(peak.hour).padStart(2,'0')+'u ('+format(peak.count)+')</strong></div>':'<p class="ck-footnote">Nog geen activiteit tussen 08 en 17 uur.</p>')+'</section>';
}

function timeline(data,options){
 const selected=options.type||'all';
 return '<section class="ck-card" data-ck-section="timeline">'+heading('Wat gebeurt er?','<span class="ck-muted">vandaag</span>')+
  '<div class="ck-type-filters" role="group" aria-label="Filter op soort gebeurtenis">'+[['all','Alles'],['note','Notities'],['status','Statuswijzigingen']].map(([key,label])=>
   '<button type="button" class="ck-chip'+active(selected,key)+'" data-action="ck-type" data-type="'+key+'" aria-pressed="'+(selected===key)+'">'+label+' <span>'+format(data.typeCounts[key])+'</span></button>').join('')+'</div>'+
  '<div class="ck-feed" data-ck-feed>'+(data.timeline.items.map(item=>{
   const kind=item.type==='note'?'Notitie':'Statuswijziging';
   return '<article class="ck-feed-item" data-ck-event-id="'+escape(item.id)+'" data-ck-event-type="'+item.type+'"><time datetime="'+escape(item.at)+'">'+time.format(new Date(item.at))+'</time>'+
    '<div><h3>'+escape(item.detail||item.title)+'</h3><p class="ck-feed-meta">'+dot(item.color)+escape([item.actorName,item.companyName,kind].join(' · '))+'</p>'+
    (item.leadTitle?'<p class="ck-muted">'+escape(item.leadTitle)+'</p>':'')+(item.leadId?action({...item,kind:'lead'},'Bekijk lead','ck-link'):item.archivedLead?'<span class="ck-muted">Lead verwijderd · historie bewaard</span>':'')+'</div></article>';
  }).join('')||empty('Nog geen activiteit vandaag voor deze selectie.'))+'</div><div class="ck-timeline-links">'+
  (data.timeline.hasMore||options.showAll?'<button type="button" class="ck-chip" data-action="ck-more">'+(options.showAll?'Toon minder':'Toon alle')+'</button>':'')+
  (options.canHistory?action({kind:'history'},'Alle activiteit in het logboek','ck-link'):'')+'</div></section>';
}

function calls(data,options){
 const maxTeam=Math.max(1,...data.team.map(item=>item.callsToday));
 const maxCompany=Math.max(1,...data.selectedCompanies.map(item=>item.callsToday));
 return '<section class="ck-card" data-ck-section="calls">'+heading('Belactiviteit vandaag',options.canReport?action({kind:'report',companyId:data.companyId},'Belrapport openen','ck-link'):'')+
  '<div class="ck-calls-group" data-ck-section="team"><h3>Team</h3>'+(data.team.map(item=>'<div class="ck-team-member" data-ck-user="'+escape(item.id)+'">'+
  '<span class="ck-avatar" style="--company-color:'+color(item.color)+'" aria-hidden="true">'+escape(item.initials)+'</span><div class="ck-team-content"><div class="ck-row-label"><strong>'+
  escape(item.name)+'</strong><strong>'+format(item.callsToday)+'</strong></div><p>'+escape(item.callsToday&&item.callCompanyNames.length?item.callCompanyNames.join(', '):item.companyName)+
  (item.eligible===false?' · Buiten huidig team':'')+'</p>'+(item.callsToday?animatedBar(item.callsToday/maxTeam*100,item.color):'<span class="ck-zero-badge">Nog geen belmoment</span>')+'</div>'+
  (options.canReport?action({kind:'report',companyId:data.companyId,userId:item.id},'Rapport','ck-team-report'):'')+'</div>').join('')||empty('Geen medewerkers gekoppeld aan dit bedrijf.'))+'</div>'+
  '<div class="ck-calls-group" data-ck-section="companies"><h3>Per bedrijf</h3>'+(data.selectedCompanies.map(item=>'<button type="button" class="ck-company-row" data-ck-company="'+escape(item.id)+'" data-action="ck-company" data-toggle-company data-company-id="'+escape(item.id)+'" aria-pressed="'+(data.companyId===item.id)+'">'+
  '<span class="ck-row-label"><strong>'+dot(item.color)+escape(item.name)+'</strong><strong>'+format(item.callsToday)+'</strong></span>'+animatedBar(item.callsToday/maxCompany*100,item.color)+'</button>').join('')||empty('Er zijn nog geen bedrijven.'))+'</div></section>';
}

function signals(data){
 return '<section class="ck-card" data-ck-section="signals">'+heading('Signalen uit gesprekken','<span class="ck-muted">uit notities vandaag</span>')+
  '<div class="ck-signals">'+data.signals.map(item=>'<div class="ck-signal" data-ck-signal="'+escape(item.key)+'"><strong>'+format(item.count)+'</strong><h3>'+escape(item.title)+'</h3><p>'+escape(item.text)+'</p></div>').join('')+
  '</div><p class="ck-footnote">Tekstsignalen zijn aanwijzingen uit notities, geen bevestigde uitkomsten.</p></section>';
}

function pipeline(data,options){
 const {columns,newPercent,newWarning}=data.pipeline;
 return '<section class="ck-card" data-ck-section="pipeline">'+heading('Pijplijn',newWarning?'<strong class="ck-zero-badge">'+escape(share(newPercent))+' staat op Nieuw</strong>':'')+
  '<div class="ck-pipeline-grid">'+(columns.map(column=>{
   const id=column.companyColumns[0]?.columnId;
   const attributes='data-action="ck-action" data-kind="phase" data-phase="'+escape(column.id)+'" data-company-id="'+escape(data.companyId)+'" data-column-id="'+escape(id)+'"';
   const label='<span class="ck-row-label"><strong>'+escape(column.name)+'</strong><span>'+escape(share(column.percent))+'</span></span><strong class="ck-pipeline-value">'+format(column.count)+'</strong>'+
    animatedBar(column.count?Math.max(2,column.percent):0,'#1F4FD8');
   return options.canKanban?'<a href="#kanban" class="ck-pipeline-column" '+attributes+'>'+label+'</a>':'<div class="ck-pipeline-column">'+label+'</div>';
  }).join('')||empty('Er zijn nog geen Kanban-kolommen.'))+'</div>'+
  '<p class="ck-footnote">Telt per bedrijfswerkplek; dezelfde centrale lead kan bij meerdere bedrijven meetellen.'+
  (options.canKanban?' Klik op een fase om het kanbanbord te openen.':'')+'</p></section>';
}

function sales(data,options){
 const {calls:phone,notes,status,activeCallers,teamSize}=data.kpis;
 const summary=[plural(phone,'telefoontje','telefoontjes'),plural(notes,'notitie','notities'),plural(status,'statuswijziging','statuswijzigingen'),format(activeCallers)+' van '+format(teamSize)+' bellers actief',plural(data.pipeline.newCount,'lead op Nieuw','leads op Nieuw')].join(' · ');
 const expanded=options.salesExpanded!==false;
 return '<section class="ck-sales" aria-labelledby="ck-sales-heading"><h2 id="ck-sales-heading" class="ck-card ck-sales-heading"><button type="button" data-action="ck-sales" aria-controls="ck-sales-content" aria-expanded="'+expanded+'">'+
  '<span>'+icon('chevron')+' Sales</span><small>'+escape(expanded?'Bellen, leads en pijplijn':summary)+'</small></button></h2>'+
  '<div class="ck-sales-content" id="ck-sales-content"'+(expanded?'':' hidden')+'>'+kpis(data.kpis)+
  '<div class="ck-sales-columns"><div>'+hourly(data)+timeline(data,options)+'</div><div>'+calls(data,options)+signals(data)+'</div></div>'+pipeline(data,options)+'</div></section>';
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
 return '<h3>Verstreken indieningsdatum</h3>'+(overdue.length?'<div class="ck-offer-scroll" tabindex="0" aria-label="Offertes met verstreken indieningsdatum"><table><thead><tr><th scope="col">Indieningsdatum</th><th scope="col">Project</th><th scope="col">Bedrijf</th><th scope="col">Aanvrager</th></tr></thead><tbody>'+overdue.map(item=>
    '<tr><td class="ck-offer-overdue"><time datetime="'+escape(item.deadline)+'">'+day.format(new Date(item.deadline+'T00:00:00Z'))+'</time></td><th scope="row">'+escape(item.name)+' <small>'+escape(item.kind)+'</small></th><td>'+escape(item.company)+'</td><td>'+escape(item.applicant)+'</td></tr>').join('')+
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
 return filters+'<div class="ck-offer-scroll" tabindex="0" aria-label="Offertes per bedrijf"><table class="ck-numeric-table"><thead><tr><th scope="col">Bedrijf</th>'+
  (showOffers?'<th scope="col">Openstaand</th><th scope="col">Open bedrag excl. btw</th>':'')+(showNew?'<th scope="col">Nog te maken</th><th scope="col">Te laat</th>':'')+'</tr></thead><tbody>'+body+
  '</tbody><tfoot><tr><th scope="row">Totaal</th>'+cells(total,backlog)+'</tr></tfoot></table></div>'+
  (showOffers?applicantGroups(rows,options):'')+(showNew?overdueOffers(rows):'');
}

function offers(data,options){
 const selected=options.offerTab==='steel'?'steel':'company';
 const tabs=[['company','Per bedrijf'],['steel','Staaltraject']];
 const link=options.canOpenOffers?'<a class="ck-cta ck-link ck-offer-link" href="#offers" data-route="offers">Naar het offerteoverzicht'+icon('arrow')+'</a>':'';
 return '<section class="ck-card ck-offer-monitor" data-ck-section="offer-monitor"><div class="ck-card-heading ck-offer-heading"><h2>Offertes</h2>'+
  '<div class="ck-offer-tabs" role="tablist" aria-label="Offertes">'+tabs.map(([id,label])=>
   '<button type="button" class="ck-chip'+active(selected,id)+'" id="ck-offer-tab-'+id+'" role="tab" data-action="ck-offer-tab" data-tab="'+id+'" aria-controls="ck-offer-panel-'+id+'" aria-selected="'+(selected===id)+'" tabindex="'+(selected===id?0:-1)+'">'+label+'</button>').join('')+'</div>'+link+'</div>'+
  '<div id="ck-offer-panel-company" role="tabpanel" aria-labelledby="ck-offer-tab-company"'+(selected==='company'?'':' hidden')+'>'+offersByCompany(data,options)+'</div>'+
  '<div id="ck-offer-panel-steel" role="tabpanel" aria-labelledby="ck-offer-tab-steel"'+(selected==='steel'?'':' hidden')+'>'+(selected==='steel'?options.steelPanel??'':'')+'</div></section>';
}

export function renderControlekamer(data,options={}){
 return '<div class="controlekamer" data-controlekamer>'+header(data,options)+companyFilters(data)+nowActions(data)+sales(data,options)+offers(data,options)+'</div>';
}

export function updateControlekamerClock(root,{seconds=30,busy=false,updated=false,error=''}={}){
 if(!root?.isConnected)return;
 const remaining=Math.min(30,Math.ceil(count(seconds)));
 const ring=root.querySelector('[data-ck-countdown-ring]'), button=root.querySelector('[data-action="ck-refresh"]'),badge=root.querySelector('[data-ck-updated]'),errorNode=root.querySelector('[data-ck-refresh-error]');
 const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
 const secondsNode=root.querySelector('[data-ck-seconds]');
 if(ring&&remaining>Number(secondsNode.textContent)){
  const reset=ring.cloneNode();
  reset.style.setProperty('--ck-progress-start',remaining);
  reset.style.setProperty('--ck-progress-duration',remaining+'s');
  reset.setAttribute('stroke-dasharray',remaining+' 30');
  ring.replaceWith(reset);
 }else if(ring&&ring.getAttribute('stroke-dasharray')!==remaining+' 30')ring.setAttribute('stroke-dasharray',remaining+' 30');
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
 if(!replay||motion.matches||root.querySelector('#ck-sales-content')?.hidden)return{dispose(){}};
 const numbers=[...root.querySelectorAll('[data-ck-number]')];
 const widths=[...root.querySelectorAll('[data-ck-width]')];
 const heights=[...root.querySelectorAll('[data-ck-height]')];
 const ring=root.querySelector('[data-ck-ring="callers"]');
 let frame,disposed=false;
 const paint=progress=>{
  for(const node of numbers)node.textContent=format(Number(node.dataset.value)*progress);
  for(const node of widths)node.style.width=Number(node.dataset.ckWidth)*progress+'%';
  for(const node of heights)node.style.height=Number(node.dataset.ckHeight)*progress+'%';
  ring?.setAttribute('stroke-dasharray',Number(ring.dataset.ratio)*100*progress+' 100');
 };
 const finish=()=>{window.cancelAnimationFrame(frame);paint(1);motion.removeEventListener('change',finish);};
 motion.addEventListener('change',finish,{once:true});
 paint(0);
 const start=window.performance.now();
 const step=now=>{
  if(disposed||!root.isConnected)return;
  const progress=Math.min(1,(now-start)/900);
  if(progress<1){paint(1-(1-progress)**3);frame=window.requestAnimationFrame(step);}
  else finish();
 };
 frame=window.requestAnimationFrame(step);
 return{dispose(){disposed=true;finish();}};
}
