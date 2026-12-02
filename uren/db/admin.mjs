import { updateBusinessDetails } from './agreements.mjs';
import { DAY, addDays, audit, clean, dayAt, email, fail, guid, isDay, monday, number, projectColumns, secretHash, userColumns } from './core.mjs';
import { sendLink, signedIn } from './auth.mjs';

const duplicates = error => /UNIQUE constraint failed/i.test(String(error));
const agencyColumns = 'id,name,kvk,contact';
const dateNow = () => dayAt(Date.now());
const logUser = u => u && ({name:u.name,email:u.email,phone:u.phone,active:!!u.active});
export const pwValue = value => {
  const password = clean(value,200);
  if (password.length < 12) fail(400,'Gebruik minimaal twaalf tekens voor het wachtwoord.');
  return password;
};
export async function markRead(db,user,body) {
  signedIn(user,'admin');
  const id = clean(body.id,100);
  const all = body.all === true;
  await db.run(`INSERT OR IGNORE INTO meldingen_gelezen SELECT id,?,? FROM meldingen WHERE (?=1 OR id=?)`,user.id,Date.now(),+all,id);
  if (all || id) await db.batch([audit(db,user.id,'Meldingen gelezen',all ? 'meldingen' : id)]);
  return {ok:true};
}
function projectHours(records) {
  const totals = new Map();
  for (const row of records) {
    if (!row.stop_server || row.work_minutes == null) continue;
    const key = JSON.stringify([row.project_id,row.user_id,row.agency_id]);
    let bucket = totals.get(key);
    if (!bucket) {
      bucket = {project_id:row.project_id,project_name:row.project_name,user_id:row.user_id,worker_name:row.worker_name,
        agency_id:row.agency_id,agency_name:row.agency_name,work_minutes:0,travel_minutes:0};
      totals.set(key,bucket);
    }
    bucket.work_minutes += row.work_minutes;
    bucket.travel_minutes += row.travel_minutes;
  }
  return [...totals.values()].sort((a,b)=>a.project_name.localeCompare(b.project_name,'nl')||a.worker_name.localeCompare(b.worker_name,'nl'));
}
async function currentRates(db,user,today) {
  return db.all(`SELECT h.user_id,h.agency_id,h.from_day AS assignment_from,a.name AS agency_name,t.from_day,t.cents
    FROM bemiddelaar_historie h JOIN gebruikers u ON u.id=h.user_id JOIN bemiddelaars a ON a.id=h.agency_id
    LEFT JOIN uurtarieven t ON t.user_id=h.user_id AND t.agency_id=h.agency_id AND t.from_day=(
      SELECT MAX(rate.from_day) FROM uurtarieven rate WHERE rate.user_id=h.user_id AND rate.agency_id=h.agency_id
      AND rate.from_day BETWEEN h.from_day AND ?)
    WHERE u.role='worker' AND u.anonymized IS NULL AND (?=1 OR h.agency_id=?)
      AND h.from_day=(SELECT MAX(recent.from_day) FROM bemiddelaar_historie recent WHERE recent.user_id=h.user_id AND recent.from_day<=?)`,
    today,+(user.role==='admin'),user.agency,today);
}
export async function hourlyRateSchedule(db,user,id) {
  signedIn(user);
  if (user.role!=='admin'&&user.role!=='agency') fail(403,'Alleen beheerders en bemiddelaars kunnen uurtarieven inzien.');
  const today=dateNow();
  const rates=await db.all(`WITH assignment AS (
      SELECT h.*, (SELECT MIN(later.from_day) FROM bemiddelaar_historie later
        WHERE later.user_id=h.user_id AND later.from_day>h.from_day) AS next_day
      FROM bemiddelaar_historie h JOIN gebruikers u ON u.id=h.user_id
      WHERE u.id=? AND u.role='worker' AND u.anonymized IS NULL
        AND h.from_day=(SELECT MAX(next.from_day) FROM bemiddelaar_historie next WHERE next.user_id=h.user_id AND next.from_day<=?)
        AND (?=1 OR h.agency_id=?)
    )
    SELECT h.agency_id,h.from_day AS assignment_from,h.next_day,r.from_day,r.cents
    FROM assignment h LEFT JOIN uurtarieven r ON r.user_id=h.user_id AND r.agency_id=h.agency_id
      AND r.from_day>=h.from_day AND (h.next_day IS NULL OR r.from_day<h.next_day)
    ORDER BY r.from_day DESC`,clean(id,100),today,+(user.role==='admin'),user.agency);
  if (!rates.length) fail(403,'Je hebt geen toegang tot het huidige tarief van deze zzp’er.');
  const {agency_id,assignment_from,next_day}=rates[0];
  return {agency_id,assignment_from,next_day,rates:rates.filter(r=>r.from_day).map(({from_day,cents})=>({from_day,cents}))};
}
export async function saveHourlyRate(db,user,body) {
  signedIn(user);
  if (user.role!=='admin'&&user.role!=='agency') fail(403,'Alleen beheerders en bemiddelaars kunnen uurtarieven instellen.');
  const id=clean(body.user,100),agency=clean(body.agency,100),from=body.from_day,today=dateNow();
  if (user.role==='agency'&&user.agency!==agency) fail(403,'Je kunt alleen tarieven voor je eigen zzp’ers aanpassen.');
  if (!isDay(from)) fail(400,'Kies een geldige ingangsdatum.');
  const cents=body.cents===null?null:number(body.cents,0,10_000_000,'Vul een geldig uurtarief met maximaal twee decimalen in.',true);
  const authorized=`SELECT 1 FROM gebruikers u JOIN bemiddelaar_historie h ON h.user_id=u.id
    WHERE u.id=? AND u.role='worker' AND u.anonymized IS NULL AND h.agency_id=?
    AND h.from_day<=? AND h.from_day=(SELECT MAX(recent.from_day) FROM bemiddelaar_historie recent WHERE recent.user_id=u.id AND recent.from_day<=?)
    AND h.from_day=(SELECT MAX(effective.from_day) FROM bemiddelaar_historie effective WHERE effective.user_id=u.id AND effective.from_day<=?)`;
  const scope=[id,agency,from,today,from];
  const prior=`SELECT json_object('agency_id',agency_id,'from_day',from_day,'cents',cents)
    FROM uurtarieven WHERE user_id=? AND agency_id=? AND from_day=?`;
  const [,write]=await db.batch([
    db.prepare(`INSERT INTO auditlog SELECT ?,?,?,?,(${prior}),json_object('agency_id',?,'from_day',?,'cents',?),?
      WHERE EXISTS (${authorized}) AND NOT EXISTS(SELECT 1 FROM uurtarieven WHERE user_id=? AND agency_id=? AND from_day=? AND cents IS ?)`,
      guid(),user.id,'Uurtarief gewijzigd',id,id,agency,from,agency,from,cents,Date.now(),...scope,id,agency,from,cents),
    db.prepare(`INSERT INTO uurtarieven (user_id,agency_id,from_day,cents) SELECT ?,?,?,? WHERE EXISTS (${authorized})
      ON CONFLICT(user_id,agency_id,from_day) DO UPDATE SET cents=excluded.cents`,id,agency,from,cents,...scope)
  ]);
  if (!write.meta.changes) fail(403,'Deze zzp’er is op de gekozen datum niet aan deze bemiddelaar gekoppeld. Kies een datum binnen de huidige koppeling.');
  return {ok:true};
}
export async function dashboard(db,user,week) {
  signedIn(user);
  if (user.role === 'worker') fail(403,'Dit overzicht is voor beheerders en bemiddelaars.');
  const today=dateNow();
  const day = week && isDay(week) ? monday(week) : monday(today);
  const admin = user.role === 'admin';
  const agency = user.agency;
  const [agencies, workers, projects, records, notices, unread, accounts, assignments, invoices, weeks, corrections, changes,rates] = await Promise.all([
    admin ? db.all('SELECT '+agencyColumns+' FROM bemiddelaars ORDER BY name') : db.all('SELECT '+agencyColumns+' FROM bemiddelaars WHERE id=?',agency),
    admin ? db.all(`SELECT ${userColumns} FROM gebruikers u WHERE role='worker' ORDER BY name`)
      : db.all(`SELECT u.id,u.name,u.active FROM gebruikers u WHERE u.role='worker' AND (
        EXISTS(SELECT 1 FROM bemiddelaar_historie h WHERE h.user_id=u.id AND h.agency_id=? AND h.from_day<=?
        AND NOT EXISTS(SELECT 1 FROM bemiddelaar_historie later WHERE later.user_id=h.user_id AND later.from_day>h.from_day AND later.from_day<=?))
        OR EXISTS (SELECT 1 FROM registraties r WHERE r.user_id=u.id AND r.agency_id=? AND r.work_day BETWEEN ? AND ?)
      ) ORDER BY name`,agency,addDays(day,6),day,agency,day,addDays(day,6)),
    admin ? db.all('SELECT '+projectColumns+' FROM projecten ORDER BY name')
      : db.all(`SELECT DISTINCT p.id,p.name,p.street,p.number,p.zip,p.city,p.lat,p.lng,p.radius,p.active FROM projecten p JOIN registraties r ON r.project_id=p.id WHERE r.agency_id=? AND r.work_day BETWEEN ? AND ? ORDER BY p.name`,agency,day,addDays(day,6)),
    db.all(`SELECT r.id,r.user_id,r.agency_id,r.project_id,r.work_day,r.demo,
        r.start_server,r.start_device,r.start_address,r.start_distance,r.start_outside,r.start_drift,
        r.stop_server,r.stop_device,r.stop_address,r.stop_distance,r.stop_outside,r.stop_drift,
        r.planning_projects,CASE WHEN ?=1 THEN r.planning_reason END AS planning_reason,
        CASE WHEN NOT r.auto_closed OR r.auto_confirmed IS NOT NULL THEN coalesce(c.minutes,r.work_minutes) END AS work_minutes,
        c.start_at AS corrected_start,c.stop_at AS corrected_stop,COALESCE(t.minutes,0) AS travel_minutes,t.simulated AS travel_demo,
        r.auto_closed,r.auto_confirmed,EXISTS(SELECT 1 FROM correcties pending WHERE pending.registration_id=r.id AND pending.status='open') AS pending_correction,
        p.name AS project_name,u.name AS worker_name,a.name AS agency_name,rate.cents AS rate_cents
      FROM registraties r JOIN projecten p ON p.id=r.project_id JOIN gebruikers u ON u.id=r.user_id
      LEFT JOIN bemiddelaars a ON a.id=r.agency_id
      LEFT JOIN reisvergoedingen t ON t.registration_id=r.id
      LEFT JOIN correcties c ON c.id=(SELECT id FROM correcties WHERE registration_id=r.id AND status='approved' ORDER BY decided DESC,id DESC LIMIT 1)
      LEFT JOIN uurtarieven rate ON rate.user_id=r.user_id AND rate.agency_id=r.agency_id AND rate.from_day=(
        SELECT MAX(t.from_day) FROM uurtarieven t WHERE t.user_id=r.user_id AND t.agency_id=r.agency_id AND t.from_day<=r.work_day
        AND t.from_day>=COALESCE((SELECT MAX(h.from_day) FROM bemiddelaar_historie h WHERE h.user_id=r.user_id
          AND h.agency_id=r.agency_id AND h.from_day<=r.work_day),'0001-01-01'))
      WHERE r.work_day BETWEEN ? AND ? AND (?=1 OR r.agency_id=?) ORDER BY r.start_device DESC`,+admin,day,addDays(day,6),+admin,agency),
    admin ? db.all(`SELECT n.*,r.demo,u.name AS worker_name,a.name AS agency_name,
        CASE WHEN n.type='start' THEN r.start_address ELSE r.stop_address END AS event_address,
        CASE WHEN n.type='start' THEN r.start_lat ELSE r.stop_lat END AS event_lat,
        CASE WHEN n.type='start' THEN r.start_lng ELSE r.stop_lng END AS event_lng,
        (g.at IS NOT NULL) AS seen
      FROM meldingen n JOIN registraties r ON r.id=n.registration_id JOIN gebruikers u ON u.id=r.user_id
      LEFT JOIN bemiddelaars a ON a.id=r.agency_id LEFT JOIN meldingen_gelezen g ON g.notification_id=n.id AND g.user_id=?
      ORDER BY n.event_time DESC LIMIT 150`,user.id) : [],
    admin ? db.first('SELECT count(*) AS total FROM meldingen n WHERE NOT EXISTS (SELECT 1 FROM meldingen_gelezen g WHERE g.notification_id=n.id AND g.user_id=?)',user.id) : {total:0},
    admin ? db.all("SELECT id,name,email,agency,active FROM gebruikers WHERE role='agency' AND anonymized IS NULL ORDER BY email") : [],
    admin ? db.all('SELECT h.*,a.name AS name FROM bemiddelaar_historie h JOIN bemiddelaars a ON h.agency_id=a.id ORDER BY h.from_day DESC') : [],
    db.all('SELECT agency_id,user_id,minutes FROM gefactureerde_uren WHERE week=? AND (?=1 OR agency_id=?)',day,+admin,agency),
    db.all('SELECT w.*,a.name FROM weekaftekeningen w JOIN bemiddelaars a ON a.id=w.agency_id WHERE w.week=? AND (?=1 OR w.agency_id=?)',day,+admin,agency),
    admin ? db.all("SELECT c.*,r.work_day,r.start_device,r.stop_device,u.name AS worker_name,p.name AS project_name,who.name AS decided_by FROM correcties c JOIN registraties r ON r.id=c.registration_id JOIN gebruikers u ON u.id=c.user_id JOIN projecten p ON p.id=r.project_id LEFT JOIN gebruikers who ON who.id=c.actor WHERE c.status='open' OR r.work_day BETWEEN ? AND ? ORDER BY c.created DESC LIMIT 300",day,addDays(day,6)) : [],
    admin ? db.all("SELECT h.valid_from,u.name FROM huisadressen h JOIN gebruikers u ON u.id=h.user_id WHERE EXISTS(SELECT 1 FROM huisadressen previous WHERE previous.user_id=h.user_id AND previous.valid_from<h.valid_from) AND h.valid_from BETWEEN ? AND ?",Date.parse(addDays(day,-1)),Date.parse(addDays(day,7))) : [],
    currentRates(db,user,today)
  ]);
  return {week:day,agencies,workers,projects,records,projectHours:projectHours(records),rates,notices,unread:unread.total,accounts,assignments,invoices,weeks,corrections,changes:changes.filter(r=>dayAt(r.valid_from)>=day&&dayAt(r.valid_from)<=addDays(day,6))};
}
export async function saveProject(db,user,body) {
  signedIn(user,'admin');
  const id=clean(body.id,100);
  const prior=id?await db.first('SELECT '+projectColumns+' FROM projecten WHERE id=?',id):null;
  if (id && !prior) fail(404,'Dit project bestaat niet meer.');
  const item = {id:id||guid(),name:clean(body.name),street:clean(body.street),number:clean(body.number,16),
    zip:clean(body.zip,10).toUpperCase().replace(/^(\d{4})\s*([A-Z]{2})$/,'$1 $2'),city:clean(body.city),lat:number(body.lat,-90,90,'Plaats de projectpin op de kaart.'),
    lng:number(body.lng,-180,180,'Plaats de projectpin op de kaart.'),radius:number(body.radius,1,50_000,'Kies een hele straal tussen 1 en 50.000 meter.',true),
    from_day:body.from_day,to_day:body.to_day||null,active:body.active===false?0:1};
  if (!item.name || !item.street || !item.number || !/^\d{4} [A-Z]{2}$/.test(item.zip) || !item.city) fail(400,'Vul de projectnaam en het volledige Nederlandse adres in.');
  if (!isDay(item.from_day) || (item.to_day && (!isDay(item.to_day) || item.from_day > item.to_day))) fail(400,'Controleer de geldigheidsdatums.');
  await db.batch([db.prepare(`INSERT INTO projecten VALUES (?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    name=excluded.name,street=excluded.street,number=excluded.number,zip=excluded.zip,city=excluded.city,
    lat=excluded.lat,lng=excluded.lng,radius=excluded.radius,from_day=excluded.from_day,to_day=excluded.to_day,active=excluded.active`, ...Object.values(item)),
    audit(db,user.id,prior?'Project gewijzigd':'Project toegevoegd',item.id,prior,item)]);
  return {project:item};
}
export async function saveAgency(db,user,body,dashboardDirectory=false) {
  signedIn(user,'admin');
  const id=clean(body.id,100);
  const prior=id?await db.first('SELECT '+agencyColumns+' FROM bemiddelaars WHERE id=?',id):null;
  if (id && !prior) fail(404,'Deze bemiddelaar bestaat niet meer.');
  const item={id:id||guid(),name:clean(body.name),kvk:clean(body.kvk,20),contact:clean(body.contact)};
  if (!item.name || !item.contact || !/^\d{8}$/.test(item.kvk)) fail(400,'Vul bedrijfsnaam, contactpersoon en een KvK-nummer van acht cijfers in.');
  const emails=[...new Set(clean(body.emails,1600).split(/[\n,;]+/).filter(value=>value.trim()).map(email))];
  if (emails.length > 12) fail(400,'Voeg maximaal twaalf inlogadressen per bemiddelaar toe.');
  const existing = id ? await db.all("SELECT id,email,active FROM gebruikers WHERE role='agency' AND agency=? AND anonymized IS NULL",id) : [];
  const statements=[db.prepare(`INSERT INTO bemiddelaars VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    name=excluded.name,kvk=excluded.kvk,contact=excluded.contact`, ...Object.values(item)),
    audit(db,user.id,prior?'Bemiddelaar gewijzigd':'Bemiddelaar toegevoegd',item.id,prior&&{...prior,emails:existing.filter(account=>account.active).map(account=>account.email)},{...item,emails})];
  for (const account of dashboardDirectory?[]:existing) {
    const active=+emails.includes(account.email);
    if (active === account.active) continue;
    statements.push(db.prepare('UPDATE gebruikers SET active=? WHERE id=?',active,account.id));
    if (!active) {
      statements.push(db.prepare('DELETE FROM sessies WHERE user_id=?',account.id));
      statements.push(db.prepare('DELETE FROM inloglinks WHERE user_id=?',account.id));
    }
  }
  for (const mail of dashboardDirectory?[]:emails) {
    if (existing.some(account=>account.email===mail)) continue;
    statements.push(db.prepare("INSERT INTO gebruikers (id,role,name,email,agency) VALUES (?,'agency',?,?,?)",guid(),item.contact,mail,item.id));
  }
  try { await db.batch(statements); }
  catch (error) { if (duplicates(error)) fail(409,'Dit KvK-nummer of e-mailadres is al in gebruik.'); throw error; }
  return {agency:item};
}
export async function saveWorker(db,user,body) {
  signedIn(user,'admin');
  const id=clean(body.id,100);
  const prior=id?await db.first("SELECT * FROM gebruikers WHERE id=? AND role='worker' AND anonymized IS NULL",id):null;
  if (id && !prior) fail(404,'Deze zzp’er bestaat niet meer.');
  const name=clean(body.name);
  const phone=clean(body.phone,30);
  if (!name || !/^\+?[\d ()-]{8,24}$/.test(phone)) fail(400,'Vul naam en een mobiel nummer in.');
  const mail=email(body.email);
  const workerId=id||guid();
  const from=body.from_day;
  const agency=clean(body.agency,100);
  const history=await db.all('SELECT * FROM bemiddelaar_historie WHERE user_id=? ORDER BY from_day DESC',workerId);
  const latest=history[0];
  const changing=!prior || agency!==latest?.agency_id || (isDay(from) && from!==latest?.from_day);
  if (changing && (!isDay(from) || (prior && from < dateNow()) || !await db.first('SELECT id FROM bemiddelaars WHERE id=?',agency))) fail(400,'Kies een bemiddelaar en een geldige ingangsdatum vanaf vandaag.');
  const active=body.active===false?0:1;
  const current=changing && from<=dateNow() ? agency : prior?.agency || agency;
  const statements=[
    db.prepare(`INSERT INTO gebruikers (id,role,name,email,phone,agency,active) VALUES (?,'worker',?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,phone=excluded.phone,agency=excluded.agency,active=excluded.active`,workerId,name,mail,phone,current,active),
    audit(db,user.id,prior?'Zzp’er gewijzigd':'Zzp’er toegevoegd',workerId,logUser(prior),{name,email:mail,phone,active:!!active})
  ];
  if (['company','businessAddress','kvk'].some(key=>Object.hasOwn(body,key))){
    const business=updateBusinessDetails(body,prior?.business);
    statements.push(db.prepare('UPDATE gebruikers SET business=? WHERE id=?',business,workerId));
  }
  if (changing) {
    statements.push(db.prepare(`INSERT INTO bemiddelaar_historie VALUES (?,?,?) ON CONFLICT(user_id,from_day) DO UPDATE SET agency_id=excluded.agency_id`,workerId,agency,from));
    statements.push(audit(db,user.id,'Bemiddelaar gekoppeld',workerId,latest,{agency,from_day:from}));
  }
  if (!active || (prior && prior.email!==mail)) {
    statements.push(db.prepare('DELETE FROM sessies WHERE user_id=?',workerId));
    statements.push(db.prepare('DELETE FROM inloglinks WHERE user_id=?',workerId));
  }
  try { await db.batch(statements); }
  catch (error) { if (duplicates(error)) fail(409,'Dit e-mailadres is al in gebruik.'); throw error; }
  return {id:workerId};
}
export async function anonymize(db,user,body) {
  signedIn(user,'admin');
  const id=clean(body.id,100);
  if (!await db.first("SELECT id FROM gebruikers WHERE id=? AND role='worker' AND anonymized IS NULL",id)) fail(404,'Deze zzp’er bestaat niet meer.');
  if (await db.first('SELECT id FROM registraties WHERE user_id=? AND stop_server IS NULL',id)) fail(409,'Sluit de open registratie af vóór anonimiseren.');
  await db.batch([
    db.prepare("UPDATE gebruikers SET name='Geanonimiseerde zzp’er',email=NULL,phone=NULL,password=NULL,consent=NULL,business=NULL,active=0,anonymized=? WHERE id=?",Date.now(),id),
    db.prepare('DELETE FROM sessies WHERE user_id=?',id),
    db.prepare('DELETE FROM inloglinks WHERE user_id=?',id),
    db.prepare('DELETE FROM huisadressen WHERE user_id=?',id),
    db.prepare('DELETE FROM project_handtekeningen WHERE user_id=?',id),
    db.prepare('DELETE FROM overeenkomst_handtekeningen WHERE user_id=?',id),
    db.prepare('DELETE FROM pushabonnementen WHERE user_id=?',id),
    db.prepare('DELETE FROM planning_meldingen WHERE user_id=?',id),
    db.prepare('DELETE FROM planning_voorkeuren WHERE user_id=?',id),
    db.prepare('UPDATE registraties SET planning_reason=NULL WHERE user_id=?',id),
    db.prepare('UPDATE auditlog SET old=NULL,value=NULL WHERE target=?',id),
    db.prepare(`UPDATE registraties SET start_lat=NULL,start_lng=NULL,start_accuracy=NULL,start_address=NULL,
      stop_lat=NULL,stop_lng=NULL,stop_accuracy=NULL,stop_address=NULL WHERE user_id=?`,id),
    audit(db,user.id,'Zzp’er geanonimiseerd',id)
  ]);
  return {ok:true};
}
export async function invite(db,request,env,user,body) {
  signedIn(user,'admin');
  const account=await db.first("SELECT id,email FROM gebruikers WHERE id=? AND active=1 AND role IN ('worker','agency')",clean(body.id,100));
  if (!account?.email) fail(404,'Dit actieve account is niet gevonden.');
  if (env.DEMO_MODE === '1' && account.email.endsWith('.invalid')) fail(422,'Dit voorbeeldadres kan geen e-mail ontvangen.');
  await sendLink(db,request,env,account,'invite');
  await db.batch([audit(db,user.id,'Uitnodiging verstuurd',account.id)]);
  return {ok:true};
}
export async function updatePassword(db,user,body) {
  signedIn(user);
  if (user.role === 'worker' || user.demo) fail(403,'Dit account gebruikt geen wachtwoord.');
  await db.batch([db.prepare('UPDATE gebruikers SET password=? WHERE id=?',await secretHash(pwValue(body.password)),user.id),
    db.prepare('DELETE FROM sessies WHERE user_id=? AND digest<>?',user.id,user.digest),
    audit(db,user.id,'Wachtwoord ingesteld',user.id)]);
  return {ok:true};
}
export async function retention(db) {
  const now = Date.now();
  const stamp = await db.first("SELECT value FROM instellingen WHERE key='retention'");
  if (stamp?.value === dayAt(now)) return;
  const limit = new Date(now);
  limit.setUTCMonth(limit.getUTCMonth()-12);
  const hoursLimit = new Date(now);
  hoursLimit.setUTCFullYear(hoursLimit.getUTCFullYear()-7);
  const cutoff = limit.getTime();
  const day = dayAt(hoursLimit);
  const old = 'SELECT id FROM registraties WHERE work_day<? AND stop_server IS NOT NULL';
  await db.batch([
    db.prepare('UPDATE registraties SET start_lat=NULL,start_lng=NULL,start_accuracy=NULL WHERE start_device<? AND start_lat IS NOT NULL',cutoff),
    db.prepare('UPDATE registraties SET stop_lat=NULL,stop_lng=NULL,stop_accuracy=NULL WHERE stop_device<? AND stop_lat IS NOT NULL',cutoff),
    db.prepare(`DELETE FROM meldingen_gelezen WHERE notification_id IN (SELECT id FROM meldingen WHERE registration_id IN (${old}))`,day),
    db.prepare(`DELETE FROM meldingen WHERE registration_id IN (${old})`,day),
    db.prepare(`DELETE FROM klokacties WHERE registration_id IN (${old})`,day),
    db.prepare('DELETE FROM registraties WHERE work_day<? AND stop_server IS NOT NULL',day),
    db.prepare('DELETE FROM sessies WHERE expires<=?',now),
    db.prepare('DELETE FROM inloglinks WHERE expires<=?',now),
    db.prepare('DELETE FROM verzoeklimieten WHERE expires<=?',now-DAY),
    db.prepare("INSERT INTO instellingen VALUES ('retention',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",dayAt(now))
  ]);
}
