import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {can,scopeFor} from './public/permissions.mjs';
import {hasRouteAccess,hasCompanyScope,withinCompanyScope} from './public/model.mjs';

// Onderhoud & hercertificering: objecten met een brandwerend certificaat,
// inspecties met foto's per onderdeel, persoonlijke klantlinks en akkoord.

/** De fases van een onderhoudsdossier, in volgorde. */
export const MAINTENANCE_STAGES = [
  ['plannen','Te plannen'],['uitgenodigd','Uitgenodigd'],['ingepland','Ingepland'],['inspectie','Inspectie bezig'],
  ['rapportage','Rapportage'],['calculatie','Klaar voor calculatie'],['offerte','Offerte bij klant'],
  ['akkoord','Akkoord'],['gecertificeerd','Gecertificeerd'],
];
const stageKeys = MAINTENANCE_STAGES.map(([key])=>key);

/** De automatische tijdlijn. `base` zegt vanaf welke datum geteld wordt, `before` of het ervoor of erna is. */
export const TIMELINE_STEPS = [
  {key:'signaal',label:'Object komt in Te plannen',base:'certificaat',before:true,days:60},
  {key:'uitnodiging',label:'Uitnodiging versturen',base:'certificaat',before:true,days:56},
  {key:'herinneringUitnodiging',label:'Herinnering als er nog geen moment is gekozen',base:'uitnodiging',before:false,days:14},
  {key:'bevestiging',label:'Bevestiging van de afspraak',base:'afspraak',before:true,days:2},
  {key:'rapport',label:'Rapport en inspectiefactuur versturen',base:'inspectie',before:false,days:2},
  {key:'offerte',label:'Herstelofferte versturen',base:'rapport',before:false,days:14},
  {key:'herinneringOfferte',label:'Herinnering offerte als er geen akkoord is',base:'offerte',before:false,days:7},
  {key:'beltaak',label:'Beltaak voor kantoor',base:'offerte',before:false,days:14},
];
export const TIMELINE_BASES = {certificaat:'vervaldatum certificaat',uitnodiging:'verzenden uitnodiging',afspraak:'afspraakdatum',
  inspectie:'inspectiedatum',rapport:'verzenden rapport',offerte:'verzenden offerte'};

export const REJECTION_REASONS = ['Niet rookdicht','Nieuwe doorvoer onbehandeld','Beschadigd','Niet volgens systeem','Label ontbreekt','Anders'];

const DAY = 86400000;
const digest = value => createHash('sha256').update(value).digest('hex');
const dateValue = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value+'T00:00:00Z')) ? value : null;
const addDays = (date, days) => new Date(Date.parse(date.slice(0,10)+'T00:00:00Z') + days*DAY).toISOString().slice(0,10);

export function defaultTimeline() {
  return Object.fromEntries(TIMELINE_STEPS.map(step => [step.key,{days:step.days,active:true}]));
}

/** Rekent uit wat de eerstvolgende stap voor een dossier is en wanneer. */
export function nextStep(dossier, timeline, today = new Date().toISOString().slice(0,10)) {
  const t = {...defaultTimeline(), ...timeline};
  const at = (key, base) => {
    const step = TIMELINE_STEPS.find(s => s.key === key);
    if (!base || !t[key]?.active) return null;
    return addDays(base, step.before ? -t[key].days : t[key].days);
  };
  const result = (label, due) => ({label, due, late: !!due && due < today});
  switch (dossier.stage) {
    case 'plannen': return result('Uitnodiging versturen', at('uitnodiging', dossier.certValidUntil));
    case 'uitgenodigd': return result('Herinnering uitnodiging', at('herinneringUitnodiging', dossier.invitedAt));
    case 'ingepland': {
      const confirm = at('bevestiging', dossier.plannedAt);
      return confirm && confirm >= today ? result('Bevestiging afspraak', confirm) : result('Inspectie', dossier.plannedAt?.slice(0,10) ?? null);
    }
    case 'inspectie': return result('Inspectie afronden', dossier.plannedAt?.slice(0,10) ?? null);
    case 'rapportage': return result('Rapport en factuur versturen', at('rapport', dossier.inspectedAt));
    case 'calculatie': return result('Herstelofferte versturen', at('offerte', dossier.reportSentAt));
    case 'offerte': {
      const reminder = at('herinneringOfferte', dossier.offerSentAt);
      return reminder && reminder >= today ? result('Herinnering offerte', reminder) : result('Beltaak kantoor', at('beltaak', dossier.offerSentAt));
    }
    case 'akkoord': return result('Herstel inplannen', null);
    default: return result('Volgende inspectie', at('signaal', dossier.certValidUntil));
  }
}

