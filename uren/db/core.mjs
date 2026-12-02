export const DAY = 86_400_000;
export const MINUTE = 60_000;
const amsterdam = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Amsterdam', year:'numeric', month:'2-digit', day:'2-digit'});
export const dayAt = value => amsterdam.format(new Date(value));
export const addDays = (day, count) => new Date(Date.parse(day) + count * DAY).toISOString().slice(0, 10);
export function monday(day) {
  const weekday = new Date(day).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}
export function fail(status, message, details) {
  throw Object.assign(new Error(message), {status, details});
}
export const clean = (value, max = 150) => typeof value === 'string' ? value.trim().slice(0, max) : '';
export function isDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
export function email(value) {
  const result = clean(value, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) fail(400, 'Vul een geldig e-mailadres in.');
  return result;
}
export function number(value, min, max, message = 'Controleer de getallen.', integer = false) {
  if (value === '' || value == null || !['number','string'].includes(typeof value)) fail(400, message);
  const result = Number(value);
  if (!Number.isFinite(result) || result < min || result > max || (integer && !Number.isInteger(result))) fail(400, message);
  return result;
}
export function distance(aLat, aLng, bLat, bLng) {
  const radians = n => n * Math.PI / 180;
  const h = Math.sin(radians(bLat - aLat) / 2) ** 2 +
    Math.cos(radians(aLat)) * Math.cos(radians(bLat)) * Math.sin(radians(bLng - aLng) / 2) ** 2;
  return Math.round(12_742_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}
export const address = p => [p.street + ' ' + p.number, [p.zip, p.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
export const projectColumns = 'id,name,street,number,zip,city,lat,lng,radius,from_day,to_day,active';
export const userColumns = 'u.id,u.role,u.name,u.email,u.phone,u.agency,u.active,u.consent,u.anonymized,u.business';
export const database = DB => {
  const prepare = (sql, ...args) => DB.prepare(sql).bind(...args);
  return {
    prepare, first: (sql, ...args) => prepare(sql, ...args).first(),
    all: async (sql, ...args) => (await prepare(sql, ...args).all()).results,
    run: (sql, ...args) => prepare(sql, ...args).run(),
    batch: statements => DB.batch(statements)
  };
};
export const guid = () => crypto.randomUUID();
export const hex = buffer => Array.from(new Uint8Array(buffer), n => n.toString(16).padStart(2,'0')).join('');
export const token = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export const digest = async text => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
export async function secretHash(value, salt = token().slice(0,32), iterations = 100_000) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(value), 'PBKDF2', false, ['deriveBits']);
  const bytes = await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:new TextEncoder().encode(salt),iterations}, key, 256);
  return salt + ':' + hex(bytes);
}
export async function matches(value, stored, iterations = 100_000) {
  const expected = stored || '00000000000000000000000000000000:' + '0'.repeat(64);
  const calculated = await secretHash(value, expected.split(':')[0], iterations);
  let difference = 0;
  for (let index = 0; index < calculated.length; index++) difference |= calculated.charCodeAt(index) ^ expected.charCodeAt(index);
  return !!stored && difference === 0;
}
export function audit(db, actor, action, target, old = null, value = null) {
  const encode = data => data == null ? null : JSON.stringify(data);
  return db.prepare('INSERT INTO auditlog VALUES (?,?,?,?,?,?,?)', guid(), actor, action, target, encode(old), encode(value), Date.now());
}
export const DEMO_WORKERS = [
  {id:'worker-daan',name:'Daan van Dijk',email:'daan@voorbeeld.invalid',phone:'0610000001',agency:'agency-noord'},
  {id:'worker-milan',name:'Milan de Vries',email:'milan@voorbeeld.invalid',phone:'0610000002',agency:'agency-noord'},
  {id:'worker-sem',name:'Sem Bakker',email:'sem@voorbeeld.invalid',phone:'0610000003',agency:'agency-vak'},
  {id:'worker-youssef',name:'Youssef El Amrani',email:'youssef@voorbeeld.invalid',phone:'0610000004',agency:'agency-vak'}
];
export const DEMO_ACCOUNTS = [
  {id:'demo-admin',name:'Sophie Meijer',role:'admin',email:'beheer@voorbeeld.invalid'},
  {id:'demo-agency',name:'Lisa Smit',role:'agency',email:'lisa@voorbeeld.invalid',agency:'agency-noord'},
  {id:'demo-agency-vak',name:'Jeroen Bos',role:'agency',email:'jeroen@voorbeeld.invalid',agency:'agency-vak'},
  ...DEMO_WORKERS.map(worker => ({...worker, role:'worker'}))
];
export async function initialize(db, env) {
  const key = env.DEMO_MODE === '1' ? 'demo_seeded' : 'initialized';
  if (await db.first('SELECT 1 FROM instellingen WHERE key=?', key)) return;
  const p = db.prepare;
  const statements = [p("INSERT OR IGNORE INTO instellingen VALUES (?, '1')", key)];
  if (env.DEMO_MODE === '1') {
    const existing = await db.first("SELECT 1 FROM instellingen WHERE key='initialized'");
    if (existing) fail(503, 'De demomodus vereist een aparte database.');
    const agencies = [['agency-noord','Noord Bouwpartners','00000001','Lisa Smit'],['agency-vak','Vakwerk Nederland','00000002','Jeroen Bos']];
    const projects = [
      ['project-werf','De Nieuwe Werf','Veilinghavenkade','59','3521 AV','Utrecht',52.081425,5.10552,500],
      ['project-kade','Kade 38','Wilhelminakade','137','3072 AP','Rotterdam',51.906461,4.48958,500],
      ['project-park','Parkzicht','Turfmarkt','147','2511 DP','Den Haag',52.078066,4.321159,500]
    ];
    statements.push(...agencies.map(row => p('INSERT OR IGNORE INTO bemiddelaars VALUES (?,?,?,?)', ...row)));
    statements.push(...DEMO_ACCOUNTS.map(u => p('INSERT OR IGNORE INTO gebruikers (id,role,name,email,phone,agency) VALUES (?,?,?,?,?,?)',u.id,u.role,u.name,u.email,u.phone || null,u.agency || null)));
    statements.push(...DEMO_WORKERS.map(u => p('INSERT OR IGNORE INTO bemiddelaar_historie VALUES (?,?,?)',u.id,u.agency,'2020-01-01')));
    statements.push(...projects.map(project => p('INSERT OR IGNORE INTO projecten VALUES (?,?,?,?,?,?,?,?,?,?,NULL,1)', ...project,'2020-01-01')));
    const currentWeek = monday(dayAt(Date.now()));
    const daysInWeek = Math.max(1, Math.min(5, Math.round((Date.parse(dayAt(Date.now())) - Date.parse(currentWeek)) / DAY)));
    for (const [workerIndex, worker] of DEMO_WORKERS.entries()) {
      for (const weekOffset of [-7, 0]) {
        for (let d = 0; d < (weekOffset ? 5 : daysInWeek); d++) {
          const day = addDays(currentWeek, weekOffset + d);
          const project = projects[(d + workerIndex) % projects.length];
          const id = 'seed-' + workerIndex + '-' + day;
          const outside = d === 1 && workerIndex < 2;
          const drift = d === 2 && workerIndex === 2;
          const start = Date.parse(day + 'T07:00:00Z') + workerIndex * 5 * MINUTE;
          const work = [480, 450, 465, 420, 480][(d + workerIndex) % 5];
          const stop = start + (work + 30) * MINUTE;
          const where = [project[2] + ' ' + project[3], project[4] + ' ' + project[5]].join(', ');
          statements.push(p(`INSERT OR IGNORE INTO registraties (id,user_id,project_id,agency_id,work_day,demo,start_server,start_device,start_lat,start_lng,start_accuracy,start_address,start_distance,start_outside,start_drift,stop_server,stop_device,stop_lat,stop_lng,stop_accuracy,stop_address,stop_distance,stop_outside,stop_drift,break_minutes,work_minutes) VALUES (?,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
            id,worker.id,project[0],worker.agency,day,start,start-(drift?12*MINUTE:0),project[6]+(outside?.008:.0003),project[7],9,outside?'Voorbeeldlocatie buiten de bouwplaats':where,outside?890:33,+outside,+drift,stop,stop,project[6]+.00018,project[7],11,where,20,0,0,30,work));
          if (outside) statements.push(p('INSERT OR IGNORE INTO meldingen VALUES (?,?,?,?,?,?,?,?,?)','notice-'+id,id,'start',start,project[1],where,project[6],project[7],890));
        }
      }
    }
  } else {
    if (await db.first("SELECT 1 FROM instellingen WHERE key='demo_seeded'")) fail(503, 'Gebruik een aparte database voor productie.');
    if (!env.ADMIN_EMAIL || !env.APP_URL) fail(503, 'De beheerder en het appadres moeten worden ingesteld.');
    statements.push(p("INSERT OR IGNORE INTO gebruikers (id,role,name,email) VALUES ('msgroup-admin','admin',?,?)", clean(env.ADMIN_NAME) || 'MSGroup Beheer',email(env.ADMIN_EMAIL)));
  }
  await db.batch(statements);
}
