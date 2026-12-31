import {listPage,pageControls,focusPage} from './list-pages.mjs';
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
    control = `<select ${attributes}><option value="">Kies een optie</option>${field.options.filter(([key,,hidden])=>!hidden||current===key).map(([key,label,hidden]) =>
      `<option value="${escape(key)}"${value === key ? ' selected' : ''}>${escape(label)}${hidden ? ' (verborgen)' : ''}</option>`).join('')}</select>`;
  } else if (field.type === 'textarea') {
    control = `<textarea ${attributes} rows="3" maxlength="2000">${escape(value)}</textarea>`;
  } else {
    const type = ['email','date','tel','number'].includes(field.type) ? field.type : 'text';
    const extra = field.type === 'kvk' ? ' inputmode="numeric" pattern="[0-9 ]{8,12}" maxlength="12"'
      : field.key === 'phone' && prefix === 'customer' ? ' autocomplete="section-company work tel" placeholder="Bijv. 0318 51 01 07" maxlength="254"'
      : type === 'number' ? ' step="any"' : type === 'date' ? '' : ' maxlength="254"';
    control = `<input ${attributes} type="${type}" value="${escape(value)}"${extra}>`;
  }
  return `<label class="field customer-field" for="${identifier}"><span>${escape(field.label)}${field.required ? ' *' : ' <small>optioneel</small>'}</span>${control}</label>`;
}

function valueOf(field, values) {
  const raw = values[field.key];
  return field.options?.find(([key]) => key === raw)?.[1] ?? raw ?? '';
}

function customerTableColumns(fields) {
  const address = fields.filter(field => addressKeys.includes(field.key));
  const columns = fields.filter(field => !addressKeys.includes(field.key));
  if (address.length) columns.splice(1, 0, {
    key:'address', label:'Adres', render: values => addressKeys.filter(key => address.some(field => field.key === key)).map(key => values[key]).filter(Boolean).join(', '),
  });
  return columns;
}

export function openNewCustomerDialog(parent,{fields,name,api,onSelect}){
  return openOfferDirectoryDialog(parent,{fields,name,api,onSelect:(result)=>onSelect(result.customer)});
}

export function openNewContactDialog(parent,{fields,customer,api,onSelect}){
  return openOfferDirectoryDialog(parent,{fields,customer,api,onSelect});
}

function openOfferDirectoryDialog(parent,{fields,name,customer,api,onSelect}){
  const title=customer?'Nieuwe contactpersoon':'Nieuwe klant';
  const base='customers/'+(customer?encodeURIComponent(customer.id):'');
  const dialog=document.createElement('dialog');
  dialog.className='offers-dialog';
  dialog.setAttribute('aria-labelledby','offer-new-customer-title');
  dialog.innerHTML=`<header><h2 id="offer-new-customer-title">${title}</h2></header>
    <form><div class="grid">${fields.map(field=>fieldControl(field,field.key==='name'?name:undefined,customer?'offer-contact':'offer-customer')).join('')}</div>
    <p role="status"></p><div data-match-list></div>
    <div class="actions"><button type="button" class="button secondary" data-cancel>Annuleren</button>
    <button class="offers-primary" type="submit" >${customer?'Contactpersoon opslaan':'Klant opslaan'}</button></div></form>`;
  parent.append(dialog);
  const form=dialog.querySelector('form'), save=form.querySelector('[type=submit]'), cancel=form.querySelector('[data-cancel]');
  const message=form.querySelector('[role=status]'), matches=form.querySelector('[data-match-list]');
  let busy=false;
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.addEventListener('cancel',event=>{event.stopPropagation();if(busy)event.preventDefault();});
  cancel.onclick=()=>dialog.close();
  form.addEventListener('input',()=>{matches.replaceChildren();message.textContent='';});
  function select(result){
    if(!parent.isConnected)return;
    dialog.close();
    onSelect(result);
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    event.stopPropagation();
    if(busy)return;
    const values=Object.fromEntries(new FormData(form));
    busy=true;save.disabled=cancel.disabled=true;
    matches.replaceChildren();message.textContent='';
    try{
      select(await api(customer?base+'/contacts':'customers',{values}));
    }catch(error){
      message.textContent=error.message;
      if(error.status===409&&error.details?.duplicate===(customer?'contact':'customer')){
        for(const match of error.details.matches||[]){
          const button=document.createElement('button');
          button.type='button';button.className='button secondary';
          button.textContent=customer?'Kies bestaande contactpersoon: '+nameOf(match):'Kies bestaande klant: '+match.values.name;
          button.onclick=async()=>{
            if(busy)return;
            busy=true;button.disabled=save.disabled=cancel.disabled=true;
            try{
              if(customer)select({...await api(base),contactId:match.id});
              else select(await api('customers/'+encodeURIComponent(match.id)));
            }
            catch(error){message.textContent=error.message;}
            finally{busy=false;button.disabled=save.disabled=cancel.disabled=false;}
          };
          matches.append(button);
        }
      }
    }finally{busy=false;save.disabled=cancel.disabled=false;}
  });
  dialog.showModal();
  return dialog;
}

