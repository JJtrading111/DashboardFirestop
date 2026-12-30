// Instellingen → Onderhoud: de automatische tijdlijn, standaard en per bedrijf.
const esc = value => String(value ?? '').replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));

export function mountMaintenanceSettings(root, {api}) {
  let settings = null, scope = '', dirty = false, busy = false, status = '', error = '', destroyed = false;

  const current = () => scope ? settings.companies.find(c => c.id === scope)?.timeline : settings.standard;
  function draw() {
    if (destroyed || !root.isConnected) return;
    if (!settings) { root.innerHTML = `<section class="panel"><div class="panel-head"><h2>Onderhoud · automatische tijdlijn</h2></div><div class="panel-body"><p class="muted">${esc(error || 'Instellingen laden.')}</p></div></section>`; return; }
    const timeline = current(), company = settings.companies.find(c => c.id === scope);
    const editable=company?.editable??settings.editable, off = editable ? '' : 'disabled';
    root.innerHTML = `<section class="panel mt-settings"><div class="panel-head"><h2>Onderhoud · automatische tijdlijn</h2></div>
      <form class="panel-body" data-timeline>
        <p>Bepaal wanneer het systeem een object in Te plannen zet, herinneringen klaarzet en een beltaak maakt. Stel per bedrijf een eigen tijdlijn in, of gebruik de standaard.</p>
        <label class="field mt-scope"><span>Tijdlijn voor</span><select name="scope" ${dirty ? 'disabled' : ''}>
          <option value="">Standaard (alle bedrijven)</option>
          ${settings.companies.map(c => `<option value="${esc(c.id)}" ${c.id === scope ? 'selected' : ''}>${esc(c.name)}${c.own ? ' · eigen tijdlijn' : ''}</option>`).join('')}
        </select></label>
        ${company && !company.own ? '<p class="muted">Dit bedrijf gebruikt nu de standaard. Opslaan maakt er een eigen tijdlijn van.</p>' : ''}
        <div class="table-wrap"><table class="mt-timeline"><thead><tr><th scope="col">Stap</th><th scope="col">Termijn</th><th scope="col">Aan</th></tr></thead><tbody>
        ${settings.steps.map(step => `<tr><th scope="row">${esc(step.label)}</th>
          <td><label class="mt-days"><input type="number" name="days-${step.key}" min="0" max="365" step="1" required value="${timeline[step.key].days}" aria-label="Aantal dagen voor ${esc(step.label)}" ${off}>
          <span>dagen ${step.before ? 'vóór' : 'na'} ${esc(step.baseLabel)}</span></label></td>
          <td><input type="checkbox" name="active-${step.key}" ${timeline[step.key].active ? 'checked' : ''} aria-label="${esc(step.label)} aan" ${off}></td></tr>`).join('')}
        </tbody></table></div>
        ${error ? `<p class="mt-error" role="alert">${esc(error)}</p>` : ''}<p class="muted" role="status">${esc(status)}</p>
        ${editable ? `<div class="mt-actions">${company?.own ? `<button type="button" class="button secondary" data-reset ${busy ? 'disabled' : ''}>Terug naar standaard</button>` : ''}
          ${dirty ? `<button type="button" class="button secondary" data-discard ${busy ? 'disabled' : ''}>Wijzigingen annuleren</button>` : ''}
          <button type="submit" class="button primary" ${busy ? 'disabled' : ''}>Tijdlijn opslaan</button></div>` : '<p class="muted">Je kunt deze tijdlijn alleen bekijken.</p>'}
      </form></section>`;
  }
  async function refresh() {
    if (destroyed || dirty || busy) return;
    try { settings = await api('/api/maintenance-settings'); error = ''; if (!settings.companies.some(c=>c.id===scope)) scope=''; }
    catch (e) { error = e.message; }
    draw();
  }
  async function save(body, done) {
    busy = true; error = ''; status = ''; draw();
    try { settings = await api('/api/maintenance-settings', {method:'POST', body}); dirty = false; status = done; }
    catch (e) { error = e.message; }
    finally { busy = false; draw(); }
  }
  root.addEventListener('input', event => { if (event.target.name !== 'scope') { dirty = true; status = ''; const select = root.querySelector('[name=scope]'); if (select) select.disabled = true; } });
  root.addEventListener('change', event => { if (event.target.name === 'scope') { scope = event.target.value; status = ''; error = ''; draw(); } });
  root.addEventListener('click', event => {
    if (event.target.closest('[data-discard]')) { dirty = false; error = ''; draw(); }
    if (event.target.closest('[data-reset]') && confirm('Dit bedrijf weer de standaardtijdlijn laten gebruiken?')) void save({companyId:scope, reset:true}, 'Het bedrijf gebruikt weer de standaard.');
  });
  root.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target, timeline = {};
    for (const step of settings.steps) timeline[step.key] = {days:Number(form.elements['days-' + step.key].value), active:form.elements['active-' + step.key].checked};
    void save({companyId:scope || null, timeline}, 'Tijdlijn opgeslagen.');
  });
  draw(); void refresh();
  return {refresh, isEditing:() => dirty || busy || root.contains(document.activeElement) && document.activeElement.matches('input,select'), destroy(){ destroyed = true; }};
}