export function createMaintenance({db,transaction,fail,text}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS maint_dossiers (
      id TEXT PRIMARY KEY, company_id TEXT NOT NULL, object_name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
      kind TEXT NOT NULL CHECK(kind IN ('ST','DV')), cert_valid_until TEXT, stage TEXT NOT NULL,
      contact_name TEXT NOT NULL DEFAULT '', contact_email TEXT NOT NULL DEFAULT '', inspector_name TEXT NOT NULL DEFAULT '',
      invited_at TEXT, planned_at TEXT, inspected_at TEXT, report_sent_at TEXT, offer_sent_at TEXT,
      offer_number TEXT NOT NULL DEFAULT '', offer_amount_cents INTEGER, offer_valid_until TEXT, remark TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, deleted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS maint_parts (
      id TEXT PRIMARY KEY, dossier_id TEXT NOT NULL REFERENCES maint_dossiers(id), nr INTEGER NOT NULL, location TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK(verdict IN ('goed','afkeur')), reasons TEXT NOT NULL DEFAULT '[]',
      quantity TEXT NOT NULL DEFAULT '', size TEXT NOT NULL DEFAULT '', wall TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL, created_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, UNIQUE(dossier_id,nr)
    );
    CREATE TABLE IF NOT EXISTS maint_photos (
      id TEXT PRIMARY KEY, part_id TEXT NOT NULL REFERENCES maint_parts(id), dossier_id TEXT NOT NULL, mime TEXT NOT NULL, bytes BLOB NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS maint_links (
      id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, dossier_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('rapport','offerte')),
      recipient TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT
    );
    CREATE TABLE IF NOT EXISTS maint_visits (
      id TEXT PRIMARY KEY, link_id TEXT NOT NULL, started_at TEXT NOT NULL, last_at TEXT NOT NULL, seconds INTEGER NOT NULL DEFAULT 0, sections TEXT NOT NULL DEFAULT '{}', device TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS maint_acceptances (
      id TEXT PRIMARY KEY, dossier_id TEXT NOT NULL UNIQUE, link_id TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, order_number TEXT NOT NULL,
      period TEXT NOT NULL, signature TEXT NOT NULL, offer_number TEXT NOT NULL, offer_amount_cents INTEGER, accepted_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS maint_settings (scope TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS maint_parts_dossier ON maint_parts(dossier_id);
    CREATE INDEX IF NOT EXISTS maint_photos_part ON maint_photos(part_id);
    CREATE INDEX IF NOT EXISTS maint_visits_link ON maint_visits(link_id);
  `);

  // Bestaande vrije namen blijven staan. Alleen een stabiel gebruikers-ID geeft dossierinzage.
  const fields = db.prepare('PRAGMA table_info(maint_dossiers)').all();
  for (const column of ['created_by','inspector_id']) {
    if (!fields.some(f => f.name === column)) db.exec('ALTER TABLE maint_dossiers ADD COLUMN '+column+' TEXT');
  }
  const columns = `id,company_id AS companyId,created_by AS createdBy,inspector_id AS inspectorId,object_name AS objectName,address,city,kind,cert_valid_until AS certValidUntil,stage,
    contact_name AS contactName,contact_email AS contactEmail,inspector_name AS inspectorName,invited_at AS invitedAt,planned_at AS plannedAt,
    inspected_at AS inspectedAt,report_sent_at AS reportSentAt,offer_sent_at AS offerSentAt,offer_number AS offerNumber,
    offer_amount_cents AS offerAmountCents,offer_valid_until AS offerValidUntil,remark,created_at AS createdAt,updated_at AS updatedAt,version`;
  const dossierById = db.prepare(`SELECT ${columns} FROM maint_dossiers WHERE id=? AND deleted_at IS NULL`);
  const allDossiers = db.prepare(`SELECT ${columns} FROM maint_dossiers WHERE deleted_at IS NULL ORDER BY object_name COLLATE NOCASE`);
  const partColumns = 'id,dossier_id AS dossierId,nr,location,verdict,reasons,quantity,size,wall,note,created_at AS createdAt,version';
  const partsOf = db.prepare(`SELECT ${partColumns} FROM maint_parts WHERE dossier_id=? ORDER BY nr`);
  const partById = db.prepare(`SELECT ${partColumns} FROM maint_parts WHERE id=?`);
  const photosOf = db.prepare('SELECT id,part_id AS partId FROM maint_photos WHERE dossier_id=? ORDER BY created_at');
  const photoById = db.prepare('SELECT id,dossier_id AS dossierId,mime,bytes FROM maint_photos WHERE id=?');
  db.exec(`CREATE TABLE IF NOT EXISTS maint_link_mail(
    link_id TEXT PRIMARY KEY, recipient TEXT NOT NULL, sender TEXT NOT NULL, status TEXT NOT NULL, sent_at TEXT);
    UPDATE maint_link_mail SET status='uncertain' WHERE status='sending';`);
  const linkByHash = db.prepare('SELECT id,dossier_id AS dossierId,kind,recipient,revoked_at AS revokedAt FROM maint_links WHERE token_hash=?');
  const linksOf = db.prepare(`SELECT l.id,l.kind,l.recipient,l.created_at AS createdAt,l.revoked_at AS revokedAt,
    m.recipient AS mailTo,m.sender AS mailFrom,m.status AS mailStatus,m.sent_at AS mailSentAt
    FROM maint_links l LEFT JOIN maint_link_mail m ON m.link_id=l.id WHERE l.dossier_id=? ORDER BY l.created_at`);
  const visitsOf = db.prepare(`SELECT v.id,v.link_id AS linkId,v.started_at AS startedAt,v.last_at AS lastAt,v.seconds,v.sections,v.device
    FROM maint_visits v JOIN maint_links l ON l.id=v.link_id WHERE l.dossier_id=? ORDER BY v.started_at DESC`);
  const acceptanceOf = db.prepare(`SELECT name,role,order_number AS orderNumber,period,signature,offer_number AS offerNumber,
    offer_amount_cents AS offerAmountCents,accepted_at AS acceptedAt FROM maint_acceptances WHERE dossier_id=?`);
  const settingFor = db.prepare('SELECT json FROM maint_settings WHERE scope=?');
  const saveSetting = db.prepare(`INSERT INTO maint_settings(scope,json,updated_at,updated_by) VALUES(?,?,?,?)
    ON CONFLICT(scope) DO UPDATE SET json=excluded.json,updated_at=excluded.updated_at,updated_by=excluded.updated_by`);
  const removeSetting = db.prepare('DELETE FROM maint_settings WHERE scope=?');

  const now = () => new Date().toISOString();
  const optional = (value,label,max) => value == null || value === '' ? '' : text(value,label,max);
  function readTimeline(scope) {
    try { const stored = settingFor.get(scope); return stored ? JSON.parse(stored.json) : null; } catch { return null; }
  }
  /** De tijdlijn voor een bedrijf: eigen instelling, anders de standaard. */
  function timeline(companyId) {
    return {...defaultTimeline(), ...(readTimeline('default') ?? {}), ...(companyId ? readTimeline(companyId) ?? {} : {})};
  }
  function timelineSettings(companies) {
    return {
      steps: TIMELINE_STEPS.map(({key,label,base,before}) => ({key,label,base,baseLabel:TIMELINE_BASES[base],before})),
      standard: timeline(null),
      companies: companies.map(c => ({id:c.id,name:c.name,own:!!readTimeline(c.id),timeline:timeline(c.id)})),
    };
  }
  function saveTimeline(input, actor, companies) {
    const scope = input.companyId == null || input.companyId === '' ? 'default' : input.companyId;
    if (scope !== 'default' && !companies.some(c => c.id === scope)) fail(400,'Kies een bestaand bedrijf.');
    if (input.reset === true) {
      if (scope === 'default') fail(400,'De standaardtijdlijn kan niet worden verwijderd, alleen aangepast.');
      removeSetting.run(scope);
      return timelineSettings(companies);
    }
    if (!input.timeline || typeof input.timeline !== 'object' || Array.isArray(input.timeline)) fail(400,'De tijdlijn bevat ongeldige gegevens.');
    const value = {};
    for (const step of TIMELINE_STEPS) {
      const raw = input.timeline[step.key];
      if (!raw || typeof raw !== 'object') fail(400,`Vul een termijn in bij "${step.label}".`);
      const days = Number(raw.days);
      if (!Number.isInteger(days) || days < 0 || days > 365) fail(400,`"${step.label}": gebruik een heel aantal dagen tussen 0 en 365.`);
      if (typeof raw.active !== 'boolean') fail(400,`"${step.label}": kies of deze stap aan of uit staat.`);
      value[step.key] = {days,active:raw.active};
    }
    if (value.uitnodiging.days > value.signaal.days) fail(400,'De uitnodiging kan niet eerder gaan dan het object in Te plannen komt.');
    saveSetting.run(scope,JSON.stringify(value),now(),actor.id);
    return timelineSettings(companies);
  }

  function decorate(dossier, extra = {}) {
    const parts = partsOf.all(dossier.id);
    const rejected = parts.filter(p => p.verdict === 'afkeur').length;
    return {...dossier, partCount:parts.length, rejectedCount:rejected, next:nextStep(dossier,timeline(dossier.companyId)), ...extra};
  }
  function rights(actor,cid,dossier) {
    const managed=!!actor?.rbac;
    const enabled=!managed||scopeFor(actor,'maintenance',cid)!=='none';
    const menu=key=>enabled&&(managed?can(actor,'menu.'+key,cid):!actor||hasRouteAccess(actor,key));
    const overview=menu('maintenance'), inspection=menu('maintenance-inspect');
    const grant=key=>!managed||can(actor,'maintenance.'+key,cid);
    return {
      overview,inspection,
      create:overview&&grant('create'),contracts:overview&&grant('contracts'),
      inspect:inspection&&grant('inspect'),review:overview&&grant('review'),
      report:overview&&grant('report'),send:overview&&grant('send'),
      sale:overview&&(!managed||can(actor,'finance.sale',cid)&&
        (scopeFor(actor,'finance',cid)==='own' ? !dossier || dossier.createdBy===actor.id || dossier.inspectorId===actor.id
          : scopeFor(actor,'finance',cid)!=='none'))
    };
  }
  function inspectors(actor,cid,users=[]) {
    if (!rights(actor,cid).contracts) return [];
    return users.filter(u=>u.status==='actief' && (u.rbac || u.role==='hoofdbeheerder' ||
      (hasCompanyScope(u)?withinCompanyScope(u,cid):u.companyId===cid)) && rights(u,cid).inspect)
      .map(({id,name})=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,'nl'));
  }
  function readable(d,allowed) {
    if (!d || !allowed(d.companyId)) return false;
    const actor=allowed.actor;
    if (!actor?.rbac) return true;
    const access=rights(actor,d.companyId);
    if (!access.overview && !(access.inspection&&['ingepland','inspectie','rapportage'].includes(d.stage))) return false;
    return scopeFor(actor,'maintenance',d.companyId)!=='own'||d.createdBy===actor.id||d.inspectorId===actor.id;
  }
  function canRead(id,allowed) {
    return readable(dossierById.get(id),allowed);
  }
  function requireRight(allowed,cid,key,dossier) {
    if (allowed.actor?.rbac&&!rights(allowed.actor,cid,dossier)[key]) fail(403,'Je mag deze handeling niet uitvoeren voor dit onderhoudsdossier.');
  }
  function safeView(d,allowed) {
    const access=rights(allowed.actor,d.companyId,d);
    delete d.createdBy;
    if (!allowed.actor?.rbac) return d;
    d.access=access;
    if (!access.sale) {
      delete d.offerAmountCents;
      if (d.acceptance) delete d.acceptance.offerAmountCents;
    }
    if (!access.overview) {
      for (const key of ['acceptance','links','visits','activity','offerNumber','offerValidUntil','contactName','contactEmail','remark']) delete d[key];
    }
    return d;
  }
  function validateFields(input,allowed,cid,current) {
    if (input.offerAmountCents !== undefined) requireRight(allowed,cid,'sale',current);
    if (input.inspectorId && input.inspectorId!==current?.inspectorId) {
      requireRight(allowed,cid,'contracts');
      const inspector=inspectors(allowed.actor,cid,allowed.users).find(u=>u.id===input.inspectorId);
      if (!inspector) fail(400,'Kies een inspecteur met toegang tot dit bedrijf.');
      return {...input,inspectorName:inspector.name};
    }
    return input;
  }
  function requireDossier(id, allowed) {
    if (typeof id !== 'string' || !/^[\da-f-]{36}$/.test(id)) fail(400,'Kies een geldig dossier.');
    const dossier = dossierById.get(id);
    if (!readable(dossier,allowed)) fail(404,'Dit dossier is niet gevonden.');
    return dossier;
  }
  function list(allowed) {
    const views = db.prepare(`SELECT l.dossier_id AS dossierId,l.kind,count(v.id) AS opens,coalesce(sum(v.seconds),0) AS seconds,max(v.last_at) AS lastAt
      FROM maint_links l LEFT JOIN maint_visits v ON v.link_id=l.id GROUP BY l.dossier_id,l.kind`).all();
    return allDossiers.all().filter(d => readable(d,allowed)).map(d => safeView(decorate(d,{
      activity:views.filter(v => v.dossierId === d.id).map(({kind,opens,seconds,lastAt}) => ({kind,opens,seconds,lastAt})),
    }),allowed));
  }
  function details(id, allowed) {
    const dossier = requireDossier(id, allowed);
    const photos = photosOf.all(id);
    return safeView(decorate(dossier, {
      parts: partsOf.all(id).map(p => ({...p, reasons:JSON.parse(p.reasons), photos:photos.filter(f => f.partId === p.id).map(f => f.id)})),
      links: linksOf.all(id),
      visits: visitsOf.all(id).map(v => ({...v, sections:JSON.parse(v.sections)})),
      acceptance: acceptanceOf.get(id) ?? null,
    }),allowed);
  }

  const dossierFields = {
    objectName:['object_name',v => text(v,'Objectnaam',160)], address:['address',v => optional(v,'Adres',200)], city:['city',v => optional(v,'Plaats',100)],
    kind:['kind',v => { if (!['ST','DV'].includes(v)) fail(400,'Kies ST of DV.'); return v; }],
    certValidUntil:['cert_valid_until',v => v == null || v === '' ? null : dateValue(v) ?? fail(400,'Vul een geldige datum in bij certificaat geldig tot.')],
    contactName:['contact_name',v => optional(v,'Contactpersoon',120)],
    contactEmail:['contact_email',v => { const e = optional(v,'E-mailadres',254).toLowerCase(); if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(400,'Vul een geldig e-mailadres in.'); return e; }],
    inspectorName:['inspector_name',v => optional(v,'Inspecteur',120)],
    inspectorId:['inspector_id',v=>v?text(v,'Inspecteur',120):null],
    plannedAt:['planned_at',v => v == null || v === '' ? null : (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v) ? v : fail(400,'Vul een geldig afspraakmoment in.'))],
    offerNumber:['offer_number',v => optional(v,'Offertenummer',40)],
    offerAmountCents:['offer_amount_cents',v => v == null || v === '' ? null : Number.isSafeInteger(v) && v >= 0 ? v : fail(400,'Vul een geldig offertebedrag in.')],
    offerValidUntil:['offer_valid_until',v => v == null || v === '' ? null : dateValue(v) ?? fail(400,'Vul een geldige datum in bij offerte geldig tot.')],
    remark:['remark',v => optional(v,'Opmerking',2000)],
  };
  function create(input, companyId, allowed) {
    if (typeof companyId !== 'string' || !allowed(companyId)) fail(403,'Je mag voor dit bedrijf geen dossier aanmaken.');
    requireRight(allowed,companyId,'create');
    input=validateFields(input,allowed,companyId);
    return transaction(() => {
      const id = randomUUID(), at = now();
      db.prepare(`INSERT INTO maint_dossiers(id,company_id,object_name,kind,stage,created_at,updated_at,created_by) VALUES(?,?,?,?,?,?,?,?)`)
        .run(id,companyId,dossierFields.objectName[1](input.objectName),dossierFields.kind[1](input.kind),'plannen',at,at,allowed.actor?.id??null);
      applyFields(id, input, true);
      return details(id, allowed);
    });
  }
  function applyFields(id, input, created = false) {
    for (const [key,[column,check]] of Object.entries(dossierFields)) {
      if (input[key] === undefined || created && ['objectName','kind'].includes(key)) continue;
      db.prepare(`UPDATE maint_dossiers SET ${column}=? WHERE id=?`).run(check(input[key]),id);
    }
  }
  function update(id, input, allowed) {
    return transaction(() => {
      const current = requireDossier(id, allowed);
      requireRight(allowed,current.companyId,'contracts');
      if (current.version !== input.version) fail(409,'Dit dossier is inmiddels gewijzigd. Open het opnieuw.');
      applyFields(id,validateFields(input.values??{},allowed,current.companyId,current));
      db.prepare('UPDATE maint_dossiers SET updated_at=?,version=version+1 WHERE id=?').run(now(),id);
      return details(id, allowed);
    });
  }
  /** Zet een dossier in een volgende fase en legt het passende moment vast. */
  function advance(id, input, allowed) {
    return transaction(() => {
      const current = requireDossier(id, allowed);
      if (current.version !== input.version) fail(409,'Dit dossier is inmiddels gewijzigd. Open het opnieuw.');
      const stage = input.stage;
      if (!stageKeys.includes(stage)) fail(400,'Kies een geldige fase.');
      if (allowed.actor?.rbac) {
        const transitions={plannen:['uitgenodigd'],uitgenodigd:['ingepland'],ingepland:['rapportage'],
          inspectie:['rapportage'],rapportage:['calculatie','gecertificeerd'],calculatie:['offerte'],
          offerte:['akkoord'],akkoord:['gecertificeerd']};
        const key=stage==='rapportage'?'review':current.stage==='rapportage'||stage==='offerte'?'send':'contracts';
        requireRight(allowed,current.companyId,key);
        if (input.plannedAt!==undefined) requireRight(allowed,current.companyId,'contracts');
        if (stage==='offerte') requireRight(allowed,current.companyId,'sale',current);
        if (!transitions[current.stage]?.includes(stage)) fail(409,'Deze fase volgt niet op de huidige fase.');
      }
      const at = now(), stamps = {uitgenodigd:'invited_at',rapportage:'inspected_at',calculatie:'report_sent_at',offerte:'offer_sent_at'};
      if (stage === 'ingepland' && !current.plannedAt && !input.plannedAt) fail(400,'Vul eerst de datum van de afspraak in.');
      if (input.plannedAt !== undefined) applyFields(id,{plannedAt:input.plannedAt});
      if (stage === 'rapportage' && !partsOf.all(id).length) fail(400,'Leg eerst minimaal één onderdeel vast.');
      if (stage === 'offerte' && (!current.offerNumber || current.offerAmountCents == null)) fail(400,'Vul eerst offertenummer en bedrag in.');
      if (stage === 'calculatie' && !partsOf.all(id).some(p => p.verdict === 'afkeur')) fail(400,'Zonder afkeur is er niets te calculeren. Kies Gecertificeerd.');
      if (stage === 'akkoord' && current.stage !== 'offerte') fail(400,'Er staat geen offerte bij de klant.');
      if (stamps[stage]) db.prepare(`UPDATE maint_dossiers SET ${stamps[stage]}=? WHERE id=?`).run(at,id);
      if (stage === 'gecertificeerd' && current.certValidUntil !== undefined) {
        db.prepare('UPDATE maint_dossiers SET cert_valid_until=? WHERE id=?').run(addDays(at,365),id);
      }
      db.prepare('UPDATE maint_dossiers SET stage=?,updated_at=?,version=version+1 WHERE id=?').run(stage,at,id);
      return details(id, allowed);
    });
  }
  function remove(id, version, allowed) {
    return transaction(() => {
      const current = requireDossier(id, allowed);
      requireRight(allowed,current.companyId,'contracts');
      if (current.version !== version) fail(409,'Dit dossier is inmiddels gewijzigd. Open het opnieuw.');
      db.prepare('UPDATE maint_dossiers SET deleted_at=?,version=version+1 WHERE id=?').run(now(),id);
      db.prepare('UPDATE maint_links SET revoked_at=? WHERE dossier_id=? AND revoked_at IS NULL').run(now(),id);
      return {id};
    });
  }

  function checkImage(value) {
    if (typeof value !== 'string') fail(400,'Voeg een foto toe.');
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(value);
    if (!match) fail(400,'Gebruik een foto in JPG-, PNG- of WebP-formaat.');
    const bytes = Buffer.from(match[2],'base64');
    if (!bytes.length || bytes.length > 3*1024*1024) fail(413,'Een foto mag maximaal 3 MB zijn.');
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8, png = bytes.subarray(0,4).toString('hex') === '89504e47';
    const webp = bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP';
    if (!({'image/jpeg':jpeg,'image/png':png,'image/webp':webp})[match[1]]) fail(400,'Dit bestand is geen geldige foto.');
    return {mime:match[1],bytes};
  }
  /** Legt één onderdeel vast, met oordeel, redenen en foto's. */
  function savePart(id, input, actor, allowed) {
    requireRight(allowed,requireDossier(id,allowed).companyId,'inspect');
    const photos = Array.isArray(input.photos) ? input.photos : [];
    if (photos.length > 8) fail(400,'Voeg maximaal acht foto’s per onderdeel toe.');
    const images = photos.map(checkImage);
    return transaction(() => {
      const dossier = requireDossier(id, allowed);
      if (!['ingepland','inspectie','rapportage'].includes(dossier.stage)) fail(409,'Onderdelen kun je alleen tijdens de inspectie vastleggen.');
      const verdict = input.verdict;
      if (!['goed','afkeur'].includes(verdict)) fail(400,'Kies Goed of Afkeur.');
      const reasons = Array.isArray(input.reasons) ? [...new Set(input.reasons)] : [];
      if (reasons.some(r => !REJECTION_REASONS.includes(r))) fail(400,'Kies een geldige reden van afkeur.');
      if (verdict === 'afkeur' && !reasons.length) fail(400,'Kies minimaal één reden van afkeur.');
      const existing = input.partId ? partById.get(input.partId) : null;
      if (input.partId && (!existing || existing.dossierId !== id)) fail(404,'Dit onderdeel is niet gevonden.');
      if (existing && existing.version !== input.version) fail(409,'Dit onderdeel is inmiddels gewijzigd.');
      const photoCount = existing ? db.prepare('SELECT count(*) AS n FROM maint_photos WHERE part_id=?').get(existing.id).n : 0;
      if (verdict === 'afkeur' && photoCount + images.length === 0) fail(400,'Maak minimaal één foto van een afgekeurd onderdeel.');
      if (photoCount + images.length > 8) fail(400,'Een onderdeel heeft maximaal acht foto’s.');
      const values = [text(input.location,'Locatie',160),verdict,JSON.stringify(verdict === 'afkeur' ? reasons : []),
        optional(input.quantity,'Aantal',40),optional(input.size,'Maat',60),optional(input.wall,'Wand',80),optional(input.note,'Toelichting',1000)];
      const at = now(), partId = existing?.id ?? randomUUID();
      if (existing) db.prepare('UPDATE maint_parts SET location=?,verdict=?,reasons=?,quantity=?,size=?,wall=?,note=?,version=version+1 WHERE id=?').run(...values,partId);
      else {
        const nr = (db.prepare('SELECT coalesce(max(nr),0)+1 AS nr FROM maint_parts WHERE dossier_id=?').get(id).nr);
        db.prepare('INSERT INTO maint_parts(id,dossier_id,nr,location,verdict,reasons,quantity,size,wall,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(partId,id,nr,...values,actor.id,at);
      }
      for (const image of images) db.prepare('INSERT INTO maint_photos(id,part_id,dossier_id,mime,bytes,created_at) VALUES(?,?,?,?,?,?)').run(randomUUID(),partId,id,image.mime,image.bytes,at);
      if (['ingepland'].includes(dossier.stage)) db.prepare('UPDATE maint_dossiers SET stage=? WHERE id=?').run('inspectie',id);
      db.prepare('UPDATE maint_dossiers SET updated_at=?,version=version+1 WHERE id=?').run(at,id);
      return details(id, allowed);
    });
  }
  function photo(photoId, allowedDossier) {
    if (typeof photoId !== 'string' || !/^[\da-f-]{36}$/.test(photoId)) fail(404,'Foto niet gevonden.');
    const found = photoById.get(photoId);
    if (!found || !allowedDossier(found.dossierId)) fail(404,'Foto niet gevonden.');
    return found;
  }

  /** Maakt een persoonlijke link voor één ontvanger. Het token wordt alleen nu getoond. */
  function createLink(id, input, actor, allowed) {
    return transaction(() => {
      const dossier = requireDossier(id, allowed);
      requireRight(allowed,dossier.companyId,'report');
      if (input.kind==='offerte') requireRight(allowed,dossier.companyId,'sale',dossier);
      if (!['rapport','offerte'].includes(input.kind)) fail(400,'Kies rapport of offerte.');
      if (input.kind === 'rapport' && !partsOf.all(id).length) fail(409,'Er is nog geen inspectie vastgelegd.');
      if (input.kind === 'offerte' && (!dossier.offerNumber || dossier.offerAmountCents == null)) fail(409,'Vul eerst offertenummer en bedrag in.');
      const recipient = text(input.recipient ?? dossier.contactName,'Ontvanger',120);
      const token = randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO maint_links(id,token_hash,dossier_id,kind,recipient,created_by,created_at) VALUES(?,?,?,?,?,?,?)')
        .run(randomUUID(),digest(token),id,input.kind,recipient,actor.id,now());
      return {token, details:details(id, allowed)};
    });
  }
  function revokeLink(id, linkId, allowed) {
    return transaction(() => {
      requireRight(allowed,requireDossier(id,allowed).companyId,'report');
      const changed = db.prepare('UPDATE maint_links SET revoked_at=? WHERE id=? AND dossier_id=? AND revoked_at IS NULL').run(now(),linkId,id);
      if (!changed.changes) fail(404,'Deze link is niet gevonden of al ingetrokken.');
      return details(id, allowed);
    });
  }

  // ── Klantpagina: alleen met een geldig persoonlijk token ─────────────────
  function linkFor(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) fail(404,'Deze link is ongeldig of verlopen.');
    const link = linkByHash.get(digest(token));
    if (!link || link.revokedAt) fail(404,'Deze link is ongeldig of verlopen.');
    const dossier = dossierById.get(link.dossierId);
    if (!dossier) fail(404,'Deze link is ongeldig of verlopen.');
    return {link, dossier};
  }
  async function sendLink(id,input,allowed,{from,send,origin,companyName}){
    const dossier=requireDossier(id,allowed);
    requireRight(allowed,dossier.companyId,'send');
    const {link}=linkFor(input.token);
    if (link.kind==='offerte') requireRight(allowed,dossier.companyId,'sale',dossier);
    if(link.dossierId!==id)fail(404,'Deze link hoort niet bij dit dossier.');
    if(!dossier.contactEmail)fail(409,'Vul eerst het e-mailadres van de contactpersoon in.');
    if(input.to!==dossier.contactEmail)fail(409,'De ontvanger is gewijzigd. Open de mail opnieuw.');
    if(link.kind==='offerte'&&!['calculatie','offerte'].includes(dossier.stage))fail(409,'Dit dossier staat niet klaar om de offerte te versturen.');
    if(!db.prepare("INSERT OR IGNORE INTO maint_link_mail VALUES(?,?,?,'sending',NULL)").run(link.id,dossier.contactEmail,from).changes)
      fail(409,'Deze link is al verstuurd of de verzending moet eerst worden gecontroleerd.');
    const report=link.kind==='rapport',title=report?'Inspectierapport':'Herstelofferte';
    const url=origin+'/klant/'+input.token;
    const message=`Beste ${dossier.contactName||'heer, mevrouw'},

Via deze persoonlijke link bekijkt u ${report?"het inspectierapport":"de herstelofferte"} voor ${dossier.objectName}. ${report?"":"Op de pagina kunt u akkoord geven."}

${url}

Met vriendelijke groet,
${companyName}`;
    try{
      await send({from,to:dossier.contactEmail,subject:title+' '+dossier.objectName.replace(/[\r\n]+/g,' '),text:message});
    }catch(error){
      if(error.uncertain)db.prepare("UPDATE maint_link_mail SET status='uncertain' WHERE link_id=?").run(link.id);
      else db.prepare('DELETE FROM maint_link_mail WHERE link_id=?').run(link.id);
      fail(error.status||502,error.message);
    }
    transaction(()=>{
      const at=now();
      db.prepare("UPDATE maint_link_mail SET status='sent',sent_at=? WHERE link_id=?").run(at,link.id);
      if(!report)db.prepare(`UPDATE maint_dossiers SET stage='offerte',offer_sent_at=?,updated_at=?,version=version+1
        WHERE id=? AND stage='calculatie' AND deleted_at IS NULL`).run(at,at,id);
    });
    return details(id,allowed);
  }
  function customerView(token, companyName) {
    const {link,dossier} = linkFor(token);
    const photos = photosOf.all(dossier.id);
    const parts = partsOf.all(dossier.id).map(p => ({nr:p.nr,location:p.location,verdict:p.verdict,reasons:JSON.parse(p.reasons),
      quantity:p.quantity,size:p.size,wall:p.wall,note:p.note,photos:photos.filter(f => f.partId === p.id).map(f => f.id)}));
    const acceptance = acceptanceOf.get(dossier.id);
    return {
      kind:link.kind, recipient:link.recipient, company:companyName(dossier.companyId),
      object:{name:dossier.objectName,address:dossier.address,city:dossier.city,kind:dossier.kind,inspectedAt:dossier.inspectedAt,inspector:dossier.inspectorName},
      parts,
      offer: link.kind==='offerte' && dossier.offerNumber && dossier.offerAmountCents != null ? {number:dossier.offerNumber,amountCents:dossier.offerAmountCents,validUntil:dossier.offerValidUntil} : null,
      canAccept: link.kind === 'offerte' && dossier.stage === 'offerte' && !acceptance,
      acceptance: acceptance ? {name:acceptance.name,acceptedAt:acceptance.acceptedAt,signature:acceptance.signature} : null,
    };
  }
  function customerPhoto(token, photoId) {
    const {dossier} = linkFor(token);
    return photo(photoId, dossierId => dossierId === dossier.id);
  }
  /** Houdt bij hoe lang een pagina open is. Elke melding telt hooguit 60 seconden. */
  function recordVisit(token, input) {
    const {link} = linkFor(token);
    const seconds = Math.min(60, Math.max(0, Math.round(Number(input.seconds) || 0)));
    const section = typeof input.section === 'string' && /^[a-z-]{1,30}$/.test(input.section) ? input.section : null;
    const device = input.device === 'mobiel' ? 'mobiel' : 'computer';
    return transaction(() => {
      const at = now();
      let visit = typeof input.visitId === 'string' ? db.prepare('SELECT id,sections FROM maint_visits WHERE id=? AND link_id=?').get(input.visitId,link.id) : null;
      if (!visit) {
        visit = {id:randomUUID(),sections:'{}'};
        db.prepare('INSERT INTO maint_visits(id,link_id,started_at,last_at,device) VALUES(?,?,?,?,?)').run(visit.id,link.id,at,at,device);
      }
      const sections = JSON.parse(visit.sections);
      if (section) sections[section] = Math.min(86400,(sections[section] ?? 0) + seconds);
      db.prepare('UPDATE maint_visits SET seconds=min(86400,seconds+?),last_at=?,sections=? WHERE id=?').run(seconds,at,JSON.stringify(sections),visit.id);
      return {visitId:visit.id};
    });
  }
  /** Handtekening: lijnen van punten binnen het tekenvak, opgeslagen als SVG-pad. */
  function signaturePath(strokes) {
    if (!Array.isArray(strokes) || !strokes.length || strokes.length > 60) fail(400,'Zet eerst je handtekening.');
    let points = 0;
    const path = strokes.map(stroke => {
      if (!Array.isArray(stroke) || !stroke.length) fail(400,'De handtekening is ongeldig.');
      return stroke.map((point,i) => {
        if (!Array.isArray(point) || point.length !== 2 || !point.every(n => Number.isFinite(n) && n >= 0 && n <= 2000)) fail(400,'De handtekening is ongeldig.');
        if (++points > 4000) fail(400,'De handtekening is te groot.');
        return (i ? 'L' : 'M') + Math.round(point[0]) + ' ' + Math.round(point[1]);
      }).join(' ');
    }).join(' ');
    if (points < 5) fail(400,'Zet een volledige handtekening.');
    return path;
  }
  function accept(token, input) {
    const {link,dossier} = linkFor(token);
    if (link.kind !== 'offerte') fail(403,'Via deze link kan geen akkoord worden gegeven.');
    if (input.agree !== true) fail(400,'Vink aan dat je akkoord gaat met de offerte en de voorwaarden.');
    const signature = signaturePath(input.signature);
    const name = text(input.name,'Naam',120), role = optional(input.role,'Functie',120);
    const orderNumber = optional(input.orderNumber,'Ordernummer',60), period = optional(input.period,'Voorkeursperiode',120);
    return transaction(() => {
      const current = dossierById.get(dossier.id);
      if (!current || current.stage !== 'offerte' || acceptanceOf.get(dossier.id)) fail(409,'Voor deze offerte is al akkoord gegeven of hij is niet meer geldig.');
      if (current.offerValidUntil && current.offerValidUntil < now().slice(0,10)) fail(409,'Deze offerte is verlopen. Neem contact met ons op.');
      const at = now();
      db.prepare(`INSERT INTO maint_acceptances(id,dossier_id,link_id,name,role,order_number,period,signature,offer_number,offer_amount_cents,accepted_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(randomUUID(),dossier.id,link.id,name,role,orderNumber,period,signature,current.offerNumber,current.offerAmountCents,at);
      db.prepare('UPDATE maint_dossiers SET stage=?,updated_at=?,version=version+1 WHERE id=?').run('akkoord',at,dossier.id);
      return {acceptedAt:at,name};
    });
  }

  return {list,details,create,update,advance,remove,savePart,photo,createLink,revokeLink,sendLink,canRead,rights,inspectors,
    timeline,timelineSettings,saveTimeline,customerView,customerPhoto,recordVisit,accept,
    dossierCompany:id => dossierById.get(id)?.companyId ?? null};
}
