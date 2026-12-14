import { randomUUID } from 'node:crypto';

const scopes = new Set(['customer', 'contact']);
const fieldTypes = new Set(['text', 'textarea', 'email', 'tel', 'number', 'date', 'select']);
const fold = value => String(value ?? '').normalize('NFKC').trim().toLocaleLowerCase('nl-NL').replace(/\s+/g,' ');
const postalCodeKey = value => fold(value).replace(/\s/g,'');
const streetAddressKey = value => fold(value).replace(/(\d)\s+(?=\p{L}$)/u,'$1');
const addressKeys = [['postalCode',postalCodeKey],['streetAndNumber',streetAddressKey]];
const personNameKeys = [['firstName',fold],['lastName',fold]];
const selectOptions = {
  role: [['calculator', 'Calculator'], ['projectleider', 'Projectleider'], ['werkvoorbereider', 'Werkvoorbereider'], ['onbekend', 'Onbekend']],
  salutation: [['dhr', 'Dhr.'], ['mevr', 'Mevr.']],
};
const defaults = {
  customer: [
    ['name', 'Bedrijfsnaam', 'text', 1, 1],
    ['streetAndNumber', 'Straat en huisnummer', 'text', 1],
    ['postalCode', 'Postcode', 'text', 1],
    ['city', 'Plaats', 'text', 1],
    ['country', 'Land', 'text', 1],
    ['kvk', 'KvK-nummer', 'kvk', 0],
    ['email', 'Algemeen e-mailadres', 'email', 1],
    ['billingEmail', 'Facturatie-e-mailadres', 'email', 0],
    ['phone', 'Algemeen telefoonnummer', 'tel', 1, 1],
  ],
  contact: [
    ['role', 'Functie', 'select', 1],
    ['salutation', 'Aanhef', 'select', 1],
    ['firstName', 'Voornaam', 'text', 1, 1],
    ['lastName', 'Achternaam', 'text', 1, 1],
    ['email', 'E-mailadres', 'email', 1],
    ['phone', 'Telefoonnummer', 'tel', 0],
  ],
};

