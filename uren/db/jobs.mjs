import { defaultMovePushDays } from './planning.mjs';
import { MINUTE, addDays, audit, clean, dayAt, fail, guid, monday, number } from './core.mjs';
import { signedIn } from './auth.mjs';
import { combineBytes, encode64 } from './formats.mjs';
import { claimDelivery, finishDelivery, reportSettings, sendMail, validTime, weeklyDelivery } from './reports.mjs';
import { computeTravel, policyTarget } from './travel.mjs';

export function pushReady(env){return !!(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY&&env.VAPID_SUBJECT);}
const jobText=new TextEncoder();
const web64=value=>encode64(value).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function unweb64(value){
  if(!/^[a-z0-9_-]+$/i.test(value))throw new Error('Ongeldige pushsleutel.');
  return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
}
const pushHost=/^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.mozilla\.org|([a-z0-9-]+\.)?push\.apple\.com|([a-z0-9-]+\.){0,4}notify\.windows\.com)$/i;
export async function setSubscription(db,user,b,remove){
  signedIn(user);
  const value=clean(b.endpoint,1700);
  if(remove){
    await db.batch([db.prepare('DELETE FROM pushabonnementen WHERE endpoint=? AND user_id=?',value,user.id),audit(db,user.id,'Pushmeldingen uitgeschakeld',user.id)]);
    return {ok:true};
  }
  let endpoint;
  try{endpoint=new URL(value);}catch{fail(400,'Ongeldig pushabonnement.');}
  if(endpoint.protocol!=='https:'||endpoint.port||endpoint.username||endpoint.password||endpoint.hash||!pushHost.test(endpoint.hostname))fail(400,'Deze browser gebruikt een onbekende pushdienst.');
  const p256dh=clean(b.keys?.p256dh,100),auth=clean(b.keys?.auth,100);
  try{
    const key=unweb64(p256dh);
    if(key.length!==65||unweb64(auth).length!==16)throw new Error();
    await crypto.subtle.importKey('raw',key,{name:'ECDH',namedCurve:'P-256'},false,[]);
  }catch{fail(400,'Het pushabonnement bevat ongeldige sleutels.');}
  await db.batch([db.prepare('INSERT INTO pushabonnementen VALUES (?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth',user.id,endpoint.href,p256dh,auth),audit(db,user.id,'Pushmeldingen ingeschakeld',user.id)]);
  return {ok:true};
}
async function encryptWebPush(sub,payload){
  const receiver=unweb64(sub.p256dh);
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const sender=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
  const remote=await crypto.subtle.importKey('raw',receiver,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const shared=await crypto.subtle.deriveBits({name:'ECDH',public:remote},pair.privateKey,256);
  const hkdf=async(key,salt,info,bits)=>{
    const base=await crypto.subtle.importKey('raw',key,'HKDF',false,['deriveBits']);
    return crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},base,bits);
  };
  const ik=await hkdf(shared,unweb64(sub.auth),combineBytes([jobText.encode('WebPush: info\0'),receiver,sender]),256);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const rawKey=await hkdf(ik,salt,jobText.encode('Content-Encoding: aes128gcm\0'),128);
  const iv=await hkdf(ik,salt,jobText.encode('Content-Encoding: nonce\0'),96);
  const key=await crypto.subtle.importKey('raw',rawKey,'AES-GCM',false,['encrypt']);
  const data=jobText.encode(JSON.stringify(payload));
  if(data.length>3993)throw new Error('Pushbericht te lang.');
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,combineBytes([data,new Uint8Array([2])])));
  return combineBytes([salt,new Uint8Array([0,0,16,0,sender.length]),sender,encrypted]);
}
async function vapidAuthorization(env,endpoint){
  const raw=unweb64(env.VAPID_PUBLIC_KEY);
  if(raw.length!==65)throw new Error('Ongeldige publieke VAPID-sleutel.');
  const key=await crypto.subtle.importKey('jwk',{kty:'EC',crv:'P-256',ext:true,x:web64(raw.slice(1,33)),y:web64(raw.slice(33)),d:env.VAPID_PRIVATE_KEY},{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const claims={aud:new URL(endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:env.VAPID_SUBJECT};
  const parts=[{typ:'JWT',alg:'ES256'},claims].map(v=>web64(jobText.encode(JSON.stringify(v)))).join('.');
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,jobText.encode(parts));
  return 'vapid t='+parts+'.'+web64(sig)+', k='+env.VAPID_PUBLIC_KEY;
}
async function deliverPush(db,env,sub,payload){
  try{
    const [body,authorization]=await Promise.all([encryptWebPush(sub,payload),vapidAuthorization(env,sub.endpoint)]);
    const response=await fetch(sub.endpoint,{method:'POST',redirect:'error',headers:{Authorization:authorization,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',TTL:'3600'},body,signal:AbortSignal.timeout(5000)});
    if(response.status===410||response.status===404)await db.run('DELETE FROM pushabonnementen WHERE endpoint=?',sub.endpoint);
    return response.ok;
  }catch{return false;}
}
const whenLocal=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'});
async function notifyAccount(db,env,user,key,kind,title,body,tab,now,pushOnly=false){
  if(!await claimDelivery(db,key,user.id,kind,title,now))return false;
  const simulated=env.DEMO_MODE==='1'&&!pushReady(env)&&(pushOnly||!(env.MAIL_FROM&&env.RESEND_API_KEY));
  if(simulated){
    await finishDelivery(db,key,'demo',now);
    return true;
  }
  const subs=pushReady(env)?await db.all('SELECT * FROM pushabonnementen WHERE user_id=?',user.id):[];
  const results=await Promise.all(subs.map(sub=>deliverPush(db,env,sub,{title,body,url:'/?tab='+tab,tag:key.slice(0,220)})));
  const sent=results.some(Boolean)||!pushOnly&&await sendMail(env,user.email,title,{text:body+'\n\n'+(env.APP_URL||'')+'/?tab='+tab},key);
  await finishDelivery(db,key,sent?'sent':'failed',now);
  return sent;
}
export async function deliverPlanningChanges(db,env,now=Date.now(),batchId=null){
  if(!pushReady(env)&&env.DEMO_MODE!=='1')return;
  const today=dayAt(now);
  const rows=await db.all("SELECT n.id,n.day,n.user_id FROM planning_meldingen n JOIN gebruikers u ON u.id=n.user_id LEFT JOIN planning_voorkeuren v ON v.user_id=n.user_id LEFT JOIN bezorgingen b ON b.id='planning:'||n.id WHERE n.push_eligible=1 AND u.active=1 AND COALESCE(v.push_moves,1)=1 AND n.day>=? AND n.day<=date(?,printf('+%d days',COALESCE(v.push_days,?))) AND n.created>=? AND (b.id IS NULL OR b.sent IS NULL AND b.claimed<?) AND (? IS NULL OR n.id LIKE ?||':%') ORDER BY n.created LIMIT 25",today,today,defaultMovePushDays,now-48*60*MINUTE,now-10*MINUTE,batchId,batchId);
  for(const n of rows){
    const dateLabel=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'long'}).format(new Date(n.day));
    await notifyAccount(db,env,{id:n.user_id},'planning:'+n.id,'planning','MSGroup · Projectlocatie gewijzigd',
      'Je werkt op '+dateLabel+' op een andere projectlocatie. Bekijk het adres in Mijn planning.','planning',now,true);
  }
}
export async function outsideDelivery(db,env,noticeId,now=Date.now()){
  const n=await db.first("SELECT n.*,u.name AS worker,a.name AS agency,CASE WHEN n.type='start' THEN r.start_address ELSE r.stop_address END AS event_address FROM meldingen n JOIN registraties r ON r.id=n.registration_id JOIN gebruikers u ON u.id=r.user_id LEFT JOIN bemiddelaars a ON a.id=r.agency_id WHERE n.id=?",noticeId);
  if(!n)return;
  const admins=await db.all("SELECT id,email FROM gebruikers WHERE role='admin' AND active=1");
  const title='MSGroup · Buiten projectstraal';
  const body=n.worker+' '+(n.type==='start'?'klokte in':'klokte uit')+' bij '+n.project_name+' ('+n.project_address+'). Locatie '+(n.event_address||'onbekend')+' · '+n.distance+' m · '+whenLocal.format(n.event_time)+' · '+(n.agency||'Geen bemiddelaar');
  for(const admin of admins)await notifyAccount(db,env,admin,'outside:'+noticeId+':'+admin.id,'outside',title,body,'notices',now);
}
export async function listRules(db){
  return (await db.all('SELECT * FROM pushregels ORDER BY id')).map(r=>({id:r.id,...JSON.parse(r.rule)}));
}
export async function savePushRule(db,user,b){
  signedIn(user,'admin');
  const id=clean(b.id,90)||guid(),name=clean(b.name,100),kind=b.kind,scope=b.scope;
  if(!name||!['time','elapsed','missing','auto'].includes(kind))fail(400,'Vul een naam en type in.');
  const target=await policyTarget(db,scope,b.target,'all');
  const time=kind==='auto'?'23:59':kind==='elapsed'?'17:30':b.time;
  if(!validTime(time))fail(400,'Kies het tijdstip.');
  if((b.quietFrom||b.quietTo)&&(!validTime(b.quietFrom)||!validTime(b.quietTo)||b.quietFrom===b.quietTo))fail(400,'Vul beide stille tijden in, of laat beide leeg.');
  const days=Array.isArray(b.days)?[...new Set(b.days)].filter(d=>Number.isInteger(d)&&d>=1&&d<=7):[];
  if(!days.length)fail(400,'Selecteer minimaal één weekdag.');
  const rule={name,scope,target,kind,time,days,enabled:b.enabled===true,
    elapsed:number(b.elapsed??540,5,2880,'Gebruik minimaal vijf minuten.',true),
    repeat:number(b.repeat??30,5,1440,'Herhaal na minimaal vijf minuten.',true),
    max:number(b.max??3,1,12,'Kies tussen 1 en 12 meldingen.',true),
    escalate:number(b.escalate??0,0,12,'Gebruik een getal van 0 tot 12.',true),quietFrom:b.quietFrom||'',quietTo:b.quietTo||''};
  if(rule.escalate>rule.max)fail(400,'Het aantal voor escalatie mag niet hoger zijn dan het maximum.');
  const old=await db.first('SELECT rule FROM pushregels WHERE id=?',id);
  await db.batch([db.prepare('INSERT INTO pushregels VALUES (?,?) ON CONFLICT(id) DO UPDATE SET rule=excluded.rule',id,JSON.stringify(rule)),audit(db,user.id,'Pushregel opgeslagen',id,old&&JSON.parse(old.rule),rule)]);
  return {ok:true};
}
export async function deletePushRule(db,user,b){
  signedIn(user,'admin');
  const id=clean(b.id,90),old=await db.first('SELECT rule FROM pushregels WHERE id=?',id);
  if(!old)fail(404,'Regel niet gevonden.');
  await db.batch([db.prepare('DELETE FROM pushregels WHERE id=?',id),audit(db,user.id,'Pushregel verwijderd',id,JSON.parse(old.rule))]);
  return {ok:true};
}
const hhAmsterdam=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const wd=day=>new Date(day).getUTCDay()||7;
export function amsterdamTime(day,time){
  const desired=Date.parse(day+'T'+time+':00Z');
  let instant=desired;
  for(let i=0;i<3;i++)instant+=desired-Date.parse(dayAt(instant)+'T'+hhAmsterdam.format(instant)+':00Z');
  return instant;
}
function isQuiet(rule,now){
  const time=hhAmsterdam.format(now),{quietFrom:a,quietTo:b}=rule;
  return a&&b&&(a<b?time>=a&&time<b:time>=a||time<b);
}
const rankScope={project:0,agency:1,all:2};
function fitRule(rules,kind,r,day){
  return rules.find(rule=>rule.kind===kind&&rule.days.includes(wd(day))&&(rule.scope==='all'||rule.target===r[rule.scope+'_id']));
}
async function closeRegistration(db,r,now,closing){
  const minutes=Math.max(0,Math.round((closing-r.started)/MINUTE)-Math.round(r.break_minutes));
  const [change]=await db.batch([db.prepare('UPDATE registraties SET stop_server=?,stop_device=?,auto_closed=1,break_since=NULL,work_minutes=? WHERE id=? AND stop_server IS NULL',now,closing,minutes,r.id),
    db.prepare('INSERT INTO auditlog SELECT ?,NULL,?,?,NULL,?,? WHERE changes()>0',guid(),'Automatisch afgesloten · niet afgemeld',r.id,JSON.stringify({closing}),now)]);
  return change.meta.changes;
}
async function processReminder(db,env,rule,r,key,trigger,now,admins){
  if(!rule||now<trigger||isQuiet(rule,now))return 0;
  const first=rule.kind==='missing'?'Nog niet ingeklokt':'Nog ingeklokt';
  const msg=rule.kind==='missing'?'Je bent vandaag nog niet ingeklokt. Open de app om werk te starten.':'Je bent nog ingeklokt bij '+r.project_name+'. Open de app om uit te klokken.';
  const group='reminder:'+key+':'+r.user_id+':';
  const stats=await db.first('SELECT count(*) AS total,max(sent) AS last FROM bezorgingen WHERE id LIKE ? AND sent IS NOT NULL',group+'%');
  let count=stats.total,done=0;
  if(count<rule.max&&(!stats.last||now-stats.last>=rule.repeat*MINUTE)){
    done=+await notifyAccount(db,env,{id:r.user_id,email:r.email},group+(count+1),'reminder','MSGroup · '+first,msg,'clock',now);
    count+=done;
  }
  if(rule.escalate&&count>=rule.escalate){
    for(const admin of admins){
      const id='escalate:'+key+':'+r.user_id+':'+admin.id;
      if(!await claimDelivery(db,id,admin.id,'escalation','MSGroup · Herinnering geëscaleerd',now))continue;
      const demo=env.DEMO_MODE==='1'&&!(env.MAIL_FROM&&env.RESEND_API_KEY);
      const sent=demo||await sendMail(env,admin.email,'MSGroup · Herinnering geëscaleerd',{text:r.name+' kreeg '+count+' herinneringen. '+msg},id);
      await finishDelivery(db,id,demo?'demo':sent?'sent':'failed',now);
    }
  }
  return done;
}
export async function runJobs(db,env,now=Date.now()){
  const today=dayAt(now),yesterday=addDays(today,-1);
  const rules=(await listRules(db)).filter(r=>r.enabled).sort((a,b)=>rankScope[a.scope]-rankScope[b.scope]);
  const admins=await db.all("SELECT id,email FROM gebruikers WHERE active=1 AND role='admin'");
  const result={reports:0,reminders:0,closed:0};
  if(rules.length){
    const open=await db.all('SELECT r.*,u.name,u.email,u.active,p.name AS project_name,coalesce(e.effective_at,r.start_device) AS started FROM registraties r JOIN gebruikers u ON u.id=r.user_id JOIN projecten p ON p.id=r.project_id LEFT JOIN klokacties e ON e.id=r.id WHERE r.stop_server IS NULL ORDER BY r.start_device LIMIT 300');
    for(const r of open){
      const close=fitRule(rules,'auto',r,r.work_day);
      const midnight=amsterdamTime(r.work_day,'23:59');
      if(close&&now>=midnight&&r.started<=midnight){result.closed+=await closeRegistration(db,r,now,midnight);continue;}
      if(!r.active||r.work_day<yesterday)continue;
      const timed=fitRule(rules,'time',r,today),elapsed=fitRule(rules,'elapsed',r,r.work_day);
      if(timed)result.reminders+=await processReminder(db,env,timed,r,timed.id+':'+r.id+':'+today,amsterdamTime(today,timed.time),now,admins);
      if(elapsed)result.reminders+=await processReminder(db,env,elapsed,r,elapsed.id+':'+r.id,r.started+elapsed.elapsed*MINUTE,now,admins);
    }
    if(rules.some(r=>r.kind==='missing'&&r.days.includes(wd(today)))){
      const workers=await db.all("SELECT u.id AS user_id,u.name,u.email,(SELECT agency_id FROM bemiddelaar_historie h WHERE h.user_id=u.id AND h.from_day<=? ORDER BY from_day DESC LIMIT 1) AS agency_id,(SELECT project_id FROM registraties r WHERE r.user_id=u.id AND r.work_day<? ORDER BY r.start_device DESC LIMIT 1) AS project_id FROM gebruikers u WHERE u.role='worker' AND u.active=1 AND NOT EXISTS(SELECT 1 FROM registraties r WHERE r.user_id=u.id AND (r.work_day=? OR r.stop_server IS NULL)) LIMIT 300",today,today,today);
      for(const r of workers){
        const rule=fitRule(rules,'missing',r,today);
        if(rule)result.reminders+=await processReminder(db,env,rule,r,rule.id+':'+today,amsterdamTime(today,rule.time),now,admins);
      }
    }
  }
  await deliverPlanningChanges(db,env,now);
  const {config,recipients}=await reportSettings(db);
  const week=monday(today);
  if(config.enabled&&recipients.length&&now>=amsterdamTime(addDays(week,config.weekday-1),config.time)){
    for(const receiver of recipients)result.reports+=+await weeklyDelivery(db,env,receiver,addDays(week,-7),now);
  }
  const retry=await db.all("SELECT n.id FROM meldingen n JOIN bezorgingen b ON b.id LIKE 'outside:'||n.id||':%' WHERE b.sent IS NULL AND b.claimed<? AND n.event_time>=? GROUP BY n.id LIMIT 8",now-10*MINUTE,now-24*60*MINUTE);
  for(const r of retry)await outsideDelivery(db,env,r.id,now);
  const missing=await db.all('SELECT r.id FROM registraties r WHERE r.stop_server IS NOT NULL AND r.work_day>=? AND (NOT r.auto_closed OR r.auto_confirmed IS NOT NULL) AND EXISTS(SELECT 1 FROM huisadressen h WHERE h.user_id=r.user_id AND h.valid_from<=r.start_device) AND NOT EXISTS(SELECT 1 FROM reisvergoedingen t WHERE t.user_id=r.user_id AND t.work_day=r.work_day) ORDER BY r.stop_server LIMIT 8',addDays(today,-14));
  for(const r of missing)await computeTravel(db,env,r.id);
  return result;
}
