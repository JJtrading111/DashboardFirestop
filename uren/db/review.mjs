import { MINUTE, addDays, audit, clean, dayAt, fail, guid, isDay, monday, number } from './core.mjs';
import { signedIn } from './auth.mjs';

export function reportWeek(value){
  if(!isDay(value))fail(400,'Kies een geldige week.');
  return monday(value);
}
export async function saveInvoices(db,user,b){
  signedIn(user,'agency');
  const week=reportWeek(b.week);
  const agency=user.agency;
  const items=Array.isArray(b.rows)?b.rows:[b];
  if(!items.length||items.length>45)fail(400,'Importeer één tot 45 regels per bestand.');
  if(await db.first('SELECT 1 FROM weekaftekeningen WHERE agency_id=? AND week=?',agency,week))fail(409,'Deze week is al afgetekend.');
  const ids=new Set(),writes=[];
  const open='NOT EXISTS(SELECT 1 FROM weekaftekeningen WHERE agency_id=? AND week=?)';
  for(const item of items){
    const id=clean(item.user,90);
    if(!id||ids.has(id))fail(400,'Elke ingevulde regel moet een unieke zzp-ID hebben.');
    ids.add(id);
    const allowed=await db.first("SELECT 1 FROM gebruikers u WHERE u.id=? AND u.role='worker' AND u.anonymized IS NULL AND (EXISTS(SELECT 1 FROM registraties r WHERE r.user_id=u.id AND r.agency_id=? AND r.work_day BETWEEN ? AND ?) OR EXISTS(SELECT 1 FROM bemiddelaar_historie h WHERE h.user_id=u.id AND h.agency_id=? AND h.from_day<=? AND NOT EXISTS(SELECT 1 FROM bemiddelaar_historie later WHERE later.user_id=h.user_id AND later.from_day>h.from_day AND later.from_day<=?)))",
      id,agency,week,addDays(week,6),agency,addDays(week,6),week);
    if(!allowed)fail(403,'Een zzp’er in deze invoer hoort in deze week niet bij jouw bedrijf.');
    const value=item.minutes===null?null:number(item.minutes,0,10080,'Vul tussen 0 en 168 uur in.',true);
    const old=await db.first('SELECT minutes FROM gefactureerde_uren WHERE agency_id=? AND user_id=? AND week=?',agency,id,week);
    writes.push(value===null
      ?db.prepare('DELETE FROM gefactureerde_uren WHERE agency_id=? AND user_id=? AND week=? AND '+open,agency,id,week,agency,week)
      :db.prepare('INSERT INTO gefactureerde_uren SELECT ?,?,?,? WHERE '+open+' ON CONFLICT(agency_id,user_id,week) DO UPDATE SET minutes=excluded.minutes',agency,id,week,value,agency,week));
    writes.push(db.prepare('INSERT INTO auditlog SELECT ?,?,?,?,?,?,? WHERE changes()>0',guid(),user.id,'Factuururen gewijzigd',agency+'/'+week+'/'+id,JSON.stringify(old?.minutes??null),JSON.stringify(value),Date.now()));
  }
  await db.batch(writes);
  if(await db.first('SELECT 1 FROM weekaftekeningen WHERE agency_id=? AND week=?',agency,week))fail(409,'Deze week is inmiddels afgetekend.');
  return {ok:true};
}
export async function signWeek(db,user,b){
  signedIn(user,'agency');
  const week=reportWeek(b.week);
  if(week>=monday(dayAt(Date.now())))fail(422,'Je kunt een week na afloop aftekenen.');
  const now=Date.now();
  await db.batch([db.prepare('INSERT OR IGNORE INTO weekaftekeningen (agency_id,week,signed_by,signed_at) VALUES (?,?,?,?)',user.agency,week,user.id,now),
    db.prepare('INSERT INTO auditlog SELECT ?,?,?,?,NULL,?,? WHERE changes()>0',guid(),user.id,'Week afgetekend',user.agency+'/'+week,JSON.stringify({week}),now)]);
  return {ok:true};
}
export async function approveWeek(db,user,b){
  signedIn(user,'admin');
  const week=reportWeek(b.week),agency=clean(b.agency,80),now=Date.now();
  const [change]=await db.batch([db.prepare('UPDATE weekaftekeningen SET approved_by=?,approved_at=? WHERE agency_id=? AND week=? AND approved_at IS NULL',user.id,now,agency,week),
    db.prepare('INSERT INTO auditlog SELECT ?,?,?,?,NULL,?,? WHERE changes()>0',guid(),user.id,'Week goedgekeurd',agency+'/'+week,JSON.stringify({week}),now)]);
  if(!change.meta.changes)fail(409,'Deze week is nog niet afgetekend of al goedgekeurd.');
  return {ok:true};
}
export async function askCorrection(db,user,b){
  signedIn(user,'worker');
  const id=clean(b.id,90);
  const r=await db.first('SELECT * FROM registraties WHERE id=? AND user_id=? AND stop_server IS NOT NULL',id,user.id);
  if(!r)fail(404,'Deze afgeronde registratie is niet gevonden.');
  const reason=clean(b.reason,1200);
  if(reason.length<5)fail(400,'Beschrijf waarom de registratie moet worden aangepast.');
  const start=number(b.start,r.start_device-36*60*MINUTE,r.start_device+36*60*MINUTE,'Controleer de voorgestelde starttijd.',true);
  const stop=number(b.stop,start+MINUTE,start+36*60*MINUTE,'De eindtijd moet na de begintijd liggen.',true);
  if(dayAt(start)!==r.work_day)fail(400,'De begintijd moet op de oorspronkelijke werkdag vallen.');
  const now=Date.now();
  const [write]=await db.batch([db.prepare("INSERT OR IGNORE INTO correcties (id,registration_id,user_id,reason,start_at,stop_at,minutes,status,created) VALUES (?,?,?,?,?,?,?,'open',?)",guid(),id,user.id,reason,start,stop,Math.round((stop-start)/MINUTE),now),
    db.prepare('INSERT INTO auditlog SELECT ?,?,?,?,NULL,?,? WHERE changes()>0',guid(),user.id,'Correctie aangevraagd',id,JSON.stringify({start,stop}),now)]);
  if(!write.meta.changes)fail(409,'Voor deze registratie staat al een correctieverzoek open.');
  return {ok:true};
}
export async function decideCorrection(db,user,b){
  signedIn(user,'admin');
  const id=clean(b.id,90);
  const current=await db.first("SELECT c.registration_id,r.auto_closed FROM correcties c JOIN registraties r ON r.id=c.registration_id WHERE c.id=? AND c.status='open'",id);
  if(!current)fail(409,'Dit verzoek is al afgehandeld.');
  const status=b.approve===true?'approved':'rejected',now=Date.now(),p=db.prepare;
  const writes=[p("UPDATE correcties SET status=?,actor=?,decided=? WHERE id=? AND status='open'",status,user.id,now,id),
    p('INSERT INTO auditlog SELECT ?,?,?,?,NULL,?,? WHERE changes()>0',guid(),user.id,status==='approved'?'Correctie goedgekeurd':'Correctie afgewezen',current.registration_id,JSON.stringify({id}),now)];
  if(status==='approved'&&current.auto_closed)writes.push(p('UPDATE registraties SET auto_confirmed=? WHERE id=? AND EXISTS(SELECT 1 FROM correcties WHERE id=? AND actor=? AND decided=?)',now,current.registration_id,id,user.id,now));
  const [result]=await db.batch(writes);
  if(!result.meta.changes)fail(409,'Dit verzoek is al afgehandeld.');
  return {ok:true,registration:current.registration_id};
}
export async function confirmAuto(db,user,b){
  signedIn(user,'admin');
  const id=clean(b.id,90);
  const [result]=await db.batch([db.prepare('UPDATE registraties SET auto_confirmed=? WHERE id=? AND auto_closed=1 AND auto_confirmed IS NULL',Date.now(),id),
    db.prepare('INSERT INTO auditlog SELECT ?,?,?,?,NULL,NULL,? WHERE changes()>0',guid(),user.id,'Automatisch afgesloten dienst bevestigd',id,Date.now())]);
  if(!result.meta.changes)fail(409,'Deze registratie is al bevestigd of bestaat niet.');
  return {ok:true,registration:id};
}
