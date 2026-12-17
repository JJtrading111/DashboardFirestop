export const columns = [
  ['number', 'Offertenummer'], ['name', 'Projectnaam'], ['company', 'Klant'], ['ownCompany', 'Bedrijf'],
  ['contactDate', 'Contactdatum'], ['amount', 'Offertebedrag'], ['executionWeek', 'Uitvoerweek'],
  ['priority', 'Kans'], ['requestType', 'Aanbesteding / opdracht'],
];
const archiveColumns = [columns[0], columns[1], columns[2], columns[3], ['lossReason', 'Verliesreden'], columns[5], ['lossDetail', 'Toelichting'], ['lostDate', 'Datum van verwijderen']];

const contactGroups = [
  ['overdue','Te laat'], ['today','Vandaag'], ['week','Komende 7 dagen'],
  ['later','Later'], ['undated','Zonder contactdatum'],
];
const widths = {
  number:[126,96,'Offerte'], project:[null,180,'Project / Klant'], ownCompany:[124,90,'Bedrijf'],
  contactDate:[128,110,'Contactdatum'], amount:[118,100,'Offertebedrag'], executionWeek:[104,80,'Uitvoerweek'],
  priority:[116,90,'Kans'], requestType:[124,110,'Aanb. / opdracht'],
};
const denseKeys = [...Object.keys(widths),'arrow'];
const clampWidth = (key,n) => Math.round(Math.max(widths[key][1], Math.min(640,n)));
export function loadOfferPreferences(view,viewer){
  try{
    const saved=JSON.parse(localStorage.getItem('offers-layout:'+viewer));
    if(['compact','comfortable'].includes(saved?.density))view.density=saved.density;
    for(const key of Object.keys(widths)){
      if(Number.isFinite(saved?.widths?.[key]))view.widths[key]=clampWidth(key,saved.widths[key]);
    }
  }catch{ /* Het overzicht werkt ook zonder lokale opslag. */ }
}
export function saveOfferPreferences(view,viewer){
  try{localStorage.setItem('offers-layout:'+viewer,JSON.stringify({density:view.density,widths:view.widths}));}catch{}
}

function drawWidths(root,view){
  const table=root.querySelector('.offer-dense table');
  if(!table)return;
  const fixedProject=Object.hasOwn(view.widths,'project');
  let minimum=16;
  for(const [key,[standard]] of Object.entries(widths)){
    const width=view.widths[key]??standard;
    table.querySelector('.offer-col-'+key).style.width=width==null?'':width+'px';
    minimum+=width??240;
  }
  table.querySelector('.offer-col-arrow').style.width=fixedProject?'':'16px';
  table.style.minWidth=minimum+'px';
  root.querySelector('[data-offer-reset-widths]').hidden=!Object.keys(view.widths).length;
}

export function linkOfferWidths(root,view,onSave){
  const region=root.querySelector('.offer-dense .offers-scroll');
  if(!region)return;
  let drag;
  const grip=event=>event.target.closest('[data-offer-resize]');
  function change(key,width){
    view.widths[key]=clampWidth(key,width);
    drawWidths(root,view);
  }
  region.addEventListener('pointerdown',event=>{
    const button=grip(event);
    if(!button||event.button!==0||drag)return;
    const key=button.dataset.offerResize;
    drag={button,key,start:event.clientX,width:button.closest('th').getBoundingClientRect().width,pointer:event.pointerId};
    button.setPointerCapture(event.pointerId);
    root.host.classList.add('offer-resizing');
  });
  region.addEventListener('pointermove',event=>{
    if(!drag||event.pointerId!==drag.pointer)return;
    const delta=event.clientX-drag.start;
    if(!delta&&!drag.changed)return;
    change(drag.key,drag.width+delta);drag.changed=true;
  });
  function stop(event){
    if(!drag||event.pointerId!==drag.pointer)return;
    if(drag.changed)onSave();
    drag=null;root.host.classList.remove('offer-resizing');
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])region.addEventListener(type,stop);
  region.addEventListener('dblclick',event=>{
    const button=grip(event);if(!button)return;
    delete view.widths[button.dataset.offerResize];drawWidths(root,view);onSave();
  });
  region.addEventListener('keydown',event=>{
    const button=grip(event);if(!button||!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    change(button.dataset.offerResize,button.closest('th').getBoundingClientRect().width+(event.key==='ArrowRight'?16:-16));onSave();
  });
  root.querySelector('[data-offer-reset-widths]').onclick=()=>{
    view.widths={};drawWidths(root,view);onSave();
    region.querySelector('[data-offer-resize]')?.focus({preventScroll:true});
  };
}

