// Onderhoud & hercertificering: overzicht, dossier en inspecteren op locatie.
const esc = value => String(value ?? '').replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const euros = new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
const dayFormat = new Intl.DateTimeFormat('nl-NL',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'Europe/Amsterdam'});
const timeFormat = new Intl.DateTimeFormat('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Amsterdam'});
const ordered = new Intl.Collator('nl-NL',{numeric:true,sensitivity:'base'});
const day = value => value ? dayFormat.format(new Date(value.length === 10 ? value + 'T12:00:00Z' : value)) : '–';
const moment = value => value ? timeFormat.format(new Date(value)) : '–';
const duration = seconds => seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
const today = () => new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Amsterdam'});
const daysUntil = date => date ? Math.round((Date.parse(date.slice(0,10) + 'T00:00:00Z') - Date.parse(today() + 'T00:00:00Z')) / 86400000) : null;
const relative = n => n == null ? '' : n === 0 ? 'vandaag' : n === 1 ? 'morgen' : n === -1 ? 'gisteren' : n < 0 ? `${-n} dagen te laat` : n < 14 ? `over ${n} dagen` : `over ${Math.round(n / 7)} weken`;
const stageTone = {plannen:'warn',uitgenodigd:'warn',ingepland:'info',inspectie:'info',rapportage:'neutral',calculatie:'ok',offerte:'purple',akkoord:'dark',gecertificeerd:'ok'};
const sectionNames = {offerte:'Offerte',herstel:'Wat wij herstellen',akkoord:'Akkoordblok',rapport:'Inspectierapport',onderdelen:'Onderdelen'};

/** Verkleint een foto in de browser tot maximaal 1600 pixels, als JPEG. */
async function compress(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.82);
}

