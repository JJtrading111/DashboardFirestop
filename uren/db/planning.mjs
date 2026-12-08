import { addDays, audit, clean, dayAt, fail, guid, isDay, monday, number } from './core.mjs';
import { signedIn } from './auth.mjs';

function planningWeek(date){
  if(!isDay(date))fail(400,'Kies een geldige week.');
  return monday(date);
}

export const effectiveShifts = "SELECT d.id,d.user_id,d.project_id,d.day,d.starts,d.ends,d.removed,'draft' AS status FROM planning_concepten d UNION ALL SELECT p.id,p.user_id,p.project_id,p.day,p.starts,p.ends,0 AS removed,'published' AS status FROM planning_diensten p WHERE NOT EXISTS (SELECT 1 FROM planning_concepten d WHERE d.id=p.id)";
export const publishedShifts = "SELECT id,user_id,project_id,day,starts,ends,0 AS removed,'published' AS status FROM planning_diensten";
const shiftOrder=' ORDER BY s.day,coalesce(s.starts,\'\'),u.name,p.name,s.id';
export const defaultMovePushDays=7;
const shiftColumns='s.*,u.name AS worker_name,p.name AS project_name,p.street,p.number,p.zip,p.city';

export async function getPlanning(db,user,date){
  signedIn(user);
  const week=date?planningWeek(date):monday(dayAt(Date.now()));
  const end=addDays(week,6);
  const admin=user.role==='admin';
  const source=admin?effectiveShifts:publishedShifts;
  const access=user.role==='worker'?' AND s.user_id=?'
    :user.role==='agency'?' AND (SELECT agency_id FROM bemiddelaar_historie h WHERE h.user_id=s.user_id AND h.from_day<=s.day ORDER BY h.from_day DESC LIMIT 1)=?':'';
  const params=[week,end,...(access?[user.role==='worker'?user.id:user.agency]:[])];
  const [shifts,options,notice]=await Promise.all([
    db.all('SELECT '+shiftColumns+' FROM ('+source+') s JOIN gebruikers u ON u.id=s.user_id JOIN projecten p ON p.id=s.project_id WHERE s.day BETWEEN ? AND ?'+access+shiftOrder,...params),
    admin?planningOptions(db):null,
    user.role==='worker'?planningMessages(db,user.id):null
  ]);
  return {week,shifts,...options,...notice};
}

async function planningOptions(db){
  const [workers,projects]=await Promise.all([
    db.all("SELECT id,name FROM gebruikers WHERE role='worker' AND active=1 AND anonymized IS NULL ORDER BY name"),
    db.all('SELECT id,name,from_day,to_day,street,number,zip,city,lat,lng,rowid-1 AS color_index FROM projecten WHERE active=1 ORDER BY name')
  ]);
  const hasLocation=p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&!!p.street.trim();
  return {workers,projects:projects.filter(hasLocation),missingLocations:projects.filter(p=>!hasLocation(p))};
}
export async function planningMessages(db,userId){
  const messages=await db.all('SELECT id,day,changed,moved,created,seen FROM planning_meldingen WHERE user_id=? ORDER BY created DESC,id DESC LIMIT 20',userId);
  return {messages};
}
export async function upcomingPlanning(db,userId,today){
  const [shifts,notices,preferences]=await Promise.all([
    db.all('SELECT '+shiftColumns+' FROM ('+publishedShifts+') s JOIN gebruikers u ON u.id=s.user_id JOIN projecten p ON p.id=s.project_id WHERE s.user_id=? AND s.day BETWEEN ? AND ?'+shiftOrder,userId,today,addDays(today,1)),
    planningMessages(db,userId),
    planningPreferences(db,userId)
  ]);
  return {shifts,...notices,preferences};
}
export async function readPlanningMessages(db,user){
  signedIn(user,'worker');
  await db.run('UPDATE planning_meldingen SET seen=? WHERE user_id=? AND seen IS NULL',Date.now(),user.id);
  return {ok:true};
}