export function createCustomerStore({db, transaction, fail, text}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS crm_fields (
      scope TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, type TEXT NOT NULL,
      required INTEGER NOT NULL, locked INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL, options_json TEXT, PRIMARY KEY(scope,key)
    );
    CREATE TABLE IF NOT EXISTS crm_customers (
      id TEXT PRIMARY KEY, values_json TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1, deleted_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS crm_contacts (
      id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
      values_json TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deleted_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS crm_contacts_customer ON crm_contacts(customer_id);
  `);
  const q = (sql, ...args) => db.prepare(sql).all(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const previousCompanyColumn = q('PRAGMA table_info(crm_customers)').some(column => column.name === 'company_id');
  transaction(() => {
    if (!q('PRAGMA table_info(crm_fields)').some(column => column.name === 'options_json')) db.exec('ALTER TABLE crm_fields ADD COLUMN options_json TEXT');
    for (const table of ['crm_customers', 'crm_contacts']) {
      if (!q(`PRAGMA table_info(${table})`).some(column => column.name === 'deleted_at')) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN deleted_at INTEGER`);
      }
    }
    for (const [scope, fields] of Object.entries(defaults)) {
      fields.forEach(([key, label, type, required, locked = 0], position) => {
        run('INSERT OR IGNORE INTO crm_fields(scope,key,label,type,required,locked,position) VALUES(?,?,?,?,?,?,?)',
          scope, key, label, type, required, locked, position);
      });
    }
    run("UPDATE crm_fields SET required=1,locked=1,active=1 WHERE scope='customer' AND key='phone' AND (required=0 OR locked=0 OR active=0)");
    for (const [key, options] of Object.entries(selectOptions)) {
      run("UPDATE crm_fields SET options_json=? WHERE scope='contact' AND key=? AND options_json IS NULL",JSON.stringify(options),key);
    }
    const storedSalutation = one("SELECT options_json FROM crm_fields WHERE scope='contact' AND key='salutation'");
    const salutations = new Map(JSON.parse(storedSalutation.options_json).map(option=>[option[0],option]));
    const neutral = salutations.get('neutraal'), migration = 'crm-hide-default-neutral-salutation';
    if (neutral?.[1].toLocaleLowerCase('nl-NL') === 'neutraal' && !one('SELECT id FROM app_migrations WHERE id=?',migration)) {
      salutations.set('neutraal',[neutral[0],neutral[1],true]);
      if (![...salutations.values()].some(option=>!option[2])) {
        for (const [key,label] of selectOptions.salutation) salutations.set(key,[key,salutations.get(key)?.[1] ?? label]);
      }
      run("UPDATE crm_fields SET options_json=? WHERE scope='contact' AND key='salutation'",JSON.stringify([...salutations.values()]));
      run('INSERT INTO app_migrations(id,applied_at,result_json) VALUES(?,?,?)',migration,new Date().toISOString(),'{"hidden":"neutraal"}');
    }
  });

  function fields(scope, includeHidden = false) {
    return q(`SELECT key,label,type,required,locked,active,options_json FROM crm_fields WHERE scope=?
      AND (? OR active=1) ORDER BY position,key`, scope, Number(includeHidden)).map(({options_json,...row}) => ({
      ...row, required: !!row.required, locked: !!row.locked, active: !!row.active,
      ...(row.type === 'select' ? {options: JSON.parse(options_json || '[]')} : {}),
    }));
  }
  const schema = includeHidden => Object.fromEntries([...scopes].map(scope => [scope, fields(scope, includeHidden)]));

  function saveOptions(input, current) {
    const previous = JSON.parse(current?.options_json || '[]');
    if (input === undefined && current) return current.options_json;
    if (!Array.isArray(input) || input.length > 100) fail(400, 'Vul maximaal honderd keuzes in.');
    const remaining = new Map(previous.map(option => [option[0],option]));
    const labels = new Set(), options = [];
    for (const item of input) {
      if (!item || typeof item !== 'object') fail(400, 'Controleer de keuzes.');
      const key = item.key || 'choice-' + randomUUID();
      if (item.key && !remaining.delete(key)) fail(400, 'Deze optie hoort niet bij deze keuzelijst.');
      const label = text(item.label,'Keuze',85), hidden = item.hidden === true;
      if (!hidden) {
        const normalized = label.toLocaleLowerCase('nl-NL');
        if (labels.has(normalized)) fail(409, 'Een keuze komt meer dan één keer voor.');
        labels.add(normalized);
      }
      options.push([key,label,hidden]);
    }
    if (!labels.size) fail(400, 'Laat minstens één keuze zichtbaar.');
    for (const [key,label] of remaining.values()) options.push([key,label,true]);
    return JSON.stringify(options);
  }

  function saveField(input) {
    const {scope, key, action} = input;
    if (!scopes.has(scope)) fail(400, 'Kies Bedrijven of Contactpersonen.');
    return transaction(() => {
      const current = key ? one('SELECT * FROM crm_fields WHERE scope=? AND key=?', scope, key) : null;
      if (key && !current) fail(404, 'Dit veld is niet gevonden.');
      if (['hide', 'restore'].includes(action)) {
        if (!current) fail(400, 'Kies een veld.');
        if (current.locked) fail(400, 'Dit veld is verplicht en kan niet worden verborgen.');
        run('UPDATE crm_fields SET active=? WHERE scope=? AND key=?', Number(action === 'restore'), scope, key);
        return schema(true);
      }
      if (action !== 'save') fail(400, 'Onbekende veldbewerking.');
      const label = text(input.label, 'Veldnaam', 65);
      const duplicate = fields(scope, true).some(field => field.key !== key && field.label.toLocaleLowerCase('nl-NL') === label.toLocaleLowerCase('nl-NL'));
      if (duplicate) fail(409, 'Er bestaat al een veld met deze naam.');
      const required = Number(!!current?.locked || input.required === true);
      if (current) {
        const options = current.type === 'select' ? saveOptions(input.options,current) : null;
        run('UPDATE crm_fields SET label=?,required=?,options_json=? WHERE scope=? AND key=?', label, required, options, scope, key);
      } else {
        if (!fieldTypes.has(input.type)) fail(400, 'Kies een geldig veldtype.');
        const options = input.type === 'select' ? saveOptions(input.options,null) : null;
        run(`INSERT INTO crm_fields(scope,key,label,type,required,options_json,position)
          VALUES(?,?,?,?,?,?,(SELECT coalesce(max(position),0)+1 FROM crm_fields WHERE scope=?))`,
        scope, 'field-' + randomUUID(), label, input.type, required, options, scope);
      }
      return schema(true);
    });
  }

  function customerIn(id) {
    const row = one('SELECT * FROM crm_customers WHERE id=? AND deleted_at IS NULL', id);
    if (!row) fail(404, 'Deze klant is niet gevonden.');
    return row;
  }
  function contactIn(customerId, id) {
    const row = one('SELECT * FROM crm_contacts WHERE id=? AND customer_id=? AND deleted_at IS NULL', id, customerId);
    if (!row) fail(404, 'Deze contactpersoon is niet gevonden.');
    return row;
  }

  function decode(row, active) {
    const values = JSON.parse(row.values_json);
    return {
      id: row.id, version: row.version,
      values: Object.fromEntries(active.filter(field => Object.hasOwn(values, field.key)).map(field => [field.key, values[field.key]])),
      ...(row.contact_count !== undefined ? {contactCount: row.contact_count} : {}),
    };
  }

  function normalizeValue(field, raw, previous) {
    if (typeof raw !== 'string') fail(400, `Vul een geldige waarde in bij ${field.label}.`);
    const value = raw.trim();
    if (!value) {
      if (field.required) fail(400, `Vul ${field.label} in.`);
      return '';
    }
    if (value.length > (field.type === 'textarea' ? 2000 : 254)) fail(400, `${field.label} is te lang.`);
    switch (field.type) {
      case 'email':
        if (!/^[^\s<>,;@]+@[^\s<>,;@]+\.[^\s<>,;@]+$/.test(value)) fail(400, `Vul een geldig e-mailadres in bij ${field.label}.`);
        return value;
      case 'kvk': {
        const number = value.replace(/\s/g, '');
        if (!/^\d{8}$/.test(number)) fail(400, `Vul acht cijfers in bij ${field.label}.`);
        return number;
      }
      case 'tel': {
        const compact = value.normalize('NFKC').replace(/[\s.\p{Dash_Punctuation}\u2212]/gu, '')
          .replace(/^00/, '+').replace(/^\+31\(0\)/, '+31');
        const number = compact.replace(/\((\d+)\)/g, '$1');
        if (!/^(?:\+[1-9]\d{3,14}|\d{3,15})(?:#\d+)?$/.test(number)) {
          fail(400, `Vul één telefoonnummer in bij ${field.label}, eventueel met landcode.`);
        }
        return number;
      }
      case 'number':
        if (!/^-?\d+(?:[.,]\d+)?$/.test(value) || !Number.isFinite(Number(value.replace(',', '.')))) fail(400, `Vul een getal in bij ${field.label}.`);
        return value.replace(',', '.');
      case 'date':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail(400, `Vul een geldige datum in bij ${field.label}.`);
        return value;
      case 'select':
        if (!field.options.some(([option,,hidden]) => option === value && (!hidden || previous === value))) fail(400, `Kies een zichtbare optie bij ${field.label}.`);
        return value;
      default:
        return value;
    }
  }

  function recordValues(active, previous, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Controleer de ingevulde gegevens.');
    const result = previous ? JSON.parse(previous.values_json) : {};
    for (const field of active) {
      if (Object.hasOwn(input, field.key) || !previous) result[field.key] = normalizeValue(field, input[field.key] ?? '',result[field.key]);
      else if (field.required && !result[field.key]) fail(400, `Vul ${field.label} in.`);
    }
    return JSON.stringify(result);
  }

  function duplicateRecords(rows, values, keys, confirmed, visible) {
    const entered = keys.map(([key,normalize])=>normalize(values[key]));
    if (entered.some(value=>!value)) return [];
    const approved = new Set(Array.isArray(confirmed) ? confirmed : []);
    const matches = rows.filter(row=>{
      const current = JSON.parse(row.values_json);
      return keys.every(([key,normalize],index)=>normalize(current[key])===entered[index]);
    });
    return matches.every(row=>approved.has(row.id)) ? [] : matches.map(row=>decode(row,visible));
  }

  function list() {
    const definitions = schema(false);
    const rows = q(`SELECT c.*, (SELECT count(*) FROM crm_contacts p WHERE p.customer_id=c.id AND p.deleted_at IS NULL) AS contact_count
      FROM crm_customers c WHERE c.deleted_at IS NULL`);
    return {definitions, customers: rows.map(row => decode(row, definitions.customer))};
  }
  function customerFieldsForEdit(active, customer) {
    if (customer && !JSON.parse(customer.values_json).phone) {
      return active.map(field => field.key === 'phone' ? {...field, required:false} : field);
    }
    return active;
  }
  function details(id) {
    const customer = customerIn(id), definitions = schema(false);
    definitions.customer = customerFieldsForEdit(definitions.customer,customer);
    const contacts = q('SELECT * FROM crm_contacts WHERE customer_id=? AND deleted_at IS NULL', id).map(row => decode(row, definitions.contact));
    return {customer: decode({...customer, contact_count: contacts.length}, definitions.customer), contacts, definitions};
  }
  function saveCustomer(input) {
    return transaction(() => {
      const previous = input.id ? customerIn(input.id) : null;
      const active = customerFieldsForEdit(fields('customer'),previous), values = recordValues(active, previous, input.values);
      const id = previous?.id ?? randomUUID();
      if (!previous) {
        const matches = duplicateRecords(q('SELECT id,version,values_json FROM crm_customers WHERE deleted_at IS NULL'),
          JSON.parse(values),addressKeys,input.confirmedDuplicates,
          active.filter(field=>['name','postalCode','streetAndNumber','city'].includes(field.key)));
        if (matches.length) return {duplicate:'customer',matches};
      }
      if (previous) {
        if (input.version !== previous.version) fail(409, 'Deze klant is inmiddels gewijzigd. Sluit het venster en open de klant opnieuw.');
        run('UPDATE crm_customers SET values_json=?,version=version+1 WHERE id=?', values, id);
      } else if (previousCompanyColumn) {
        run("INSERT INTO crm_customers(id,company_id,values_json) VALUES(?,'',?)", id, values);
      } else run('INSERT INTO crm_customers(id,values_json) VALUES(?,?)', id, values);
      return details(id);
    });
  }
  function saveContact(customerId, input) {
    return transaction(() => {
      customerIn(customerId);
      const existing = input.id ? contactIn(customerId, input.id) : null;
      if (existing && input.version !== existing.version) fail(409, 'Deze contactpersoon is inmiddels gewijzigd. Open de klant opnieuw.');
      const active = fields('contact'), values = recordValues(active, existing, input.values);
      if (!existing) {
        const matches = duplicateRecords(q('SELECT id,version,values_json FROM crm_contacts WHERE customer_id=? AND deleted_at IS NULL',customerId),
          JSON.parse(values),personNameKeys,input.confirmedDuplicates,
          active.filter(field=>['firstName','lastName','email'].includes(field.key)));
        if (matches.length) return {duplicate:'contact',matches};
      }
      const contactId=existing?.id??randomUUID();
      if (existing) run('UPDATE crm_contacts SET values_json=?,version=version+1 WHERE id=?', values, contactId);
      else run('INSERT INTO crm_contacts(id,customer_id,values_json) VALUES(?,?,?)', contactId, customerId, values);
      return {...details(customerId),contactId};
    });
  }

  function deleteCustomer(id, version) {
    return transaction(() => {
      const row = customerIn(id);
      if (row.version !== version) fail(409, 'Deze klant is inmiddels gewijzigd. Open de klant opnieuw.');
      run('UPDATE crm_customers SET deleted_at=?,version=version+1 WHERE id=?', Date.now(), id);
      return {id};
    });
  }

  function deleteContact(customerId, id, version) {
    return transaction(() => {
      customerIn(customerId);
      const row = contactIn(customerId, id);
      if (row.version !== version) fail(409, 'Deze contactpersoon is inmiddels gewijzigd. Open de klant opnieuw.');
      run('UPDATE crm_contacts SET deleted_at=?,version=version+1 WHERE id=?', Date.now(), id);
      return details(customerId);
    });
  }

  function rememberOfferContact(customerId,{name,phone,email,role,updateRole}){
    customerIn(customerId);
    const existing=details(customerId).contacts;
    const fullName=person=>[person.values.firstName,person.values.lastName].filter(Boolean).join(' ');
    const names=existing.filter(person=>fold(fullName(person))===fold(name));
    if(names.length){
      const matches=email?names.filter(person=>fold(person.values.email)===fold(email)):names;
      const field=fields('contact').find(field=>field.key==='role');
      if(updateRole&&role&&field&&matches.length===1&&matches[0].values.role!==role){
        const person=matches[0],value=normalizeValue(field,role,person.values.role);
        run("UPDATE crm_contacts SET values_json=json_set(values_json,'$.role',?),version=version+1 WHERE id=?",value,person.id);
      }
      return;
    }
    const [firstName,...rest]=name.split(/\s+/);
    const input={firstName,lastName:rest.join(' '),phone,email,role};
    const active=fields('contact').map(field=>({...field,required:field.key==='firstName'}));
    const values=recordValues(active,null,input);
    run('INSERT INTO crm_contacts(id,customer_id,values_json) VALUES(?,?,?)',randomUUID(),customerId,values);
  }

  function linkedName(id) {
    if (!id) return '';
    const row = one('SELECT values_json FROM crm_customers WHERE id=? AND deleted_at IS NULL', id);
    return row ? JSON.parse(row.values_json).name : '';
  }

  return {list, details, saveCustomer, saveContact, deleteCustomer, deleteContact, schema, saveField, linkedName, rememberOfferContact};
}
