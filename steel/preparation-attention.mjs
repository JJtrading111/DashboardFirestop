import {can} from '../public/permissions.mjs';
import {hasRouteAccess,isNavigationAdmin} from '../public/model.mjs';
import {addWorkdays,callDay} from '../public/call-list-rules.mjs';

export function preparationAttention({db,readState,canCalculate,fail,now=()=>Date.now()}){
 db.exec(`CREATE TABLE IF NOT EXISTS preparation_calculators(company TEXT PRIMARY KEY,user TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS preparation_attention(preparation TEXT PRIMARY KEY,assigned_user TEXT NOT NULL,assigned_at INTEGER NOT NULL,seen_at INTEGER,reviewed_at INTEGER);`);
 const all=(sql,...p)=>db.prepare(sql).all(...p),one=(sql,...p)=>db.prepare(sql).get(...p),run=(sql,...p)=>db.prepare(sql).run(...p);
 const eligible=(user,company,state)=>user?.status==='actief'&&(user.rbac?can(user,'menu.nieuw',company)&&can(user,'calculator.editOwn',company):hasRouteAccess(user,'nieuw'))&&canCalculate(user,company,state);
 function sync(state=readState()){
  const configured=new Map(all('SELECT company,user FROM preparation_calculators').map(c=>[c.company,c.user]));
  const rows=all("SELECT id,company,calculatorId,createdAt FROM calculation_preparations WHERE deletedAt IS NULL AND offerId IS NULL AND status='wachten_op_stukken'");
  for(const row of rows){
   const selected=configured.get(row.company),user=state.users.find(u=>u.id===selected);
   if(!selected||!eligible(user,row.company,state))continue;
   if(row.calculatorId!==selected){run('UPDATE calculation_preparations SET calculatorId=?,revision=revision+1 WHERE id=?',selected,row.id);run('INSERT INTO preparation_events(preparation,created,actor,author,note,changes) VALUES(?,?,?,?,?,?)',row.id,now(),'','Systeem','Automatisch toegewezen aan de vaste calculator.',JSON.stringify({calculator:[state.users.find(u=>u.id===row.calculatorId)?.name||'',user.name]}));}
   const previous=one('SELECT * FROM preparation_attention WHERE preparation=?',row.id);
   if(!previous)run('INSERT INTO preparation_attention VALUES(?,?,?,NULL,NULL)',row.id,selected,row.createdAt);
   else if(previous.assigned_user!==selected)run('UPDATE preparation_attention SET assigned_user=?,assigned_at=?,seen_at=NULL,reviewed_at=NULL WHERE preparation=?',selected,now(),row.id);
  }
 }
 function list(user,state=readState()){
  if(!hasRouteAccess(user,'nieuw'))return {count:0,rows:[]};
  sync(state);const today=callDay(now());
  const rows=all(`SELECT p.id,p.company,p.name,p.applicant,p.offerNumber,a.assigned_at,a.seen_at,a.reviewed_at
   FROM calculation_preparations p JOIN preparation_attention a ON a.preparation=p.id
   WHERE a.assigned_user=? AND p.calculatorId=? AND p.deletedAt IS NULL AND p.offerId IS NULL AND p.status='wachten_op_stukken'
   ORDER BY a.assigned_at,p.id`,user.id,user.id).filter(r=>eligible(user,r.company,state)).map(r=>{
    const unseen=r.seen_at==null,unseenReminder=unseen&&today>=addWorkdays(callDay(r.assigned_at),5);
    const anchor=new Date(callDay(r.reviewed_at??r.seen_at??r.assigned_at)+'T12:00:00Z');anchor.setUTCDate(anchor.getUTCDate()+7);
    const reviewDue=today>=anchor.toISOString().slice(0,10);
    return {id:r.id,company:r.company,name:r.name,applicant:r.applicant,offerNumber:r.offerNumber,unseen,unseenReminder,reviewDue};
   }).filter(r=>r.unseen||r.reviewDue);
  return {count:rows.length,rows};
 }
 function acknowledge(user,{id,action}){
  if(!hasRouteAccess(user,'nieuw')||!['seen','reviewed'].includes(action))fail(403,'Je kunt deze melding niet afhandelen.');
  sync();const row=one(`SELECT p.company,p.calculatorId,a.seen_at FROM calculation_preparations p JOIN preparation_attention a ON a.preparation=p.id
   WHERE p.id=? AND p.deletedAt IS NULL AND p.offerId IS NULL AND p.status='wachten_op_stukken' AND a.assigned_user=?`,id,user.id);
  if(!row||row.calculatorId!==user.id||!eligible(user,row.company))fail(404,'Deze aanvraag is niet aan jou toegewezen.');
  if(action==='seen'&&row.seen_at!=null)return {ok:true};
  if(action==='reviewed'&&!list(user).rows.some(r=>r.id===id&&r.reviewDue))return {ok:true};
  const at=now();run('UPDATE preparation_attention SET seen_at=coalesce(seen_at,?),reviewed_at=? WHERE preparation=?',at,at,id);
  run('INSERT INTO preparation_events(preparation,created,actor,author,note,changes) VALUES(?,?,?,?,?,?)',id,at,user.id,user.name,action==='seen'?'Aanvraag gezien; wacht op stukken.':'Stukken gecontroleerd; nog niet ontvangen.','{}');
  return {ok:true};
 }
 function settings(user,input,state=readState()){
  if(!isNavigationAdmin(user)||!hasRouteAccess(user,'settings'))fail(403,'Alleen hoofdbeheer kan een vaste calculator instellen.');
  if(input){
   const company=state.companies.find(c=>c.id===input.company),selected=state.users.find(u=>u.id===input.userId);
   if(!company||!eligible(selected,company.id,state))fail(400,'Kies een actieve calculator met toegang tot Nieuw voor dit bedrijf.');
   run('INSERT INTO preparation_calculators VALUES(?,?) ON CONFLICT(company) DO UPDATE SET user=excluded.user',company.id,selected.id);sync(state);
  }
  const configured=new Map(all('SELECT company,user FROM preparation_calculators').map(r=>[r.company,r.user]));
  return {companies:state.companies.map(c=>({id:c.id,name:c.name,userId:configured.get(c.id)||'',calculators:state.users.filter(u=>eligible(u,c.id,state)).map(u=>({id:u.id,name:u.name}))}))};
 }
 const defaults=companies=>Object.fromEntries(all('SELECT company,user FROM preparation_calculators').filter(r=>companies.some(c=>c.id===r.company)).map(r=>[r.company,r.user]));
 return {sync,list,acknowledge,settings,defaults};
}