export async function planningPreferences(db,userId){
  const item=await db.first('SELECT push_moves,push_days FROM planning_voorkeuren WHERE user_id=?',userId);
  return {enabled:item?!!item.push_moves:true,days:item?.push_days??defaultMovePushDays};
}
export async function savePlanningPreferences(db,user,b){
  signedIn(user,'worker');
  if(typeof b.enabled!=='boolean')fail(400,'Kies of je pushmeldingen wilt ontvangen.');
  const days=number(b.days,0,365,'Kies een heel aantal dagen van 0 tot 365.',true);
  const old=await planningPreferences(db,user.id);
  const preferences={enabled:b.enabled,days};
  if(old.enabled===preferences.enabled&&old.days===preferences.days)return {ok:true,preferences};
  await db.batch([db.prepare('INSERT INTO planning_voorkeuren VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET push_moves=excluded.push_moves,push_days=excluded.push_days',user.id,+b.enabled,days),
    audit(db,user.id,'Planningsvoorkeuren gewijzigd',user.id,old,preferences)]);
  return {ok:true,preferences};
}

const planningTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function planTimes(start,end){
  const starts=start==null||start===''?null:start;
  const ends=end==null||end===''?null:end;
  if((starts!==null&&!planningTime(starts))||(ends!==null&&!planningTime(ends))||(starts&&ends&&starts>=ends))fail(400,'Kies een geldige begin- en eindtijd op dezelfde dag.');
  return {starts,ends};
}
const overlap=(a,b)=>(a.starts??'00:00')<(b.ends??'24:00')&&(b.starts??'00:00')<(a.ends??'24:00');
const sameShift=(a,b)=>a.user_id===b.user_id&&a.day===b.day&&a.project_id===b.project_id&&a.starts===b.starts&&a.ends===b.ends;
const available=(items,s)=>{
  const p=items.projects.find(p=>p.id===s.project_id);
  return items.workers.some(w=>w.id===s.user_id)&&p&&p.from_day<=s.day&&(!p.to_day||p.to_day>=s.day);
};
function assertNoOverlap(shifts,peers,force,options){
  if(force)return;
  const conflicts=[];
  for(const [i,s] of shifts.entries()){
    const other=[...peers,...shifts.slice(0,i)].find(p=>p.user_id===s.user_id&&p.day===s.day&&p.id!==s.id&&overlap(p,s));
    if(other)conflicts.push({day:s.day,worker:options.workers.find(w=>w.id===s.user_id)?.name||'Zzp’er',
      project:options.projects.find(p=>p.id===other.project_id)?.name||'Ander project'});
  }
  if(conflicts.length)fail(409,'Een of meer diensten overlappen.',{code:'planning-overlap',conflicts:conflicts.slice(0,8)});
}
const weekRows=(db,week)=>db.all('SELECT * FROM ('+effectiveShifts+') WHERE day BETWEEN ? AND ?',week,addDays(week,6));
function putDrafts(db,shifts,previous=null,quick=false){
  const filter=previous?'EXISTS(SELECT 1 FROM ('+effectiveShifts+') old WHERE old.id=? AND old.user_id=? AND old.project_id=? AND old.day=? AND old.starts IS ? AND old.ends IS ? AND old.removed=? AND old.status=?)':quick?"NOT EXISTS(SELECT 1 FROM ("+effectiveShifts+") old WHERE old.removed=0 AND old.user_id=json_extract(value,'$.user_id') AND old.project_id=json_extract(value,'$.project_id') AND old.day=json_extract(value,'$.day'))":'true';
  const expected=previous?[previous.id,previous.user_id,previous.project_id,previous.day,previous.starts,previous.ends,previous.removed,previous.status]:[];
  return db.prepare("INSERT INTO planning_concepten (id,user_id,project_id,day,starts,ends,removed) SELECT json_extract(value,'$.id'),json_extract(value,'$.user_id'),json_extract(value,'$.project_id'),json_extract(value,'$.day'),json_extract(value,'$.starts'),json_extract(value,'$.ends'),0 FROM json_each(?) WHERE "+filter+" ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,project_id=excluded.project_id,day=excluded.day,starts=excluded.starts,ends=excluded.ends,removed=0",JSON.stringify(shifts),...expected);
}
async function confirmProjectMove(db,b,from,to,options){
  if(!from||from.project_id===to.project_id)return;
  const confirmation=b.move;
  if(confirmation?.from===from.project_id&&confirmation?.to===to.project_id&&confirmation?.day===from.day&&confirmation?.worker===from.user_id&&confirmation?.toDay===to.day&&confirmation?.toWorker===to.user_id)return;
  const origin=options.projects.find(p=>p.id===from.project_id)||await db.first('SELECT id,name,street,number,zip,city FROM projecten WHERE id=?',from.project_id);
  const worker=options.workers.find(w=>w.id===from.user_id)||await db.first('SELECT id,name FROM gebruikers WHERE id=?',from.user_id);
  const destination=options.projects.find(p=>p.id===to.project_id);
  fail(409,'Bevestig de verplaatsing naar een ander project.',{code:'planning-confirm-move',
    previous:from,destination:to,originProject:origin,destinationProject:destination,worker:worker?.name||'Zzp’er'});
}
export async function savePlanning(db,user,b){
  signedIn(user,'admin');
  const week=planningWeek(b.week);
  const id=clean(b.id,90);
  const days=Array.isArray(b.days)?[...new Set(b.days)]:[];
  const workers=Array.isArray(b.workers)?[...new Set(b.workers.map(w=>clean(w,90)))]:[];
  const project=clean(b.project,90);
  const {starts,ends}=planTimes(b.starts,b.ends);
  if(!days.length||days.some(d=>!isDay(d)||d<week||d>addDays(week,6))||!workers.length||workers.length*days.length>350||id&&(days.length!==1||workers.length!==1))
    fail(400,'Kies zzp’ers en dagen binnen de getoonde week.');
  const [options,existing]=await Promise.all([planningOptions(db),weekRows(db,week)]);
  const previous=id?existing.find(s=>s.id===id):null;
  if(id&&!previous)fail(404,'De dienst bestaat niet meer in deze week.');
  const peers=existing.filter(s=>!s.removed&&s.id!==id);
  const requested=workers.flatMap(user_id=>days.map(day=>({id:id||guid(),user_id,project_id:project,day,starts,ends})));
  if(requested.some(s=>!available(options,s)))fail(400,'Een zzp’er of het project is op een gekozen dag niet actief.');
  const shifts=requested.filter(s=>!peers.some(p=>sameShift(p,s)||(b.quick===true&&p.user_id===s.user_id&&p.project_id===s.project_id&&p.day===s.day))&&!(previous&&!previous.removed&&sameShift(previous,s)&&!(b.saveDraft===true&&previous.status==='published')));
  if(!shifts.length){
    if(previous&&peers.some(s=>sameShift(s,requested[0])))fail(409,'Deze dienst staat al op de planning.');
    return {ok:true,count:0};
  }
  await confirmProjectMove(db,b,previous,shifts[0],options);
  assertNoOverlap(shifts,peers,b.force===true,options);
  const now=Date.now();
  const [written]=await db.batch([putDrafts(db,shifts,previous,b.quick===true),db.prepare('INSERT INTO auditlog SELECT ?,?,?,?,?,?,? WHERE changes()>0',
    guid(),user.id,'Planningconcept opgeslagen',id||week,previous?JSON.stringify(previous):null,JSON.stringify(shifts),now)]);
  if(!written.meta.changes&&b.quick===true&&!previous)return {ok:true,count:0};
  if(!written.meta.changes)fail(409,'Deze dienst is ondertussen gewijzigd. Ververs de planning en probeer het opnieuw.');
  return {ok:true,count:shifts.length};
}
export async function cancelPlanning(db,user,b){
  signedIn(user,'admin');
  const id=clean(b.id,90);
  const [live,draft]=await Promise.all([db.first('SELECT * FROM planning_diensten WHERE id=?',id),db.first('SELECT * FROM planning_concepten WHERE id=?',id)]);
  if(!live&&!draft||b.undo===true&&!draft)fail(404,'Deze conceptwijziging bestaat niet meer.');
  const p=db.prepare;
  const discard=p('DELETE FROM planning_concepten WHERE id=?',id);
  const change=!live||b.undo===true?discard
    :p('INSERT INTO planning_concepten VALUES (?,?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,project_id=excluded.project_id,day=excluded.day,starts=excluded.starts,ends=excluded.ends,removed=1',id,live.user_id,live.project_id,live.day,live.starts,live.ends);
  await db.batch([change,audit(db,user.id,b.undo===true?'Planningconcept teruggedraaid':'Planningsdienst verwijderd',id,draft||live)]);
  return {ok:true};
}
export async function copyPlanning(db,user,b){
  signedIn(user,'admin');
  const week=planningWeek(b.week);
  const target=planningWeek(b.target);
  if(target===week)fail(400,'Kies een andere week om naartoe te kopiëren.');
  const [source,existing,options]=await Promise.all([weekRows(db,week),weekRows(db,target),planningOptions(db)]);
  const peers=existing.filter(s=>!s.removed);
  const proposals=source.filter(s=>!s.removed).map(s=>({id:guid(),user_id:s.user_id,project_id:s.project_id,
    day:addDays(target,Math.round((Date.parse(s.day)-Date.parse(week))/86400000)),starts:s.starts,ends:s.ends}));
  const shifts=proposals.filter((s,i)=>available(options,s)&&!peers.some(p=>sameShift(s,p))&&!proposals.slice(0,i).some(p=>sameShift(s,p)));
  if(shifts.length>350)fail(400,'Kopieer maximaal 350 diensten tegelijk.');
  if(shifts.length){
    assertNoOverlap(shifts,peers,b.force===true,options);
    await db.batch([putDrafts(db,shifts),audit(db,user.id,'Planningweek gekopieerd',target,null,{source:week,count:shifts.length})]);
  }
  return {ok:true,week:target,count:shifts.length,skipped:proposals.length-shifts.length};
}
export async function publishPlanning(db,user,b){
  signedIn(user,'admin');
  const week=planningWeek(b.week);
  const end=addDays(week,6);
  const valid="EXISTS(SELECT 1 FROM gebruikers u JOIN projecten p ON p.id=d.project_id WHERE u.id=d.user_id AND u.role='worker' AND u.active=1 AND u.anonymized IS NULL AND p.active=1 AND p.from_day<=d.day AND (p.to_day IS NULL OR p.to_day>=d.day))";

  const batchId=guid(),now=Date.now();
  const p=db.prepare;
  const publishing='EXISTS(SELECT 1 FROM auditlog WHERE id=?)';
  const results=await db.batch([
    p('INSERT INTO auditlog SELECT ?,?,?,?,NULL,?,? WHERE EXISTS(SELECT 1 FROM planning_concepten WHERE day BETWEEN ? AND ?) AND NOT EXISTS(SELECT 1 FROM planning_concepten d WHERE day BETWEEN ? AND ? AND removed=0 AND NOT '+valid+')',batchId,user.id,'Planningweek gepubliceerd',week,JSON.stringify({week}),now,week,end,week,end),
    p(`INSERT INTO auditlog SELECT ?||':'||project_id,?,?,project_id,NULL,NULL,? FROM (
      SELECT project_id FROM planning_concepten WHERE day BETWEEN ? AND ?
      UNION SELECT l.project_id FROM planning_diensten l JOIN planning_concepten d ON d.id=l.id WHERE d.day BETWEEN ? AND ?
    ) WHERE ${publishing}`,batchId,user.id,'Planningweek gepubliceerd',now,week,end,week,end,batchId),
    p(`WITH affected AS (
        SELECT d.user_id,d.day FROM planning_concepten d LEFT JOIN planning_diensten l ON l.id=d.id
          WHERE d.day BETWEEN ? AND ? AND d.removed=0
          AND (l.id IS NULL OR d.user_id<>l.user_id OR d.project_id<>l.project_id OR d.day<>l.day OR d.starts IS NOT l.starts OR d.ends IS NOT l.ends)
        UNION
        SELECT l.user_id,l.day FROM planning_diensten l JOIN planning_concepten d ON d.id=l.id
          WHERE d.day BETWEEN ? AND ? AND (d.removed=1 OR d.user_id<>l.user_id OR d.day<>l.day)
      ), moves AS (
        SELECT DISTINCT d.user_id,d.day
        FROM planning_concepten d JOIN planning_diensten l ON l.id=d.id
        JOIN projecten old ON old.id=l.project_id JOIN projecten new ON new.id=d.project_id
        WHERE d.day BETWEEN ? AND ? AND d.removed=0 AND d.user_id=l.user_id AND d.project_id<>l.project_id
          AND (lower(trim(old.street))<>lower(trim(new.street))
            OR lower(trim(old.number))<>lower(trim(new.number))
            OR upper(replace(old.zip,' ',''))<>upper(replace(new.zip,' ',''))
            OR lower(trim(old.city))<>lower(trim(new.city)))
      )
      INSERT INTO planning_meldingen (id,user_id,day,changed,created,seen,moved,push_eligible)
      SELECT ?||':'||a.user_id||':'||a.day,a.user_id,a.day,
        EXISTS(SELECT 1 FROM planning_diensten l WHERE l.day=a.day AND l.user_id=a.user_id),?,NULL,
        m.user_id IS NOT NULL,
        m.user_id IS NOT NULL AND COALESCE(v.push_moves,1)=1
          AND a.day>=? AND a.day<=date(?,printf('+%d days',COALESCE(v.push_days,?)))
      FROM affected a LEFT JOIN moves m ON m.user_id=a.user_id AND m.day=a.day
      LEFT JOIN planning_voorkeuren v ON v.user_id=a.user_id WHERE ${publishing}`,
      week,end,week,end,week,end,batchId,now,dayAt(now),dayAt(now),defaultMovePushDays,batchId),
    p('DELETE FROM planning_diensten WHERE id IN (SELECT id FROM planning_concepten WHERE day BETWEEN ? AND ? AND removed=1) AND '+publishing,week,end,batchId),
    p('INSERT INTO planning_diensten SELECT id,user_id,project_id,day,starts,ends,? FROM planning_concepten WHERE day BETWEEN ? AND ? AND removed=0 AND '+publishing+' ON CONFLICT(id) DO UPDATE SET user_id=excluded.user_id,project_id=excluded.project_id,day=excluded.day,starts=excluded.starts,ends=excluded.ends,published_at=excluded.published_at',now,week,end,batchId),
    p('DELETE FROM planning_concepten WHERE day BETWEEN ? AND ? AND '+publishing,week,end,batchId)
  ]);
  if(!results[0].meta.changes&&await db.first('SELECT 1 FROM planning_concepten WHERE day BETWEEN ? AND ? LIMIT 1',week,end))
    fail(409,'Een of meer conceptdiensten bevatten een inactieve zzp’er of een inactief project. Pas ze aan voordat je publiceert.');
  return {ok:true,count:results[5].meta.changes,batchId};
}

export async function clockPlanning(db,userId,day,project,reason){
  const plans=await db.all('SELECT DISTINCT s.project_id,p.name FROM planning_diensten s JOIN projecten p ON p.id=s.project_id WHERE s.user_id=? AND s.day=? ORDER BY p.name',userId,day);
  if(!plans.length||plans.some(s=>s.project_id===project))return null;
  const projects=plans.map(p=>p.name);
  const explanation=clean(reason,400);
  if(explanation.length<3)fail(409,'Geef aan waarom je op een ander project start.',{code:'planning-reason',projects});
  return {projects,reason:explanation};
}
