const escape = value => String(value ?? '').replace(/[<>&"']/g, char => ({'<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&#39;'}[char]));
const ordered = new Intl.Collator('nl-NL', {sensitivity:'base', numeric:true});
const addressKeys = ['streetAndNumber', 'postalCode', 'city', 'country'];
const typeNames = {text:'Korte tekst', textarea:'Lange tekst', email:'E-mailadres', tel:'Telefoonnummer', number:'Getal', date:'Datum', select:'Keuzelijst', kvk:'KvK-nummer'};
const scopes = [['customer','Bedrijven'], ['contact','Contactpersonen']];
const nameOf = person => [person.values.firstName, person.values.lastName].filter(Boolean).join(' ');
const empty = '<span class="muted" aria-label="Leeg">–</span>';

function fieldControl(field, current, prefix) {
  const identifier = prefix + '-' + field.key;
  const value = current ?? ({country:'Nederland', role:'onbekend'}[field.key] || '');
  const attributes = `id="${identifier}" name="${field.key}"${field.required ? ' required' : ''}`;
  let control;
  if (field.type === 'select') {
    control = `<select ${attributes}><option value="">Kies een optie</option>${field.options.map(([key,label]) =>
      `<option value="${escape(key)}"${value === key ? ' selected' : ''}>${escape(label)}</option>`).join('')}</select>`;
  } else if (field.type === 'textarea') {
    control = `<textarea ${attributes} rows="3" maxlength="2000">${escape(value)}</textarea>`;
  } else {
    const type = ['email','date','tel','number'].includes(field.type) ? field.type : 'text';
    const extra = field.type === 'kvk' ? ' inputmode="numeric" pattern="[0-9 ]{8,12}" maxlength="12"'
      : type === 'number' ? ' step="any"' : type === 'date' ? '' : ' maxlength="254"';
    control = `<input ${attributes} type="${type}" value="${escape(value)}"${extra}>`;
  }
  return `<label class="field customer-field" for="${identifier}"><span>${escape(field.label)}${field.required ? ' *' : ' <small>optioneel</small>'}</span>${control}</label>`;
}

function valueOf(field, values) {
  const raw = values[field.key];
  return field.options?.find(([key]) => key === raw)?.[1] ?? raw ?? '';
}

function customerTableColumns(fields, includeOwner) {
  const address = fields.filter(field => addressKeys.includes(field.key));
  const columns = fields.filter(field => !addressKeys.includes(field.key));
  if (address.length) columns.splice(1, 0, {
    key:'address', label:'Adres', render: values => addressKeys.filter(key => address.some(field => field.key === key)).map(key => values[key]).filter(Boolean).join(', '),
  });
  if (includeOwner) columns.splice(1, 0, {key:'owner', label:'Werkbedrijf'});
  return columns;
}

export function mountCustomers(root, {api, companyId}) {
  let data, selected, editingContact, busy = false, loading = false;
  root.innerHTML = `<div class="page-heading customer-heading"><div><h1>Klanten bestand</h1><p>Beheer klantbedrijven en hun contactpersonen.</p></div>
    <button class="button primary" type="button" data-customer-new hidden>Nieuwe klant</button></div>
    <section class="panel customer-list">
      <div class="toolbar customer-toolbar"><input type="search" aria-label="Zoek een klant" placeholder="Zoek op naam, adres, KvK of e-mailadres"></div>
      <p class="customer-status" role="status">Klanten laden…</p>
      <div class="table-wrap customer-table" role="region" aria-label="Klanten" tabindex="0"></div>
    </section>
    <dialog class="customer-dialog" aria-labelledby="customer-dialog-title"></dialog>`;
  const dialog = root.querySelector('dialog'), search = root.querySelector('input[type=search]');
  const message = root.querySelector('[role=status]'), table = root.querySelector('.customer-table');
  const newButton = root.querySelector('[data-customer-new]');
  const companyOptions = current => data.companies.map(company =>
    `<option value="${escape(company.id)}"${company.id === current ? ' selected' : ''}>${escape(company.name)}</option>`).join('');

  function drawTable() {
    const companies = new Map(data.companies.map(company => [company.id, company.name]));
    const columns = customerTableColumns(data.definitions.customer, companies.size > 1);
    const query = search.value.trim().toLocaleLowerCase('nl-NL');
    const rows = data.customers.filter(customer => !query ||
      [...Object.values(customer.values), companies.get(customer.companyId)].some(value => String(value ?? '').toLocaleLowerCase('nl-NL').includes(query)));
    rows.sort((a,b) => ordered.compare(a.values.name,b.values.name));
    newButton.hidden = !companies.size;
    message.textContent = rows.length ? `${rows.length} ${rows.length === 1 ? 'klant' : 'klanten'}` :
      (query ? 'Geen klanten gevonden.' : 'Er zijn nog geen klanten toegevoegd.');
    table.innerHTML = rows.length ? `<table><thead><tr>${columns.map(column => `<th scope="col">${escape(column.label)}</th>`).join('')}<th scope="col">Contactpersonen</th></tr></thead><tbody>
      ${rows.map(customer => `<tr>${columns.map(column => {
        const value = column.key === 'owner' ? companies.get(customer.companyId) : column.render ? column.render(customer.values) : valueOf(column, customer.values);
        return `<td>${column.key === 'name' ? `<button type="button" class="text-link" data-customer-open="${escape(customer.id)}">${escape(value)}</button>` : value ? escape(value) : empty}</td>`;
      }).join('')}<td>${customer.contactCount}</td></tr>`).join('')}</tbody></table>` : '';
  }

  async function refresh() {
    if (loading || busy || dialog.open || !root.isConnected) return;
    loading = true;
    try {
      data = await api('/api/customers');
      if (root.isConnected && !dialog.open) drawTable();
    } catch (error) {
      if (root.isConnected) {
        message.textContent = error.message;
        if (error.status === 403) { table.replaceChildren(); newButton.hidden = true; }
      }
    } finally { loading = false; }
  }

  function drawContacts() {
    const pane = dialog.querySelector('[data-customer-contacts]');
    if (!selected || !pane) return;
    const contacts = [...selected.contacts].sort((a,b) => ordered.compare(a.values.lastName,b.values.lastName) || ordered.compare(a.values.firstName,b.values.firstName));
    pane.innerHTML = `<section class="customer-contact-section">
      <div class="customer-section-head"><h3>Contactpersonen</h3><button class="button secondary" type="button" data-contact-new>Contactpersoon toevoegen</button></div>
      ${editingContact ? `<form data-contact-form class="customer-contact-form">
        <h4>${editingContact.id ? 'Contactpersoon wijzigen' : 'Nieuwe contactpersoon'}</h4>
        <div class="customer-field-grid">${selected.definitions.contact.map(field => fieldControl(field,editingContact.values?.[field.key],'contact')).join('')}</div>
        <div class="customer-actions"><button class="button secondary" type="button" data-contact-cancel>Annuleren</button><button class="button primary" type="submit">Contactpersoon opslaan</button></div>
      </form>` : ''}
      ${contacts.length ? `<ul class="customer-contacts">${contacts.map(person => `<li>
        <div><strong>${escape(nameOf(person))}</strong><dl>${selected.definitions.contact.filter(field => !['firstName','lastName'].includes(field.key)).flatMap(field => {
          const value = valueOf(field,person.values);
          return value ? [`<div><dt>${escape(field.label)}</dt><dd>${escape(value)}</dd></div>`] : [];
        }).join('')}</dl></div><button class="button secondary small" type="button" data-contact-edit="${escape(person.id)}" aria-label="Bewerk ${escape(nameOf(person))}">Wijzigen</button>
      </li>`).join('')}</ul>` : '<p class="muted">Er zijn nog geen contactpersonen toegevoegd.</p>'}
    </section>`;
  }

  function drawDialog() {
    const customer = selected?.customer, fields = selected?.definitions.customer ?? data.definitions.customer;
    const company = data.companies.find(item => item.id === customer?.companyId);
    dialog.innerHTML = `<div class="customer-dialog-head"><h2 id="customer-dialog-title">${escape(customer?.values.name || 'Nieuwe klant')}</h2>
      <button class="button secondary" type="button" data-customer-close aria-label="Sluiten">×</button></div>
      <form data-company-form>
        ${!customer && data.companies.length > 1 ? `<label class="field"><span>Werkbedrijf *</span><select name="companyId" required>${companyOptions(companyId)}</select></label>`
          : data.companies.length > 1 && company ? `<p class="muted">${escape(company.name)}</p>` : ''}
        <div class="customer-field-grid">${fields.map(field => fieldControl(field,customer?.values[field.key],'customer')).join('')}</div>
        <div class="customer-actions"><button class="button primary" type="submit">Klant opslaan</button></div>
      </form><div data-customer-contacts></div><p class="customer-feedback" role="status"></p>`;
    drawContacts();
  }
  function dialogMessage(text, error = false) {
    const feedback = dialog.querySelector('.customer-feedback');
    feedback.textContent = text;
    feedback.classList.toggle('has-error',error);
    if (text) feedback.scrollIntoView({block:'nearest'});
  }
  function reflect(result) {
    selected = result;
    data.definitions = result.definitions;
    const index = data.customers.findIndex(customer => customer.id === result.customer.id);
    if (index >= 0) data.customers[index] = result.customer;
    else data.customers.push(result.customer);
    drawTable();
  }

  search.addEventListener('input', () => { if (data) drawTable(); });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  root.addEventListener('click', async event => {
    const control = event.target.closest('button');
    if (!control || busy || !data) return;
    if (control.hasAttribute('data-customer-close')) { dialog.close(); return; }
    const customerId = control.dataset.customerOpen;
    if (customerId || control.hasAttribute('data-customer-new')) {
      busy = true;
      control.disabled = true;
      try {
        selected = customerId ? await api('/api/customers/' + encodeURIComponent(customerId)) : null;
        if (!root.isConnected) return;
        editingContact = null;
        drawDialog();
        dialog.showModal();
      } catch (error) {
        if (root.isConnected) message.textContent = error.message;
      } finally { busy = false; control.disabled = false; }
      return;
    }
    if (control.hasAttribute('data-contact-cancel')) { editingContact = null; drawContacts(); return; }
    if (control.hasAttribute('data-contact-new') || control.dataset.contactEdit) {
      editingContact = control.dataset.contactEdit ? selected.contacts.find(person => person.id === control.dataset.contactEdit) : {};
      drawContacts();
      dialog.querySelector('[data-contact-form] :is(input,select)')?.focus();
    }
  });
  root.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const form = event.target, fields = new FormData(form), submit = form.querySelector('button[type=submit]');
    const contact = form.hasAttribute('data-contact-form');
    const item = contact ? editingContact : selected?.customer;
    const body = {id:item?.id, version:item?.version, values:Object.fromEntries(fields)};
    if (!contact) {
      body.companyId = item?.companyId ?? fields.get('companyId') ?? data.companies[0]?.id;
      delete body.values.companyId;
    }
    busy = true;
    submit.disabled = true;
    try {
      const path = contact ? '/api/customers/' + encodeURIComponent(selected.customer.id) + '/contacts' : '/api/customers';
      const result = await api(path,{method:'POST',body});
      if (!root.isConnected) return;
      reflect(result);
      if (contact) { editingContact = null; drawContacts(); }
      else drawDialog();
      dialogMessage(contact ? 'Contactpersoon opgeslagen.' : 'Klant opgeslagen.');
    } catch (error) {
      if (root.isConnected) dialogMessage(error.message,true);
    } finally { busy = false; submit.disabled = false; }
  });
  void refresh();
  return {refresh};
}

