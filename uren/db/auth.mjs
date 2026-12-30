import { DAY, MINUTE, audit, clean, digest, email, fail, guid, matches, secretHash, token, userColumns } from './core.mjs';

const COOKIE = 'ms_session';
const PIN_TTL = 30 * MINUTE;
const sessionCookie = (request, value, age) => COOKIE + '=' + value + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + (new URL(request.url).protocol === 'https:' ? '; Secure' : '');
export function ownerFor(request, env) {
  if (env.DEMO_MODE !== '1') return null;
  return env.LOCAL_PREVIEW === '1' ? 'local-preview' : request.headers.get('oai-authenticated-user-id');
}
export async function authContext(db, request, env) {
  const raw = request.headers.get('cookie')?.split(';').map(cookie => cookie.trim()).find(cookie => cookie.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  if (!/^[a-f0-9]{64}$/.test(raw || '')) return null;
  const key = await digest(raw);
  const user = await db.first(`SELECT ${userColumns},s.digest,s.expires,s.pin,s.unlocked_until,s.failed,s.retry_after,s.demo,s.owner
    FROM sessies s JOIN gebruikers u ON u.id=s.user_id WHERE s.digest=? AND s.expires>? AND u.active=1`, key,Date.now());
  if (!user || (user.demo && user.owner !== ownerFor(request, env)) || (!user.demo && env.DEMO_MODE === '1')) return null;
  return user;
}
export function signedIn(user, role) {
  if (!user) fail(401, 'Log in om verder te gaan.');
  if (user.role === 'worker' && (!user.pin || user.unlocked_until <= Date.now())) fail(423, 'Ontgrendel de app met je pincode.');
  if (role && user.role !== role) fail(403, 'Je hebt geen toegang tot deze actie.');
  return user;
}
export function profile(user) {
  if (!user) return null;
  return {id:user.id,role:user.role,name:user.name,email:user.email,phone:user.phone,agency:user.agency,
    ...(user.rights?{rights:user.rights}:{}),
    ...(user.role==='worker'&&user.unlocked_until>Date.now()?{business:user.business?JSON.parse(user.business):null}:{}),
    consent:!!user.consent,demo:!!user.demo,needsPin:user.role === 'worker' && !user.pin,
    locked:user.role === 'worker' && !!user.pin && user.unlocked_until <= Date.now(), expires:user.expires,
    unlockedUntil:user.unlocked_until};
}
export async function limit(db, key, max, ttl = 15 * MINUTE) {
  const now = Date.now();
  const result = await db.first(`INSERT INTO verzoeklimieten VALUES (?,1,?)
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN expires<=? THEN 1 ELSE count+1 END, expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END RETURNING count`, key,now+ttl,now,now);
  if (result.count > max) fail(429, 'Te veel pogingen. Probeer het later opnieuw.');
}
async function createSession(db, request, user, owner) {
  const age = user.role === 'worker' ? 90 * DAY : 12 * 60 * MINUTE;
  const raw = token();
  const key = await digest(raw);
  const expires = Date.now() + age;
  await db.batch([db.prepare('INSERT INTO sessies (digest,user_id,expires,demo,owner) VALUES (?,?,?,?,?)', key,user.id,expires,+!!owner,owner),
    audit(db,user.id,'Ingelogd',user.id)]);
  return {value:{user:profile({...user,demo:!!owner,expires})},cookie:sessionCookie(request,raw,age/1000)};
}
export async function demoLogin(db, request, env, body) {
  const owner = ownerFor(request,env);
  if (!owner) fail(403, 'Voorbeeldaccounts zijn alleen beschikbaar in de besloten testomgeving.');
  await limit(db,'demo:'+owner,45);
  const user = await db.first('SELECT * FROM gebruikers WHERE id=? AND active=1 AND email LIKE ?',clean(body.id,50),'%@voorbeeld.invalid');
  if (!user) fail(404, 'Dit voorbeeldaccount is niet beschikbaar.');
  return createSession(db,request,user,owner);
}
export async function passwordLogin(db, request, env, body) {
  if (env.DEMO_MODE === '1') fail(503, 'Gebruik een voorbeeldaccount om te testen.');
  const account = email(body.email);
  await limit(db,'login-ip:'+ (request.headers.get('cf-connecting-ip') || 'local'),40);
  await limit(db,'login:'+account,8);
  const user = await db.first("SELECT * FROM gebruikers WHERE email=? AND active=1 AND role IN ('admin','agency')",account);
  if (!await matches(clean(body.password,200), user?.password)) fail(401, 'De inloggegevens kloppen niet.');
  return createSession(db,request,user,null);
}
export async function sendLink(db, request, env, user, purpose) {
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) fail(503, 'E-mailverzending is nog niet ingesteld.');
  const raw = token();
  const key = await digest(raw);
  const duration = purpose === 'invite' ? 7 * DAY : 15 * MINUTE;
  await db.run('INSERT INTO inloglinks (digest,user_id,expires,purpose) VALUES (?,?,?,?)',key,user.id,Date.now()+duration,purpose);
  const base = new URL(env.APP_URL || request.url).origin;
  const link = base + '/#inloggen=' + raw;
  const message = purpose === 'invite' ? 'Je bent uitgenodigd voor MSGroup Urenregistratie. Open deze link om in te loggen. Op je telefoon vind je daarna de installatie-uitleg.' : 'Open deze link om in te loggen bij MSGroup Urenregistratie. De link blijft 15 minuten geldig.';
  let sent;
  try {
    sent = await fetch('https://api.resend.com/emails', {method:'POST', headers:{authorization:'Bearer '+env.RESEND_API_KEY,'content-type':'application/json'},
      body:JSON.stringify({from:env.MAIL_FROM,to:[user.email],subject:purpose === 'invite' ? 'Uitnodiging voor MSGroup Urenregistratie' : 'Je inloglink voor MSGroup',text:message + '\n\n' + link}), signal:AbortSignal.timeout(7500)});
  } catch { /* Treat a provider timeout as a delivery failure. */ }
  if (!sent?.ok) {
    await db.run('DELETE FROM inloglinks WHERE digest=?',key);
    fail(502,'De e-mail kon niet worden verzonden. Probeer het later opnieuw.');
  }
}
export async function requestLink(db,request,env,body) {
  if (env.DEMO_MODE === '1') fail(503, 'Gebruik een voorbeeldaccount om te testen.');
  const account = email(body.email);
  await limit(db,'link-ip:'+(request.headers.get('cf-connecting-ip') || 'local'),30);
  await limit(db,'link:'+account,4);
  if (!env.RESEND_API_KEY || !env.MAIL_FROM) fail(503, 'E-mailverzending is nog niet ingesteld.');
  const user = await db.first('SELECT id,email FROM gebruikers WHERE email=? AND active=1',account);
  if (user) await sendLink(db,request,env,user,'login');
  return {message:'Als het e-mailadres bij ons bekend is, ontvang je een inloglink.'};
}
export async function redeemLink(db,request,env,body) {
  if (env.DEMO_MODE === '1') fail(403, 'Gebruik een voorbeeldaccount om te testen.');
  const raw = clean(body.token,128);
  if (!/^[a-f0-9]{64}$/.test(raw)) fail(400,'Deze inloglink is ongeldig.');
  const key = await digest(raw);
  const claim = guid();
  const result = await db.run('UPDATE inloglinks SET claim=? WHERE digest=? AND claim IS NULL AND expires>? AND EXISTS (SELECT 1 FROM gebruikers WHERE id=inloglinks.user_id AND active=1)',claim,key,Date.now());
  if (!result.meta.changes) fail(410,'Deze inloglink is verlopen of al gebruikt.');
  const user = await db.first('SELECT u.* FROM gebruikers u JOIN inloglinks l ON l.user_id=u.id WHERE l.digest=? AND l.claim=?',key,claim);
  return createSession(db,request,user,null);
}
export async function setPin(db,user,body) {
  if (!user || user.role !== 'worker') fail(403,'Er is geen zzp-sessie.');
  const pin = clean(body.pin,12);
  if (!/^\d{6}$/.test(pin)) fail(400,'Kies een pincode van zes cijfers.');
  const now = Date.now();
  if (user.retry_after > now) fail(429,'Te veel pogingen. Probeer het over 15 minuten opnieuw.');
  if (user.pin) {
    const allowed = await db.first(`UPDATE sessies SET failed=failed+1,retry_after=CASE WHEN failed>=4 THEN ? ELSE 0 END WHERE digest=? AND retry_after<=? RETURNING failed`,now+15*MINUTE,user.digest,now);
    if (!allowed) fail(429,'Te veel pogingen. Probeer het over 15 minuten opnieuw.');
    if (!await matches(pin,user.pin)) {
      if (allowed.failed >= 5) await db.run('UPDATE sessies SET failed=0 WHERE digest=?',user.digest);
      fail(401,allowed.failed >= 5 ? 'Te veel pogingen. Probeer het over 15 minuten opnieuw.' : 'De pincode is onjuist.');
    }
  }
  const hash = user.pin || await secretHash(pin);
  const until = now + PIN_TTL;
  const result = await db.run('UPDATE sessies SET pin=?,unlocked_until=?,failed=0,retry_after=0 WHERE digest=? AND pin IS ?',hash,until,user.digest,user.pin);
  if (!result.meta.changes) fail(409,'De pincode is al ingesteld. Laad de app opnieuw.');
  return {user:profile({...user,pin:hash,unlocked_until:until})};
}
export async function signOut(db,request,user) {
  if (user) await db.run('DELETE FROM sessies WHERE digest=?',user.digest);
  return {value:{ok:true},cookie:sessionCookie(request,'',0)};
}
