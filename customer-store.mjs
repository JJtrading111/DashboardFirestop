import { randomUUID } from 'node:crypto';

const scopes = new Set(['customer', 'contact']);
const fieldTypes = new Set(['text', 'textarea', 'email', 'tel', 'number', 'date']);
const selectOptions = {
  role: [['calculator', 'Calculator'], ['projectleider', 'Projectleider'], ['werkvoorbereider', 'Werkvoorbereider'], ['onbekend', 'Onbekend']],
  salutation: [['dhr', 'Dhr.'], ['mevr', 'Mevr.'], ['neutraal', 'Neutraal']],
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

export function createCustomerStore({db, readState, transaction, fail, text}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS crm_fields (
      scope TEXT NOT NULL, key TEXT NOT NULL, label TEXT NOT NULL, type TEXT NOT NULL,
      required INTEGER NOT NULL, locked INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL, PRIMARY KEY(scope,key)
    );
    CREATE TABLE IF NOT EXISTS crm_customers (
      id TEXT PRIMARY KEY, company_id TEXT NOT NULL, values_json TEXT NOT NULL,
      version INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS crm_customers_company ON crm_customers(company_id);
    CREATE TABLE IF NOT EXISTS crm_contacts (
      id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES crm_customers(id) ON DELETE CASCADE,
      values_json TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
    );
    CREATE INDEX IF NOT EXISTS crm_contacts_customer ON crm_contacts(customer_id);
  `);
  const q = (sql, ...args) => db.prepare(sql).all(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  transaction(() => {
    for (const [scope, fields] of Object.entries(defaults)) {
      fields.forEach(([key, label, type, required, locked = 0], position) => {
        run('INSERT OR IGNORE INTO crm_fields(scope,key,label,type,required,locked,position) VALUES(?,?,?,?,?,?,?)',
          scope, key, label, type, required, locked, position);
      });
    }
  });

  function fields(scope, includeHidden = false) {
    return q(`SELECT key,label,type,required,locked,active FROM crm_fields WHERE scope=?
      AND (? OR active=1) ORDER BY position,key`, scope, Number(includeHidden)).map(row => ({
      ...row, required: !!row.required, locked: !!row.locked, active: !!row.active,
      ...(row.type === 'select' ? {options: selectOptions[row.key]} : {}),
    }));
  }
  const schema = includeHidden => Object.fromEntries([...scopes].map(scope => [scope, fields(scope, includeHidden)]));

  function saveField(input) {
    const {scope, key, action} = input;
    if (!scopes.has(scope)) fail(400, 'Kies Bedrijven of Contactpersonen.');
    return transaction(() => {
      const current = key ? one('SELECT * FROM crm_fields WHERE scope=? AND key=?', scope, key) : null;
      if (key && !current) fail(404, 'Dit veld is niet gevonden.');
      if (['hide', 'restore'].includes(action)) {
        if (!current) fail(400, 'Kies een veld.');
        if (current.locked) fail(400, 'Dit naamveld is nodig om het dossier herkenbaar te houden.');
        run('UPDATE crm_fields SET active=? WHERE scope=? AND key=?', Number(action === 'restore'), scope, key);
        return schema(true);
      }
      if (action !== 'save') fail(400, 'Onbekende veldbewerking.');
      const label = text(input.label, 'Veldnaam', 65);
      const duplicate = fields(scope, true).some(field => field.key !== key && field.label.toLocaleLowerCase('nl-NL') === label.toLocaleLowerCase('nl-NL'));
      if (duplicate) fail(409, 'Er bestaat al een veld met deze naam.');
      const required = Number(!!current?.locked || input.required === true);
      if (current) {
        run('UPDATE crm_fields SET label=?,required=? WHERE scope=? AND key=?', label, required, scope, key);
      } else {
        if (!fieldTypes.has(input.type)) fail(400, 'Kies een geldig veldtype.');
        run(`INSERT INTO crm_fields(scope,key,label,type,required,position)
          VALUES(?,?,?,?,?,(SELECT coalesce(max(position),0)+1 FROM crm_fields WHERE scope=?))`,
        scope, 'field-' + randomUUID(), label, input.type, required, scope);
      }
      return schema(true);
    });
  }

  function companiesFor(actor) {
    return readState().companies.filter(company => actor.role === 'hoofdbeheerder' || company.id === actor.companyId)
      .map(({id, name}) => ({id, name}));
  }
  function customerIn(actor, id) {
    const row = one('SELECT * FROM crm_customers WHERE id=?', id);
    if (!row || !companiesFor(actor).some(company => company.id === row.company_id)) fail(404, 'Deze klant is niet gevonden.');
    return row;
  }

  function decode(row, active) {
    const values = JSON.parse(row.values_json);
    return {
      id: row.id, version: row.version,
      values: Object.fromEntries(active.filter(field => Object.hasOwn(values, field.key)).map(field => [field.key, values[field.key]])),
      ...(row.company_id ? {companyId: row.company_id, contactCount: row.contact_count ?? 0} : {}),
    };
  }

  function normalizeValue(field, raw) {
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
      case 'tel':
        if (!/[0-9]/.test(value) || !/^[+\d\s()./#-]{1,60}$/.test(value)) fail(400, `Vul een geldig telefoonnummer in bij ${field.label}.`);
        return value;
      case 'number':
        if (!/^-?\d+(?:[.,]\d+)?$/.test(value) || !Number.isFinite(Number(value.replace(',', '.')))) fail(400, `Vul een getal in bij ${field.label}.`);
        return value.replace(',', '.');
      case 'date':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) fail(400, `Vul een geldige datum in bij ${field.label}.`);
        return value;
      case 'select':
        if (!field.options.some(([option]) => option === value)) fail(400, `Kies een optie bij ${field.label}.`);
        return value;
      default:
        return value;
    }
  }

  function recordValues(active, previous, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) fail(400, 'Controleer de ingevulde gegevens.');
    const result = previous ? JSON.parse(previous.values_json) : {};
    for (const field of active) {
      if (Object.hasOwn(input, field.key) || !previous) result[field.key] = normalizeValue(field, input[field.key] ?? '');
      else if (field.required && !result[field.key]) fail(400, `Vul ${field.label} in.`);
    }
    return JSON.stringify(result);
  }

  function list(actor, companyFilter) {
    const companies = companiesFor(actor).filter(company => !companyFilter || company.id === companyFilter), definitions = schema(false);
    const rows = q(`SELECT c.*, (SELECT count(*) FROM crm_contacts p WHERE p.customer_id=c.id) AS contact_count
      FROM crm_customers c WHERE (? OR c.company_id=?)`, Number(actor.role === 'hoofdbeheerder'), actor.companyId || '');
    const names = new Set(companies.map(company => company.id));
    return {companies, definitions, customers: rows.filter(row => names.has(row.company_id)).map(row => decode(row, definitions.customer))};
  }
  function details(actor, id) {
    const customer = customerIn(actor, id), definitions = schema(false);
    const contacts = q('SELECT * FROM crm_contacts WHERE customer_id=?', id).map(row => decode(row, definitions.contact));
    return {customer: decode({...customer, contact_count: contacts.length}, definitions.customer), contacts, definitions};
  }
  function saveCustomer(actor, input) {
    return transaction(() => {
      const previous = input.id ? customerIn(actor, input.id) : null;
      const companyId = previous?.company_id ?? input.companyId;
      if (!companiesFor(actor).some(company => company.id === companyId)) fail(403, 'Kies een bedrijf waarvoor je klanten mag beheren.');
      const active = fields('customer'), values = recordValues(active, previous, input.values);
      const id = previous?.id ?? randomUUID();
      if (previous) {
        if (input.version !== previous.version) fail(409, 'Deze klant is inmiddels gewijzigd. Sluit het venster en open de klant opnieuw.');
        run('UPDATE crm_customers SET values_json=?,version=version+1 WHERE id=?', values, id);
      } else {
        run('INSERT INTO crm_customers(id,company_id,values_json) VALUES(?,?,?)', id, companyId, values);
      }
      return details(actor, id);
    });
  }
  function saveContact(actor, customerId, input) {
    return transaction(() => {
      customerIn(actor, customerId);
      const existing = input.id ? one('SELECT * FROM crm_contacts WHERE id=? AND customer_id=?', input.id, customerId) : null;
      if (input.id && !existing) fail(404, 'Deze contactpersoon is niet gevonden.');
      if (existing && input.version !== existing.version) fail(409, 'Deze contactpersoon is inmiddels gewijzigd. Open de klant opnieuw.');
      const values = recordValues(fields('contact'), existing, input.values);
      if (existing) run('UPDATE crm_contacts SET values_json=?,version=version+1 WHERE id=?', values, existing.id);
      else run('INSERT INTO crm_contacts(id,customer_id,values_json) VALUES(?,?,?)', randomUUID(), customerId, values);
      return details(actor, customerId);
    });
  }

  function linkedName(companyId, id) {
    if (!id) return '';
    const row = one('SELECT values_json FROM crm_customers WHERE id=? AND company_id=?', id, companyId);
    return row ? JSON.parse(row.values_json).name : '';
  }

  return {list, details, saveCustomer, saveContact, schema, saveField, linkedName};
}
