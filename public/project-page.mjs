import {companyDot,phases,phase,badge,logbook,appointmentStatus} from './project-display.mjs';
import {projectFigures} from './project-forecast.mjs';
import {controlPage,controlStyles,showForecast,hoursRows} from './project-control-ui.mjs';
export {projectFigures};


const h=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=(value,whole=false)=>value==null?'—':new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR',minimumFractionDigits:whole?0:2,maximumFractionDigits:whole?0:2}).format(value/100);
const num=value=>value==null?'—':new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format(value);
const date=value=>value?new Intl.DateTimeFormat('nl-NL',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z')):'—';
const detailStatus=data=>phase(data.job,data.control);
const addressOf=j=>[[j.street,j.number].filter(Boolean).join(' '),[j.zip,j.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
const planningLink=(j,title)=>'<a class="offers-primary" href="/uren/?tab=planning&amp;project='+encodeURIComponent(j.id)+'">'+title+'</a>';

export function projectPage(data,company,tab='Overzicht'){
  const j=data.job,c=data.calculation,f=projectFigures(data),number=j.projectNumber||'Projectnummer nog niet toegekend';
  const edit=!data.control?.closedAt&&(data.projectRights?.edit??data.canPlan),complete=!data.control?.closedAt&&(data.projectRights?.complete??data.canPlan);
  const status=detailStatus(data);
  const address=addressOf(j),materials=c?.materialDetails;
  const counts={Afspraken:data.hours?.appointments?.length,Materiaal:(materials?.objectRows?.length||0)+(materials?.coatingRows?.length||0),
    Meerwerk:f.extraCount,Notities:(data.notes?.length||0)+(data.offerNotes?.length||0),Facturatie:data.invoices?.length,
    Prognose:f.risks?.length||(f.complete===false?1:0)};
  const tabs=['Overzicht',...(showForecast(data)?['Prognose']:[]),'Projectinfo','Afspraken','Meerwerk','Facturatie','Uren','Materiaal','Notities','Logboek'].filter(name=>!(
    data.projectRights&&(!data.projectRights.hours&&['Uren','Afspraken'].includes(name)||!data.projectRights.sale&&name==='Facturatie'||!data.projectRights.purchase&&name==='Materiaal')));
  if(!tabs.includes(tab))tab='Overzicht';
  const choice=(value,label,note)=>`<button type="button" data-project-status-change="${value}"><b>${label}</b><small>${note}</small></button>`;
  const menu=(edit?choice('Ingepland','Ingepland','Afspraken staan in Uren')+choice('In uitvoering','In uitvoering zetten','Het werk is gestart op locatie'):'')+
    (complete&&j.projectStatus!=='Afgerond'?choice('Afgerond','Technisch gereed melden','Start de eindcontrole'):'');
  return `<style>${styles+controlStyles}</style><section class="offers-page project-detail pj">
    <div class="pj-head"><div class="pd-actions">${data.canHours&&!data.control?.closedAt?planningLink(j,'Inplannen'):''}
      ${menu?'<details class="pd-action-menu"><summary>Status wijzigen</summary><div>'+menu+'</div></details>':''}</div>
    <nav class="pd-breadcrumb" aria-label="Kruimelpad"><button type="button" data-project-back>Projecten</button> › ${h(number)}</nav>
    <header class="pd-heading"><h1>${h(j.name)}</h1>${badge(status)}</header>
    <div class="pd-meta">${companyDot(company)}<span>Opdrachtgever <b>${h(j.customer||j.winner||'—')}</b></span><span>${h(address||'Werkadres ontbreekt')}</span>
    <span>Projectleider <b>${h(f.ownerName||'—')}</b></span><span>Start <b>${date(data.hours?.start||j.projectStart)}</b></span></div>
    <ol class="pj-phases" aria-label="Projectfase">${phases.map((label,i)=>`<li ${status===label?'class="current"':i<phases.indexOf(status)?'class="done"':''}>${label}</li>`).join('')}</ol></div>`+
    '<nav class="pd-tabs" aria-label="Projecttabbladen">'+tabs.map(name=>{
      const count=counts[name];
      return '<button type="button" '+(name===tab?'aria-current="page" ':'')+'aria-label="'+name+'" data-project-tab="'+name+'">'+name+(count?'<span class="pd-tab-count">'+count+'</span>':'')+'</button>';
    }).join('')+'</nav><p data-control-notice tabindex="-1" role="status"></p>'+
    (data.calculationError?'<div role="status"><p>'+h(data.calculationError)+'</p><button class="offers-primary" type="button" data-project-retry>Opnieuw laden</button></div>':'')+
    (tab==='Overzicht'||tab==='Prognose'?controlPage(data,f,tab==='Overzicht'):projectTab(data,company,tab))+'</section>';
}

function projectTab(data,company,tab){
  const j=data.job,hours=data.hours;
  const item=(label,value)=>'<div class="'+(['Omschrijving','Werkadres'].includes(label)?'pd-info-wide':'')+'"><dt>'+label+'</dt><dd>'+h(value??'—')+'</dd></div>';
  if(tab==='Projectinfo'){
    const address=addressOf(j);
    const route=address?'<a class="pc-btn" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/dir/?api=1&amp;destination='+encodeURIComponent(address)+'">Route openen</a>':'';
    const aside='<aside class="pd-card"><h2>Werkadres</h2><p>'+h(address||'Vul het werkadres in bij Projectgegevens.')+'</p><div class="pc-actions">'+route+(data.canHours?planningLink(j,'Planning in Uren'):'')+'</div></aside>';

    return '<div class="pj-columns"><section class="pd-card pd-info-panel"><header><h2>Projectgegevens</h2>'+
      (!data.control?.closedAt&&(data.projectRights?.edit??data.canPlan)?'<button type="button" class="offers-primary" data-project-info-edit>Gegevens wijzigen</button>':'')+'</header><dl class="pd-info pd-info-read">'+
      item('Projectnummer',j.projectNumber||'Nog niet toegekend')+item('Projectnaam',j.name)+item('Bedrijf',company)+
      item('Opdrachtgever',j.customer||j.winner)+item('Status',detailStatus(data))+item('Startdatum werk',date(hours?.start||j.projectStart))+item('Projectleider',projectFigures(data).ownerName)+
      item('Werkadres',[j.street,j.number,j.zip,j.city].filter(Boolean).join(' ')||null)+item('Omschrijving',(j.projectDescription??data.calculation?.description)||null)+'</dl>'+
      ((data.purchaseOrders||[]).length?'<section class="pd-note"><h3>Inkooporder</h3><ul>'+data.purchaseOrders.map(file=>'<li><a href="/api/steel/purchase-order?job='+encodeURIComponent(j.id)+'&amp;id='+encodeURIComponent(file.id)+'">'+h(file.name)+'</a> · '+h(file.actor)+'</li>').join('')+'</ul></section>':'')+
      (!data.control?.closedAt&&(data.projectRights?.edit??data.canPlan)?projectInfoForm(data):'')+'</section>'+aside+'</div>';
  }
  if(tab==='Afspraken'){
    const rows=hours?.appointments||[];
    const day=new Intl.DateTimeFormat('nl-NL',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
    const totals=['Gepubliceerd','Concept','Verwijdering in concept'].map(label=>{
      const n=rows.filter(r=>appointmentStatus(r)===label).length;
      return n?badge(label,n+' '+label.toLowerCase()):'';
    }).join('');
    return `<section class="pd-card pd-costs pj-appointments"><header><h2>Ingeplande afspraken</h2>${data.canHours?planningLink(j,'Planning openen in Uren'):''}</header>
      <div class="pj-totals">${totals}</div>
      <div class="pd-table-scroll"><table><thead><tr><th>Datum</th><th>Medewerker</th><th>Begintijd</th><th>Eindtijd</th><th>Status</th></tr></thead><tbody>
      ${rows.map(r=>`<tr><td>${day.format(new Date(r.day))}</td><td>${h(r.worker||'—')}</td><td>${h(r.starts||'—')}</td><td>${h(r.ends||'—')}</td><td>${badge(appointmentStatus(r))}</td></tr>`).join('')||'<tr><td class="pj-empty" colspan="5">Plan de eerste afspraak in Uren. Hier zie je daarna de medewerker en werktijden.</td></tr>'}
      </tbody></table></div></section>`;
  }
  if(tab==='Meerwerk')return '<div class="pj-columns pj-extra">'+extraTab(data)+'</div>';
  if(tab==='Facturatie')return invoiceTab(data);
  if(tab==='Uren')return hoursRows(data);
  if(tab==='Logboek')return logbook(data);
  if(tab==='Notities'){
    const format=new Intl.DateTimeFormat('nl-NL',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Amsterdam'});
    return '<div class="pd-grid-two"><section class="pd-card"><header><h2>Notities uit het offertetraject</h2></header>'+
      ((data.offerNotes||[]).map(row=>'<article class="pd-note"><small>'+h(row.label)+'</small><p>'+h(row.body)+'</p></article>').join('')||'<p>Geen notities uit het offertetraject.</p>')+
      '</section><section class="pd-card"><header><h2>Interne projectnotities</h2></header>'+(data.projectRights?.edit===false?'':'<form data-project-note-form><label for="project-note">Nieuwe interne notitie</label><textarea id="project-note" name="note" required maxlength="5000" rows="4"></textarea><p data-project-note-error role="alert"></p><button class="offers-primary" type="submit">Notitie opslaan</button></form>')+
      (data.notes||[]).map(row=>'<article class="pd-note"><small>'+h(row.actor)+' · '+h(format.format(row.at))+'</small><p>'+h(row.body)+'</p></article>').join('')+'</section></div>';
  }
  if(tab==='Materiaal'){
    const details=data.calculation?.materialDetails;
    const type=value=>value==='column'?'Kolom':value==='beam'?'Ligger':value;
    const fixed=value=>value==null?'—':new Intl.NumberFormat('nl-NL',{minimumFractionDigits:2,maximumFractionDigits:2}).format(value);
    const euro=value=>money(value==null?null:Math.round(value*100));
    const temp=value=>value==null?'—':num(value)+'°C';
    const objects=details?.objectRows||[],coats=details?.coatingRows||[];
    const calcLink=data.canCalculator?`<a class="pc-btn" target="_blank" rel="noopener" href="/?offerteCalculatie=${encodeURIComponent(j.id)}&amp;offerteBedrijf=${encodeURIComponent(j.company)}#calculator">Openen in Calculator</a>`:'';
    const subtotal=items=>items.reduce((sum,r)=>sum+r.totalAmount,0);
    const chips=details?[['Bekleden',objects.filter(r=>r.treatmentType==='bekleden')],['Coating',[...objects.filter(r=>r.treatmentType==='coaten'),...coats]]]
      .filter(([,items])=>items.length).map(([label,items])=>`<span class="pj-badge">${label} · ${euro(subtotal(items))}</span>`).join(''):'';
    const coating=r=>`<tr class="pd-coating-row"><td>↳ Coating ${h(type(r.objectType))}</td><td>—</td>
      <td>${h(r.productName)} · DFT ${h(r.dftMm)} mm · ${num(r.fireMinutes)} min</td><td>${temp(r.criticalTempC)}</td><td>—</td>
      <td>${fixed(r.totalSurfaceM2)} m²</td><td>${euro(r.unitPrice)}/m²</td><td>${euro(r.totalAmount)}</td></tr>`;
    // De calculator groepeert coatings per product en laagdikte, soms over meerdere profielen.
    const groups=new Map();
    for(const r of coats){
      const index=objects.findLastIndex(o=>o.treatmentType==='coaten'&&o.objectType===r.objectType&&o.criticalTempC===r.criticalTempC&&
        (!o.fireRatingLabel||!r.fireMinutes||Number(o.fireRatingLabel.match(/\d+/)?.[0])===r.fireMinutes));
      groups.set(index,(groups.get(index)||'')+coating(r));
    }
    const rows=objects.map((r,i)=>{
      const via=r.treatmentType==='coaten'&&r.totalAmount===0;
      return `<tr><td>${h(type(r.objectType))} ${r.profileLabel?'('+h(r.profileLabel)+')':''}</td><td>${num(r.aantal)}</td>
        <td>${h(r.treatmentType[0].toUpperCase()+r.treatmentType.slice(1))} ${h(r.fireRatingLabel)}</td><td>${temp(r.criticalTempC)}</td>
        <td>${fixed(r.totalLengthM)}</td><td>${fixed(r.totalSurfaceM2)} m²</td><td>${via?'<small>via coating</small>':euro(r.avgPricePerM)}</td>
        <td class="${via?'pj-muted':''}">${euro(r.totalAmount)}</td></tr>${groups.get(i)||''}`;
    }).join('')+(groups.get(-1)||'');
    return `<section class="pd-card pd-material-details"><header><div><h2>Materiaal uit de calculatie</h2>
      ${details?`<p>${objects.length} ${objects.length===1?'regel':'regels'} · ${coats.length} ${coats.length===1?'coatingregel':'coatingregels'} · excl. btw</p>`:''}</div>${calcLink}</header>
      <div class="pj-totals">${chips}</div><div class="pd-table-scroll"><table><thead><tr>
      ${['Objecttype','Aantal','Behandeling','Krit. temp.','Str. meter','m²','Prijs','Totaal'].map(label=>'<th>'+label+'</th>').join('')}</tr></thead><tbody>
      ${rows||'<tr><td colspan="8" class="pj-empty">Er zijn geen materiaalregels beschikbaar uit de calculatie.</td></tr>'}</tbody>
      ${details?'<tfoot><tr><th colspan="7">Totaal</th><td>'+money(details.totalCents)+'</td></tr></tfoot>':''}</table></div></section>`;
  }

  return '';
}

function projectInfoForm(data){
  const j=data.job,status=j.projectStatus||(j.planned?'Ingepland':'Aan te maken');
  const field=(label,key,value='',type='text',extra='')=>'<label>'+label+'<input name="'+key+'" value="'+h(value??'')+'" type="'+type+'" '+extra+'></label>';
  const statuses=[...new Set([status,'Ingepland','In uitvoering',...(data.projectRights?.complete===false?[]:['Afgerond'])])];
  return '<dialog class="offers-dialog pd-info-editor pd-info-dialog" data-project-info-dialog aria-labelledby="pd-info-title"><header><div><h2 id="pd-info-title">Projectgegevens wijzigen</h2><p>'+h(j.name)+'</p></div><button type="button" class="offers-dismiss" data-project-info-cancel aria-label="Sluiten">×</button></header><form data-project-info-form>'+
    '<input type="hidden" name="version" value="'+h(data.infoVersion)+'"><div class="pd-info-form-grid">'+
    field('Projectnummer','number',j.projectNumber,'text','maxlength="80"')+
    field('Projectnaam','name',j.name,'text','required maxlength="180"')+
    field('Opdrachtgever','customer',j.customer||j.winner||'','text','maxlength="180"')+
    '<label>Status<select aria-label="Status" name="status">'+statuses.map(value=>'<option value="'+h(value)+'" '+(value===status?'selected':'')+'>'+h(value==='Afgerond'?'Technisch gereed':value)+'</option>').join('')+'</select></label></div>'+
    '<label>Omschrijving<textarea aria-label="Omschrijving" name="description" rows="4" maxlength="5000">'+h(j.projectDescription??data.calculation?.description??'')+'</textarea></label>'+
    '<fieldset><legend>Werkadres</legend><div class="pd-info-form-grid">'+field('Straat','street',j.street,'text','maxlength="180"')+field('Huisnummer','houseNumber',j.number,'text','maxlength="180"')+
    field('Postcode','zip',j.zip,'text','maxlength="180"')+field('Plaats','city',j.city,'text','maxlength="180"')+'</div>'+
    '<details><summary>Coördinaten handmatig invullen</summary><div class="pd-info-form-grid">'+field('Breedtegraad','lat',j.lat,'number','step="any" min="-90" max="90"')+field('Lengtegraad','lng',j.lng,'number','step="any" min="-180" max="180"')+'</div></details></fieldset>'+
    '<p data-project-info-error role="alert"></p><div class="pd-info-actions"><button type="button" data-project-info-cancel>Annuleren</button><button type="submit" class="offers-primary">Projectgegevens opslaan</button></div></form></dialog>';
}


const financialStats=items=>'<div class="pd-invoice-stats">'+items.filter(Boolean).map(([label,value])=>'<div><small>'+h(label)+'</small><strong>'+money(value)+'</strong></div>').join('')+'</div>';
const choices=(rows,id,label)=>rows.map(r=>'<option value="'+h(r.id)+'"'+(r.id===id?' selected':'')+'>'+h(label(r))+'</option>').join('');
const inputPrice=n=>n==null?'':String(n/100).replace('.',',');
function extraTab(data){
  const f=projectFigures(data),rows=data.extras||[],files=data.projectFiles||[],r=data.projectRights;
  const purchase=!r||r.purchase,sale=!r||r.sale;
  const edit=!data.control?.closedAt&&(r?r.budgetEdit&&r.sale&&r.purchase:data.canPlan);
  const items=rows.map(item=>{
    const bill=data.invoices?.find(i=>i.id===item.invoiceId&&!i.voided);
    const owner=data.control?.owners?.find(o=>o.id===item.ownerId);
    const attachment=files.find(file=>file.id===item.fileId);
    return `<tr><td>${h(item.kind)}</td>
      <td class="pd-invoice-note">${h(item.description)}<small>${h(owner?.name||item.actor)}</small>${attachment?'<small>'+h(attachment.name)+'</small>':''}</td>
      ${purchase?'<td>'+money(item.cost)+(item.costIncluded?'<small>Al geboekt</small>':'')+'</td>':''}${sale?'<td>'+money(item.sale)+'</td>':''}
      <td>${item.voided?'Vervallen':item.approved?'Klantakkoord':'Wacht op akkoord'}${sale?'<small>'+h(item.approval)+'</small>':''}</td>
      ${sale?'<td>'+h(bill?.number||item.term||'—')+'</td>':''}<td>
      ${edit?(item.voided?`<button type="button" data-extra-restore="${h(item.id)}">Herstellen</button>`:`<button type="button" data-extra-edit="${h(item.id)}">Wijzigen</button><button type="button" data-extra-void="${h(item.id)}">Vervallen verklaren</button>`):''}
      </td></tr>`;
  }).join('');
  return `<section class="pd-card pd-invoices"><header><div><h2>Meer- en minderwerk</h2><p>Alleen bevestigd werk telt mee in de omzet. Kosten tellen direct mee.</p></div>
    ${edit?'<button type="button" class="offers-primary" data-extra-new>Regel toevoegen</button>':''}</header>
    ${financialStats([purchase&&['Afzonderlijke kosten',f.extraCost],sale&&['Klantbedrag akkoord',f.extraSale],sale&&['Nog niet bevestigd',f.pendingSale]])}
    <div class="pd-table-scroll"><table><thead><tr><th>Onderdeel</th><th>Omschrijving</th>${purchase?'<th>Kosten</th>':''}${sale?'<th>Klantbedrag</th>':''}<th>Status</th>${sale?'<th>Factuur of termijn</th>':''}<th>Acties</th></tr></thead><tbody>
    ${items||'<tr><td colspan="7">Nog geen meerwerk. Voeg een regel toe om de kosten en het klantakkoord vast te leggen.</td></tr>'}</tbody></table></div><p data-extra-error role="alert"></p>
    <dialog class="offers-dialog pd-invoice-dialog" data-extra-dialog aria-labelledby="pd-extra-title"></dialog></section>
    <section class="pd-card pd-extra-files"><header><h2>Foto’s en bijlagen</h2></header>
    ${!data.control?.closedAt&&(data.projectRights?.edit??data.canPlan)?'<form data-project-file-form><label>Sleep hier een bestand naartoe of kies een bijlage<input aria-label="Bijlage toevoegen" type="file" name="pdf" accept="image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf" required></label><p>JPG, PNG of PDF tot 2,6 MB. Koppel het bestand daarna bij de meerwerkregel.</p><p data-project-file-error role="alert"></p><button class="offers-primary" type="submit">Bijlage opslaan</button></form>':''}
    <ul>${files.map(file=>'<li><a href="/api/steel/project-file?job='+encodeURIComponent(data.job.id)+'&amp;id='+encodeURIComponent(file.id)+'">'+h(file.name)+'</a><small> · '+h(file.actor)+'</small></li>').join('')}</ul></section>`;
}
export function extraForm(row,id,data={}){
  const invoices=(data.invoices||[]).filter(i=>!i.voided),files=data.projectFiles||[],owners=data.control?.owners||[];
  return `<header><h2 id="pd-extra-title">${row?'Regel wijzigen':'Meer- of minderwerk toevoegen'}</h2><button class="offers-dismiss" type="button" data-extra-close aria-label="Sluiten">×</button></header>
    <form data-extra-form><input type="hidden" name="extraId" value="${h(row?.id||id)}"><input type="hidden" name="revision" value="${h(row?.revision||0)}">
    <div class="pd-info-form-grid"><label>Onderdeel<select name="kind">${['Materiaal','Uren','Parkeerkosten','Overige kosten'].map(kind=>'<option '+(row?.kind===kind?'selected':'')+'>'+kind+'</option>').join('')}</select></label>
    <label>Verantwoordelijke<select name="ownerId"><option value="">Kies een medewerker</option>${choices(owners,row?.ownerId??data.control?.baseline?.ownerId,o=>o.name)}</select></label></div>
    <label>Omschrijving<textarea name="description" required maxlength="1000" rows="2">${h(row?.description)}</textarea></label>
    <div class="pd-info-form-grid"><label>Kosten excl. btw<input name="cost" inputmode="decimal" required value="${inputPrice(row?.cost)}"></label>
    <label>Klantbedrag excl. btw<input name="sale" inputmode="decimal" required value="${inputPrice(row?.sale)}"></label></div>
    <p class="pc-help">Gebruik een negatief klantbedrag voor minderwerk.</p>
    <label class="pc-check"><input type="checkbox" name="costIncluded"${row?.costIncluded?' checked':''}>De kosten staan al in de geboekte uren of inkopen.</label>
    <label>Foto of bijlage<select name="fileId"><option value="">Geen bijlage</option>${choices(files,row?.fileId,f=>f.name)}</select></label>
    <label class="pc-check"><input type="checkbox" name="approved"${row?.approved?' checked':''}>De klant heeft akkoord gegeven.</label>
    <label>Bewijs van klantakkoord<input name="approval" value="${h(row?.approval)}" maxlength="500" placeholder="Datum en verwijzing naar het akkoord"></label>
    <div class="pd-info-form-grid"><label>Factuur<select name="invoiceId"><option value="">Nog geen factuur</option>${choices(invoices,row?.invoiceId,i=>i.number)}</select></label>
    <label>Of facturatietermijn<input name="term" value="${h(row?.term)}" maxlength="180"></label></div>
    <p class="pc-help">Koppel goedgekeurd werk aan een termijn of factuur. Vóór de financiële afsluiting is de definitieve factuur nodig.</p>
    <p data-extra-form-error role="alert"></p>
    <div class="pd-info-actions"><button type="button" data-extra-close>Annuleren</button><button type="submit" class="offers-primary">Regel opslaan</button></div></form>`;
}

function invoiceTab(data){
  const f=projectFigures(data),rows=data.invoices||[],closed=!!data.control?.closedAt;
  const edit=data.projectRights?data.projectRights.budgetEdit&&data.projectRights.sale:data.canPlan;
  const now=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(new Date());
  const items=rows.map(item=>{
    const status=item.voided?'Vervallen':item.cents===item.paidCents?'Betaald':item.due&&item.due<now?'Verlopen':item.paidCents?'Deels betaald':'Open';
    const action=(key,label)=>'<button type="button" data-invoice-'+key+'="'+h(item.id)+'">'+label+'</button>';
    return `<tr><td><strong>${h(item.number)}</strong><small>${date(item.day)}</small></td><td>${date(item.due)}</td><td class="pd-invoice-note">${h(item.note||'—')}</td><td>${money(item.cents)}</td><td>${money(item.paidCents??0)}</td>
      <td>${badge(status)}</td><td>${!edit?'':item.voided?(closed?'':action('restore','Herstellen')):action('edit',closed?'Betaling wijzigen':'Wijzigen')+(closed?'':action('void','Vervallen verklaren'))}</td></tr>`;
  }).join('');
  return `<section class="pd-card pd-invoices"><header><div><h2>Facturatie</h2><p>Verkoopfacturen en creditnota’s · bedragen excl. btw</p></div>
    ${edit&&!closed?'<button type="button" class="offers-primary" data-invoice-new>Factuur registreren</button>':''}</header>
    ${financialStats([['Opdracht inclusief akkoord meerwerk',f.invoiceBase],['Gefactureerd'+(f.invoicePercent!=null?' ('+num(f.invoicePercent)+'%)':''),f.invoiced],['Nog te factureren',f.outstanding],['Betaald',f.paidCents],['Nog te ontvangen',f.unpaid],['Waarvan verlopen',f.overdue]])}
    <div class="pd-table-scroll"><table><thead><tr><th>Factuurnummer</th><th>Vervaldatum</th><th>Omschrijving</th><th>Bedrag</th><th>Betaald</th><th>Status</th><th>Acties</th></tr></thead><tbody>
    ${items||'<tr><td colspan="7">Nog geen facturen. Registreer de eerste factuur om de vervaldatum en betalingen te volgen.</td></tr>'}</tbody></table></div><p data-invoice-error role="alert"></p>
    <dialog class="offers-dialog pd-invoice-dialog" data-invoice-dialog aria-labelledby="pd-invoice-title"></dialog></section>`;
}
export function invoiceForm(row,id,data={}){
  const closed=!!data.control?.closedAt,lock=closed?' readonly':'';
  return `<header><h2 id="pd-invoice-title">${closed?'Betaling wijzigen':row?'Factuur wijzigen':'Factuur registreren'}</h2><button class="offers-dismiss" type="button" data-invoice-close aria-label="Sluiten">×</button></header>
    <form data-invoice-form><input type="hidden" name="invoiceId" value="${h(row?.id||id)}"><input type="hidden" name="revision" value="${h(row?.revision||0)}">
    <div class="pd-info-form-grid">
    <label>Factuurnummer<input name="number" value="${h(row?.number)}" required maxlength="80"${lock}></label>
    <label>Factuurdatum<input type="date" name="day" value="${h(row?.day)}" required${lock}></label>
    <label>Vervaldatum<input type="date" name="due" value="${h(row?.due)}"${lock}></label>
    <label>Bedrag excl. btw<input name="amount" value="${inputPrice(row?.cents)}" required inputmode="decimal"${lock}></label>
    <label>Totaal betaald excl. btw<input name="paid" value="${inputPrice(row?.paidCents??0)}" required inputmode="decimal"></label></div>
    <p class="pc-help">Voer het totaal aan ontvangen betalingen in. Gebruik bij een creditnota negatieve bedragen.</p>
    <label>Omschrijving<textarea name="note" rows="3" maxlength="1000"${lock}>${h(row?.note)}</textarea></label><p data-invoice-form-error role="alert"></p>
    <div class="pd-info-actions"><button type="button" data-invoice-close>Annuleren</button><button type="submit" class="offers-primary">${closed?'Betaling opslaan':'Factuur opslaan'}</button></div></form>`;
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
.pd-card header{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;align-items:center;margin-bottom:22px}
.pd-card header p{color:#56606E;font-size:12px;margin:6px 0 0}
.pd-bar{height:7px;background:#EEF1F5;border-radius:4px;overflow:hidden;margin:18px 0 12px}
.pd-bar span{height:100%;display:block;background:#14181F}
.pd-bar.over span{background:#B42318}
.pd-grid-two{display:grid;grid-template-columns:1.15fr 1fr;gap:18px}
.pd-table-scroll{overflow:auto}
.pd-costs table{min-width:580px;width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.pd-costs th,.pd-costs td{padding:12px 8px;text-align:right;border-bottom:1px solid #E1E5EB}
.pd-costs th:first-child{text-align:left}
.pd-costs th:last-child,.pd-costs td:last-child{text-align:left}
.pd-costs thead th{font-size:12px;color:#56606E}
.pd-costs td small{display:block;color:#56606E;font-size:11px;margin-top:4px}
.pd-action-menu{position:relative}
.pd-action-menu summary{border:1px solid #E1E5EB;border-radius:8px;padding:12px;min-height:44px;cursor:pointer;background:white}
.pd-action-menu>div{position:absolute;right:0;top:100%;z-index:5;min-width:200px;background:white;border:1px solid #E1E5EB;border-radius:8px;padding:8px;box-shadow:0 12px 24px #14181f20}
.pd-action-menu button{display:block;min-height:44px;width:100%;border:0;background:white;text-align:left;padding:8px;font:inherit}
.pd-action-menu button:hover{background:#F2F4F7}
@media(max-width:1100px){.pd-grid-two{grid-template-columns:1fr}}
@media(max-width:600px){.pd-card{padding:16px}.pd-heading h1{font-size:28px}}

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
.pd-info-dialog input,.pd-info-dialog select,.pd-invoice-dialog input,.pd-invoice-dialog select{box-sizing:border-box;display:block;width:100%;height:44px;margin:8px 0 0;padding:10px 12px;border:1px solid #CDD4DF;border-radius:8px;background:white;color:#14181F;font:inherit}
.pd-info-dialog label,.pd-invoice-dialog label{display:block;color:#56606E;font-size:13px;font-weight:600;min-width:0}
.pd-info-dialog form>label,.pd-invoice-dialog form>label{margin-top:18px}
.pd-info-dialog fieldset{margin-top:20px;background:#F7F8FA;border:1px solid #E1E5EB}
.pd-info-dialog .pd-info-actions,.pd-invoice-dialog .pd-info-actions{border-top:1px solid #E1E5EB;padding-top:18px}
.pd-invoice-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-bottom:24px}
.pd-invoice-stats>div{padding:16px;background:#F7F8FA;border:1px solid #E1E5EB;border-radius:8px}
.pd-invoice-stats small{display:block;color:#56606E;font-size:12px;margin-bottom:8px}
.pd-invoice-stats strong{font-size:clamp(17px,1.8vw,24px);overflow-wrap:anywhere}
.pd-invoice-dialog form>.pd-info-form-grid:not(:first-of-type){margin-top:14px}
.pd-invoice-dialog [readonly]{background:#f4f6fa;color:#56606e}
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
