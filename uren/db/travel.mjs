import { audit, clean, fail, guid, isDay, number } from './core.mjs';
import { signedIn } from './auth.mjs';
import { pdok } from './clock.mjs';

const defaultTravel={method:'route',own:0,fixed:0,round:0,direction:'up',cap:0,return:true,tiers:[]};
const travelRuleMatch=`from_day<=r.work_day AND
  (scope='project' AND target=r.project_id OR scope='agency' AND target=r.agency_id OR scope='default')`;
const travelRuleOrder="CASE scope WHEN 'project' THEN 1 WHEN 'agency' THEN 2 ELSE 3 END,from_day DESC";
export const travelRuleSql=`SELECT rule FROM vergoedingsregels WHERE ${travelRuleMatch} ORDER BY ${travelRuleOrder} LIMIT 1`;
// Legacy reimbursements use the rules still in force when they were completed.
export const legacyTravelRuleSql=`SELECT rule FROM (
  SELECT scope,from_day,rule,NULL AS deleted_at FROM vergoedingsregels WHERE ${travelRuleMatch}
  UNION ALL
  SELECT scope,from_day,rule,deleted_at FROM verwijderde_vergoedingsregels
  WHERE deleted_at>=r.stop_server AND ${travelRuleMatch}
) ORDER BY ${travelRuleOrder},deleted_at IS NULL,deleted_at LIMIT 1`;
const demoHome={id:'demo-home',address:'Voorbeeldstraat 10, 1234 AB Utrecht',lat:52.102,lng:5.162};
function pdokHome(doc){
  const c=/POINT\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/.exec(doc?.centroide_ll||'');
  return c&&doc.weergavenaam?{id:doc.id,address:doc.weergavenaam,lng:+c[1],lat:+c[2]}:null;
}
export async function findHome(user,b){
  signedIn(user,'worker');
  const zip=clean(b.zip,10).replace(/\s/g,'').toUpperCase();
  const no=clean(b.number,18);
  if(!/^\d{4}[A-Z]{2}$/.test(zip)||!/^\d+[a-z0-9 /-]*$/i.test(no))fail(400,'Vul een geldige postcode en huisnummer in.');
  if(user.demo&&zip==='1234AB'&&no==='10')return [{id:demoHome.id,address:demoHome.address}];
  const norm=n=>String(n||'').replace(/[ /-]/g,'').toLowerCase();
  try{
    const docs=await pdok('free',{q:zip+' '+no,fq:'type:adres',rows:'12',fl:'id,weergavenaam,huisnummer,huisletter,huisnummertoevoeging,postcode,centroide_ll'});
    return docs.filter(d=>norm(d.postcode)===norm(zip)&&norm([d.huisnummer,d.huisletter,d.huisnummertoevoeging].filter(Boolean).join(''))===norm(no))
      .map(pdokHome).filter(Boolean).map(({id,address})=>({id,address}));
  }catch{fail(502,'Adres zoeken lukt nu niet. Probeer het opnieuw.');}
}
export async function saveHome(db,user,b){
  signedIn(user,'worker');
  const id=clean(b.addressId,150);
  let item;
  if(user.demo&&id===demoHome.id)item=demoHome;
  else{
    if(!id)fail(400,'Kies een adres uit de zoekresultaten.');
    try{item=pdokHome((await pdok('lookup',{id,fl:'id,weergavenaam,centroide_ll'}))[0]);}
    catch{fail(502,'Het adres kon niet worden bevestigd.');}
    if(!item)fail(400,'Kies een geldig adres.');
  }
  const old=await db.first('SELECT address FROM huisadressen WHERE user_id=? ORDER BY valid_from DESC LIMIT 1',user.id);
  if(old?.address===item.address)return {ok:true};
  await db.batch([db.prepare('INSERT INTO huisadressen VALUES (?,?,?,?,?,?)',guid(),user.id,item.address,item.lat,item.lng,Date.now()),
    audit(db,user.id,'Huisadres gewijzigd',user.id,old?.address,item.address)]);
  return {ok:true};
}
export async function listHomes(db,user,id){
  signedIn(user,'admin');
  return {homes:await db.all('SELECT address,valid_from FROM huisadressen WHERE user_id=? ORDER BY valid_from DESC',id||'')};
}
export async function getTravelRules(db){
  return (await db.all('SELECT * FROM vergoedingsregels ORDER BY from_day DESC,scope,target')).map(row=>({...row,rule:JSON.parse(row.rule)}));
}
export async function saveTravelRule(db,user,b){
  signedIn(user,'admin');
  const target=await policyTarget(db,b.scope,b.target,'default');
  if(!isDay(b.from_day)||!['route','fixed','tier'].includes(b.method))fail(400,'Kies een geldige ingangsdatum en methode.');
  const round=number(b.round??0,0,30);
  if(![0,5,15,30].includes(round))fail(400,'Kies een geldige afronding.');
  const tiers=b.method==='tier'&&Array.isArray(b.tiers)?b.tiers.slice(0,30).map(t=>({km:number(t.km,0,2000),minutes:number(t.minutes,0,1440)})).sort((a,b)=>a.km-b.km):[];
  if(b.method==='tier'&&(!tiers.length||tiers[0].km!==0||new Set(tiers.map(t=>t.km)).size!==tiers.length))fail(400,'Begin de staffel bij 0 km en gebruik unieke afstanden.');
  const rule={method:b.method,round,tiers,direction:b.direction==='down'?'down':'up',return:b.return!==false,
    own:number(b.own??0,0,1440),fixed:number(b.fixed??0,0,1440),cap:number(b.cap??0,0,1440)};
  const id=guid(),saved=JSON.stringify(rule);
  await db.batch([
    db.prepare(`INSERT INTO auditlog (id,actor,action,target,old,value,at)
      SELECT ?,?,'Vergoedingsregel opgeslagen',COALESCE(previous.id,?),previous.rule,?,?
      FROM (SELECT 1) LEFT JOIN vergoedingsregels previous
        ON previous.scope=? AND previous.target=? AND previous.from_day=?`,
      guid(),user.id,id,saved,Date.now(),b.scope,target,b.from_day),
    db.prepare('INSERT INTO vergoedingsregels VALUES (?,?,?,?,?) ON CONFLICT(scope,target,from_day) DO UPDATE SET rule=excluded.rule',
      id,b.scope,target,b.from_day,saved)
  ]);
  return {ok:true};
}
export async function removeTravelRule(db,user,b){
  signedIn(user,'admin');
  const id=clean(b.id,90);
  if(!id)fail(400,'Kies een reisvergoedingsregel.');
  const now=Date.now();
  await db.batch([
    db.prepare(`INSERT INTO verwijderde_vergoedingsregels (id,scope,target,from_day,rule,deleted_at)
      SELECT id,scope,target,from_day,rule,? FROM vergoedingsregels WHERE id=?`,now,id),
    db.prepare(`INSERT INTO auditlog (id,actor,action,target,old,value,at)
      SELECT ?,?,'Vergoedingsregel verwijderd',id,rule,NULL,? FROM vergoedingsregels WHERE id=?`,guid(),user.id,now,id),
    db.prepare('DELETE FROM vergoedingsregels WHERE id=?',id)
  ]);
  return {ok:true};
}
export async function policyTarget(db,scope,raw,all){
  if(scope===all)return '';
  const table={agency:'bemiddelaars',project:'projecten'}[scope];
  const value=clean(raw,90);
  if(!['agency','project'].includes(scope)||!await db.first('SELECT 1 FROM '+table+' WHERE id=?',value))fail(400,'Kies een geldige bemiddelaar of een geldig project.');
  return value;
}
function travelAmounts(rule,route){
  const legs=rule.return?2:1;
  let minutes=rule.fixed;
  if(rule.method==='route')minutes=route.seconds/60*legs;
  if(rule.method==='tier')minutes=rule.tiers.filter(t=>t.km<=route.meters/1000).at(-1).minutes*legs;
  const ownMinutes=Math.min(minutes,rule.own*legs);
  minutes-=ownMinutes;
  if(rule.round)minutes=Math[rule.direction==='down'?'floor':'ceil'](minutes/rule.round)*rule.round;
  return {own:Math.round(ownMinutes),paid:Math.round(rule.cap?Math.min(rule.cap,minutes):minutes)};
}
export function legacyOwnTravelMinutes(paid,policy,meters,seconds){
  const rule=policy?JSON.parse(policy):defaultTravel;
  if(rule.method==='fixed'?meters!==null:meters===null||seconds===null)return null;
  const amounts=travelAmounts(rule,{meters,seconds});
  // The applicable rule may have changed since the reimbursement was recorded.
  return amounts.paid===paid?amounts.own:null;
}
async function routeFor(db,env,home,r){
  const key=[home.id,r.project_id,r.lat,r.lng];
  const existing=await db.first('SELECT meters,seconds FROM reistijden WHERE home_id=? AND project_id=? AND project_lat=? AND project_lng=?',...key);
  if(existing)return existing;
  let route;
  if(env.DEMO_MODE==='1'){
    const meters=Math.round(12000+Math.hypot(home.lat-r.lat,home.lng-r.lng)*112000);
    route={meters,seconds:Math.round(420+meters/21)};
  }else{
    if(!env.ORS_API_KEY)return null;
    try{
      const res=await fetch('https://api.openrouteservice.org/v2/directions/driving-car/json',{method:'POST',headers:{Authorization:env.ORS_API_KEY,'Content-Type':'application/json'},
        body:JSON.stringify({coordinates:[[home.lng,home.lat],[r.lng,r.lat]],geometry:false,instructions:false}),signal:AbortSignal.timeout(4500)});
      if(!res.ok)return null;
      const summary=(await res.json()).routes?.[0]?.summary;
      if(Number.isFinite(summary?.distance)&&Number.isFinite(summary?.duration))route={meters:summary.distance,seconds:summary.duration};
    }catch{return null;}
  }
  if(!route)return null;
  await db.run('INSERT OR IGNORE INTO reistijden VALUES (?,?,?,?,?,?)',...key,route.meters,route.seconds);
  return route;
}
export async function computeTravel(db,env,id){
  const r=await db.first(`SELECT r.*,p.lat,p.lng,(${travelRuleSql}) AS travel_rule
    FROM registraties r JOIN projecten p ON p.id=r.project_id WHERE r.id=?`,id);
  if(!r?.stop_server||r.auto_closed&&!r.auto_confirmed)return;
  if(await db.first('SELECT 1 FROM reisvergoedingen WHERE user_id=? AND work_day=?',r.user_id,r.work_day))return;
  const rule=r.travel_rule?JSON.parse(r.travel_rule):defaultTravel;
  const home=await db.first('SELECT * FROM huisadressen WHERE user_id=? AND valid_from<=? ORDER BY valid_from DESC LIMIT 1',r.user_id,r.start_device);
  if(!home&&rule.method!=='fixed')return;
  const route=rule.method==='fixed'?null:await routeFor(db,env,home,r);
  if(rule.method!=='fixed'&&!route)return;
  const {own,paid}=travelAmounts(rule,route);
  await db.run('INSERT OR IGNORE INTO reisvergoedingen (user_id,work_day,registration_id,home_id,minutes,meters,simulated,own_minutes) VALUES (?,?,?,?,?,?,?,?)',
    r.user_id,r.work_day,r.id,home?.id??null,paid,route?.meters??null,+(!!route&&env.DEMO_MODE==='1'),own);
}
