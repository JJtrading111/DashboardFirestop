
const h=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=(value,whole=false)=>value==null?'—':new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR',minimumFractionDigits:whole?0:2,maximumFractionDigits:whole?0:2}).format(value/100);
const num=value=>value==null?'—':new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format(value);
const sum=values=>values.some(v=>v==null)?null:values.reduce((a,b)=>a+b,0);
const minus=(a,b)=>a==null||b==null?null:a-b;
const percent=(actual,budget)=>actual==null||budget==null||budget===0?null:actual/budget*100;
const date=value=>value?new Intl.DateTimeFormat('nl-NL',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z')):'—';
export function projectFigures(data){
  const c=data.calculation,j=data.job,hrs=data.hours;
  const extras=(data.extras||[]).filter(row=>!row.voided),extraCost=extras.reduce((n,r)=>n+r.cost,0),extraSale=extras.reduce((n,r)=>n+r.sale,0);
  const materialBudget=c?.materialDetails?.totalCents??c?.materialCents??null;
  const budgetHours=j.minutes==null?null:j.minutes/60,actualHours=hrs?.minutes==null?null:hrs.minutes/60;
  const components=[
    {name:'Uren',budget:c?.laborCents??null,actual:hrs?.laborCents??null,forecast:hrs?.laborCents??null,budgetUnits:budgetHours,actualUnits:actualHours},
    {name:'Materiaal',budget:materialBudget,actual:null,forecast:materialBudget},
    {name:'Meerwerk',budget:extraCost,actual:extraCost,forecast:extraCost},
    {name:'Overige kosten',budget:c?.otherCents??null,actual:null,forecast:c?.otherCents??null}
  ];
  const totalBudget=sum(components.map(r=>r.budget)),actualCost=sum(components.map(r=>r.actual)),forecastCost=sum([materialBudget,hrs?.laborCents??null,extraCost]);
  const projectTotal=j.acceptedCents==null?null:j.acceptedCents+extraSale,result=minus(projectTotal,forecastCost);
  const resultBudget=sum([materialBudget,c?.laborCents??null,extraCost]),resultDelta=minus(resultBudget,forecastCost);
  const invoiced=data.invoices?data.invoices.filter(row=>!row.voided).reduce((total,row)=>total+row.cents,0):null;
  const invoiceBase=j.acceptedCents??null,outstanding=minus(invoiceBase,invoiced),invoicePercent=percent(invoiced,invoiceBase);
  return {resultDelta,extraCost,extraSale,extraCount:extras.length,budgetHours,actualHours,components,totalBudget,actualCost,forecastCost,projectTotal,result,invoiced,invoiceBase,outstanding,invoicePercent,margin:percent(result,projectTotal)};
}
function bar(actual,budget){
  const value=percent(actual,budget),width=value==null?0:Math.max(0,Math.min(100,value));
  return '<div class="pd-bar'+(value>100?' over':'')+'" aria-hidden="true"><span style="width:'+width+'%"></span></div>';
}
function budgetCard(title,budget,actual,forecast,unit){
  const format=value=>unit==='u'?(value==null?'—':num(value)+' u'):money(value);
  const pct=percent(actual,budget),delta=minus(forecast,budget);
  const prognosis=forecast==null||delta==null?'Prognose —':'Prognose '+format(forecast)+', '+(delta===0?'gelijk aan budget':format(Math.abs(delta))+(delta>0?' boven budget':' onder budget'));
  return '<section class="pd-card"><header><h2>'+title+'</h2><span class="pd-percent">'+(pct==null?'—':Math.round(pct)+'%')+'</span></header><div class="pd-three">'+
    [['Budget',budget],['Gerealiseerd',actual],['Restant',minus(budget,actual)]].map(([label,v])=>'<div><small>'+label+'</small><strong>'+format(v)+'</strong></div>').join('')+
    '</div>'+bar(actual,budget)+'<p class="pd-prognosis'+(delta>0?' amber':'')+'">'+prognosis+'</p></section>';
}
export function projectPage(data,company,tab='Overzicht'){
  const j=data.job,c=data.calculation,f=projectFigures(data),number=(j.projectNumber??c?.number)||'—';
  const status=j.projectStatus||(j.planned?'Ingepland':'Aan te maken');
  const color={flameguard:'#6A4CE2',flamestop:'#E0570F',flameseal:'#00A383',firestop:'#257DE0'}[company.toLowerCase()]||'#56606E';
  const address=[j.street,j.number,j.zip,j.city].filter(Boolean).join(' ')||'—';
  const planning='/uren/?tab=planning&project='+encodeURIComponent(j.id);
  const table=f.components.map(r=>{
    const pct=percent(r.actual,r.budget);
    return '<tr><th scope="row">'+r.name+'</th><td>'+money(r.budget)+(r.name==='Uren'?'<small>'+num(f.budgetHours)+' u</small>':'')+'</td><td>'+money(r.actual)+(r.name==='Uren'?'<small>'+num(f.actualHours)+' u</small>':'')+'</td><td>'+money(minus(r.budget,r.actual))+(r.name==='Uren'?'<small>'+num(minus(f.budgetHours,f.actualHours))+' u</small>':'')+'</td><td><div class="pd-consumption">'+bar(r.actual,r.budget)+'<span>'+(pct==null?'—':Math.round(pct)+'%')+'</span></div></td></tr>';
  }).join('');
  return '<style>'+styles+'</style><section class="offers-page project-detail"><nav class="pd-breadcrumb" aria-label="Kruimelpad"><button type="button" data-project-back>Projecten</button> › Project '+h(number)+'</nav>'+
    '<header class="pd-heading"><div><div class="pd-eyebrow">Project '+h(number)+' <span class="pd-status">'+h(status)+'</span></div><h1>'+h(j.name)+'</h1></div><div class="pd-actions">'+
    (data.canHours?'<a class="offers-primary" href="'+h(planning)+'">Inplannen</a>':'')+
    (data.canPlan?'<details class="pd-action-menu"><summary>Acties</summary><div><button type="button" data-project-status-change="Ingepland">Ingepland</button><button type="button" data-project-status-change="In uitvoering">In uitvoering zetten</button><button type="button" data-project-status-change="Afgerond">Afronden</button></div></details>':'')+'</div></header>'+
    '<div class="pd-meta"><span><i style="background:'+color+'"></i>'+h(company)+'</span><span>♙ '+h(j.customer||j.winner||'—')+'</span><span>⌖ '+h(address)+'</span><span>Uitvoerder —</span><span>Start '+date(data.hours?.start)+'</span></div>'+
    '<nav class="pd-tabs" aria-label="Projecttabbladen">'+['Overzicht','Projectinfo','Afspraken','Meerwerk','Facturatie','Uren','Materiaal','Notities','Logboek'].map(name=>'<button type="button" '+(name===tab?'aria-current="page" ':'')+(['Overzicht','Projectinfo','Afspraken','Meerwerk','Facturatie','Uren','Logboek','Notities','Materiaal'].includes(name)?'aria-label="'+name+'" data-project-tab="'+name+'"':'disabled')+'>'+name+(name==='Meerwerk'&&f.extraCount?'<span class="pd-tab-count">'+f.extraCount+'</span>':'')+(name==='Notities'&&((data.notes?.length||0)+(data.offerNotes?.length||0))?'<span class="pd-tab-count">'+((data.notes?.length||0)+(data.offerNotes?.length||0))+'</span>':'')+'</button>').join('')+'</nav>'+
    (data.calculationError?'<div role="status"><p>'+h(data.calculationError)+'</p><button class="offers-primary" type="button" data-project-retry>Opnieuw laden</button></div>':'')+
    (tab==='Overzicht'?'<section class="pd-card pd-financial"><div class="pd-equation"><div><small>Aanneemsom</small><strong>'+money(j.acceptedCents)+'</strong></div><span>+</span><div><small>Meerwerk</small><strong>'+money(f.extraSale)+'</strong></div><span>=</span><div class="pd-project-total"><small>Projecttotaal</small><strong>'+money(f.projectTotal)+'</strong></div></div>'+
    '<div class="pd-invoicing"><div><span>Gefactureerd · '+(f.invoicePercent==null?'—':Math.round(f.invoicePercent)+'%')+'<strong>'+money(f.invoiced)+'</strong></span><span>Openstaand<strong>'+money(f.outstanding)+'</strong></span></div>'+bar(f.invoiced,f.invoiceBase)+'</div></section>'+
    '<div class="pd-grid-three">'+budgetCard('Uren',f.budgetHours,f.actualHours,f.budgetHours,'u')+budgetCard('Materiaal',c?.materialDetails?.totalCents??c?.materialCents??null,null,c?.materialDetails?.totalCents??c?.materialCents??null,'eur')+
    '<section class="pd-card pd-result"><h2>Projectresultaat (prognose)</h2><div class="pd-result-values"><strong>'+money(f.result)+'</strong><span>'+ (f.margin==null?'—':f.margin.toFixed(1).replace('.',',')+'%')+'</span></div><p>Verwachte kosten <b>'+money(f.forecastCost)+'</b></p><p>Ten opzichte van begroot <b>'+(f.resultDelta==null?'—':f.resultDelta===0?'gelijk':money(Math.abs(f.resultDelta))+(f.resultDelta>0?' hoger':' lager'))+'</b></p><small>Materiaal uit de calculatie + geregistreerde uren × het bijbehorende ZZP-uurtarief uit Uren + ingevoerde meerwerkkosten. Vergelijking met begrote materiaal- en urenkosten. Ontbrekende bedragen of tarieven blijven onbekend.</small></section></div>'+
    '<div class="pd-grid-two"><section class="pd-card pd-costs"><header><div><h2>Kostenoverzicht</h2><p>realisatie tegenover budget</p></div></header><div class="pd-table-scroll"><table><thead><tr><th>Onderdeel</th><th>Budget</th><th>Realisatie</th><th>Restant</th><th>Verbruikt</th></tr></thead><tbody>'+table+'</tbody><tfoot><tr><th>Totaal kosten</th><td>'+money(f.totalBudget)+'</td><td>'+money(f.actualCost)+'</td><td>'+money(minus(f.totalBudget,f.actualCost))+'</td><td>—</td></tr></tfoot></table></div></section>'+
    '<section class="pd-card"><header><div><h2>Voortgang tegenover budget</h2><p>kosten, opgeteld per week</p></div><small>Realisatie · Budget</small></header><div class="pd-chart-empty">—<p>Weekgegevens voor geplande en gerealiseerde kosten zijn nog niet beschikbaar.</p></div></section></div>':projectTab(data,company,tab))+'</section>';
}

function projectTab(data,company,tab){
  const j=data.job,hours=data.hours;
  const item=(label,value)=>'<div class="'+(['Omschrijving','Werkadres'].includes(label)?'pd-info-wide':'')+'"><dt>'+label+'</dt><dd>'+h(value??'—')+'</dd></div>';
  if(tab==='Projectinfo'){
    return '<section class="pd-card pd-info-panel"><header><h2>Projectgegevens</h2>'+
      (data.canPlan?'<button type="button" class="offers-primary" data-project-info-edit>Gegevens wijzigen</button>':'')+'</header><dl class="pd-info pd-info-read">'+
      item('Projectnummer',(j.projectNumber??data.calculation?.number)||null)+item('Projectnaam',j.name)+item('Bedrijf',company)+
      item('Opdrachtgever',j.customer||j.winner)+item('Status',j.projectStatus||(j.planned?'Ingepland':'Aan te maken'))+item('Startdatum werk',date(hours?.start))+
      item('Werkadres',[j.street,j.number,j.zip,j.city].filter(Boolean).join(' ')||null)+item('Omschrijving',(j.projectDescription??data.calculation?.description)||null)+'</dl>'+
      ((data.purchaseOrders||[]).length?'<section class="pd-note"><h3>Inkooporder</h3><ul>'+data.purchaseOrders.map(file=>'<li><a href="/api/steel/purchase-order?job='+encodeURIComponent(j.id)+'&amp;id='+encodeURIComponent(file.id)+'">'+h(file.name)+'</a> · '+h(file.actor)+'</li>').join('')+'</ul></section>':'')+
      (data.canHours?'<div class="pd-info-footer"><a href="/uren/?tab=planning&amp;project='+encodeURIComponent(j.id)+'">Planning openen in Uren</a></div>':'')+
      (data.canPlan?projectInfoForm(data):'')+'</section>';
  }
  if(tab==='Afspraken'){
    const rows=hours?.appointments||[];
    return '<section class="pd-card pd-costs"><header><div><h2>Ingeplande afspraken</h2><p>Datums en medewerkers uit Uren</p></div>'+
      (data.canHours?'<a class="offers-primary" href="/uren/?tab=planning&amp;project='+encodeURIComponent(j.id)+'">Planning openen</a>':'')+'</header>'+
      '<div class="pd-table-scroll"><table><thead><tr><th>Datum</th><th>Medewerker</th><th>Begintijd</th><th>Eindtijd</th><th>Status</th></tr></thead><tbody>'+
      (rows.map(row=>'<tr><td>'+date(row.day)+'</td><td>'+h(row.worker||'—')+'</td><td>'+h(row.starts||'—')+'</td><td>'+h(row.ends||'—')+'</td><td><span class="pd-status">'+(row.status==='published'?'Gepubliceerd':row.removed?'Verwijdering in concept':'Concept')+'</span></td></tr>').join('')||'<tr><td colspan="5">Nog geen diensten voor dit project ingepland in Uren.</td></tr>')+
      '</tbody></table></div></section>';
  }
  if(tab==='Meerwerk')return extraTab(data);
  if(tab==='Facturatie')return invoiceTab(data);
  if(tab==='Uren'){
    const rows=(hours?.records||[]).map(row=>'<tr><td>'+date(row.work_day)+'</td><td>'+h(row.worker||'—')+'</td><td>'+num(row.minutes/60)+' u</td><td>'+money(row.rate)+'</td><td>'+money(row.rate==null?null:Math.round(row.minutes*row.rate/60))+'</td></tr>').join('');
    return '<section class="pd-card pd-costs"><header><div><h2>Uren van dit project</h2><p>'+num(hours?.minutes==null?null:hours.minutes/60)+' u geregistreerd</p></div>'+
      (data.canHours?'<a class="offers-primary" href="/uren/?tab=planning&amp;project='+encodeURIComponent(j.id)+'">Open project in Uren</a>':'')+'</header>'+
      '<div class="pd-table-scroll"><table><thead><tr><th>Werkdag</th><th>Medewerker</th><th>Uren</th><th>Uurtarief</th><th>Kosten</th></tr></thead><tbody>'+
      (rows||'<tr><td colspan="5">Nog geen afgeronde urenregistraties voor dit project.</td></tr>')+'</tbody></table></div></section>';
  }
  if(tab==='Logboek'){
    const events=[...(data.logbook||[]).map(row=>({...row,source:'Project / offertetraject'})),...(hours?.logs||[]).map(row=>({...row,source:'Uren'})),...(data.calculation?.activity||[]).map(row=>({...row,event:row.event+(row.count>1?' ('+row.count+'×)':''),source:'Calculatie'}))].sort((a,b)=>b.at-a.at);
    const format=new Intl.DateTimeFormat('nl-NL',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Amsterdam'});
    return '<section class="pd-card"><header><h2>Logboek</h2></header><ol class="pd-log">'+events.map(row=>'<li><div><strong>'+h(row.event)+'</strong><p>'+h(row.actor||'—')+' · '+h(row.source)+'</p></div><time>'+h(format.format(row.at))+'</time></li>').join('')+'</ol>'+(events.length?'':'<p>Nog geen vastgelegde wijzigingen voor dit project.</p>')+'</section>';
  }
  if(tab==='Notities'){
    const format=new Intl.DateTimeFormat('nl-NL',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Amsterdam'});
    return '<div class="pd-grid-two"><section class="pd-card"><header><h2>Notities uit het offertetraject</h2></header>'+
      ((data.offerNotes||[]).map(row=>'<article class="pd-note"><small>'+h(row.label)+'</small><p>'+h(row.body)+'</p></article>').join('')||'<p>Geen notities uit het offertetraject.</p>')+
      '</section><section class="pd-card"><header><h2>Interne projectnotities</h2></header><form data-project-note-form><label for="project-note">Nieuwe interne notitie</label><textarea id="project-note" name="note" required maxlength="5000" rows="4"></textarea><p data-project-note-error role="alert"></p><button class="offers-primary" type="submit">Notitie opslaan</button></form>'+
      (data.notes||[]).map(row=>'<article class="pd-note"><small>'+h(row.actor)+' · '+h(format.format(row.at))+'</small><p>'+h(row.body)+'</p></article>').join('')+'</section></div>';
  }
  if(tab==='Materiaal'){
    const details=data.calculation?.materialDetails;
    const type=value=>value==='column'?'Kolom':value==='beam'?'Ligger':value;
    const fixed=value=>value==null?'—':new Intl.NumberFormat('nl-NL',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
    const euro=value=>money(value==null?null:Math.round(value*100));
    const temp=value=>value==null?'—':num(value)+'°C';
    const rows=(details?.objectRows||[]).map(row=>'<tr><td>'+h(type(row.objectType))+(row.profileLabel?' ('+h(row.profileLabel)+')':'')+'</td><td>'+num(row.aantal)+'</td><td>'+h(row.treatmentType.charAt(0).toUpperCase()+row.treatmentType.slice(1))+(row.fireRatingLabel?' '+h(row.fireRatingLabel):'')+'</td><td>'+temp(row.criticalTempC)+'</td><td>'+fixed(row.totalLengthM)+'</td><td>'+fixed(row.totalSurfaceM2)+' m²</td><td>'+(row.treatmentType==='coaten'&&row.totalAmount===0?'via coating':euro(row.avgPricePerM))+'</td><td>'+euro(row.totalAmount)+'</td></tr>').join('');
    const coating=(details?.coatingRows||[]).map(row=>'<tr class="pd-coating-row"><td>↳ Coating '+h(row.objectType==='column'?'Kolommen':row.objectType==='beam'?'Liggers':row.objectType)+'</td><td>—</td><td>'+h(row.productName)+' · DFT '+h(row.dftMm)+' mm · '+num(row.fireMinutes)+' min · '+temp(row.criticalTempC)+'</td><td>'+temp(row.criticalTempC)+'</td><td>—</td><td>'+fixed(row.totalSurfaceM2)+' m²</td><td>'+euro(row.unitPrice)+'/m²</td><td>'+euro(row.totalAmount)+'</td></tr>').join('');
    return '<section class="pd-card pd-material-details"><header><h2>Gedetailleerde Regels</h2>'+(details?'<small>'+details.objectRows.length+' regels</small>':'')+'</header><div class="pd-table-scroll"><table><thead><tr>'+
      ['Objecttype','Aantal','Behandeling','Krit. temp.','Str. meter','m²','Prijs/m','Totaal'].map(label=>'<th>'+label+'</th>').join('')+'</tr></thead><tbody>'+
      (rows+coating||'<tr><td colspan="8">'+(details?'Geen regels.':'De gedetailleerde regels uit de calculatie zijn niet beschikbaar.')+'</td></tr>')+
      '</tbody>'+(details?'<tfoot><tr><th colspan="7">Totaal</th><td>'+money(details.totalCents)+'</td></tr></tfoot>':'')+'</table></div></section>';
  }

  return '';
}

function projectInfoForm(data){
  const j=data.job,status=j.projectStatus||(j.planned?'Ingepland':'Aan te maken');
  const field=(label,key,value='',type='text',extra='')=>'<label>'+label+'<input name="'+key+'" value="'+h(value??'')+'" type="'+type+'" '+extra+'></label>';
  const statuses=[...new Set([status,'Ingepland','In uitvoering','Afgerond'])];
  return '<dialog class="offers-dialog pd-info-editor pd-info-dialog" data-project-info-dialog aria-labelledby="pd-info-title"><header><div><h2 id="pd-info-title">Projectgegevens wijzigen</h2><p>'+h(j.name)+'</p></div><button type="button" class="offers-dismiss" data-project-info-cancel aria-label="Sluiten">×</button></header><form data-project-info-form>'+
    '<input type="hidden" name="version" value="'+h(data.infoVersion)+'"><div class="pd-info-form-grid">'+
    field('Projectnummer','number',j.projectNumber??data.calculation?.number,'text','maxlength="80"')+
    field('Projectnaam','name',j.name,'text','required maxlength="180"')+
    field('Opdrachtgever','customer',j.customer||j.winner||'','text','maxlength="180"')+
    '<label>Status<select aria-label="Status" name="status">'+statuses.map(value=>'<option '+(value===status?'selected':'')+'>'+h(value)+'</option>').join('')+'</select></label></div>'+
    '<label>Omschrijving<textarea aria-label="Omschrijving" name="description" rows="4" maxlength="5000">'+h(j.projectDescription??data.calculation?.description??'')+'</textarea></label>'+
    '<fieldset><legend>Werkadres</legend><div class="pd-info-form-grid">'+field('Straat','street',j.street,'text','maxlength="180"')+field('Huisnummer','houseNumber',j.number,'text','maxlength="180"')+
    field('Postcode','zip',j.zip,'text','maxlength="180"')+field('Plaats','city',j.city,'text','maxlength="180"')+'</div>'+
    '<details><summary>Coördinaten handmatig invullen</summary><div class="pd-info-form-grid">'+field('Breedtegraad','lat',j.lat,'number','step="any" min="-90" max="90"')+field('Lengtegraad','lng',j.lng,'number','step="any" min="-180" max="180"')+'</div></details></fieldset>'+
    '<p data-project-info-error role="alert"></p><div class="pd-info-actions"><button type="button" data-project-info-cancel>Annuleren</button><button type="submit" class="offers-primary">Projectgegevens opslaan</button></div></form></dialog>';
}


function extraTab(data){
  const f=projectFigures(data),rows=data.extras||[],files=data.projectFiles||[];
  return '<section class="pd-card pd-invoices"><header><div><h2>Meerwerk</h2><p>Kosten en klantbedragen per regel · excl. btw</p></div>'+
    (data.canPlan?'<button type="button" class="offers-primary" data-extra-new>Regel toevoegen</button>':'')+'</header>'+
    '<div class="pd-invoice-stats">'+[['Kosten',f.extraCost],['Klantbedrag',f.extraSale],['Resultaat meerwerk',f.extraSale-f.extraCost]].map(([label,value])=>'<div><small>'+label+'</small><strong>'+money(value)+'</strong></div>').join('')+'</div>'+
    '<div class="pd-table-scroll"><table><thead><tr><th>Onderdeel</th><th>Omschrijving</th><th>Kosten</th><th>Klantbedrag</th><th>Status</th><th>Acties</th></tr></thead><tbody>'+
    (rows.map(row=>'<tr><td>'+h(row.kind)+'</td><td class="pd-invoice-note">'+h(row.description)+'<small>'+h(row.actor)+'</small></td><td>'+money(row.cost)+'</td><td>'+money(row.sale)+'</td><td>'+(row.voided?'Vervallen':'Actief')+'</td><td>'+
      (data.canPlan?(row.voided?'<button type="button" data-extra-restore="'+h(row.id)+'">Herstellen</button>':'<button type="button" data-extra-edit="'+h(row.id)+'">Wijzigen</button><button type="button" data-extra-void="'+h(row.id)+'">Vervallen verklaren</button>'):'')+'</td></tr>').join('')||'<tr><td colspan="6">Nog geen meerwerkregels toegevoegd.</td></tr>')+
    '</tbody></table></div><p data-extra-error role="alert"></p>'+
    '<dialog class="offers-dialog pd-invoice-dialog" data-extra-dialog aria-labelledby="pd-extra-title"></dialog></section>'+
    '<section class="pd-card pd-extra-files"><header><h2>Meerwerk-PDF’s</h2></header>'+
    (data.canPlan?'<form data-project-file-form><label>PDF toevoegen<input aria-label="PDF toevoegen" type="file" name="pdf" accept="application/pdf,.pdf" required></label><p>Maximaal 2,6 MB per PDF</p><p data-project-file-error role="alert"></p><button class="offers-primary" type="submit">PDF opslaan</button></form>':'')+
    '<ul>'+files.map(row=>'<li><a href="/api/steel/project-file?job='+encodeURIComponent(data.job.id)+'&amp;id='+encodeURIComponent(row.id)+'">'+h(row.name)+'</a><small> · '+h(row.actor)+'</small></li>').join('')+'</ul></section>';
}
export function extraForm(row,id){
  const field=(label,key,value)=>'<label>'+label+'<input aria-label="'+label+'" name="'+key+'" value="'+h(value)+'" type="text" required inputmode="decimal"></label>';
  return '<header><h2 id="pd-extra-title">'+(row?'Meerwerkregel wijzigen':'Meerwerkregel toevoegen')+'</h2><button class="offers-dismiss" type="button" data-extra-close aria-label="Sluiten">×</button></header>'+
    '<form data-extra-form><input type="hidden" name="extraId" value="'+h(row?.id||id)+'"><input type="hidden" name="revision" value="'+(row?.revision||0)+'">'+
    '<label>Onderdeel<select name="kind" aria-label="Onderdeel">'+['Materiaal','Uren','Parkeerkosten','Overige kosten'].map(kind=>'<option '+(row?.kind===kind?'selected':'')+'>'+kind+'</option>').join('')+'</select></label>'+
    '<label>Omschrijving<textarea name="description" aria-label="Omschrijving" required maxlength="1000" rows="3">'+h(row?.description||'')+'</textarea></label><div class="pd-info-form-grid">'+
    field('Kosten excl. btw','cost',row?String(row.cost/100).replace('.',','):'')+field('Klantbedrag excl. btw','sale',row?String(row.sale/100).replace('.',','):'')+'</div><p data-extra-form-error role="alert"></p>'+
    '<div class="pd-info-actions"><button type="button" data-extra-close>Annuleren</button><button type="submit" class="offers-primary">Meerwerk opslaan</button></div></form>';
}

function invoiceTab(data){
  const f=projectFigures(data),rows=data.invoices||[];
  return '<section class="pd-card pd-invoices"><header><div><h2>Facturatie</h2><p>Facturen bij dit project · bedragen excl. btw</p></div>'+
    (data.canPlan?'<button type="button" class="offers-primary" data-invoice-new>Factuur registreren</button>':'')+'</header>'+
    '<div class="pd-invoice-stats">'+[['Offertebedrag',f.invoiceBase],['Gefactureerd',f.invoiced],['Openstaand',f.outstanding]].map(([label,value])=>'<div><small>'+label+'</small><strong>'+money(value)+'</strong></div>').join('')+'</div>'+
    '<div class="pd-table-scroll"><table><thead><tr><th>Factuurnummer</th><th>Factuurdatum</th><th>Omschrijving</th><th>Bedrag excl. btw</th><th>Status</th><th>Acties</th></tr></thead><tbody>'+
    (rows.map(row=>'<tr><td><strong>'+h(row.number)+'</strong><small>'+h(row.actor)+'</small></td><td>'+date(row.day)+'</td><td class="pd-invoice-note">'+h(row.note||'—')+'</td><td>'+money(row.cents)+'</td><td><span class="pd-status">'+(row.voided?'Vervallen':'Geregistreerd')+'</span></td><td>'+
      (data.canPlan?(row.voided?'<button type="button" data-invoice-restore="'+h(row.id)+'">Herstellen</button>':'<button type="button" data-invoice-edit="'+h(row.id)+'">Wijzigen</button><button type="button" data-invoice-void="'+h(row.id)+'">Vervallen verklaren</button>'):'')+'</td></tr>').join('')||'<tr><td colspan="6">Nog geen facturen geregistreerd bij dit project.</td></tr>')+
    '</tbody></table></div><p data-invoice-error role="alert"></p>'+
    '<dialog class="offers-dialog pd-invoice-dialog" data-invoice-dialog aria-labelledby="pd-invoice-title"></dialog></section>';
}
export function invoiceForm(row,id){
  const field=(label,key,value='',type='text',extra='')=>'<label>'+label+'<input aria-label="'+label+'" name="'+key+'" value="'+h(value)+'" type="'+type+'" '+extra+'></label>';
  return '<header><h2 id="pd-invoice-title">'+(row?'Factuur wijzigen':'Factuur registreren')+'</h2><button class="offers-dismiss" type="button" data-invoice-close aria-label="Sluiten">×</button></header>'+
    '<form data-invoice-form><input type="hidden" name="invoiceId" value="'+h(row?.id||id)+'"><input type="hidden" name="revision" value="'+(row?.revision||0)+'"><div class="pd-info-form-grid">'+
    field('Factuurnummer','number',row?.number||'','text','required maxlength="80"')+field('Factuurdatum','day',row?.day||'','date','required')+
    field('Bedrag excl. btw','amount',row?String(row.cents/100).replace('.',','):'','text','required inputmode="decimal"')+'</div>'+
    '<label>Omschrijving<textarea name="note" aria-label="Omschrijving" rows="3" maxlength="1000">'+h(row?.note||'')+'</textarea></label><p data-invoice-form-error role="alert"></p>'+
    '<div class="pd-info-actions"><button type="button" data-invoice-close>Annuleren</button><button type="submit" class="offers-primary">Factuur opslaan</button></div></form>';
}
const styles=`
.pd-extra-files{margin-top:18px}.pd-extra-files input{display:block;min-height:44px;margin-top:12px}.pd-extra-files p,.pd-extra-files small{color:#56606E}.pd-extra-files li{padding:10px 0;overflow-wrap:anywhere}.pd-extra-files a{color:#1F4FD8}.pd-invoice-dialog select{width:100%;height:44px;border:1px solid #CDD4DF;border-radius:8px;margin-top:8px;background:white;padding:10px 12px;font:inherit}
.pd-material-details table{width:100%;min-width:1100px;border-collapse:collapse;font-variant-numeric:tabular-nums}.pd-material-details th,.pd-material-details td{padding:14px 12px;border-bottom:1px solid #E1E5EB;text-align:right}.pd-material-details th{font-size:12px;color:#56606E;background:#F7F8FA}.pd-material-details :is(th,td):first-child,.pd-material-details :is(th,td):nth-child(3){text-align:left}.pd-material-details td:last-child{font-weight:700;color:#1F4FD8}.pd-material-details .pd-coating-row{font-style:italic;background:#F7F8FA}.pd-material-details tfoot th{text-align:left}.pd-material-details tfoot td{font-weight:700;background:#F7F8FA}.pd-three strong{overflow-wrap:anywhere}
.pd-info-editor{margin-top:24px;padding-top:16px;border-top:1px solid #E1E5EB}.pd-info-editor summary{cursor:pointer;min-height:44px;color:#1F4FD8;padding:12px 0;box-sizing:border-box}.pd-info-editor form{margin-top:12px}.pd-info-editor label{display:block;color:#56606E;font-size:13px;font-weight:600}.pd-info-editor input,.pd-info-editor select{box-sizing:border-box;display:block;width:100%;height:44px;margin:8px 0 16px;padding:8px 10px;border:1px solid #CDD4DF;border-radius:8px;background:white;color:#14181F;font:inherit}.pd-info-editor fieldset{margin-top:16px;border:1px solid #E1E5EB;border-radius:8px;padding:16px}.pd-info-actions{display:flex;justify-content:flex-end;gap:12px;margin-top:16px}.pd-info-actions button{min-height:44px;border-radius:8px;padding:8px 16px}.pd-info-actions [data-project-info-cancel]{border:1px solid #E1E5EB;background:white;color:#14181F}
.pd-info{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;margin:0}.pd-info dt{font-size:12px;color:#56606E;margin-bottom:8px}.pd-info dd{margin:0;overflow-wrap:anywhere}.pd-log{list-style:none;padding:0;margin:0}.pd-log li{display:flex;justify-content:space-between;gap:16px;padding:16px 0;border-bottom:1px solid #E1E5EB}.pd-log p,.pd-log time{font-size:12px;color:#56606E}.pd-log time{white-space:nowrap}.pd-note{padding:18px 0;border-top:1px solid #E1E5EB}.pd-note p{white-space:pre-wrap;overflow-wrap:anywhere}.pd-note small{color:#56606E}.project-detail textarea{display:block;width:100%;margin:12px 0;box-sizing:border-box;padding:12px;border:1px solid #CDD4DF;border-radius:8px;font:inherit}.project-detail [data-project-note-form] label{font-weight:600}@media(max-width:600px){.pd-info{grid-template-columns:1fr}.pd-log li{flex-direction:column;gap:4px}}
.project-detail{--pd-border:#E1E5EB}
.project-open,.pd-breadcrumb button{border:0;background:transparent;color:#1F4FD8;padding:0;text-align:left;cursor:pointer;font:inherit;min-height:44px}
.project-detail h1,.project-detail h2,.project-detail strong{font-family:"Space Grotesk",Inter,sans-serif}
.pd-breadcrumb{color:#56606E;margin-bottom:16px}
.pd-heading{display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap}
.pd-heading h1{font-size:34px;margin:10px 0 16px}
.pd-eyebrow{display:flex;gap:12px;align-items:center}
.pd-status{background:#E6EEFC;color:#163A9E;padding:5px 10px;border-radius:6px;font-size:12px}
.pd-actions{display:flex;align-items:center;gap:10px}
.pd-actions a{text-decoration:none}
.pd-meta{display:flex;flex-wrap:wrap;gap:12px 24px;color:#56606E;margin-bottom:24px}
.pd-meta i{width:8px;height:8px;display:inline-block;border-radius:50%;margin-right:8px}
.pd-tabs{display:flex;gap:4px;padding:4px;background:#E4E8EE;border-radius:9px;overflow:auto;margin-bottom:24px}
.pd-tabs button{min-height:44px;border:0;border-radius:6px;padding:8px 16px;white-space:nowrap;background:transparent;color:#56606E;font:inherit}
.pd-tabs [aria-current]{background:#14181F;color:white;font-weight:650}
.pd-tab-count{display:inline-block;min-width:18px;border-radius:12px;padding:1px 5px;margin-left:6px;background:#D9DEE6;color:#56606E;font-size:11px}
.pd-tabs button:disabled{opacity:.7}
.pd-card{background:white;border:1px solid #E1E5EB;border-radius:12px;padding:22px;min-width:0}
.pd-card h2{font-size:17px;margin:0}
.pd-card header{display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:22px}
.pd-card header p,.pd-prognosis{color:#56606E;font-size:12px;margin:6px 0 0}
.pd-financial{display:grid;grid-template-columns:1.5fr 1fr;gap:32px;margin-bottom:18px}
.pd-equation{display:flex;gap:18px;align-items:center;flex-wrap:wrap}
.pd-equation small{display:block;color:#56606E;margin-bottom:10px}
.pd-equation strong{font-size:22px}
.pd-equation>span{color:#929BA9}
.pd-equation .pd-project-total strong{font-size:36px}
.pd-invoicing>div:first-child{display:flex;justify-content:space-between;gap:12px;color:#56606E}
.pd-invoicing strong{display:block;color:#14181F;margin-top:8px;font-size:20px}
.pd-grid-three{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px;margin-bottom:18px}
.pd-three{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.pd-three small{display:block;font-size:12px;color:#56606E;margin-bottom:8px}
.pd-three strong{font-size:21px}
.pd-percent{background:#EEF1F5;border-radius:6px;padding:4px 8px;color:#56606E}
.pd-bar{height:7px;background:#EEF1F5;border-radius:4px;overflow:hidden;margin:18px 0 12px}
.pd-bar span{height:100%;display:block;background:#14181F}
.pd-bar.over span{background:#B42318}
.pd-prognosis.amber{color:#6B4400;font-weight:700}
.pd-result{background:#14181F;color:white;border-color:#14181F}
.pd-result-values{display:flex;justify-content:space-between;align-items:center;margin:26px 0}
.pd-result-values strong{font-size:36px}
.pd-result-values span{font-size:24px}
.pd-result p{display:flex;justify-content:space-between;color:#C5CBD4;border-top:1px solid #343C47;padding-top:12px}
.pd-result small{color:#C5CBD4;font-size:12px}
.pd-grid-two{display:grid;grid-template-columns:1.15fr 1fr;gap:18px}
.pd-table-scroll{overflow:auto}
.pd-costs table{min-width:580px;width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.pd-costs th,.pd-costs td{padding:12px 8px;text-align:right;border-bottom:1px solid #E1E5EB}
.pd-costs th:first-child{text-align:left}
.pd-costs th:last-child,.pd-costs td:last-child{text-align:left}
.pd-costs thead th{font-size:12px;color:#56606E}
.pd-costs td small{display:block;color:#56606E;font-size:11px;margin-top:4px}
.pd-consumption{display:flex;gap:8px;align-items:center}
.pd-consumption .pd-bar{width:65px;margin:0}
.pd-chart-empty{min-height:250px;display:flex;flex-direction:column;justify-content:center;text-align:center;color:#56606E}
.pd-chart-empty p{max-width:320px;margin:16px auto;font-size:13px}
.pd-action-menu{position:relative}
.pd-action-menu summary{border:1px solid #E1E5EB;border-radius:8px;padding:12px;min-height:44px;cursor:pointer;background:white}
.pd-action-menu>div{position:absolute;right:0;top:100%;z-index:5;min-width:200px;background:white;border:1px solid #E1E5EB;border-radius:8px;padding:8px;box-shadow:0 12px 24px #14181f20}
.pd-action-menu button{display:block;min-height:44px;width:100%;border:0;background:white;text-align:left;padding:8px;font:inherit}
.pd-action-menu button:hover{background:#F2F4F7}
@media(max-width:1100px){.pd-financial,.pd-grid-two{grid-template-columns:1fr}.pd-grid-three{grid-template-columns:1fr}}
@media(max-width:600px){.pd-card{padding:16px}.pd-heading h1{font-size:28px}.pd-equation{gap:12px}.pd-equation strong{font-size:18px}.pd-equation .pd-project-total strong{font-size:28px}.pd-three strong{font-size:18px}}

.pd-info-read{grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}
.pd-info-read>div{padding:16px 18px;border:1px solid #E1E5EB;border-radius:8px;background:#F7F8FA}
.pd-info-read dt{font-size:12px;margin-bottom:8px}
.pd-info-read dd{color:#14181F;font-size:14px;line-height:1.55;white-space:pre-wrap}
.pd-info-wide{grid-column:span 3}
.pd-info-footer{display:flex;justify-content:flex-end;margin-top:18px}
.pd-info-footer a{min-height:44px;display:inline-flex;align-items:center;color:#1F4FD8;text-decoration:none}
.pd-info-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.project-detail .pd-info-dialog,.project-detail .pd-invoice-dialog{width:calc(100% - 32px);max-width:820px;max-height:88dvh;overflow:auto;box-sizing:border-box;padding:24px;margin:auto;border:1px solid #E1E5EB;border-radius:14px;background:white;color:#14181F;box-shadow:0 24px 80px #14181f40}
.project-detail .pd-invoice-dialog{max-width:640px}
.pd-info-dialog::backdrop,.pd-invoice-dialog::backdrop{background:rgb(20 24 31 / 55%)}
.pd-info-dialog header,.pd-invoice-dialog header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;border-bottom:1px solid #E1E5EB;padding-bottom:16px;margin-bottom:20px}
.pd-info-dialog header p{color:#56606E;margin:8px 0 0;font-size:13px}
.pd-info-dialog input,.pd-info-dialog select,.pd-invoice-dialog input{box-sizing:border-box;display:block;width:100%;height:44px;margin:8px 0 0;padding:10px 12px;border:1px solid #CDD4DF;border-radius:8px;background:white;color:#14181F;font:inherit}
.pd-info-dialog label,.pd-invoice-dialog label{display:block;color:#56606E;font-size:13px;font-weight:600;min-width:0}
.pd-info-dialog form>label,.pd-invoice-dialog form>label{margin-top:18px}
.pd-info-dialog fieldset{margin-top:20px;background:#F7F8FA;border:1px solid #E1E5EB}
.pd-info-dialog .pd-info-actions,.pd-invoice-dialog .pd-info-actions{border-top:1px solid #E1E5EB;padding-top:18px}
.pd-invoice-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-bottom:24px}
.pd-invoice-stats>div{padding:16px;background:#F7F8FA;border:1px solid #E1E5EB;border-radius:8px}
.pd-invoice-stats small{display:block;color:#56606E;font-size:12px;margin-bottom:8px}
.pd-invoice-stats strong{font-size:24px}
.pd-invoices table{width:100%;min-width:850px;border-collapse:collapse;font-variant-numeric:tabular-nums}
.pd-invoices th,.pd-invoices td{padding:14px 12px;text-align:left;border-bottom:1px solid #E1E5EB}
.pd-invoices th{font-size:12px;background:#F7F8FA;color:#56606E}
.pd-invoices th:nth-child(4),.pd-invoices td:nth-child(4){text-align:right;white-space:nowrap}
.pd-invoices td small{display:block;color:#56606E;font-size:11px;margin-top:6px}
.pd-invoices td button{border:1px solid #E1E5EB;border-radius:8px;background:white;color:#1F4FD8;min-height:44px;padding:8px 12px;margin:2px;cursor:pointer;font:inherit}
.pd-invoice-note{white-space:pre-wrap;overflow-wrap:anywhere;max-width:300px}
@media(max-width:850px){.pd-info-read{grid-template-columns:repeat(2,minmax(0,1fr))}.pd-info-wide{grid-column:span 2}}
@media(max-width:600px){.pd-info-read,.pd-info-form-grid,.pd-invoice-stats{grid-template-columns:minmax(0,1fr)}.pd-info-wide{grid-column:auto}.project-detail .pd-info-dialog,.project-detail .pd-invoice-dialog{padding:18px}.pd-info-panel header{align-items:flex-start;flex-wrap:wrap}.pd-info-actions{flex-wrap:wrap}.pd-invoice-stats strong{overflow-wrap:anywhere}}
`;
