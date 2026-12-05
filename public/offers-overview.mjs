export const columns = [
  ['number', 'Offertenummer'], ['name', 'Projectnaam'], ['company', 'Klant'], ['ownCompany', 'Bedrijf'],
  ['contactDate', 'Contactdatum'], ['amount', 'Offertebedrag'], ['executionWeek', 'Uitvoerweek'],
  ['priority', 'Prioriteit'], ['requestType', 'Aanbesteding / opdracht'],
];
const archiveColumns = [columns[0], columns[1], columns[2], columns[3], ['lossReason', 'Verliesreden'], columns[5], ['lossDetail', 'Toelichting'], ['lostDate', 'Datum van verwijderen']];
export const initialOfferView = () => ({
  companyId: '', type: 'all', query: '', priority: '', requestType: '', density: 'comfortable',
  sort: 'contactDate', direction: 'asc',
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
    (!view.priority || row.priority === view.priority) &&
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
    `<i class="${bar <= priorities[value] ? 'is-filled' : ''}"></i>`).join('')}</span>${labels[value]}</span>`;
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

export function offersShell(view, canCreate, rows = [], companies = []) {
  const reasons = new Map();
  if (view.archive) for (const row of rows) reasons.set(row.lossReason, (reasons.get(row.lossReason) || 0) + 1);
  const reasonFilter = `<label>Verliesreden<select name="offerReasonFilter"><option value="">Alle redenen</option>${[...reasons].sort(([a],[b]) => order.compare(a,b)).map(([reason,count]) => `<option value="${escape(reason)}"${view.reason === reason ? ' selected' : ''}>${escape(reason)} (${count})</option>`).join('')}</select></label>`;
  const search = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></svg>';
  return `<section class="offers-page" aria-labelledby="offers-title">
    <header class="offers-header"><div><h1 id="offers-title">${view.archive ? 'Archief' : 'Offertes'}</h1><p>${view.archive ? 'Niet gekregen offertes en de reden van verlies.' : 'Bekijk lopende ST- en DV-offertes en het eerstvolgende contactmoment.'}</p></div>
      ${canCreate ? '<button type="button" class="offers-primary" data-offer-new><span aria-hidden="true">+</span> Nieuwe offerte</button>' : ''}
    </header>
    ${view.archive ? archiveSections('lost') : ''}
    <div class="offers-stats" aria-label="Samenvatting"></div>
    <div class="offers-toolbar">
      <div class="offers-tabs" role="group" aria-label="Offertesoort"></div>
      <div class="offers-filters">
        <label>Bedrijf<select name="offerCompanyFilter" aria-label="Bedrijf"><option value="">Alle bedrijven</option>${[...companies].sort((a,b)=>order.compare(a.name,b.name)).map(c=>option(escape(c.id),escape(c.name),escape(view.companyId))).join('')}</select></label>
        <label class="offers-search">${search}<input type="search" name="offerQuery" aria-label="Zoek nummer, project of bedrijf" placeholder="Zoek nummer, project of bedrijf" value="${escape(view.query)}"></label>
        ${view.archive ? reasonFilter : `<label>Prioriteit<select name="offerPriorityFilter">${option('', 'Alle', view.priority)}${Object.keys(priorities).reverse().map(key => option(key, labels[key], view.priority)).join('')}</select></label>`}
        ${view.archive ? `<label>Van<input type="date" name="archiveFrom" value="${escape(view.from)}"></label>
        <label>Tot<input type="date" name="archiveTo" value="${escape(view.to)}"></label>` : ''}
        ${view.archive ? '' : `<label>Aanbesteding / opdracht<select name="offerRequestFilter">${option('', 'Beide', view.requestType)}${['aanbesteding','opdracht'].map(key => option(key, labels[key], view.requestType)).join('')}</select></label>`}
        <label class="offers-density"><span>Rijhoogte</span><select name="offerDensity">${option('comfortable', 'Ruim', view.density)}${option('compact', 'Compact', view.density)}</select></label>
      </div>
    </div>
    <div class="offers-table-frame">
      <div class="offers-scroll" role="region" aria-label="Offertetabel" tabindex="0">
        <table aria-label="${view.archive ? 'Niet gekregen offertes' : 'Lopende offertes'}"><colgroup>${(view.archive ? archiveColumns : columns).map(([key]) => `<col class="offer-col-${key}">`).join('')}</colgroup><thead></thead><tbody></tbody></table>
      </div>
      <footer class="offers-footer" aria-live="polite"></footer>
    </div>
  </section>`;
}

export function renderOfferResults(root, rows, view, today = offerToday()) {
  const {counts, filtered, total, due, overdue, high, highTotal} = offerSummary(rows, view, today);
  const visibleColumns = view.archive ? archiveColumns : columns;
  root.querySelector('.offers-stats').innerHTML = view.archive ?
    stat('Niet gekregen offertes', filtered.length, 'Binnen de gekozen filters') + stat('Offertebedrag', money(total), 'Binnen de gekozen filters') : stat('Totaal offertebedrag', money(total), countLabel(filtered.length) + ' in dit overzicht') +
    stat('Contact binnen 7 dagen', due, overdue ? 'waarvan ' + overdue + ' te laat' : 'Niets te laat', overdue > 0) +
    stat('Hoge prioriteit', high, money(highTotal) + ' aan offertebedrag');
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
