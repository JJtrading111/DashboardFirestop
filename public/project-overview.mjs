const esc=v=>String(v??'').replace(/[<>&"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}), decimal=new Intl.NumberFormat('nl-NL',{maximumFractionDigits:1});
const date=new Intl.DateTimeFormat('nl-NL',{day:'numeric',month:'short',year:'numeric',timeZone:'Europe/Amsterdam'});
const eur=c=>Number.isFinite(c)?money.format(c/100):'—';
const pct=v=>Number.isFinite(v)?decimal.format(v)+'%':'—';
const signed=v=>(v>0?'+':'')+eur(v);
const when=at=>Number.isFinite(at)?date.format(at):'';
const sum=(rows,key)=>rows.length&&rows.every(r=>Number.isSafeInteger(r[key]))?rows.reduce((n,r)=>n+r[key],0):null;
const current=r=>r.complete===true&&Number.isSafeInteger(r.result);
const negative=r=>current(r)&&r.result<0;
const critical=r=>r.risks?.some(risk=>risk.severity==='critical');
const signal=r=>negative(r)||!current(r)||!!r.risks?.length;
const rank=r=>negative(r)?0:!current(r)?1:critical(r)?2:r.risks?.length?3:4;
export function summarizeProjects(rows){
 const valid=rows.filter(current),income=sum(valid,'projectTotal'),result=sum(valid,'result');
 return {total:rows.length,excluded:rows.length-valid.length,loss:rows.filter(negative).length,
  result,start:sum(valid,'startResult'),delta:sum(valid,'resultDelta'),
  margin:income>0&&valid.every(r=>Number.isFinite(r.margin)||r.projectTotal===0)?100*result/income:null,
  // Saldi horen bij alle projecten met volledige factuurgegevens, ook als de kostenraming ontbreekt.
  outstanding:sum(rows,'outstanding'),unpaid:sum(rows,'unpaid'),overdue:sum(rows,'overdue'),pendingSale:sum(rows,'pendingSale')};
}
function projectLine(row,names,access){
 const tag=negative(row)?'Verlies':!current(row)?'Onvolledig':row.risks?.length?'Aandacht':'Op koers';
 const next=row.nextAction||row.risks?.[0]?.action||(!current(row)?'Controleer de raming':'Geen open acties');
 const marked=row.risks?.map(r=>r.label).filter(Boolean).join(' · ');
 const old=!current(row)&&row.lastReliable&&Number.isFinite(row.lastReliable.result)
  ?'<small>Laatst bekend op '+esc(when(row.lastReliable.at))+'<br>'+eur(row.lastReliable.result)+'</small>':'';
 const progress=[Number.isFinite(row.progress)?pct(row.progress)+' gereed':'',Number.isFinite(row.usage)?pct(row.usage)+' uren verbruikt':''].filter(Boolean).join(' · ');
 return '<tr><th scope="row"><button type="button" class="pb-link" data-pb-job="'+esc(row.id)+'">'+esc(row.name)+'</button>'+
  '<small>'+esc([names.get(row.company),row.ownerName||'Geen projectleider'].filter(Boolean).join(' · '))+'</small>'+
  (progress?'<small>'+esc(progress)+'</small>':'')+'</th>'+
  '<td>'+eur(row.startResult)+'</td><td class="pb-profit'+(negative(row)?' pb-negative':'')+'">'+(current(row)?eur(row.result):'—')+old+'</td>'+
  '<td class="'+(current(row)&&row.resultDelta<0?'pb-negative':'')+'">'+(current(row)?signed(row.resultDelta):'—')+'</td>'+
  (access.margin?'<td>'+(current(row)?pct(row.margin):'—')+'</td>':'')+
  (access.sale?'<td>'+eur(row.outstanding)+(row.pendingSale>0?'<small>'+eur(row.pendingSale)+' in afwachting</small>':'')+'</td><td>'+eur(row.unpaid)+(row.overdue>0?'<small class="pb-negative">'+eur(row.overdue)+' te laat</small>':'')+'</td>':'')+
  '<td class="pb-follow"><span class="pb-status pb-s'+rank(row)+'">'+tag+'</span> '+esc(marked||'')+'<small>'+esc(next)+'</small></td></tr>';
}
const metric=(name,value,negative=false)=>'<div><dt>'+esc(name)+'</dt><dd'+(negative?' class="pb-negative"':'')+'>'+value+'</dd></div>';
export function overviewHTML(rows,{companies=[],companyId='all',filter='all',full=false,expanded=false}={}){
 const names=new Map(companies.map(c=>[c.id,c.name]));
 const selected=rows.filter(r=>companyId==='all'||r.company===companyId);
 const totals=summarizeProjects(selected);
 const access={margin:selected.some(r=>Number.isFinite(r.margin)||Number.isFinite(r.startMargin)),sale:selected.some(r=>Number.isSafeInteger(r.outstanding)||Number.isSafeInteger(r.unpaid))};
 const filters=[['all','Alle',()=>true],['risk','Aandacht',signal],['loss','Verlies',negative],['missing','Onvolledig',r=>!current(r)]];
 if(access.sale)filters.push(['billing','Facturatie',r=>r.overdue>0||r.outstanding>0||r.pendingSale>0]);
 const matches=selected.filter((filters.find(([id])=>filter===id)||filters[0])[2])
  .sort((a,b)=>rank(a)-rank(b)||(a.resultDelta??0)-(b.resultDelta??0)||a.name.localeCompare(b.name,'nl'));
 const shown=full||expanded?matches:matches.slice(0,4);
 const controls=full&&companies.length>1?'<select aria-label="Bedrijf voor projectbewaking" data-pb-company><option value="all">Alle bedrijven</option>'+companies.map(c=>'<option value="'+esc(c.id)+'"'+(companyId===c.id?' selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select>':'';
 const summary=metric('Verwachte winst',eur(totals.result),totals.result<0)+metric('Startwinst',eur(totals.start))+metric('Verschil',signed(totals.delta),totals.delta<0)+
  (access.margin?metric('Marge',pct(totals.margin),totals.margin<0):'')+
  (access.sale?metric('Nog te factureren',eur(totals.outstanding))+metric('Openstaande facturen',eur(totals.unpaid)):'');
 const missing=totals.excluded;
 const group=selected.length===1?'1 project':selected.length+' projecten';
 const coverage=missing?'<p role="status" class="pb-gap"><strong>'+missing+' van '+group+' buiten de winstberekening.</strong> Controleer de ontbrekende gegevens. De laatste bekende winst telt niet mee.</p>':'';
 const table=shown.length?'<div class="pb-scroll" role="region" aria-label="Prognose van lopende projecten" tabindex="0"><table><thead><tr><th>Project</th><th>Startwinst</th><th>Verwacht</th><th>Verschil</th>'+(access.margin?'<th>Marge</th>':'')+(access.sale?'<th>Nog te factureren</th><th>Openstaand</th>':'')+'<th>Volgende actie</th></tr></thead><tbody>'+shown.map(r=>projectLine(r,names,access)).join('')+'</tbody></table></div>':'<p class="pb-empty">Geen projecten binnen dit filter.</p>';
 return '<section class="pb" aria-label="Projectbewaking"><div class="pb-head"><div><h2>Projectbewaking</h2><p>Bij oplevering · '+group+' · excl. btw</p></div>'+controls+
  '<button class="pb-refresh" type="button" data-pb-refresh>Vernieuwen</button></div>'+
  (selected.length?'<dl>'+summary+'</dl>'+coverage+'<div role="group" aria-label="Projecten filteren" class="pb-filters">'+filters.map(([id,label,fn])=>'<button type="button" data-pb-filter="'+id+'" aria-pressed="'+(filter===id)+'">'+label+' <b>'+selected.filter(fn).length+'</b></button>').join('')+'</div>'+table+
  (!full&&matches.length>4?'<button class="pb-more" data-pb-more type="button">'+(expanded?'Minder tonen':'Alle '+matches.length+' projecten bekijken')+'</button>':''):
  '<p class="pb-empty">Geen lopende projecten voor dit bedrijf.</p>')+'</section>';
}

export function createProjectOverview({api,open}){
 let root,options,viewer,stamp,rows,revision=0,filter='all',expanded=false,selected='all',loading=false,error='';
 function reset(){root=null;viewer=null;rows=null;stamp=null;revision++;filter='all';selected='all';expanded=loading=false;error='';}
 function paint(){
  if(!root?.isConnected)return;
  const left=root.querySelector('.pb-scroll')?.scrollLeft||0;
  const visible=(rows||[]).filter(r=>options.companies.some(c=>c.id===r.company));
  root.hidden=!!rows&&!error&&!visible.length&&!options.full;
  root.innerHTML=error?'<p class="pb-empty" role="alert">Projectbewaking kon niet worden bijgewerkt. '+esc(error)+' <button type="button" class="button secondary" data-pb-refresh>Opnieuw proberen</button></p>':
   !rows?'<p class="pb-empty" role="status">Projecten laden…</p>':overviewHTML(visible,{...options,companyId:options.full?selected:options.companyId,filter,expanded});
  const scroll=root.querySelector('.pb-scroll');if(scroll)scroll.scrollLeft=left;
  root.setAttribute('aria-busy',String(loading));
 }
 async function refresh(){
  const rev=++revision;
  loading=true;error='';paint();
  try{
   const data=await api('/api/project-overview');
   if(rev!==revision)return;
   rows=data.rows.filter(row=>row.canSeeResult!==false);
  }catch(e){if(rev===revision){error=e.message;rows=null;}}
  finally{if(rev===revision){loading=false;paint();}}
 }
 function mount(slot,opts){
  if(viewer!==opts.viewer)reset();
  if(!slot){root=null;return;}
  if(options?.companyId!==opts.companyId||options?.full!==opts.full){filter='all';expanded=false;}
  const entering=!root||options?.full!==opts.full;
  options=opts;viewer=opts.viewer;root=slot;
  if(!opts.companies.some(c=>c.id===selected))selected='all';
  slot.onclick=event=>{
   const control=event.target.closest('button');
   if(!control)return;
   if(control.hasAttribute('data-pb-refresh')){if(!loading)void refresh();return;}
   if(control.dataset.pbJob){const row=rows?.find(r=>r.id===control.dataset.pbJob);if(row)open(row);return;}
   if(control.hasAttribute('data-pb-more'))expanded=!expanded;
   else if(control.dataset.pbFilter){filter=control.dataset.pbFilter;expanded=false;}
   else return;
   paint();slot.querySelector('[data-pb-filter="'+filter+'"]')?.focus({preventScroll:true});
  };
  slot.onchange=e=>{if(e.target.hasAttribute('data-pb-company')){selected=e.target.value;filter='all';paint();slot.querySelector('select')?.focus({preventScroll:true});}};
  if(entering||stamp!==opts.stamp||(!rows&&!loading)){stamp=opts.stamp;void refresh();}else paint();
 }
 return {mount,reset,refresh};
}
