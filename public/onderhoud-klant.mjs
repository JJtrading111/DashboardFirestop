// Persoonlijke klantpagina: inspectierapport, offerte en akkoord met handtekening.
const esc = value => String(value ?? '').replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const euros = new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
const day = value => value ? new Intl.DateTimeFormat('nl-NL',{weekday:'short',day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Amsterdam'}).format(new Date(value.length === 10 ? value + 'T12:00:00Z' : value)) : '';
const moment = value => new Intl.DateTimeFormat('nl-NL',{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Amsterdam'}).format(new Date(value));
const token = location.pathname.split('/').pop();
const base = '/api/klant/' + encodeURIComponent(token);
const main = document.getElementById('klant');
let page = null, tab = 'offerte', onlyRejected = false, strokes = [], agreed = false, sending = false, error = '';

async function request(path, body) {
  const response = await fetch(base + path, body === undefined ? {cache:'no-store'} : {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), cache:'no-store'});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || 'Er ging iets mis. Probeer het opnieuw.');
  return data;
}

function signaturePath() {
  return strokes.map(s => s.map((p,i) => (i ? 'L' : 'M') + Math.round(p[0]) + ' ' + Math.round(p[1])).join(' ')).join(' ');
}
function report() {
  const parts = page.parts.filter(p => !onlyRejected || p.verdict === 'afkeur'), rejected = page.parts.filter(p => p.verdict === 'afkeur').length;
  return `<section class="klant-card" data-section="rapport"><p class="klant-label">Inspectierapport${page.object.inspector ? ' · inspecteur ' + esc(page.object.inspector) : ''}</p>
    <h2>${rejected ? `Afgekeurd: ${rejected} van ${page.parts.length} onderdelen` : `Goedgekeurd: alle ${page.parts.length} onderdelen`}</h2>
    <p>${rejected ? 'Er kan nog geen certificaat worden afgegeven. Na herstel volgt een nieuw certificaat.' : 'Alle gecontroleerde onderdelen zijn in orde.'}</p></section>
    <div class="klant-seg" role="group" aria-label="Onderdelen"><button type="button" data-only="0" aria-pressed="${!onlyRejected}">Alle onderdelen ${page.parts.length}</button><button type="button" data-only="1" aria-pressed="${onlyRejected}">Alleen afkeur ${rejected}</button></div>
    <div class="klant-parts" data-section="onderdelen">${parts.map(p => `<article class="klant-part ${p.verdict}">
      <div class="klant-photos">${p.photos.map(id => `<a href="${base}/foto/${id}" target="_blank" rel="noopener"><img src="${base}/foto/${id}" alt="Foto onderdeel ${p.nr}" loading="lazy"></a>`).join('') || '<span class="klant-nophoto">Geen foto</span>'}</div>
      <div class="klant-part-body"><div class="klant-part-head"><strong>Onderdeel ${p.nr}</strong><span class="klant-pill ${p.verdict}">${p.verdict === 'afkeur' ? 'Afkeur' : 'Goed'}</span></div>
      <span class="klant-muted">${esc(p.location)}</span>${p.reasons.length ? `<span class="klant-bad">${esc(p.reasons.join(', '))}</span>` : ''}
      ${p.note ? `<span>${esc(p.note)}</span>` : ''}</div></article>`).join('')}</div>`;
}
function offer() {
  if (!page.offer) return '<section class="klant-card"><p>Er staat nog geen offerte klaar.</p></section>';
  const rejected = page.parts.filter(p => p.verdict === 'afkeur');
  const vat = Math.round(page.offer.amountCents * 1.21);
  const accept = page.acceptance ? `<section class="klant-card klant-done" data-section="akkoord"><h2>Bedankt, uw akkoord is ontvangen</h2>
      <p>Getekend door ${esc(page.acceptance.name)} op ${moment(page.acceptance.acceptedAt)}. Wij nemen contact op om het herstel in te plannen.</p>
      <svg class="klant-sig-view" viewBox="0 0 600 170" role="img" aria-label="Uw handtekening"><path d="${esc(page.acceptance.signature)}"></path></svg></section>`
    : page.canAccept ? `<form class="klant-card klant-accept" data-section="akkoord" data-accept><h2>Akkoord geven</h2>
      <div class="klant-fields"><label>Naam<input name="name" required maxlength="120" autocomplete="name"></label><label>Functie<input name="role" maxlength="120" autocomplete="organization-title"></label>
      <label>Ordernummer<input name="orderNumber" maxlength="60" placeholder="optioneel"></label><label>Voorkeursperiode uitvoering<input name="period" maxlength="120" placeholder="optioneel"></label></div>
      <div class="klant-sig-head"><span id="sig-label">Handtekening</span><span class="klant-muted">Teken met de muis, of met uw vinger op telefoon of tablet</span></div>
      <div class="klant-sig ${strokes.length ? 'has-ink' : ''}"><canvas width="600" height="170" aria-labelledby="sig-label" role="img"></canvas>${strokes.length ? '' : '<span class="klant-sig-hint">Zet hier uw handtekening</span>'}</div>
      <div class="klant-row"><span class="klant-muted">Uw handtekening wordt met naam, datum en tijd opgeslagen bij deze offerte.</span><button type="button" class="klant-btn ghost" data-clear ${strokes.length ? '' : 'disabled'}>Opnieuw tekenen</button></div>
      <label class="klant-check"><input type="checkbox" name="agree" ${agreed ? 'checked' : ''}> Ik ga akkoord met offerte ${esc(page.offer.number)} en de algemene voorwaarden.</label>
      ${error ? `<p class="klant-error" role="alert">${esc(error)}</p>` : ''}
      <div class="klant-row"><button type="submit" class="klant-btn" ${!strokes.length || !agreed || sending ? 'disabled' : ''}>${sending ? 'Versturen…' : 'Akkoord geven'}</button>
      <span class="klant-warn">${!strokes.length ? 'Zet eerst uw handtekening' : !agreed ? 'Vink het akkoord aan' : ''}</span></div></form>`
    : '<section class="klant-card"><p>Deze offerte kan hier niet (meer) worden geaccepteerd. Neem contact met ons op als u vragen heeft.</p></section>';
  return `<section class="klant-card" data-section="offerte"><p class="klant-label">Offerte ${esc(page.offer.number)}${page.offer.validUntil ? ' · geldig tot ' + day(page.offer.validUntil) : ''}</p>
      <p class="klant-price">${euros.format(page.offer.amountCents / 100)}</p><p class="klant-muted">excl. btw · ${euros.format(vat / 100)} incl. 21% btw</p></section>
    <section class="klant-card" data-section="herstel"><h2>Wat wij herstellen</h2>${rejected.map(p => `<div class="klant-fix"><strong>Onderdeel ${p.nr} · ${esc(p.location)}</strong>
      <span>${esc(p.reasons.join(', '))}${p.quantity ? ' · ' + esc(p.quantity) + '×' : ''}${p.size ? ' ' + esc(p.size) : ''}${p.wall ? ' in ' + esc(p.wall) : ''}</span></div>`).join('') || '<p>Zie de omschrijving in de offerte.</p>'}
      <p class="klant-muted">Na het herstel controleren wij de onderdelen opnieuw en ontvangt u een nieuw certificaat.</p></section>${accept}`;
}
function render() {
  if (!page) return;
  const hasOffer = page.kind === 'offerte';
  if (!hasOffer) tab = 'rapport';
  main.innerHTML = `<header class="klant-head"><span class="klant-company">${esc(page.company)}</span><span class="klant-muted">Persoonlijke pagina voor ${esc(page.recipient)}</span></header>
    <h1>${hasOffer ? 'Herstel brandwerende voorzieningen' : 'Inspectie brandwerende voorzieningen'}</h1>
    <p class="klant-muted">${esc([page.object.name,page.object.address,page.object.city].filter(Boolean).join(' · '))}${page.object.inspectedAt ? ' · inspectie ' + day(page.object.inspectedAt) : ''}</p>
    ${hasOffer ? `<div class="klant-tabs" role="tablist"><button type="button" role="tab" data-tab="offerte" aria-selected="${tab === 'offerte'}">Offerte</button><button type="button" role="tab" data-tab="rapport" aria-selected="${tab === 'rapport'}">Inspectierapport</button></div>` : ''}
    ${tab === 'offerte' ? offer() : report()}
    <p class="klant-small">Het Besluit bouwwerken leefomgeving (Bbl) verplicht de eigenaar brandwerende voorzieningen adequaat te onderhouden en te herstellen. Deze pagina is persoonlijk; wij zien wanneer hij bekeken wordt, zodat we u op het juiste moment kunnen helpen.</p>`;
  bindSignature(); watchSections();
}

function bindSignature() {
  const canvas = main.querySelector('canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const paint = () => {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#14181f';
    for (const s of strokes) { ctx.beginPath(); s.forEach((p,i) => i ? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1])); if (s.length === 1) ctx.lineTo(s[0][0] + .1, s[0][1]); ctx.stroke(); }
  };
  const point = e => { const r = canvas.getBoundingClientRect(); return [Math.max(0,Math.min(600,(e.clientX - r.left) * 600 / r.width)), Math.max(0,Math.min(170,(e.clientY - r.top) * 170 / r.height))]; };
  let drawing = false;
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); canvas.setPointerCapture(e.pointerId); drawing = true; if (strokes.length < 60) strokes.push([point(e)]); paint(); });
  canvas.addEventListener('pointermove', e => { if (!drawing) return; const s = strokes.at(-1), p = point(e), q = s.at(-1); if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 1.5 && s.length < 600) s.push(p); paint(); });
  const stop = () => { if (!drawing) return; drawing = false; const form = main.querySelector('[data-accept]'); remember(form); render(); };
  canvas.addEventListener('pointerup', stop); canvas.addEventListener('pointercancel', stop);
  paint();
}
let fields = {};
function remember(form) { if (form) for (const name of ['name','role','orderNumber','period']) fields[name] = form.elements[name].value; }
function restore() { const form = main.querySelector('[data-accept]'); if (form) for (const [k,v] of Object.entries(fields)) form.elements[k].value = v; }

