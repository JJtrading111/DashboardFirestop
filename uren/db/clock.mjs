import { activeAgreement, activeAgreementFilter, agreementForClock } from './agreements.mjs';
import { DAY, MINUTE, address, audit, clean, dayAt, distance, fail, number, projectColumns } from './core.mjs';
import { signedIn } from './auth.mjs';
import { requestSignature, requiredDocument, requiredDocumentSql, validateStrokes } from './documents.mjs';
import { clockPlanning, upcomingPlanning } from './planning.mjs';
import { legacyOwnTravelMinutes, legacyTravelRuleSql } from './travel.mjs';

export async function pdok(endpoint, parameters) {
  const result=await fetch('https://api.pdok.nl/bzk/locatieserver/search/v3_1/'+endpoint+'?'+new URLSearchParams(parameters),{signal:AbortSignal.timeout(3500)});
  if(!result.ok)throw new Error('PDOK '+result.status);
  return (await result.json()).response.docs;
}
export async function geocode(user,body) {
  signedIn(user,'admin');
  const query=clean(body.query,250);
  if(query.length<5)fail(400,'Vul eerst het adres in.');
  let docs;
  try {docs=await pdok('free',{q:query,fq:'type:adres',rows:'5',fl:'id,weergavenaam,centroide_ll,straatnaam,huisnummer,huisletter,huisnummertoevoeging,postcode,woonplaatsnaam'});}
  catch {fail(502,'PDOK is tijdelijk niet bereikbaar. Plaats de pin op de kaart of probeer het opnieuw.');}
  return {results:docs.flatMap(d=>{
    const c=/POINT\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/.exec(d.centroide_ll||'');
    return c ? [{label:d.weergavenaam,lng:+c[1],lat:+c[2],street:d.straatnaam,number:String(d.huisnummer||'')+(d.huisletter||'')+(d.huisnummertoevoeging?'-'+d.huisnummertoevoeging:''),zip:d.postcode,city:d.woonplaatsnaam}] : [];
  })};
}
async function eventAddress(point,project,simulated,outside) {
  if(simulated)return outside?'Voorbeeldlocatie buiten de bouwplaats':address(project);
  try {
    const [first]=await pdok('reverse',{lat:String(point.lat),lon:String(point.lng),type:'adres',rows:'1',fl:'weergavenaam'});
    return clean(first?.weergavenaam,250)||null;
  } catch {return null;}
}
export async function workerData(db,user) {
  signedIn(user,'worker');
  const today=dayAt(Date.now());
  const [projects,rows,agency,home,corrections,planning,agreement]=await Promise.all([
    db.all('SELECT '+projectColumns+' FROM projecten WHERE active=1 AND from_day<=? AND (to_day IS NULL OR to_day>=?)'+(user.steel?' AND id IN (SELECT project_id FROM planning_diensten WHERE user_id=? AND day=?)':'')+' ORDER BY name',today,today,...(user.steel?[user.id,today]:[])),
    db.all(`WITH recent AS (
      SELECT work_day FROM registraties WHERE user_id=?
      ORDER BY (stop_server IS NULL) DESC,start_device DESC,id DESC LIMIT 65
    )
    SELECT r.*,EXISTS(SELECT 1 FROM overeenkomst_handtekeningen s WHERE s.registration_id=r.id) AS agreement_signed,
      COALESCE(t.minutes,0) AS travel_minutes,t.simulated AS travel_demo,
      t.minutes IS NOT NULL AS travel_calculated,t.own_minutes AS travel_own_minutes,
      CASE WHEN t.minutes IS NOT NULL AND t.own_minutes IS NULL THEN (${legacyTravelRuleSql}) END AS legacy_rule,
      CASE WHEN t.own_minutes IS NULL THEN t.meters END AS legacy_meters,
      CASE WHEN t.own_minutes IS NULL AND t.meters IS NOT NULL THEN (
        SELECT min(seconds) FROM reistijden WHERE home_id=t.home_id AND project_id=r.project_id AND meters=t.meters
        HAVING min(seconds)=max(seconds)
      ) END AS legacy_seconds,
      c.minutes AS approved_work_minutes,c.start_at AS corrected_start,c.stop_at AS corrected_stop,
      p.name AS project_name,p.street,p.number,p.zip,p.city,p.lat AS project_lat,p.lng AS project_lng,p.radius,
      COALESCE((SELECT effective_at FROM klokacties WHERE id=r.id),r.start_device) AS effective_start
    FROM registraties r JOIN projecten p ON p.id=r.project_id
    LEFT JOIN reisvergoedingen t ON t.registration_id=r.id AND t.user_id=r.user_id AND t.work_day=r.work_day
    LEFT JOIN correcties c ON c.id=(SELECT id FROM correcties WHERE registration_id=r.id AND status='approved' ORDER BY decided DESC,id DESC LIMIT 1)
    WHERE r.user_id=? AND r.work_day IN (SELECT work_day FROM recent)
    ORDER BY (r.stop_server IS NULL) DESC,r.start_device DESC,r.id DESC`,user.id,user.id),
    db.first('SELECT a.name FROM bemiddelaar_historie h JOIN bemiddelaars a ON a.id=h.agency_id WHERE h.user_id=? AND h.from_day<=? ORDER BY h.from_day DESC LIMIT 1',user.id,today),
    db.first('SELECT address,valid_from FROM huisadressen WHERE user_id=? ORDER BY valid_from DESC LIMIT 1',user.id),
    db.all('SELECT id,registration_id,start_at,stop_at,minutes,status,decided FROM correcties WHERE user_id=? ORDER BY created DESC LIMIT 150',user.id),
    upcomingPlanning(db,user.id,today),
    activeAgreement(db)
  ]);
  const records=[];
  let open=null;
  for(const {legacy_rule,legacy_meters,legacy_seconds,...record} of rows){
    if(record.stop_server===null){open=record;continue;}
    if(record.travel_calculated&&record.travel_own_minutes===null){
      record.travel_own_minutes=legacyOwnTravelMinutes(record.travel_minutes,legacy_rule,legacy_meters,legacy_seconds);
    }
    records.push(record);
  }
  return {today,projects,requiresAgreement:!!agreement,agency:agency?.name||null,open,home,corrections,planning,records};
}
export async function consent(db,user) {
  signedIn(user,'worker');
  if(!user.consent)await db.batch([db.prepare('UPDATE gebruikers SET consent=? WHERE id=? AND consent IS NULL',Date.now(),user.id),audit(db,user.id,'Locatie-informatie bevestigd',user.id)]);
  return {ok:true};
}
export async function clock(db,user,b) {
  signedIn(user,'worker');
  if(!user.consent)fail(403,'Bevestig eerst de informatie over locatiegebruik.');
  const kind=b.kind;
  if(kind!=='start'&&kind!=='stop')fail(400,'Ongeldige klokactie.');
  const id=clean(b.id,80);
  if(!/^[a-f0-9-]{36}$/i.test(id))fail(400,'Ongeldig actienummer.');
  const prior=await db.first('SELECT registration_id FROM klokacties WHERE id=? AND user_id=?',id,user.id);
  if(prior)return {ok:true,id:prior.registration_id};
  const now=Date.now();
  const simulated=b.simulated===true;
  if(simulated&&!user.demo)fail(403,'Een voorbeeldlocatie hoort bij een voorbeeldaccount.');
  const device=number(b.device,now-90*DAY,now+DAY,'Controleer de datum en tijd van je toestel.',true);
  const at=b.queued?Math.min(now,device):now;
  const day=dayAt(at);
  const drift=+(Math.abs(now-device)>10*MINUTE);
  const open=await db.first('SELECT r.*,COALESCE((SELECT effective_at FROM klokacties WHERE id=r.last_event),r.start_device) AS last_effective,COALESCE((SELECT effective_at FROM klokacties WHERE id=r.id),r.start_device) AS effective_start FROM registraties r WHERE user_id=? AND stop_server IS NULL',user.id);
  if(kind==='start'&&open)fail(409,'Er loopt al een registratie.');
  if(kind!=='start'&&!open)fail(409,'Er is geen lopende registratie voor deze actie.');
  if(open&&(open.last_effective>at||open.id!==b.registration))fail(409,'Deze klokactie sluit niet aan op de lopende registratie.');
  const project=await db.first('SELECT '+projectColumns+' FROM projecten WHERE id=?',open?.project_id||clean(b.project,80));
  if(!project||(kind==='start'&&(!project.active||project.from_day>day||(project.to_day&&project.to_day<day))))fail(409,'Dit project is op de klokdatum niet actief.');
  if(user.steel&&kind==='start'&&!await db.first('SELECT 1 FROM planning_diensten WHERE project_id=? AND user_id=? AND day=?',project.id,user.id,day))fail(403,'Je bent niet ingepland op dit project.');
  const point={
    lat:number(b.lat,-90,90,'Geen geldige GPS-locatie gevonden.'),lng:number(b.lng,-180,180,'Geen geldige GPS-locatie gevonden.'),
    accuracy:number(b.accuracy,0,990000,'Geen geldige GPS-nauwkeurigheid gevonden.')
  };
  if(kind==='start' && (!Number.isFinite(project.lat)||!Number.isFinite(project.lng)))fail(409,'Vul eerst de werklocatie in bij Uren → Projecten.');
  const meters=distance(point.lat,point.lng,project.lat,project.lng);
  const outside=+(meters>project.radius);
  if(outside&&b.confirm!==true)fail(409,'De locatie ligt buiten de projectstraal.',{code:'outside',meters,radius:project.radius,project:project.name});
  const planned=kind==='start'?await clockPlanning(db,user.id,day,project.id,b.planningReason):null;
  const agreement=kind==='start'?await activeAgreement(db):null;
  const signedAgreement=agreement?await agreementForClock(agreement,user,project,id,b.signature):null;
  const document=kind==='start'&&!agreement?await requiredDocument(db,project.id,user.id):null;
  let strokes=null;
  if(document){
    if(b.signature?.document!==document.id)requestSignature(document);
    strokes=validateStrokes(b.signature.strokes);
  }
  const street=await eventAddress(point,project,simulated,outside);
  const p=db.prepare;
  const regId=open?.id||id;
  let write;
  if(kind==='start'){
    const signatureGuard=agreement
      ? 'AND EXISTS (SELECT 1 FROM gebruikers WHERE id=? AND name IS ? AND business IS ?) AND EXISTS (SELECT 1 FROM projecten WHERE id=? AND name IS ?)'
      : 'AND NOT EXISTS (SELECT 1 FROM ('+requiredDocumentSql+') required WHERE required.id IS NOT ?)';
    const signatureArgs=agreement
      ? [user.id,user.name,user.business,project.id,project.name]
      : [project.id,user.id,document?.id||null];
    write=p('INSERT INTO registraties (id,user_id,project_id,agency_id,work_day,demo,start_server,start_device,start_lat,start_lng,start_accuracy,start_address,start_distance,start_outside,start_drift,last_event,planning_reason,planning_projects) SELECT ?,?,?,(SELECT agency_id FROM bemiddelaar_historie WHERE user_id=? AND from_day<=? ORDER BY from_day DESC LIMIT 1),?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM gebruikers WHERE id=? AND active=1 AND consent IS NOT NULL) '+
      'AND (SELECT id '+activeAgreementFilter+') IS ? '+signatureGuard+' ON CONFLICT DO NOTHING',
      id,user.id,project.id,user.id,day,day,+simulated,now,device,point.lat,point.lng,point.accuracy,street,meters,outside,drift,id,planned?.reason||null,planned?JSON.stringify(planned.projects):null,user.id,agreement?.id||null,...signatureArgs);
  }else{
    const gross=Math.round((at-open.effective_start)/MINUTE);
    // An open registration from an earlier version can contain a completed break.
    const workMinutes=Math.max(0,gross-Math.round(open.break_minutes));
    write=p('UPDATE registraties SET stop_server=?,stop_device=?,stop_lat=?,stop_lng=?,stop_accuracy=?,stop_address=?,stop_distance=?,stop_outside=?,stop_drift=?,demo=max(demo,?),break_since=NULL,work_minutes=?,last_event=? WHERE id=? AND user_id=? AND stop_server IS NULL AND last_event IS ?',now,device,point.lat,point.lng,point.accuracy,street,meters,outside,drift,+simulated,workMinutes,id,regId,user.id,open.last_event);
  }
  const statements=[write,p('INSERT OR IGNORE INTO klokacties SELECT ?,?,?,?,?,? FROM registraties WHERE id=? AND user_id=? AND last_event=?',id,user.id,regId,now,kind,at,regId,user.id,id)];
  const accepted='EXISTS (SELECT 1 FROM klokacties WHERE id=? AND user_id=? AND accepted_at=?)';
  if(document)statements.push(p(
    'INSERT INTO project_handtekeningen (project_id,user_id,document_id,registration_id,signed_at,strokes) '+
    'SELECT project_id,?,id,?,?,? FROM project_documenten WHERE id=? AND active=1 AND '+accepted+' ON CONFLICT (project_id,user_id) DO NOTHING',
    user.id,regId,now,strokes,document.id,id,user.id,now));
  if(signedAgreement)statements.push(p(
    'INSERT INTO overeenkomst_handtekeningen (registration_id,project_id,user_id,template_id,signed_at,profile,strokes) '+
    'SELECT ?,?,?,?,?,?,? WHERE '+accepted+' ON CONFLICT (registration_id) DO NOTHING',
    regId,project.id,user.id,agreement.id,now,signedAgreement.snapshot,signedAgreement.strokes,id,user.id,now));
  if(outside)statements.push(p('INSERT OR IGNORE INTO meldingen SELECT ?,?,?,?,?,?,?,?,? WHERE '+accepted,'notice-'+id,regId,kind,at,project.name,address(project),project.lat,project.lng,meters,id,user.id,now));
  statements.push(p('INSERT OR IGNORE INTO auditlog SELECT ?,?,?,?,NULL,?,? WHERE '+accepted,'audit-'+id,user.id,kind==='start'?'Werk gestart':'Werk gestopt',regId,JSON.stringify({device,outside,drift}),now,id,user.id,now));
  const result=await db.batch(statements);
  if(!result[0].meta.changes&&!await db.first('SELECT 1 FROM klokacties WHERE id=? AND user_id=?',id,user.id)){
    if(kind==='start'){
      const current=await activeAgreement(db);
      if(current){
        const [signer,location]=await Promise.all([
          db.first('SELECT id,name,business FROM gebruikers WHERE id=? AND active=1',user.id),
          db.first('SELECT id,name FROM projecten WHERE id=? AND active=1',project.id)
        ]);
        if(signer&&location)await agreementForClock(current,{...signer,digest:user.digest},location,id,b.signature);
      }else{
        const legacy=await requiredDocument(db,project.id,user.id);
        if(legacy&&legacy.id!==document?.id)requestSignature(legacy);
      }
    }
    fail(409,'De registratie is op een ander toestel gewijzigd. Vernieuw de app.');
  }
  return {ok:true,id:regId,outside:!!outside};
}
