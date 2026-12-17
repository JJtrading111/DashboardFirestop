import {createHmac, randomBytes, randomUUID, timingSafeEqual} from 'node:crypto';

const localDay = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Amsterdam', year:'numeric', month:'2-digit', day:'2-digit'});
const dayLabel = new Intl.DateTimeFormat('nl-NL', {timeZone:'UTC', weekday:'short', day:'numeric', month:'short', year:'numeric'});
const types = new Set(['spoken', 'no-answer', 'email', 'note']);
const editPeriod = 10 * 60 * 1000;
const dayMs = 86_400_000;
const logEntry = ({id,at,actor,event,...details}) => ({...details,id:'log-'+id,at,day:localDay.format(at),saved:at,actor,
  event:event.replace(/^Niet gekregen · (?:Andere reden · )?/, 'Offerte gemeld als niet gekregen · ')
    .replace(/^Prioriteit(?= (?:gewijzigd naar (?:Laag|Gemiddeld|Hoog)|verwijderd)$)/, 'Kans')});
const systemDescription = /^(?:Offertedossier aangemaakt$|Opgenomen vanuit Offerte verzonden$|Status gewijzigd naar |Volgend contactmoment |Aanbesteding \/ opdracht gewijzigd |Prioriteit gewijzigd |Verwachte uitvoerweek gewijzigd |Contactpersoon gewijzigd |Eigen bedrijf gewijzigd |Offertebedrag excl\. btw: |Offerte geaccepteerd voor project|Offerte overgezet naar |Offerte-pdf toegevoegd ·|Niet gekregen · |Teruggezet naar Offertes · |Bellijst — |Contactgegevens aangepast via bellijst$|DV-upsell aangemaakt |Offerteversie \d+ vastgelegd$|Inschrijver toegevoegd voor opvolging$|Offerte(?:herinnering)? per e-mail verstuurd vanaf |Opdracht gegund$|Afgewezen$|(?:Automatische|Handmatige) offerteherinnering verzonden aan |Verzending opnieuw ingepland$|Ingepland op |Projectstatus gewijzigd |Project ingepland |Interne projectnotitie toegevoegd$|Meerwerk(?:regel|-PDF) |Factuur |Werkadres |Urenmelding afgehandeld$|Inkooporder |.* vastgelegd: )/;