export function mountCustomers(root, {api,editable=true}) {
  let data, selected, editingContact, busy = false, loading = false, pageNumber = 0;
  root.innerHTML = `<div class="page-heading customer-heading"><div><h1>Klantenbestand</h1><p>${editable?'Beheer klantbedrijven en hun contactpersonen.':'Bekijk klantbedrijven en hun contactpersonen.'}</p></div>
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
  function drawTable() {
    const columns = customerTableColumns(data.definitions.customer);
    const query = search.value.trim().toLocaleLowerCase('nl-NL');
    const rows = data.customers.filter(customer => !query ||
      Object.values(customer.values).some(value => String(value ?? '').toLocaleLowerCase('nl-NL').includes(query)));
    rows.sort((a,b) => ordered.compare(a.values.name,b.values.name));
    newButton.hidden = !editable;
    message.textContent = rows.length ? `${rows.length} ${rows.length === 1 ? 'klant' : 'klanten'}` :
      (query ? 'Geen klanten gevonden.' : 'Er zijn nog geen klanten toegevoegd.');
    const page=listPage(rows,pageNumber,18);
    pageNumber=page.number;
    const controls=pageControls(page,'customers','Klanten');
    table.innerHTML = rows.length ? controls + `<table><thead><tr>${columns.map(column => `<th scope="col">${escape(column.label)}</th>`).join('')}<th scope="col">Contactpersonen</th></tr></thead><tbody>
      ${page.rows.map(customer => `<tr>${columns.map(column => {
        const value = column.render ? column.render(customer.values) : valueOf(column, customer.values);
        return `<td>${column.key === 'name' ? `<button type="button" class="text-link" data-customer-open="${escape(customer.id)}">${escape(value)}</button>` : value ? escape(value) : empty}</td>`;
      }).join('')}<td>${customer.contactCount}</td></tr>`).join('')}</tbody></table>` + controls : '';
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
        <div class="form-grid customer-field-grid">${selected.definitions.contact.map(field => fieldControl(field,editingContact.values?.[field.key],'contact')).join('')}</div>
        <div class="customer-duplicate" data-duplicate-notice role="alert" tabindex="-1" hidden></div>
        <div class="customer-actions"><button class="button secondary" type="button" data-contact-cancel>Annuleren</button><button class="button primary" type="submit" data-crm-save>Contactpersoon opslaan</button></div>
      </form>` : ''}
      ${contacts.length ? `<ul class="customer-contacts">${contacts.map(person => `<li>
        <div><strong>${escape(nameOf(person))}</strong><dl>${selected.definitions.contact.filter(field => !['firstName','lastName'].includes(field.key)).flatMap(field => {
          const value = valueOf(field,person.values);
          return value ? [`<div><dt>${escape(field.label)}</dt><dd>${escape(value)}</dd></div>`] : [];
        }).join('')}</dl></div><div class="customer-field-buttons"><button class="button secondary small" type="button" data-contact-edit="${escape(person.id)}" aria-label="Bewerk ${escape(nameOf(person))}">Wijzigen</button>
        <button class="button secondary small customer-remove" type="button" data-contact-delete="${escape(person.id)}" aria-label="Verwijder ${escape(nameOf(person))}">Verwijderen</button></div>
      </li>`).join('')}</ul>` : '<p class="muted">Er zijn nog geen contactpersonen toegevoegd.</p>'}
    </section>`;
  }

  function drawDialog() {
    const customer = selected?.customer, fields = selected?.definitions.customer ?? data.definitions.customer;
    dialog.innerHTML = `<div class="customer-dialog-head"><h2 id="customer-dialog-title">${escape(customer?.values.name || 'Nieuwe klant')}</h2>
      <button class="button secondary" type="button" data-customer-close aria-label="Sluiten">×</button></div>
      <form data-company-form>
        <div class="form-grid customer-field-grid">${fields.map(field => fieldControl(field,customer?.values[field.key],'customer')).join('')}</div>
        <div class="customer-duplicate" data-duplicate-notice role="alert" tabindex="-1" hidden></div>
        <div class="customer-actions">${customer ? '<button class="button secondary customer-remove" type="button" data-customer-delete>Klant verwijderen</button>' : ''}<button class="button primary" type="submit" data-crm-save>Klant opslaan</button></div>
      </form><div data-customer-contacts></div><p class="customer-feedback" role="status"></p>
      ${customer ? '<footer class="customer-dialog-footer"><button class="button secondary" type="button" data-customer-close>Klaar</button></footer>' : ''}`;
    drawContacts();
    if (!editable) {
      for (const field of dialog.querySelectorAll('input,textarea,select')) field.disabled=true;
      for (const item of dialog.querySelectorAll('.customer-actions,.customer-field-buttons,[data-contact-new]')) item.remove();
    }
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
  function showDuplicates(form, {duplicate, matches}) {
    const notice = form.querySelector('[data-duplicate-notice]'), contact=duplicate==='contact';
    const subject=contact?'contactpersoon':'klant';
    const description=contact?'met deze naam bij dit klantbedrijf':'op dit adres';
    notice.innerHTML = `<strong>${matches.length===1 ? `Er bestaat al een ${subject} ${description}. Bedoel je deze ${subject}?`
      : `Er zijn meerdere ${contact?'contactpersonen':'klanten'} ${description}. Bedoel je een van deze?`}</strong>
      <ul>${matches.map(match=>{
        const name=contact?nameOf(match):match.values.name;
        const detail=contact?match.values.email:[match.values.streetAndNumber,match.values.postalCode,match.values.city].filter(Boolean).join(', ');
        return `<li><div><strong>${escape(name)}</strong>${detail?`<small>${escape(detail)}</small>`:''}</div>
          <button type="button" class="button secondary small" data-duplicate-open="${escape(match.id)}" aria-label="Open ${escape(name)}">Open bestaande ${subject}</button></li>`;
      }).join('')}</ul><button class="button secondary small" type="submit" data-duplicate-confirm>Toch als nieuwe ${subject} opslaan</button>`;
    notice.hidden = false;
    form.querySelector('[data-crm-save]').hidden = true;
    dialogMessage('');
    notice.focus();
  }
  async function openMatchedRecord(control) {
    const contact=control.closest('[data-contact-form]'), id=control.dataset.duplicateOpen;
    busy=true;
    control.disabled=true;
    try {
      const result=await api('/api/customers/'+encodeURIComponent(contact?selected.customer.id:id));
      if(!root.isConnected)return;
      if(contact){
        const match=result.contacts.find(person=>person.id===id);
        if(!match)throw Error('Deze contactpersoon staat inmiddels niet meer bij de klant.');
        reflect(result);
        editingContact=match;
        drawContacts();
        dialog.querySelector('[data-contact-form] :is(input,select)')?.focus();
      }else{
        reflect(result);
        editingContact=null;
        drawDialog();
        dialog.querySelector('[data-company-form] input')?.focus();
      }
      dialogMessage(contact?'Bestaande contactpersoon geopend.':'Bestaande klant geopend.');
    }catch(error){if(root.isConnected)dialogMessage(error.message,true);}
    finally{busy=false;control.disabled=false;}
  }
  async function removeCustomerRecord(control, person) {
    const customer = selected.customer;
    if (!confirm(person ? `Contactpersoon ${nameOf(person)} verwijderen?` : `${customer.values.name} en de bijbehorende contactpersonen uit het klantenbestand verwijderen?`)) return;
    busy = true;
    control.disabled = true;
    try {
      const path = '/api/customers/' + encodeURIComponent(customer.id) + (person ? '/contacts/' + encodeURIComponent(person.id) : '');
      const result = await api(path,{method:'DELETE',body:{version:(person ?? customer).version}});
      if (!root.isConnected) return;
      if (person) {
        if (editingContact?.id === person.id) editingContact = null;
        reflect(result);
        drawContacts();
        dialog.querySelector('[data-contact-new]')?.focus();
        dialogMessage('Contactpersoon verwijderd.');
      } else {
        dialog.close();
        data.customers = data.customers.filter(item=>item.id!==result.id);
        selected = null;
        drawTable();
        message.textContent = 'Klant verwijderd.';
        newButton.focus();
      }
    } catch (error) {
      if (root.isConnected) dialogMessage(error.message,true);
    } finally { busy = false; control.disabled = false; }
  }

  search.addEventListener('input', () => { pageNumber=0; if (data) drawTable(); });
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  dialog.addEventListener('input',event=>{
    const form=event.target.closest('form'), notice=form?.querySelector('[data-duplicate-notice]');
    if(!notice||notice.hidden)return;
    notice.hidden=true;
    notice.replaceChildren();
    form.querySelector('[data-crm-save]').hidden=false;
  });
  dialog.addEventListener('close', () => {
    const opener = selected?.customer && table.querySelector(`[data-customer-open="${selected.customer.id}"]`);
    (opener || newButton).focus({preventScroll:true});
  });
  root.addEventListener('click', async event => {
    const control = event.target.closest('button');
    if (!control || busy || !data) return;
    if (control.dataset.pageKey==='customers') {
      pageNumber=Number(control.dataset.pageTo);
      drawTable();
      table.scrollLeft=0;
      focusPage(table);
      return;
    }
    if (control.hasAttribute('data-customer-close')) { dialog.close(); return; }
    if (!editable && !control.dataset.customerOpen) return;
    if (control.dataset.duplicateOpen) { void openMatchedRecord(control); return; }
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
    if (control.hasAttribute('data-customer-delete')) { void removeCustomerRecord(control,null); return; }
    if (control.dataset.contactDelete) {
      const person = selected.contacts.find(item=>item.id===control.dataset.contactDelete);
      if (person) void removeCustomerRecord(control,person);
      return;
    }
    if (control.hasAttribute('data-contact-new') || control.dataset.contactEdit) {
      editingContact = control.dataset.contactEdit ? selected.contacts.find(person => person.id === control.dataset.contactEdit) : {};
      drawContacts();
      dialog.querySelector('[data-contact-form] :is(input,select)')?.focus();
    }
  });
  root.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !editable) return;
    const form = event.target, fields = new FormData(form), submit = event.submitter ?? form.querySelector('[data-crm-save]');
    const contact = form.hasAttribute('data-contact-form');
    const item = contact ? editingContact : selected?.customer;
    const body = {id:item?.id, version:item?.version, values:Object.fromEntries(fields)};
    if(submit.hasAttribute('data-duplicate-confirm')){
      body.confirmedDuplicates=[...form.querySelectorAll('[data-duplicate-open]')].map(button=>button.dataset.duplicateOpen);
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
      if (root.isConnected && error.status===409 && error.details?.duplicate && error.details.matches?.length) showDuplicates(form,error.details);
      else if (root.isConnected) dialogMessage(error.message,true);
    } finally { busy = false; submit.disabled = false; }
  });
  void refresh();
  return {refresh};
}

export function mountCustomerFields(root, {api}) {
  let definitions, scope = 'customer', editing, choices = [], busy = false;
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
      <small>${typeNames[field.type] ?? ''} · ${field.required ? 'Verplicht' : 'Optioneel'}</small>
      ${field.type === 'select' ? `<small class="customer-choice-preview">${field.options.filter(([, , hidden])=>!hidden).map(([,label])=>escape(label)).join(' · ')}</small>` : ''}</div>
      <div class="customer-field-buttons">${hidden ? `<button type="button" class="button secondary small" data-field-restore="${field.key}">Herstellen</button>` :
        `<button type="button" class="button secondary small" data-field-edit="${field.key}" aria-label="Wijzig veld ${escape(field.label)}">Wijzigen</button>
        ${field.locked ? '' : `<button type="button" class="button ghost small" data-field-hide="${field.key}" aria-label="Verwijder veld ${escape(field.label)}">Verwijderen</button>`}`}</div></li>`).join('')}</ul>`;
    const active = definitions[scope].filter(field => field.active), hidden = definitions[scope].filter(field => !field.active);
    root.querySelector('[data-field-list]').innerHTML = rows(active) + (hidden.length ? `<details class="customer-hidden-fields" open><summary>Verborgen velden (${hidden.length})</summary>${rows(hidden,true)}</details>` : '');
  }
  function openField(field) {
    editing = field;
    choices = (field?.options ?? []).map(([key,label,hidden])=>({key,label,hidden:!!hidden}));
    dialog.innerHTML = `<div class="customer-dialog-head"><h2 id="field-dialog-title">${field ? 'Veld wijzigen' : 'Veld toevoegen'}</h2>
      <button class="button secondary" type="button" data-field-close aria-label="Sluiten">×</button></div><form>
      <label class="field"><span>Veldnaam *</span><input name="label" required maxlength="65" value="${escape(field?.label)}"></label>
      ${field ? `<p class="muted">Veldtype ${typeNames[field.type]}</p>` : `<label class="field"><span>Veldtype *</span><select name="type" required>${Object.entries(typeNames).filter(([key]) => key !== 'kvk').map(([key,label]) =>
        `<option value="${key}">${label}</option>`).join('')}</select></label>`}
      <div data-choice-editor></div>
      <label class="customer-required"><input type="checkbox" name="required"${field?.required ? ' checked' : ''}${field?.locked ? ' disabled' : ''}> Verplicht invullen</label>
      <div class="customer-actions"><button class="button primary" type="submit">Veld opslaan</button></div>
      <p class="customer-feedback" role="status"></p></form>`;
    drawChoices();
    dialog.showModal();
  }
  function drawChoices() {
    const pane = dialog.querySelector('[data-choice-editor]');
    if ((editing?.type ?? dialog.querySelector('[name=type]')?.value) !== 'select') {
      pane.replaceChildren();
      return;
    }
    if (!choices.length) choices.push({label:'',hidden:false});
    pane.innerHTML = `<fieldset class="customer-choice-editor"><legend>Keuzes</legend>
      ${choices.map((choice,index)=>choice.hidden ?
        `<div class="customer-choice-row"><span>${escape(choice.label)} <small>verborgen</small></span><button class="button secondary small" type="button" data-choice-restore="${index}">Herstellen</button></div>` :
        `<div class="customer-choice-row"><label class="field"><span>Keuze ${index+1}</span><input data-choice-label="${index}" required maxlength="85" value="${escape(choice.label)}"></label>
          <button class="button secondary small" type="button" data-choice-hide="${index}" aria-label="Verberg keuze ${escape(choice.label || String(index+1))}">Verbergen</button></div>`).join('')}
      <button class="button secondary small" type="button" data-choice-add>Keuze toevoegen</button>
    </fieldset>`;
  }
  function readChoices() {
    for (const input of dialog.querySelectorAll('[data-choice-label]')) choices[Number(input.dataset.choiceLabel)].label=input.value;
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
  dialog.addEventListener('change', event => { if (event.target.name==='type') drawChoices(); });
  root.addEventListener('click', event => {
    const control = event.target.closest('button');
    if (!control || !definitions || busy) return;
    if (control.hasAttribute('data-field-close')) dialog.close();
    if (control.dataset.fieldScope) { scope = control.dataset.fieldScope; drawFields(); message(''); }
    if (control.hasAttribute('data-field-new')) openField(null);
    if (control.dataset.fieldEdit) openField(definitions[scope].find(field => field.key === control.dataset.fieldEdit));
    if (control.dataset.fieldHide) void saveField({action:'hide',key:control.dataset.fieldHide},false);
    if (control.dataset.fieldRestore) void saveField({action:'restore',key:control.dataset.fieldRestore},false);
    if (control.hasAttribute('data-choice-add') || control.dataset.choiceHide!==undefined || control.dataset.choiceRestore!==undefined) {
      readChoices();
      if (control.hasAttribute('data-choice-add')) choices.push({label:'',hidden:false});
      else if (control.dataset.choiceHide!==undefined) {
        const index=Number(control.dataset.choiceHide);
        if (choices[index].key) choices[index].hidden=true;
        else choices.splice(index,1);
      } else choices[Number(control.dataset.choiceRestore)].hidden=false;
      drawChoices();
      if (control.hasAttribute('data-choice-add')) dialog.querySelector('[data-choice-label="'+(choices.length-1)+'"]')?.focus();
    }
  });
  root.addEventListener('submit', event => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.target);
    const type=editing?.type??form.get('type');
    readChoices();
    void saveField({action:'save',key:editing?.key,label:form.get('label'),type,required:form.has('required'),
      ...(type==='select'?{options:choices}:{}),
    },true);
  });
  void api('/api/customer-fields').then(result => {
    if (!root.isConnected) return;
    definitions = result;
    drawFields();
    message('');
  }).catch(error => { if (root.isConnected) message(error.message,true); });
}