export function mountMaintenance(root, {api, view = 'overview', viewer = ''}) {
  const storeKey = 'msgroup-onderhoud-bedrijf:' + viewer;
  const remembered = () => { try { return localStorage.getItem(storeKey) || 'alle'; } catch { return 'alle'; } };
  let data = null, company = remembered(), stage = 'alle', kind = 'alle', query = '';
  let openId = null, detail = null, loading = false, busy = false, message = '', newLink = null;
  let draft = null; // concept van een onderdeel tijdens het inspecteren
  let destroyed = false;

  const companyName = id => data?.companies.find(c => c.id === id)?.name ?? '';
  const stageName = key => data?.stages.find(([k]) => k === key)?.[1] ?? key;
  const permitted = (d,key) => (d?.access ?? data?.companies.find(c=>c.id===d?.companyId)?.access)?.[key]!==false;
  const section = view==='inspect'?'inspection':'overview';
  const visible = () => (data?.dossiers ?? []).filter(d => permitted(d,section) && (company === 'alle' || d.companyId === company));

  function setCompany(next) {
    company = next;
    try { localStorage.setItem(storeKey, next); } catch { /* opslag niet beschikbaar */ }
    stage = 'alle'; draw();
  }
  async function call(path, options = {}) {
    busy = true; message = ''; draw();
    try { return await api(path, options); }
    catch (error) { message = error.message; return null; }
    finally { busy = false; }
  }
  async function refresh() {
    if (loading || busy || destroyed || !root.isConnected || isEditing()) return;
    loading = true;
    try {
      data = await api('/api/maintenance');
      data.companies=data.companies.filter(c=>permitted(c,section));
      data.dossiers=data.dossiers.filter(d=>data.companies.some(c=>c.id===d.companyId));
      if (company !== 'alle' && !data.companies.some(c => c.id === company)) company = 'alle';
      if (openId && !data.dossiers.some(d=>d.id===openId)) {
        detail=null; openId=null; draft=null; newLink=null;
      }
      if (openId) detail = await api('/api/maintenance/' + openId);
    } catch (error) { message = error.message; }
    finally { loading = false; if (root.isConnected) draw(); }
  }
  async function open(id) {
    openId = id; newLink = null; draft = null; message = '';
    detail = await call('/api/maintenance/' + id);
    if (!detail) openId = null;
    draw(); root.scrollIntoView?.({block:'start'});
  }
  function close() { openId = null; detail = null; newLink = null; draft = null; message = ''; draw(); void refresh(); }

  function companyChips() {
    if (!data || data.companies.length < 2) return '';
    const count = id => (data.dossiers ?? []).filter(d => id === 'alle' || d.companyId === id).length;
    return `<div class="mt-companies" role="group" aria-label="Bedrijf waar we mee bezig zijn"><span class="muted">Bedrijf</span>
      ${[{id:'alle',name:'Alle bedrijven',color:''},...data.companies].map(c => `<button type="button" class="mt-chip${company === c.id ? ' is-on' : ''}" aria-pressed="${company === c.id}" data-company="${esc(c.id)}">
      ${c.color ? `<span class="mt-dot" style="background:${esc(c.color)}"></span>` : ''}${esc(c.name)} <span class="mt-count">${count(c.id)}</span></button>`).join('')}
      <span class="muted mt-remember">Keuze wordt onthouden</span></div>`;
  }

  // ── Overzicht ─────────────────────────────────────────────────────────────
  function overview() {
    const list = visible();
    const available=data.companies.filter(c=>permitted(c,'create'));
    const byKind = list.filter(d => kind === 'alle' || d.kind === kind);
    const q = query.trim().toLocaleLowerCase('nl-NL');
    const rows = byKind.filter(d => (stage === 'alle' || d.stage === stage) && (!q || [d.objectName,d.city,d.address,companyName(d.companyId)].some(v => v.toLocaleLowerCase('nl-NL').includes(q))))
      .sort((a,b) => (a.next.due ?? '9999').localeCompare(b.next.due ?? '9999') || ordered.compare(a.objectName,b.objectName));
    const tiles = data.stages.filter(([key]) => key !== 'gecertificeerd' || byKind.some(d => d.stage === key)).map(([key,label]) => {
      const n = byKind.filter(d => d.stage === key).length;
      return `<button type="button" class="mt-tile${stage === key ? ' is-on' : ''}" aria-pressed="${stage === key}" data-stage="${key}"><span class="mt-tile-label"><span class="mt-dot tone-${stageTone[key]}"></span>${esc(label)}</span><strong>${n}</strong></button>`;
    }).join('');
    const activity = d => {
      const offer = d.activity.find(a => a.kind === 'offerte'), report = d.activity.find(a => a.kind === 'rapport'), a = offer ?? report;
      if (!a) return '<span class="muted">–</span>';
      if (!a.opens) return `<span class="mt-warn">${a.kind === 'offerte' ? 'Offerte' : 'Rapport'} niet geopend</span>`;
      return `${a.kind === 'offerte' ? 'Offerte' : 'Rapport'} ${a.opens}× geopend · ${duration(a.seconds)}`;
    };
    return `<div class="page-heading"><div><h1>Onderhoud</h1><p>Inspecties en hercertificering per object, met de eerstvolgende stap.</p></div>
      <div class="heading-actions">${available.length?'<button type="button" class="button primary" data-new>Nieuw object</button>':''}</div></div>
      ${companyChips()}
      <div class="mt-tiles" role="group" aria-label="Filter op fase">${tiles}</div>
      <div class="toolbar mt-toolbar"><div class="mt-seg" role="group" aria-label="Soort">${['alle','ST','DV'].map(k => `<button type="button" aria-pressed="${kind === k}" class="${kind === k ? 'is-on' : ''}" data-kind="${k}">${k === 'alle' ? 'Alle' : k} <span>${list.filter(d => k === 'alle' || d.kind === k).length}</span></button>`).join('')}</div>
      <input type="search" data-search aria-label="Zoek object, plaats of bedrijf" placeholder="Zoek object, plaats of bedrijf" value="${esc(query)}"></div>
      ${message ? `<p class="mt-error" role="alert">${esc(message)}</p>` : ''}
      <section class="panel"><div class="table-wrap" role="region" aria-label="Dossiers" tabindex="0">${rows.length ? `<table class="mt-table"><thead><tr>
        <th scope="col">Object</th><th scope="col">Soort</th><th scope="col">Certificaat t/m</th><th scope="col">Fase</th><th scope="col">Volgende stap</th><th scope="col">Klantactiviteit</th></tr></thead>
        <tbody>${rows.map(d => {
          const n = daysUntil(d.certValidUntil), due = daysUntil(d.next.due);
          return `<tr><td><button type="button" class="text-link" data-open="${esc(d.id)}">${esc(d.objectName)}</button><div class="muted">${esc([d.city,companyName(d.companyId)].filter(Boolean).join(' · '))}</div></td>
          <td><span class="mt-kind kind-${d.kind}">${d.kind}</span></td>
          <td>${d.certValidUntil ? `${day(d.certValidUntil)}<div class="${n != null && n < 30 ? 'mt-late' : 'muted'}">${relative(n)}</div>` : '<span class="muted">–</span>'}</td>
          <td><span class="mt-pill tone-${stageTone[d.stage]}">${esc(stageName(d.stage))}</span>${d.rejectedCount ? `<div class="muted">${d.rejectedCount} afkeur</div>` : ''}</td>
          <td>${esc(d.next.label)}<div class="${d.next.late ? 'mt-late' : 'muted'}">${d.next.due ? day(d.next.due) + ' · ' + relative(due) : ''}</div></td>
          <td>${activity(d)}</td></tr>`;
        }).join('')}</tbody></table>` : `<div class="empty-state"><h2>${list.length ? 'Geen dossiers met deze filters' : 'Nog geen objecten'}</h2><p>${list.length ? 'Pas de filters aan.' : available.length?'Voeg een object toe met Nieuw object.':'Er zijn nog geen objecten om te bekijken.'}</p></div>`}</div>
        <div class="table-footer">${rows.length} ${rows.length === 1 ? 'dossier' : 'dossiers'} · gesorteerd op eerstvolgende stap</div></section>
      <dialog class="mt-dialog" data-new-dialog aria-labelledby="mt-new-title"><form method="dialog" data-new-form>
        <h2 id="mt-new-title">Nieuw object</h2>
        <label class="field"><span>Bedrijf</span><select name="companyId" required>${available.map(c => `<option value="${esc(c.id)}" ${c.id === company ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Objectnaam</span><input name="objectName" required maxlength="160"></label>
        <div class="mt-grid2"><label class="field"><span>Adres</span><input name="address" maxlength="200"></label><label class="field"><span>Plaats</span><input name="city" maxlength="100"></label></div>
        <div class="mt-grid2"><label class="field"><span>Soort</span><select name="kind"><option value="DV">DV · doorvoeringen</option><option value="ST">ST · staalconstructie</option></select></label>
        <label class="field"><span>Certificaat geldig tot</span><input type="date" name="certValidUntil"></label></div>
        <div class="mt-grid2"><label class="field"><span>Contactpersoon</span><input name="contactName" maxlength="120"></label><label class="field"><span>E-mailadres</span><input type="email" name="contactEmail" maxlength="254"></label></div>
        <p class="mt-error" data-new-error role="alert"></p>
        <div class="mt-actions"><button type="button" class="button secondary" data-new-cancel>Annuleren</button><button type="submit" class="button primary" value="save">Object toevoegen</button></div>
      </form></dialog>`;
  }

  // ── Dossier ───────────────────────────────────────────────────────────────
  const stageActions = d => {
    const button = (stage, label, primary = true) => !permitted(d,stage==='rapportage'?'review':d.stage==='rapportage'||stage==='offerte'?'send':'contracts') || stage==='offerte'&&!permitted(d,'sale')?'':`<button type="button" class="button ${primary ? 'primary' : 'secondary'}" data-advance="${stage}" ${busy ? 'disabled' : ''}>${label}</button>`;
    switch (d.stage) {
      case 'plannen': return button('uitgenodigd','Uitnodiging is verstuurd');
      case 'uitgenodigd': return !permitted(d,'contracts')?'':`<label class="field mt-inline"><span>Afspraak</span><input type="datetime-local" data-planned value="${esc(d.plannedAt ?? '')}"></label>${button('ingepland','Ingepland')}`;
      case 'ingepland': case 'inspectie': return `${permitted(d,'inspect')?'<button type="button" class="button primary" data-inspect>Inspecteren</button>':''}${button('rapportage','Inspectie afgerond',false)}`;
      case 'rapportage': return d.rejectedCount ? button('calculatie','Rapport en factuur verzonden') : button('gecertificeerd','Rapport verzonden, gecertificeerd');
      case 'calculatie': return button('offerte','Herstelofferte verzonden');
      case 'offerte': return '<span class="muted">Wacht op akkoord van de klant via de offertepagina.</span>' + button('akkoord','Akkoord buiten de pagina ontvangen',false);
      case 'akkoord': return button('gecertificeerd','Herstel uitgevoerd, gecertificeerd');
      default: return '<span class="muted">Dit object is gecertificeerd. De volgende inspectie komt vanzelf in Te plannen.</span>';
    }
  };
  function mailText(link) {
    const d = detail, report = link.kind === 'rapport';
    return `Beste ${d.contactName || 'heer, mevrouw'},\n\n${report
      ? `Op ${day(d.inspectedAt)} hebben wij de brandwerende voorzieningen in ${d.objectName} geïnspecteerd. Via de persoonlijke link hieronder bekijkt u het inspectierapport met foto's per onderdeel.`
      : `Naar aanleiding van de inspectie in ${d.objectName} ontvangt u onze offerte voor het herstel. Op de pagina geeft u direct akkoord met uw handtekening; het inspectierapport staat er ook bij.`}\n\n${report ? 'Bekijk het inspectierapport' : 'Bekijk de offerte'}: ${link.url}\n\nMet vriendelijke groet,\n${companyName(d.companyId)}`;
  }
  function dossier() {
    const d = detail, stages = data.stages, at = stages.findIndex(([k]) => k === d.stage);
    const inspectors=data.companies.find(c=>c.id===d.companyId)?.inspectors??[];
    const assigned=inspectors.some(u=>u.id===d.inspectorId);
    const visitsByLink = id => d.visits.filter(v => v.linkId === id);
    const photo = id => `<a href="/api/maintenance/foto/${esc(id)}" target="_blank" rel="noopener"><img src="/api/maintenance/foto/${esc(id)}" alt="Foto onderdeel" loading="lazy"></a>`;
    return `<div class="mt-back"><button type="button" class="text-link" data-close>← Terug naar overzicht</button></div>
      <div class="page-heading"><div><p class="mt-tags"><span class="mt-kind kind-${d.kind}">${d.kind}</span><span class="mt-pill tone-${stageTone[d.stage]}">${esc(stageName(d.stage))}</span><span class="muted">${esc(companyName(d.companyId))}</span></p>
        <h1>${esc(d.objectName)}</h1><p>${esc([d.address,d.city].filter(Boolean).join(', ')) || 'Nog geen adres'}${d.contactName ? ' · ' + esc(d.contactName) : ''}</p></div></div>
      <ol class="mt-steps" aria-label="Voortgang">${stages.map(([key,label],i) => `<li class="${i < at ? 'done' : i === at ? 'current' : ''}"><span>${i < at ? '✓' : i + 1}</span>${esc(label)}</li>`).join('')}</ol>
      ${message ? `<p class="mt-error" role="alert">${esc(message)}</p>` : ''}
      <section class="panel mt-next"><div><strong>Volgende stap: ${esc(d.next.label)}</strong><span class="${d.next.late ? 'mt-late' : 'muted'}">${d.next.due ? day(d.next.due) + ' · ' + relative(daysUntil(d.next.due)) : ''}</span></div><div class="mt-actions">${stageActions(d)}</div></section>
      <div class="mt-columns"><div class="mt-col">
      <section class="panel"><div class="panel-head"><h2>Gegevens</h2></div><form class="panel-body" data-edit>
        <div class="mt-grid2"><label class="field"><span>Objectnaam</span><input name="objectName" value="${esc(d.objectName)}" required maxlength="160"></label>
        <label class="field"><span>Soort</span><select name="kind"><option value="DV" ${d.kind === 'DV' ? 'selected' : ''}>DV</option><option value="ST" ${d.kind === 'ST' ? 'selected' : ''}>ST</option></select></label></div>
        <div class="mt-grid2"><label class="field"><span>Adres</span><input name="address" value="${esc(d.address)}" maxlength="200"></label><label class="field"><span>Plaats</span><input name="city" value="${esc(d.city)}" maxlength="100"></label></div>
        <div class="mt-grid2"><label class="field"><span>Contactpersoon</span><input name="contactName" value="${esc(d.contactName)}" maxlength="120"></label><label class="field"><span>E-mailadres</span><input type="email" name="contactEmail" value="${esc(d.contactEmail)}" maxlength="254"></label></div>
        <div class="mt-grid2"><label class="field"><span>Certificaat geldig tot</span><input type="date" name="certValidUntil" value="${esc(d.certValidUntil ?? '')}"></label><label class="field"><span>Inspecteur</span>
        ${inspectors.length?`<select name="inspectorId"><option value="">Geen gekoppeld account</option>
          ${!assigned && d.inspectorId?`<option selected value="${esc(d.inspectorId)}">${esc(d.inspectorName)} (niet meer beschikbaar)</option>`:''}
          ${inspectors.map(u=>`<option value="${esc(u.id)}" ${u.id===d.inspectorId?'selected':''}>${esc(u.name)}</option>`).join('')}</select>`:''}
        <input name="inspectorName" aria-label="Naam externe inspecteur" placeholder="Naam externe inspecteur" value="${esc(d.inspectorName)}" maxlength="120" ${d.inspectorId?'hidden disabled':''}></label></div>
        <div class="mt-grid3"><label class="field"><span>Offertenummer</span><input name="offerNumber" value="${esc(d.offerNumber)}" maxlength="40"></label><label class="field"><span>Bedrag excl. btw</span><input name="offerAmount" inputmode="decimal" value="${d.offerAmountCents == null ? '' : (d.offerAmountCents / 100).toFixed(2).replace('.',',')}"></label>
        <label class="field"><span>Offerte geldig tot</span><input type="date" name="offerValidUntil" value="${esc(d.offerValidUntil ?? '')}"></label></div>
        <label class="field"><span>Opmerking</span><textarea name="remark" rows="2" maxlength="2000">${esc(d.remark)}</textarea></label>
        <div class="mt-actions"><button type="submit" class="button primary" ${busy ? 'disabled' : ''}>Gegevens opslaan</button></div></form></section>
      <section class="panel"><div class="panel-head"><h2>Onderdelen</h2><span class="muted">${d.partCount} vastgelegd · ${d.rejectedCount} afkeur</span></div><div class="panel-body">
        ${d.parts.length ? d.parts.map(p => `<article class="mt-part ${p.verdict}"><div class="mt-photos">${p.photos.map(photo).join('') || '<span class="muted">Geen foto</span>'}</div>
          <div><strong>Onderdeel ${p.nr} · ${esc(p.location)}</strong> <span class="mt-pill tone-${p.verdict === 'afkeur' ? 'bad' : 'ok'}">${p.verdict === 'afkeur' ? 'Afkeur' : 'Goed'}</span>
          ${p.reasons.length ? `<div class="mt-late">${esc(p.reasons.join(', '))}</div>` : ''}
          <div class="muted">${esc([p.quantity && p.quantity + '×',p.size,p.wall].filter(Boolean).join(' · '))}</div>${p.note ? `<p>${esc(p.note)}</p>` : ''}</div></article>`).join('')
          : '<p class="muted">Nog geen onderdelen. Deze legt de inspecteur vast via Inspecteren.</p>'}</div></section>
      </div><div class="mt-col">
      <section class="panel"><div class="panel-head"><h2>Persoonlijke klantlinks</h2></div><div class="panel-body">
        <p class="muted">Elke ontvanger krijgt een eigen link. Je ziet hieronder hoe vaak en hoe lang de pagina bekeken is.</p>
        <form class="mt-linkform" data-link><label class="field"><span>Ontvanger</span><input name="recipient" value="${esc(d.contactName)}" maxlength="120" required></label>
          <label class="field"><span>Pagina</span><select name="kind"><option value="rapport">Inspectierapport</option><option value="offerte" ${['calculatie','offerte'].includes(d.stage) ? 'selected' : ''}>Offerte</option></select></label>
          <button type="submit" class="button secondary" ${busy ? 'disabled' : ''}>Link maken</button></form>
        ${newLink ? `<div class="mt-newlink" role="status"><strong>Nieuwe link, alleen nu zichtbaar</strong><input readonly value="${esc(newLink.url)}" aria-label="Nieuwe link">
          <p class="muted">${d.mailFrom&&d.contactEmail?`Van ${esc(d.mailFrom)} naar ${esc(d.contactEmail)}.`:esc(d.mailBlocked||'Vul bij de contactpersoon een e-mailadres in.')}</p>
          <div class="mt-actions"><button type="button" class="button small secondary" data-copy="link">Link kopiëren</button><button type="button" class="button small secondary" data-copy="mail">Mailtekst kopiëren</button>
          ${permitted(d,'send')&&d.mailFrom&&d.contactEmail?`<button type="button" class="button small primary" data-send ${busy?'disabled':''}>Versturen naar ${esc(d.contactEmail)}</button>`:''}</div></div>` : ''}
        ${d.links.length ? `<ul class="mt-links">${d.links.map(l => {
          const v = visitsByLink(l.id), seconds = v.reduce((n,x) => n + x.seconds, 0);
          return `<li><div><strong>${l.kind === 'offerte' ? 'Offerte' : 'Inspectierapport'} · ${esc(l.recipient)}</strong><div class="muted">gemaakt ${moment(l.createdAt)}${l.revokedAt ? ' · ingetrokken' : ''}</div>
            ${l.mailSentAt?`<div class="muted">E-mail aangeboden ${moment(l.mailSentAt)} · ${esc(l.mailFrom)} → ${esc(l.mailTo)}</div>`:l.mailStatus?`<div class="mt-warn">${l.mailStatus==='sending'?'Bezig met versturen':'Verzendstatus onzeker'}</div>`:''}
            <div>${v.length ? `${v.length}× geopend · ${duration(seconds)} · laatst ${moment(v[0].lastAt)}` : '<span class="mt-warn">Nog niet geopend</span>'}</div>
            ${v.slice(0,4).map(x => `<div class="muted">${moment(x.startedAt)} · ${duration(x.seconds)} · ${esc(x.device)}${Object.keys(x.sections).length ? ' · ' + Object.entries(x.sections).sort((a,b) => b[1] - a[1]).map(([k,s]) => esc(sectionNames[k] ?? k) + ' ' + duration(s)).join(', ') : ''}</div>`).join('')}</div>
            ${l.revokedAt ? '' : `<button type="button" class="button small secondary" data-revoke="${esc(l.id)}">Intrekken</button>`}</li>`;
        }).join('')}</ul>` : ''}
      </div></section>
      ${d.acceptance ? `<section class="panel"><div class="panel-head"><h2>Akkoord van de klant</h2></div><div class="panel-body">
        <p><strong>${esc(d.acceptance.name)}</strong>${d.acceptance.role ? ', ' + esc(d.acceptance.role) : ''} · ${moment(d.acceptance.acceptedAt)}</p>
        <p class="muted">Offerte ${esc(d.acceptance.offerNumber)} · ${d.acceptance.offerAmountCents == null ? '' : euros.format(d.acceptance.offerAmountCents / 100)}${d.acceptance.orderNumber ? ' · order ' + esc(d.acceptance.orderNumber) : ''}${d.acceptance.period ? ' · voorkeur ' + esc(d.acceptance.period) : ''}</p>
        <svg class="mt-signature" viewBox="0 0 600 170" role="img" aria-label="Handtekening van ${esc(d.acceptance.name)}"><path d="${esc(d.acceptance.signature)}"></path></svg></div></section>` : ''}
      <section class="panel"><div class="panel-body"><button type="button" class="button small secondary mt-danger" data-remove>Dossier verwijderen</button></div></section>
      </div></div>`;
  }

  // ── Inspecteren op locatie ────────────────────────────────────────────────
  function inspect() {
    const list = visible().filter(d => ['ingepland','inspectie','rapportage'].includes(d.stage))
      .sort((a,b) => (a.plannedAt ?? '9').localeCompare(b.plannedAt ?? '9'));
    if (!detail) return `<div class="page-heading"><div><h1>Inspecteren</h1><p>Kies het object waar je nu bent.</p></div></div>${companyChips()}
      ${message ? `<p class="mt-error" role="alert">${esc(message)}</p>` : ''}
      <div class="mt-picklist">${list.map(d => `<button type="button" class="mt-pick" data-open="${esc(d.id)}"><strong>${esc(d.objectName)}</strong>
        <span class="muted">${esc([d.city,companyName(d.companyId)].filter(Boolean).join(' · '))}</span><span>${d.plannedAt ? moment(d.plannedAt) : 'Geen afspraak'} · ${d.partCount} onderdelen</span></button>`).join('')
        || '<div class="empty-state"><h2>Geen ingeplande inspecties</h2><p>Plan eerst een inspectie in via het overzicht.</p></div>'}</div>`;
    const d = detail, last = d.parts.at(-1);
    draft ??= {location:last?.location ?? '', verdict:'', reasons:[], quantity:'', size:'', wall:'', note:'', photos:[]};
    const good = d.parts.filter(p => p.verdict === 'goed').length;
    return `<div class="mt-back"><button type="button" class="text-link" data-close>← Andere locatie kiezen</button></div>
      <div class="mt-inspect">
      <header class="mt-inspect-head"><span class="mt-kind kind-${d.kind}">${d.kind}</span><h1>${esc(d.objectName)}</h1><p class="muted">${esc([d.address,d.city].filter(Boolean).join(', '))}</p>
        <p>${d.parts.length} onderdelen · ${good} goed · ${d.parts.length - good} afkeur</p></header>
      ${message ? `<p class="mt-error" role="alert">${esc(message)}</p>` : ''}
      <form class="panel mt-capture" data-part><h2>Onderdeel ${d.parts.length + 1} vastleggen</h2>
        <label class="field"><span>Locatie</span><input name="location" value="${esc(draft.location)}" placeholder="bijv. Kelder / techniekruimte" required maxlength="160"></label>
        <div class="mt-shots">${draft.photos.map((p,i) => `<span class="mt-shot"><img src="${esc(p)}" alt="Foto ${i + 1}"><button type="button" aria-label="Foto ${i + 1} verwijderen" data-unshot="${i}">×</button></span>`).join('')}
          <label class="mt-camera"><input type="file" accept="image/*" capture="environment" multiple data-shot><span>📷 Foto maken</span></label></div>
        <div class="mt-verdict" role="group" aria-label="Oordeel"><button type="button" data-verdict="goed" aria-pressed="${draft.verdict === 'goed'}" class="${draft.verdict === 'goed' ? 'is-ok' : ''}">✓ Goed</button>
          <button type="button" data-verdict="afkeur" aria-pressed="${draft.verdict === 'afkeur'}" class="${draft.verdict === 'afkeur' ? 'is-bad' : ''}">✕ Afkeur</button></div>
        ${draft.verdict === 'afkeur' ? `<fieldset class="mt-reasons"><legend>Reden van afkeur</legend>${data.reasons.map(r => `<button type="button" data-reason="${esc(r)}" aria-pressed="${draft.reasons.includes(r)}" class="${draft.reasons.includes(r) ? 'is-on' : ''}">${esc(r)}</button>`).join('')}</fieldset>
          <div class="mt-grid3"><label class="field"><span>Aantal</span><input name="quantity" inputmode="numeric" value="${esc(draft.quantity)}" maxlength="40"></label><label class="field"><span>Ø / maat</span><input name="size" value="${esc(draft.size)}" maxlength="60"></label><label class="field"><span>Wand</span><input name="wall" value="${esc(draft.wall)}" maxlength="80"></label></div>` : ''}
        <label class="field"><span>Toelichting</span><input name="note" value="${esc(draft.note)}" maxlength="1000"></label>
        <button type="submit" class="button primary mt-save" ${busy ? 'disabled' : ''}>${busy ? 'Opslaan…' : 'Opslaan · volgende onderdeel'}</button>
        <p class="muted">${draft.verdict === 'afkeur' ? 'Bij afkeur zijn een foto en een reden verplicht.' : 'De locatie gaat mee naar het volgende onderdeel.'}</p></form>
      <section class="panel"><div class="panel-head"><h2>Vastgelegd</h2></div><div class="panel-body">${[...d.parts].reverse().map(p => `<div class="mt-done"><span class="mt-pill tone-${p.verdict === 'afkeur' ? 'bad' : 'ok'}">${p.verdict === 'afkeur' ? 'Afkeur' : 'Goed'}</span> <strong>${p.nr}</strong> ${esc(p.location)} <span class="muted">${p.photos.length} foto’s</span></div>`).join('') || '<p class="muted">Nog niets vastgelegd.</p>'}</div></section>
      ${d.stage !== 'rapportage' && d.parts.length ? `<button type="button" class="button secondary mt-finish" data-advance="rapportage">Inspectie afronden, naar kantoor</button>` : ''}
      </div>`;
  }

  function draw() {
    if (destroyed || !root.isConnected) return;
    const active = document.activeElement;
    const focus = active && root.contains(active) ? (active.matches('[data-search]') ? '[data-search]' : active.name ? `[name="${active.name}"]` : null) : null;
    if (!data) { root.innerHTML = `<div class="page-heading"><div><h1>${view === 'inspect' ? 'Inspecteren' : 'Onderhoud'}</h1><p>${message ? esc(message) : 'Gegevens laden.'}</p></div></div>`; return; }
    root.innerHTML = `<div class="mt-root">${view === 'inspect' ? inspect() : openId && detail ? dossier() : overview()}</div>`;
    if (detail) {
      const remove=selector=>root.querySelectorAll(selector).forEach(node=>node.remove());
      if (!permitted(detail,'contracts')) {
        root.querySelectorAll('[data-edit] input,[data-edit] select,[data-edit] textarea').forEach(node=>{node.disabled=true;});
        remove('[data-edit] button,[data-remove]');
      }
      if (!permitted(detail,'sale')) {
        root.querySelector('[name=offerAmount]')?.closest('label')?.remove();
        remove('[data-link] option[value=offerte]');
      }
      if (!permitted(detail,'report')) remove('[data-link],[data-revoke]');
      if (!permitted(detail,'inspect')) remove('[data-part]');
      if (!permitted(detail,'review')) remove('[data-advance=rapportage]');
    }
    const again = focus && root.querySelector(focus);
    if (again) { again.focus(); if (/^(text|search)$/.test(again.type)) again.setSelectionRange(again.value.length, again.value.length); }
  }

  function readDraftFields(form) {
    for (const name of ['location','quantity','size','wall','note']) if (form.elements[name]) draft[name] = form.elements[name].value;
  }

  root.addEventListener('click', async event => {
    const target = event.target.closest('button,[data-open]');
    if (!target || !root.contains(target)) return;
    const form = target.closest('[data-part]');
    if (form && draft) readDraftFields(form);
    if (target.dataset.company !== undefined) return setCompany(target.dataset.company);
    if (target.dataset.stage) { stage = stage === target.dataset.stage ? 'alle' : target.dataset.stage; return draw(); }
    if (target.dataset.kind) { kind = target.dataset.kind; return draw(); }
    if (target.dataset.open) return open(target.dataset.open);
    if (target.hasAttribute('data-close')) return close();
    if (target.hasAttribute('data-new')) { root.querySelector('[data-new-dialog]')?.showModal(); return; }
    if (target.hasAttribute('data-new-cancel')) { root.querySelector('[data-new-dialog]')?.close(); return; }
    if (target.hasAttribute('data-inspect')) { try { sessionStorage.setItem('msgroup-onderhoud-open', detail.id); } catch { /* niet beschikbaar */ } location.hash = 'maintenance-inspect'; return; }
    if (target.dataset.verdict) { draft.verdict = target.dataset.verdict; if (draft.verdict === 'goed') draft.reasons = []; return draw(); }
    if (target.dataset.reason) { const r = target.dataset.reason; draft.reasons = draft.reasons.includes(r) ? draft.reasons.filter(x => x !== r) : [...draft.reasons, r]; return draw(); }
    if (target.dataset.unshot !== undefined) { draft.photos.splice(Number(target.dataset.unshot), 1); return draw(); }
    if (target.dataset.copy && newLink) {
      try { await navigator.clipboard.writeText(target.dataset.copy === 'mail' ? mailText(newLink) : newLink.url); message = ''; target.textContent = 'Gekopieerd'; }
      catch { message = 'Kopiëren lukte niet. Selecteer de link en kopieer hem zelf.'; draw(); }
      return;
    }
    if (target.hasAttribute('data-send') && newLink && !busy) {
      if (!confirm('Klantlink versturen van '+detail.mailFrom+' naar '+detail.contactEmail+'?')) return;
      const next=await call('/api/maintenance/'+detail.id,{method:'POST',body:{action:'sendLink',from:detail.mailFrom,to:detail.contactEmail,token:newLink.token}});
      if (next) { detail=next; newLink=null; message='Klantlink verstuurd.'; }
      return draw();
    }
    if (target.dataset.revoke) {
      if (!confirm('Deze link intrekken? De ontvanger kan de pagina daarna niet meer openen.')) return;
      const next = await call('/api/maintenance/' + detail.id, {method:'POST', body:{action:'revoke', linkId:target.dataset.revoke}});
      if (next) detail = next; return draw();
    }
    if (target.dataset.advance) {
      const plannedAt = root.querySelector('[data-planned]')?.value || undefined;
      const next = await call('/api/maintenance/' + detail.id, {method:'POST', body:{action:'advance', stage:target.dataset.advance, version:detail.version, plannedAt}});
      if (next) { detail = next; void refresh(); }
      return draw();
    }
    if (target.hasAttribute('data-remove')) {
      if (!confirm(`Dossier ${detail.objectName} verwijderen? Klantlinks worden ingetrokken.`)) return;
      if (await call('/api/maintenance/' + detail.id, {method:'DELETE', body:{version:detail.version}})) close(); else draw();
    }
  });
  root.addEventListener('input', event => {
    if (event.target.matches('[data-search]')) { query = event.target.value; draw(); }
  });
  root.addEventListener('change', async event => {
    if (event.target.matches('[name=inspectorId]')) {
      const field=event.target.form.elements.inspectorName;
      field.disabled=field.hidden=!!event.target.value;
      if (!event.target.value) field.value='';
    }
    if (!event.target.matches('[data-shot]')) return;
    const form = event.target.closest('[data-part]');
    readDraftFields(form);
    const files = [...event.target.files].slice(0, 8 - draft.photos.length);
    try { for (const file of files) draft.photos.push(await compress(file)); }
    catch { message = 'Deze foto kon niet worden gelezen. Probeer het opnieuw.'; }
    draw();
  });
  root.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.target;
    if (form.matches('[data-new-form]')) {
      const values = Object.fromEntries(new FormData(form));
      const errorBox = form.querySelector('[data-new-error]');
      try {
        const created = await api('/api/maintenance', {method:'POST', body:{companyId:values.companyId, values}});
        form.closest('dialog').close(); await refresh(); await open(created.id);
      } catch (error) { errorBox.textContent = error.message; }
      return;
    }
    if (form.matches('[data-edit]')) {
      const values = Object.fromEntries(new FormData(form));
      const amount = values.offerAmount?.trim();
      delete values.offerAmount;
      if (amount) {
        const match = /^(\d{1,9})(?:[,.](\d{1,2}))?$/.exec(amount.replace(/\./g, m => amount.includes(',') ? '' : m));
        if (!match) { message = 'Vul een geldig offertebedrag in, bijvoorbeeld 2880,00.'; return draw(); }
        values.offerAmountCents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
      } else if (amount!==undefined) values.offerAmountCents = null;
      const next = await call('/api/maintenance/' + detail.id, {method:'POST', body:{action:'update', version:detail.version, values}});
      if (next) { detail = next; message = ''; void refresh(); }
      return draw();
    }
    if (form.matches('[data-link]')) {
      const values = Object.fromEntries(new FormData(form));
      const next = await call('/api/maintenance/' + detail.id, {method:'POST', body:{action:'link', kind:values.kind, recipient:values.recipient}});
      if (next) { newLink = next.newLink; detail = next; }
      return draw();
    }
    if (form.matches('[data-part]')) {
      readDraftFields(form);
      if (!draft.verdict) { message = 'Kies Goed of Afkeur.'; return draw(); }
      const next = await call('/api/maintenance/' + detail.id, {method:'POST', body:{action:'part', ...draft}});
      if (next) { detail = next; draft = null; message = ''; void refresh(); }
      return draw();
    }
  });

  function isEditing() {
    const active = document.activeElement;
    return !!(root.querySelector('dialog[open]') || draft && (draft.photos.length || draft.verdict || draft.note) || newLink
      || active && root.contains(active) && active.matches('input,select,textarea'));
  }
  draw();
  void refresh().then(() => {
    let pending = null;
    try { pending = sessionStorage.getItem('msgroup-onderhoud-open'); sessionStorage.removeItem('msgroup-onderhoud-open'); } catch { /* niet beschikbaar */ }
    if (view === 'inspect' && pending && data?.dossiers.some(d => d.id === pending)) void open(pending);
  });
  return {refresh, isEditing, destroy(){ destroyed = true; }};
}