export function mountCustomerFields(root, {api}) {
  let definitions, scope = 'customer', editing, busy = false;
  root.innerHTML = `<div class="page-heading customer-heading"><div><h1>Klantvelden</h1><p>Stel de velden voor klantbedrijven en contactpersonen in.</p></div></div>
    <section class="panel customer-fields-panel">
      <div class="customer-section-head"><div class="customer-scope" role="group" aria-label="Gegevenssoort">${scopes.map(([key,label]) =>
        `<button type="button" class="button secondary" data-field-scope="${key}" aria-pressed="${key === scope}">${label}</button>`).join('')}</div>
        <button type="button" class="button primary" data-field-new hidden>Veld toevoegen</button></div>
      <p class="customer-feedback" role="status">Velden laden…</p><div data-field-list></div>
    </section><dialog class="customer-dialog" aria-labelledby="field-dialog-title"></dialog>`;
  const dialog = root.querySelector('dialog'), feedback = root.querySelector('[role=status]');
  function message(text, error = false, inside = false) {
    const target = inside ? dialog.querySelector('[role=status]') : feedback;
    target.textContent = text;
    target.classList.toggle('has-error',error);
  }
  function drawFields() {
    root.querySelector('[data-field-new]').hidden = false;
    for (const button of root.querySelectorAll('[data-field-scope]')) button.setAttribute('aria-pressed',String(button.dataset.fieldScope === scope));
    const rows = (items, hidden = false) => `<ul class="customer-field-list">${items.map(field => `<li><div><strong>${escape(field.label)}</strong>
      <small>${typeNames[field.type] ?? ''} · ${field.required ? 'Verplicht' : 'Optioneel'}</small></div>
      <div class="customer-field-buttons">${hidden ? `<button type="button" class="button secondary small" data-field-restore="${field.key}">Herstellen</button>` :
        `<button type="button" class="button secondary small" data-field-edit="${field.key}" aria-label="Wijzig veld ${escape(field.label)}">Wijzigen</button>
        ${field.locked ? '' : `<button type="button" class="button ghost small" data-field-hide="${field.key}" aria-label="Verwijder veld ${escape(field.label)}">Verwijderen</button>`}`}</div></li>`).join('')}</ul>`;
    const active = definitions[scope].filter(field => field.active), hidden = definitions[scope].filter(field => !field.active);
    root.querySelector('[data-field-list]').innerHTML = rows(active) + (hidden.length ? `<details class="customer-hidden-fields" open><summary>Verborgen velden (${hidden.length})</summary>${rows(hidden,true)}</details>` : '');
  }
  function openField(field) {
    editing = field;
    dialog.innerHTML = `<div class="customer-dialog-head"><h2 id="field-dialog-title">${field ? 'Veld wijzigen' : 'Veld toevoegen'}</h2>
      <button class="button secondary" type="button" data-field-close aria-label="Sluiten">×</button></div><form>
      <label class="field"><span>Veldnaam *</span><input name="label" required maxlength="65" value="${escape(field?.label)}"></label>
      ${field ? `<p class="muted">Veldtype ${typeNames[field.type]}</p>` : `<label class="field"><span>Veldtype *</span><select name="type" required>${Object.entries(typeNames).filter(([key]) => !['select','kvk'].includes(key)).map(([key,label]) =>
        `<option value="${key}">${label}</option>`).join('')}</select></label>`}
      <label class="customer-required"><input type="checkbox" name="required"${field?.required ? ' checked' : ''}${field?.locked ? ' disabled' : ''}> Verplicht invullen</label>
      <div class="customer-actions"><button class="button primary" type="submit">Veld opslaan</button></div>
      <p class="customer-feedback" role="status"></p></form>`;
    dialog.showModal();
  }
  async function saveField(input, inside) {
    busy = true;
    try {
      definitions = await api('/api/customer-fields',{method:'POST',body:{...input,scope}});
      if (!root.isConnected) return;
      if (inside) dialog.close();
      drawFields();
      message(input.action === 'hide' ? 'Veld verborgen. Opgeslagen waarden zijn bewaard.' : 'Klantvelden bijgewerkt.');
    } catch (error) { if (root.isConnected) message(error.message,true,inside); }
    finally { busy = false; }
  }
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  root.addEventListener('click', event => {
    const control = event.target.closest('button');
    if (!control || !definitions || busy) return;
    if (control.hasAttribute('data-field-close')) dialog.close();
    if (control.dataset.fieldScope) { scope = control.dataset.fieldScope; drawFields(); message(''); }
    if (control.hasAttribute('data-field-new')) openField(null);
    if (control.dataset.fieldEdit) openField(definitions[scope].find(field => field.key === control.dataset.fieldEdit));
    if (control.dataset.fieldHide) void saveField({action:'hide',key:control.dataset.fieldHide},false);
    if (control.dataset.fieldRestore) void saveField({action:'restore',key:control.dataset.fieldRestore},false);
  });
  root.addEventListener('submit', event => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.target);
    void saveField({action:'save',key:editing?.key,label:form.get('label'),type:form.get('type'),required:form.has('required')},true);
  });
  void api('/api/customer-fields').then(result => {
    if (!root.isConnected) return;
    definitions = result;
    drawFields();
    message('');
  }).catch(error => { if (root.isConnected) message(error.message,true); });
}