export function createOfferHistory(db, transaction, fail) {
  const query = (sql, ...args) => db.prepare(sql).all(...args);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const signingKey = randomBytes(32);
  db.exec(`CREATE TABLE IF NOT EXISTS steel_offer_contact_history(
    id TEXT PRIMARY KEY, job TEXT NOT NULL, user TEXT, actor TEXT NOT NULL, kind TEXT NOT NULL,
    day TEXT NOT NULL, note TEXT NOT NULL, saved INTEGER NOT NULL, legacy_event INTEGER UNIQUE
  );
  CREATE INDEX IF NOT EXISTS steel_offer_history_job ON steel_offer_contact_history(job,user,saved);
  CREATE INDEX IF NOT EXISTS steel_events_job_history ON steel_events(job,id);
  CREATE TABLE IF NOT EXISTS steel_offer_history_migrations(id TEXT PRIMARY KEY);`);

  const insert = (id, job, user, actor, kind, day, note, saved, legacy = null) =>
    run('INSERT INTO steel_offer_contact_history VALUES(?,?,?,?,?,?,?,?,?)', id, job, user, actor, kind, day, note, saved, legacy);

  transaction(() => {
    if (!run("INSERT OR IGNORE INTO steel_offer_history_migrations VALUES('offer-contact-history-v1')").changes) return;
    const migrated = new Map();
    for (const row of query('SELECT id,job,at,actor,event FROM steel_events ORDER BY id')) {
      if (['Calculator','Dashboard','Systeem'].includes(row.actor) || systemDescription.test(row.event)) continue;
      insert('event-'+row.id, row.job, null, row.actor, 'note', localDay.format(row.at), row.event, row.at, row.id);
      if (!migrated.has(row.job)) migrated.set(row.job, new Set());
      migrated.get(row.job).add(row.event.trim());
    }
    for (const row of query(`SELECT f.job,trim(f.note) AS note, j.created
      FROM steel_offer_followup f JOIN steel_jobs j ON j.id=f.job WHERE trim(coalesce(f.note,''))<>''`)) {
      if (migrated.get(row.job)?.has(row.note)) continue;
      const matching = one('SELECT at,actor FROM steel_events WHERE job=? AND trim(event)=? ORDER BY id DESC LIMIT 1', row.job, row.note);
      const at = matching?.at ?? row.created;
      insert('followup-'+row.job, row.job, null, matching?.actor ?? 'Dashboard', 'note', localDay.format(at), row.note, at, null);
    }
  });

  function signature(job, user, row) {
    return createHmac('sha256', signingKey).update(JSON.stringify([job, user, row.id, row.saved])).digest('hex');
  }
  function ticket(job, user, row, now = Date.now()) {
    if (!row || now - row.saved >= editPeriod) return null;
    return {id:row.id, saved:row.saved, token:signature(job, user, row)};
  }
  function read(job, user, registered, company, now = Date.now()) {
    const contacts = query('SELECT id,actor,kind,day,note,saved,user FROM steel_offer_contact_history WHERE job=?', job);
    const latest = one('SELECT id,saved FROM steel_offer_contact_history WHERE job=? AND user=? ORDER BY saved DESC,rowid DESC LIMIT 1',job,user);
    const logs = query(`SELECT e.id,e.at,e.actor,e.event FROM steel_events e WHERE e.job=?
      AND NOT EXISTS(SELECT 1 FROM steel_offer_contact_history h WHERE h.legacy_event=e.id) ORDER BY e.id DESC`, job)
      .map(logEntry);
    logs.push({id:'registered', day:localDay.format(registered), saved:registered, actor:company, event:'Geregistreerd'});
    return {entries:[...contacts.map(({user,...row})=>row),...logs], edit:ticket(job,user,latest,now), today:localDay.format(now)};
  }
  function recent(jobs, now=Date.now()) {
    const today=localDay.format(now), midnight=Date.parse(today);
    const days=Array.from({length:7},(_,i)=>new Date(midnight-(6-i)*dayMs).toISOString().slice(0,10));
    const firstDay=days[0], jobsById=new Map(jobs.map(job=>[job.id,job]));
    const ids=JSON.stringify([...jobsById.keys()]);
    const contacts=query(`SELECT id,job,actor,kind,day,note,saved FROM steel_offer_contact_history
      WHERE job IN (SELECT value FROM json_each(?)) AND day BETWEEN ? AND ? AND saved<=?`,ids,firstDay,today,now);
    const logs=query(`SELECT e.id,e.job,e.at,e.actor,e.event FROM steel_events e
      WHERE e.job IN (SELECT value FROM json_each(?)) AND e.at BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM steel_offer_contact_history h WHERE h.legacy_event=e.id)`,
        ids,Date.parse(firstDay)-dayMs,now).map(logEntry).filter(row=>row.day>=firstDay);
    for(const job of jobs){
      const day=localDay.format(job.registered);
      if(day>=firstDay&&job.registered<=now)logs.push({id:'registered-'+job.id,job:job.id,day,saved:job.registered,actor:job.ownCompany,event:'Geregistreerd'});
    }
    const perDay=new Map(days.map(day=>[day,0]));
    for(const {day} of contacts)perDay.set(day,perDay.get(day)+1);
    const entries=[...contacts,...logs].sort((a,b)=>b.day.localeCompare(a.day)||b.saved-a.saved||a.id.localeCompare(b.id))
      .map(({job,...row})=>{const {company,name,number}=jobsById.get(job);return {...row,job,company,name,number};});
    return {entries,today,todayCount:entries.filter(row=>row.day===today).length,
      counts:{all:entries.length,contact:contacts.length,log:logs.length},days:[...perDay].map(([day,count])=>({day,count}))};
  }
  function record(job, user, draft, now = Date.now()) {
    if (draft == null) return {status:null, edit:null};
    const {id, day, token} = draft;
    const note = typeof draft.note === 'string' ? draft.note.trim() : null;
    const kind = draft.kind || (note ? 'note' : '');
    if (typeof id !== 'string' || typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
        !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0,10) !== day ||
        note == null || note.length > 2000 || (kind && !types.has(kind))) {
      fail(400, 'Controleer de contactsoort, datum en notitie.');
    }
    const row = one('SELECT * FROM steel_offer_contact_history WHERE id=? AND job=? AND user=?', id, job, user.id);
    const same = row && row.kind===kind && row.day===day && row.note===note;
    if (token) {
      if (!row || typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token) ||
          !timingSafeEqual(Buffer.from(token,'hex'), Buffer.from(signature(job,user.id,row),'hex'))) {
        fail(409, 'Dit contactmoment is intussen gewijzigd. Open de offerte opnieuw.');
      }
      if (!kind || same || (kind==='note' && row.kind==='note' && !note)) return {status:null, edit:ticket(job,user.id,row,row.saved)};
      const saved = Math.max(now, row.saved + 1);
      run('UPDATE steel_offer_contact_history SET kind=?,day=?,note=?,saved=? WHERE id=?', kind, day, note, saved, id);
      return {status:'updated', edit:ticket(job,user.id,{id,saved},saved)};
    }
    if (!kind) return {status:null, edit:null};
    if (!/^[0-9a-f-]{36}$/i.test(id)) fail(400, 'Open de offerte opnieuw.');
    if (row) {
      if (same) return {status:null, edit:ticket(job,user.id,row)};
      fail(409, 'Dit contactmoment is intussen gewijzigd. Open de offerte opnieuw.');
    }
    insert(id, job, user.id, user.name, kind, day, note, now);
    return {status:'added', edit:ticket(job,user.id,{id,saved:now},now)};
  }
  function recordNote(job, user, note, email = '') {
    const now = Date.now();
    const event=run('INSERT INTO steel_events(job,at,actor,event,email) VALUES(?,?,?,?,?)',job,now,user.name,note,email);
    insert(randomUUID(),job,user.id,user.name,'note',localDay.format(now),note,now,event.lastInsertRowid);
  }
  function contactDateChange(old, next) {
    if (!next) return 'Volgend contactmoment verwijderd';
    if (!old) return 'Volgend contactmoment gepland op '+dayLabel.format(new Date(next));
    return 'Volgend contactmoment verzet van '+dayLabel.format(new Date(old))+' naar '+dayLabel.format(new Date(next));
  }

  return {read, recent, record, recordNote, contactDateChange};
}