// ── Meten hoe lang de pagina bekeken wordt ──────────────────────────────────
let visitId = null, section = 'offerte', last = Date.now(), observer = null;
function watchSections() {
  restore();
  observer?.disconnect();
  observer = new IntersectionObserver(entries => { const seen = entries.filter(e => e.isIntersecting).sort((a,b) => b.intersectionRatio - a.intersectionRatio)[0]; if (seen) section = seen.target.dataset.section; }, {threshold:[.3,.6]});
  main.querySelectorAll('[data-section]').forEach(el => observer.observe(el));
}
async function beat(keepalive = false) {
  const now = Date.now(), seconds = Math.min(60, Math.round((now - last) / 1000)); last = now;
  if (document.visibilityState !== 'visible' && !keepalive) return;
  const body = JSON.stringify({visitId, seconds, section, device:matchMedia('(max-width: 700px)').matches ? 'mobiel' : 'computer'});
  try {
    const response = await fetch(base + '/bezoek', {method:'POST', headers:{'Content-Type':'application/json'}, body, keepalive});
    if (response.ok) visitId = (await response.json()).visitId ?? visitId;
  } catch { /* meten mag nooit de pagina hinderen */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') void beat(true); else last = Date.now(); });

main.addEventListener('click', event => {
  const b = event.target.closest('button'); if (!b) return;
  remember(main.querySelector('[data-accept]'));
  if (b.dataset.tab) { tab = b.dataset.tab; render(); }
  if (b.dataset.only) { onlyRejected = b.dataset.only === '1'; render(); }
  if (b.hasAttribute('data-clear')) { strokes = []; render(); }
});
main.addEventListener('change', event => { if (event.target.name === 'agree') { agreed = event.target.checked; remember(main.querySelector('[data-accept]')); render(); } });
main.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target; remember(form);
  if (!form.reportValidity() || !strokes.length || !agreed) return;
  sending = true; error = ''; render();
  try {
    await request('/akkoord', {...fields, agree:true, signature:strokes});
    page = await request('');
  } catch (e) { error = e.message; }
  finally { sending = false; render(); }
});

(async () => {
  try {
    page = await request('');
    tab = page.kind === 'offerte' ? 'offerte' : 'rapport';
    document.title = (page.kind === 'offerte' ? 'Uw offerte' : 'Uw inspectierapport') + ' · ' + page.company;
    render(); void beat(); setInterval(() => void beat(), 15000);
  } catch (e) {
    main.innerHTML = `<h1>Deze link werkt niet</h1><p>${esc(e.message)}</p><p class="klant-muted">Neem contact op met de afzender van de mail voor een nieuwe link.</p>`;
  }
})();