export const initialOfferView = () => ({
  companyId: '', type: 'all', query: '', priority: '', requestType: '', density: 'comfortable',
  sort: 'contactDate', direction: 'asc', group:'', collapsed:{}, widths:{},
});

const dayMs = 86_400_000;
const amsterdamDay = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Amsterdam',
});
const shortDate = new Intl.DateTimeFormat('nl-NL', {weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'});
const amounts = new Intl.NumberFormat('nl-NL', {style: 'currency', currency: 'EUR', maximumFractionDigits: 0});
const order = new Intl.Collator('nl-NL', {numeric: true, sensitivity: 'base'});
const priorities = {laag: 1, gemiddeld: 2, hoog: 3};
const labels = {laag: 'Laag', gemiddeld: 'Gemiddeld', hoog: 'Hoog', aanbesteding: 'Aanbesteding', opdracht: 'Opdracht'};
const glyph = '<span class="offers-missing" aria-label="Onbekend">–</span>';
const escape = value => String(value ?? '').replace(/[<>&"']/g, char => ({'<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&#39;'}[char]));
const money = cents => amounts.format(cents / 100);
const normalized = text => String(text ?? '').toLocaleLowerCase('nl-NL');

export function offerToday(now = Date.now()) {
  return amsterdamDay.format(now);
}

export function nextOfferSort(view, key) {
  return {
    sort: key,
    direction: view.sort === key ? (view.direction === 'asc' ? 'desc' : 'asc')
      : ['amount', 'priority'].includes(key) ? 'desc' : 'asc',
  };
}

function daysUntil(date, today) {
  return Math.round((Date.parse(date) - Date.parse(today)) / dayMs);
}

export function relativeContact(date, today) {
  const days = daysUntil(date, today);
  if (days < 0) return {text: Math.abs(days) + (days === -1 ? ' dag te laat' : ' dagen te laat'), tone: 'overdue'};
  if (days === 0) return {text: 'Vandaag', tone: 'today'};
  if (days === 1) return {text: 'Morgen', tone: 'soon'};
  if (days < 14) return {text: 'over ' + days + ' dagen', tone: days <= 7 ? 'this-week' : 'later'};
  return {text: 'over ' + Math.round(days / 7) + ' weken', tone: 'later'};
}

export function offerRow(job) {
  const year = offerToday(job.created).slice(0, 4);
  return {
    ...job,
    lostDate: job.lostAt == null ? null : offerToday(job.lostAt),
    type: job.offerType,
    number: job.offerNumber || (job.offerSequence ? job.offerType + '-' + year + '-' + String(job.offerSequence).padStart(4, '0') : null),
    companyId: job.company,
    company: job.customer || null,
    amount: job.issuedCents ?? job.cents ?? job.manualAmountCents ?? null,
    priority: job.offerPriority,
  };
}

function compare(a, b, direction = 'asc') {
  if (a == null || b == null) return (a == null) - (b == null);
  const result = typeof a === 'number' && typeof b === 'number' ? a - b : order.compare(a, b);
  return direction === 'asc' ? result : -result;
}

export function offerSummary(rows, view, today = offerToday()) {
  const scoped = rows.filter(row =>
    (!view.companyId || row.companyId === view.companyId) &&
    (!view.from || (row.lostDate && row.lostDate >= view.from)) &&
    (!view.to || (row.lostDate && row.lostDate <= view.to)));
  const counts = {all: scoped.length, ST: 0, DV: 0};
  for (const row of scoped) if (row.type === 'ST' || row.type === 'DV') counts[row.type]++;
  const query = normalized(view.query).trim();
  const filtered = scoped.filter(row =>
    (view.type === 'all' || row.type === view.type) &&
    (!view.reason || row.lossReason === view.reason) &&
    (!view.priority || (view.priority === 'unset' ? !row.priority : row.priority === view.priority)) &&
    (!view.requestType || row.requestType === view.requestType) &&
    (!query || [row.number, row.name, row.company, row.ownCompany, row.upsellProject?'DV-upsell doorvoeringen':''].some(value => normalized(value).includes(query))));
  const sortValue = row => view.sort === 'priority' ? priorities[row.priority] : row[view.sort];
  filtered.sort((a, b) => compare(sortValue(a), sortValue(b), view.direction) ||
    compare(a.contactDate, b.contactDate) || b.created - a.created || order.compare(a.id, b.id));
  let total = 0, due = 0, overdue = 0, high = 0, highTotal = 0;
  for (const row of filtered) {
    total += row.amount ?? 0;
    if (row.contactDate) {
      const days = daysUntil(row.contactDate, today);
      if (days <= 7) due++;
      if (days < 0) overdue++;
    }
    if (row.priority === 'hoog') {
      high++;
      highTotal += row.amount ?? 0;
    }
  }
  return {counts, filtered, total, due, overdue, high, highTotal};
}


export function offerContactGroup(date,today){
  const days=daysUntil(date,today);
  return !Number.isFinite(days)?'undated':days<0?'overdue':days===0?'today':days<=7?'week':'later';
}

export function offerContactGroups(rows, today){
  const groups=Object.fromEntries(contactGroups.map(([key])=>[key,{rows:[],total:0}]));
  for(const row of rows){
    const key=offerContactGroup(row.contactDate,today);
    groups[key].rows.push(row);
    groups[key].total+=row.amount??0;
  }
  return groups;
}

function contact(date, today) {
  if (!date) return glyph;
  const relative = relativeContact(date, today);
  const year = date.slice(0, 4);
  return `<time datetime="${escape(date)}">${shortDate.format(Date.parse(date))}${year !== today.slice(0, 4) ? ' ' + year : ''}</time>
    <small class="offer-contact-${relative.tone}">${relative.text}</small>`;
}

function executionWeek(value) {
  if (!value) return glyph;
  const [year, week] = value.split('-W');
  return `Week ${Number(week)} <span class="offers-year">${escape(year)}</span>`;
}

function priority(value) {
  if (!priorities[value]) return glyph;
  return `<span class="offer-priority offer-priority-${value}"><span class="offer-bars" aria-hidden="true">${[1, 2, 3].map(bar =>
    `<i class="${bar <= priorities[value] ? 'is-filled' : ''}"></i>`).join('')}</span><span class="offers-truncate">${labels[value]}</span></span>`;
}

export function offerLink(row) {
  return `<a href="#offerte-${escape(row.id)}" data-offer-open="${escape(row.id)}" title="${escape(row.number ?? row.name)}">${escape(row.number ?? row.name)}</a>`;
}

function tableRow(row, today, archive) {
  return `<tr>
    <td class="offer-number"><span class="offer-kind offer-kind-${escape(row.type)}">${escape(row.type)}</span>${offerLink(row)}</td>
    <td><span class="offers-truncate" title="${escape(row.name)}">${escape(row.name)}</span>${row.upsellProject?'<small>DV-upsell · doorvoeringen</small>':''}</td>
    <td><span class="offers-truncate" title="${escape(row.company)}">${row.company ? escape(row.company) : glyph}</span></td>
    <td><span class="offers-truncate" title="${escape(row.ownCompany)}">${row.ownCompany ? escape(row.ownCompany) : glyph}</span></td>
    ${archive ? `<td>${escape(row.lossReason)}</td>` : `<td>${contact(row.contactDate, today)}</td>`}
    <td class="offer-amount">${row.amount == null ? glyph : money(row.amount)}</td>
    ${archive ? `<td style="white-space:pre-wrap;overflow-wrap:anywhere">${row.lossDetail ? escape(row.lossDetail) : glyph}</td>` : `<td>${executionWeek(row.executionWeek)}</td>
    <td>${priority(row.priority)}</td>
    <td>${labels[row.requestType] ? `<span class="offer-request offer-request-${row.requestType}">${labels[row.requestType]}</span>` : glyph}</td>`}
    ${archive ? `<td>${row.lostDate ? `<time datetime="${row.lostDate}">${row.lostDate.split('-').reverse().join('-')}</time>` : glyph}</td>` : ''}
  </tr>`;
}

const countLabel = n => n + (n === 1 ? ' offerte' : ' offertes');
const stat = (label, value, meta, late = false) => `<div class="offers-stat"><span>${label}</span><strong>${value}</strong><small class="${late ? 'offer-contact-overdue' : ''}">${meta}</small></div>`;
const option = (value, label, selected) => `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`;

export function archiveSections(selected) {
  return '<nav class="offers-tabs" aria-label="Archiefsecties">' +
    [['lost','Offertes niet gekregen'],['completed','Afgeronde projecten']].map(([key,label]) =>
      `<button type="button" data-archive-section="${key}" aria-pressed="${selected === key}">${label}</button>`).join('') + '</nav>';
}


function denseOfferRow(row,today){
  const company=normalized(row.ownCompany).trim().replace(/\s+b\.?v\.?$/,'');
  const brand=['flameguard','flamestop','flameseal','firestop'].includes(company)?company:'other';
  const descriptor=['Offerte '+(row.number||row.name),row.name,row.company].filter(Boolean).join(', ')+'. Opent de offerte.';
  return `<tr class="offer-open-row">
    <td class="offer-number"><span class="offer-kind offer-kind-${escape(row.type)}">${escape(row.type)}</span><a href="#offerte-${escape(row.id)}" data-offer-open="${escape(row.id)}" aria-label="${escape(descriptor)}" title="${escape(row.number??row.name)}">${escape(row.number??row.name)}</a></td>
    <td class="offer-project"><strong class="offers-truncate" title="${escape(row.name)}">${escape(row.name)}</strong><small class="offers-truncate" title="${escape(row.company)}">${row.company?escape(row.company):glyph}${row.upsellProject?' · DV-upsell · doorvoeringen':''}</small></td>
    <td><span class="offers-truncate" title="${escape(row.ownCompany)}">${row.ownCompany?`<i class="offer-brand offer-brand-${brand}" aria-hidden="true"></i>${escape(row.ownCompany)}`:glyph}</span></td>
    <td>${contact(row.contactDate,today)}</td><td class="offer-amount"><span class="offers-truncate">${row.amount==null?glyph:money(row.amount)}</span></td>
    <td><span class="offers-truncate">${row.executionWeek?executionWeek(row.executionWeek).replace(' <span',' · <span'):glyph}</span></td>
    <td><span class="offer-priority-wrap">${priority(row.priority)}</span></td>
    <td>${labels[row.requestType]?`<span class="offer-request offer-request-${row.requestType}">${labels[row.requestType]}</span>`:glyph}</td>
    <td class="offer-row-arrow" aria-hidden="true"><span>›</span></td>
  </tr>`;
}

function denseToolbar(view,companies,search){
  const searchLabel='Zoek nummer, project, klant of bedrijf';
  return `<div class="offer-contact-tiles" role="group" aria-label="Contactmoment"></div>
  <div class="offers-toolbar">
    <div class="offer-toolbar-row">
      <div class="offers-tabs" role="group" aria-label="Offertesoort"></div>
      <label class="offers-search">${search}<input type="search" name="offerQuery" aria-label="${searchLabel}" placeholder="${searchLabel}" value="${escape(view.query)}"></label>
    </div>
    <div class="offer-toolbar-row">
      <div class="offers-filters">
        <label>Bedrijf<select name="offerCompanyFilter" aria-label="Bedrijf"><option value="">Alle bedrijven</option>${[...companies].sort((a,b)=>order.compare(a.name,b.name)).map(c=>option(escape(c.id),escape(c.name),escape(view.companyId))).join('')}</select></label>
        <label>Kans<select name="offerPriorityFilter" aria-label="Kans">${option('', 'Alle', view.priority)}${Object.keys(priorities).reverse().map(key=>option(key,labels[key],view.priority)).join('')}${option('unset','Niet ingevuld',view.priority)}</select></label>
        <label>Aanbesteding / opdracht<select name="offerRequestFilter">${option('', 'Beide', view.requestType)}${['aanbesteding','opdracht'].map(key=>option(key,labels[key],view.requestType)).join('')}</select></label>
        <button type="button" class="offer-toolbar-button" data-offer-clear hidden>Filters wissen</button>
      </div>
      <div class="offer-toolbar-controls">
        <button type="button" class="offer-toolbar-button" data-offer-reset-widths hidden>Kolombreedtes herstellen</button>
        <div class="offers-tabs" role="group" aria-label="Rijhoogte"><button type="button" data-offer-density="comfortable">Ruim</button><button type="button" data-offer-density="compact">Compact</button></div>
      </div>
    </div>
  </div>`;
}

function denseHead(view){
  const sortButton=(key,label)=>`<button type="button" data-offer-sort="${key}"><span class="offer-sort-label">${label}</span>${view.sort===key?` <span aria-hidden="true">${view.direction==='asc'?'↑':'↓'}</span>`:''}</button>`;
  return '<tr>'+Object.entries(widths).map(([key,[,,label]])=>{
    const active=key===view.sort||key==='project'&&['name','company'].includes(view.sort);
    const sorter=key==='project'?sortButton('name','Project')+'<span aria-hidden="true">/</span>'+sortButton('company','Klant'):sortButton(key,label);
    return `<th scope="col"${active?` aria-sort="${view.direction==='asc'?'ascending':'descending'}"`:''}><div class="offer-sorters">${sorter}</div><button type="button" class="offer-resize" data-offer-resize="${key}" aria-label="Breedte van kolom ${label} aanpassen. Sleep, of gebruik pijltje links en rechts."></button></th>`;
  }).join('')+'<th scope="col" aria-label="Openen"></th></tr>';
}

function renderDenseResults(root,rows,view,today){
  const {counts,filtered}=offerSummary(rows,view,today);
  const groups=offerContactGroups(filtered,today);
  const selected=view.group?groups[view.group].rows:filtered;
  const grouped=view.sort==='contactDate';
  const byGroup=contactGroups.slice(0,4);
  if(view.direction==='desc')byGroup.reverse();
  byGroup.push(contactGroups[4]);
  root.querySelector('.offer-contact-tiles').innerHTML=contactGroups.slice(0,4).map(([key,label])=>`<button type="button" data-offer-group="${key}" aria-pressed="${view.group===key}" class="${key==='overdue'&&groups[key].rows.length?'offer-group-late':''}"><span>${label}</span><strong>${groups[key].rows.length}</strong><small>${money(groups[key].total)}</small></button>`).join('');
  root.querySelector('[data-offer-clear]').hidden=!(view.group||view.query||view.companyId||view.priority||view.requestType);
  for(const button of root.querySelectorAll('[data-offer-density]'))button.setAttribute('aria-pressed',String(button.dataset.offerDensity===view.density));
  root.querySelector('.offer-toolbar-row .offers-tabs').innerHTML=['all','ST','DV'].map(type=>`<button type="button" data-offer-tab="${type}" aria-pressed="${type===view.type}">${type==='all'?'Alle':type} <span>${counts[type]}</span></button>`).join('');
  root.querySelector('.offers-table-frame').dataset.density=view.density;
  const table=root.querySelector('.offer-dense table');
  table.tHead.innerHTML=denseHead(view);
  for(const body of [...table.tBodies])body.remove();
  let shown=selected;
  if(grouped&&selected.length){
    shown=[];
    for(const [key,label] of byGroup){
      const group=groups[key];
      if(!group.rows.length||view.group&&view.group!==key)continue;
      const open=!view.collapsed[key];
      if(open)shown.push(...group.rows);
      table.insertAdjacentHTML('beforeend',`<tbody class="offer-row-group"><tr class="offer-group-heading"><th colspan="9" scope="rowgroup">
        <button type="button" data-offer-collapse="${key}" aria-expanded="${open}"><span aria-hidden="true">${open?'▾':'▸'}</span><strong class="${key==='overdue'?'offer-group-late':''}">${label}</strong><small>${countLabel(group.rows.length)}</small><b>${money(group.total)}</b></button></th></tr>
        ${open?group.rows.map(row=>denseOfferRow(row,today)).join(''):''}</tbody>`);
    }
  }else{
    table.insertAdjacentHTML('beforeend','<tbody>'+ (selected.length?selected.map(row=>denseOfferRow(row,today)).join(''):'<tr><td class="offers-empty" colspan="9">Geen offertes gevonden met deze filters.</td></tr>') +'</tbody>');
  }
  const column=columns.find(([key])=>key===view.sort)?.[1];
  const order=grouped?'gegroepeerd op contactmoment':'gesorteerd op '+normalized(column);
  const total=shown.reduce((sum,row)=>sum+(row.amount??0),0);
  root.querySelector('.offers-footer').innerHTML=`<span>${countLabel(shown.length)} · ${order} · klik op een regel om de offerte te openen · sleep de rand van een kolomkop om de breedte aan te passen</span><span>Totaal <strong>${money(total)}</strong></span>`;
  drawWidths(root,view);
}

export function offersShell(view, canCreate, rows = [], companies = []) {
  const reasons = new Map();
  if (view.archive) for (const row of rows) reasons.set(row.lossReason, (reasons.get(row.lossReason) || 0) + 1);
  const reasonFilter = `<label>Verliesreden<select name="offerReasonFilter"><option value="">Alle redenen</option>${[...reasons].sort(([a],[b]) => order.compare(a,b)).map(([reason,count]) => `<option value="${escape(reason)}"${view.reason === reason ? ' selected' : ''}>${escape(reason)} (${count})</option>`).join('')}</select></label>`;
  const search = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>';
  return `<section class="offers-page${view.archive?'':' offer-dense'}" aria-labelledby="offers-title">
    <header class="offers-header"><div><h1 id="offers-title">${view.archive ? 'Archief' : 'Offertes'}</h1><p>${view.archive ? 'Niet gekregen offertes en de reden van verlies.' : 'Bekijk lopende ST- en DV-offertes en het eerstvolgende contactmoment.'}</p></div>
      ${canCreate ? '<button type="button" class="offers-primary" data-offer-new><span aria-hidden="true">+</span> Nieuwe offerte</button>' : ''}
    </header>
    ${view.archive ? archiveSections('lost') : ''}
    ${view.archive ? '<div class="offers-stats" aria-label="Samenvatting"></div>' : ''}
    ${!view.archive?denseToolbar(view,companies,search):`<div class="offers-toolbar">
      <div class="offers-tabs" role="group" aria-label="Offertesoort"></div>
      <div class="offers-filters">
        <label>Bedrijf<select name="offerCompanyFilter" aria-label="Bedrijf"><option value="">Alle bedrijven</option>${[...companies].sort((a,b)=>order.compare(a.name,b.name)).map(c=>option(escape(c.id),escape(c.name),escape(view.companyId))).join('')}</select></label>
        <label class="offers-search">${search}<input type="search" name="offerQuery" aria-label="Zoek nummer, project of bedrijf" placeholder="Zoek nummer, project of bedrijf" value="${escape(view.query)}"></label>
        ${view.archive ? reasonFilter : `<label>Kans<select name="offerPriorityFilter">${option('', 'Alle', view.priority)}${Object.keys(priorities).reverse().map(key => option(key, labels[key], view.priority)).join('')}</select></label>`}
        ${view.archive ? `<label>Van<input type="date" name="archiveFrom" value="${escape(view.from)}"></label>
        <label>Tot<input type="date" name="archiveTo" value="${escape(view.to)}"></label>` : ''}
        ${view.archive ? '' : `<label>Aanbesteding / opdracht<select name="offerRequestFilter">${option('', 'Beide', view.requestType)}${['aanbesteding','opdracht'].map(key => option(key, labels[key], view.requestType)).join('')}</select></label>`}
        <label class="offers-density"><span>Rijhoogte</span><select name="offerDensity">${option('comfortable', 'Ruim', view.density)}${option('compact', 'Compact', view.density)}</select></label>
      </div>
    </div>`}
    <div class="offers-table-frame">
      <div class="offers-scroll" role="region" aria-label="Offertetabel" tabindex="0">
        <table aria-label="${view.archive ? 'Niet gekregen offertes' : 'Lopende offertes'}"><colgroup>${(view.archive ? archiveColumns.map(([key])=>key) : denseKeys).map(key => `<col class="offer-col-${key}">`).join('')}</colgroup><thead></thead><tbody></tbody></table>
      </div>
      <footer class="offers-footer" aria-live="polite"></footer>
    </div>
  </section>`;
}

export function renderOfferResults(root, rows, view, today = offerToday()) {
  if(!view.archive)return renderDenseResults(root,rows,view,today);
  const {counts, filtered, total} = offerSummary(rows, view, today);
  const visibleColumns = view.archive ? archiveColumns : columns;
  if (view.archive) {
    root.querySelector('.offers-stats').innerHTML = stat('Niet gekregen offertes', filtered.length, 'Binnen de gekozen filters') +
      stat('Offertebedrag', money(total), 'Binnen de gekozen filters');
  }
  root.querySelector('.offers-toolbar .offers-tabs').innerHTML = ['all','ST','DV'].map(type => `<button type="button" data-offer-tab="${type}" aria-pressed="${type === view.type}">${type === 'all' ? 'Alle' : type} <span>${counts[type]}</span></button>`).join('');
  root.querySelector('.offers-table-frame').dataset.density = view.density;
  root.querySelector('.offers-scroll thead').innerHTML = '<tr>' + visibleColumns.map(([key,label]) => {
    const active = key === view.sort;
    const shortLabel = key === 'requestType' ? 'Aanb. / opdracht' : label;
    return `<th scope="col"${active ? ` aria-sort="${view.direction === 'asc' ? 'ascending' : 'descending'}"` : ''}><button type="button" data-offer-sort="${key}" aria-label="${label}">${shortLabel}${active ? ` <span aria-hidden="true">${view.direction === 'asc' ? '↑' : '↓'}</span>` : ''}</button></th>`;
  }).join('') + '</tr>';
  root.querySelector('.offers-scroll tbody').innerHTML = filtered.length ? filtered.map(row => tableRow(row, today, view.archive)).join('') :
    `<tr><td class="offers-empty" colspan="${visibleColumns.length}">Geen offertes gevonden met deze filters.</td></tr>`;
  const column = visibleColumns.find(([key]) => key === view.sort)?.[1];
  root.querySelector('.offers-footer').innerHTML = `<span>${countLabel(filtered.length)} · gesorteerd op ${normalized(column)} (${view.direction === 'asc' ? 'oplopend' : 'aflopend'})</span><span>Totaal <strong>${money(total)}</strong></span>`;
}
