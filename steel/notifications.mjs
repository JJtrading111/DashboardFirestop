import {randomUUID} from 'node:crypto';
import {isNavigationAdmin} from '../public/model.mjs';
import {can} from '../public/permissions.mjs';
import {notificationRules,names,manager,preparationRecipient} from './notification-rules.mjs';
import {HOUR,atAmsterdam,afterWorkHours,deadlineAt,localMinute,previousWorkday} from './notification-time.mjs';

const describe=u=>({id:u.id,name:u.name});
const ready=prep=>!prep.offerId&&['klaar_voor_calculatie','te_calculeren'].includes(prep.status);
const same=(a,b)=>a.length===b.length&&a.every((id,i)=>id===b[i]);
const norm=value=>String(value||'').trim().toLowerCase();
const upcomingTitle='Indiening bewaken';
const captions={ready:'De stukken zijn compleet.',due:'Controleer de indiening voor iedere ontvanger.',overdue:'De tijd voor het indienen van de prijs is verstreken.'};
const kindFor=row=>row.project?'project':row.prep.kind;

// Alleen de server schrijft taken en bewijzen. De brongegevens en toegangsrechten
// worden opnieuw gelezen bij elke controle, ook bij het claimen van een pop-up.
export function createNotifications({db,readState,fail,steel,getRoles=()=>[],now=Date.now}){
 const rules=notificationRules({db,fail,getRoles});
 db.exec(`CREATE TABLE IF NOT EXISTS notification_tasks(
  id TEXT PRIMARY KEY,company TEXT NOT NULL,subject TEXT NOT NULL,event TEXT NOT NULL,
  active INTEGER NOT NULL,data TEXT NOT NULL,UNIQUE(company,subject,event));
 CREATE TABLE IF NOT EXISTS notification_popups(
  task TEXT NOT NULL,user TEXT NOT NULL,generation INTEGER NOT NULL,claimed INTEGER,PRIMARY KEY(task,user));
 CREATE TABLE IF NOT EXISTS notification_log(
  id INTEGER PRIMARY KEY,company TEXT NOT NULL,subject TEXT NOT NULL,at INTEGER NOT NULL,
  actor TEXT NOT NULL,author TEXT NOT NULL,text TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS notification_history ON notification_log(company,subject,id);
 CREATE TABLE IF NOT EXISTS notification_submissions(
  company TEXT NOT NULL,subject TEXT NOT NULL,offer TEXT NOT NULL,version INTEGER NOT NULL,recipient TEXT NOT NULL,
  submitted INTEGER,proof TEXT,receipt TEXT,actor TEXT NOT NULL,at INTEGER NOT NULL,
  PRIMARY KEY(company,subject,offer,version,recipient));
 CREATE TABLE IF NOT EXISTS notification_declined(
  company TEXT NOT NULL,subject TEXT NOT NULL,actor TEXT NOT NULL,reason TEXT NOT NULL,at INTEGER NOT NULL,
  PRIMARY KEY(company,subject));`);
 const statements=new Map();
 function stmt(sql){
  if(!statements.has(sql))statements.set(sql,db.prepare(sql));
  return statements.get(sql);
 }
 const one=(sql,...args)=>stmt(sql).get(...args),all=(sql,...args)=>stmt(sql).all(...args),run=(sql,...args)=>stmt(sql).run(...args);
 function atomic(fn){
  db.exec('SAVEPOINT notification_cycle');
  try{const result=fn();db.exec('RELEASE notification_cycle');return result;}
  catch(e){db.exec('ROLLBACK TO notification_cycle; RELEASE notification_cycle');throw e;}
 }
 function context(actor,state=readState()){
  const users=new Map(state.users.filter(u=>u.status==='actief').map(u=>[u.id,u]));
  const viewer=users.get(actor?.id);
  if(actor!==undefined&&!viewer)fail(403,'Je account is niet actief.');
  return {state,viewer,users,companies:new Map(state.companies.map(c=>[c.id,c.name])),at:now(),rule:rules.load(),
   fixed:new Map(all('SELECT company,user FROM preparation_calculators').map(c=>[c.company,c.user])),tasks:[]};
 }
 function log(c,item,text,actor=null){
  run('INSERT INTO notification_log(company,subject,at,actor,author,text) VALUES(?,?,?,?,?,?)',
   item.company,item.subject,c.at,actor?.id||'',actor?.name||'Systeem',text);
 }
 function record(c,prep,changes,note,actor=null){
  run('INSERT INTO preparation_events(preparation,created,actor,author,note,changes) VALUES(?,?,?,?,?,?)',
   prep.id,c.at,actor?.id||'',actor?.name||'Systeem',note,JSON.stringify(changes));
 }
 function changeCalculator(c,prep,u,actor){
  if(prep.calculatorId===u.id)return;
  run('UPDATE calculation_preparations SET calculatorId=?,revision=revision+1 WHERE id=?',u.id,prep.id);
  record(c,prep,{calculator:[c.users.get(prep.calculatorId)?.name||'',u.name]},actor?'Toegewezen vanuit Meldingen.':'Toegewezen aan de vaste calculator.',actor);
  prep.calculatorId=u.id;
 }
 function eligible(c,user,row,area,risk){
  return !!user&&rules.member(user,row.company)&&steel.canNotify(user,c.state,row,area,risk);
 }
 function access(c,item){
  const {job,prep,project}=item;
  const area=project?'projects':job?'offers':'calculator';
  const visible=[],assignees=[];
  for(const user of c.users.values()){
   const canView=eligible(c,user,job||prep,area,item.risk?.key);
   if(canView)visible.push(user);
   if(job?canView:eligible(c,user,prep,'assign'))assignees.push(user);
  }
  item.visible=visible;
  item.assignees=assignees;
  item.admins=visible.filter(u=>!isNavigationAdmin(u)&&manager(u,item.company));
  item.chiefs=visible.filter(isNavigationAdmin);
  if(!item.admins.length)item.admins=item.chiefs;
 }
 // Een aanbod is pas verzonden wanneer de huidige versie voor iedere vereiste
 // ontvanger is aangeboden. Een herinnering of een onzekere verzending telt nooit.
 function submission(item){
  const {job,prep,company,subject}=item;
  const version=job?.version||0,offer=job?.id||'';
  const contacts=job?all('SELECT email,closed FROM steel_contacts WHERE job=?',offer):[];
  const messages=job?all("SELECT email,status,sent_at,created FROM steel_mail WHERE job=? AND v=? AND kind='offerte'",offer,version):[];
  const saved=all('SELECT * FROM notification_submissions WHERE company=? AND subject=? AND offer=? AND version=?',company,subject,offer,version);
  const closed=new Set(contacts.filter(r=>r.closed).map(r=>norm(r.email)));
  const ids=new Map();
  for(const r of [...contacts,...messages]){
   const id=norm(r.email);
   if(id&&!closed.has(id))ids.set(id,id);
  }
  if(!ids.size)ids.set(preparationRecipient(prep),prep.applicant||'Aanvrager');
  item.version=version;
  item.recipients=[...ids].map(([id,name])=>{
   const mail=messages.find(m=>norm(m.email)===id&&m.status==='aangeboden'&&version>0);
   const external=saved.find(r=>r.recipient===id);
   return {id,name,submitted:!!(mail||external?.submitted),receipt:!!external?.receipt,submittedAt:external?.submitted||mail?.sent_at||mail?.created||null};
  });
  return item.recipients.every(r=>r.submitted&&(!item.requireReceipt||r.receipt));
 }
 function recipientUsers(item,rule,owner,manual=false){
  const {visible,admins,company}=item;
  let targets=[];
  if(manual&&owner)targets=[owner];
  else if(rule.recipient==='user')targets=visible.filter(u=>u.id===rule.targetId);
  else if(rule.recipient==='role')targets=visible.filter(u=>rules.roleIds(u,company).includes(rule.targetId));
  else if(rule.recipient==='management')targets=admins;
  else if(owner)targets=[owner];
  if(!targets.length&&rule.substituteId)targets=visible.filter(u=>u.id===rule.substituteId);
  if(!targets.length)targets=admins;
  return targets;
 }
 function preparationOwner(c,item){
  const {company,job,prep}=item;
  const lead=job?.lead||prep.leadId,seller=lead&&c.state.workspaces?.[company]?.[lead]?.ownerId;
  const creator=job&&one('SELECT user FROM steel_job_owner WHERE job=?',job.id)?.user;
  const order=[prep.calculatorId,c.fixed.get(company),seller,creator];
  return order.find(id=>item.visible.some(u=>u.id===id)&&(job||item.assignees.some(u=>u.id===id)))||'';
 }
 function trigger(item,rule,at){
  const {event,prep}=item;
  if(event==='due'){
   const early=previousWorkday(prep.deadline,rule.time);
   const last=prep.deadlineTime?item.by-2*HOUR:Infinity;
   const first=Math.min(early,last);
   if(!rule.enabled||at<first)return {upcoming:true,start:first,phase:0,next:rule.enabled?first:item.by};
   return {start:first,phase:at>=last?2:1,next:Math.min(at<last?last:Infinity,item.by)};
  }
  if(event==='overdue')return {start:item.by,phase:1};
  return {start:at,phase:1};
 }
 function store(item){
  run(`INSERT INTO notification_tasks VALUES(?,?,?,?,1,?)
    ON CONFLICT(company,subject,event) DO UPDATE SET active=1,data=excluded.data`,
   item.id,item.company,item.subject,item.event,JSON.stringify(item.data));
 }
 function syncTask(c,item,event,rule){
  const {at}=c,{company,subject,prep}=item;
  const entry={...item,event,rule};
  const previous=one('SELECT id,data,active FROM notification_tasks WHERE company=? AND subject=? AND event=?',company,subject,event);
  entry.id=previous?.id||randomUUID();
  const old=previous?.active?JSON.parse(previous.data):null;
  const anchor=[prep?.deadline,prep?.deadlineTime,prep?.offerId,entry.version,entry.source].join('|');
  const changed=old?.anchor!==anchor;
  // De afgesproken behandelaar gaat mee wanneer een indiening te laat raakt.
  const prior=!old&&event==='overdue'?one("SELECT data FROM notification_tasks WHERE company=? AND subject=? AND event='due' AND active=1",company,subject):null;
  const assignment=prior?JSON.parse(prior.data):old;
  const override=assignment?.source===entry.source&&entry.visible.find(u=>u.id===assignment.assigned);
  const owner=override||entry.visible.find(u=>u.id===entry.source);
  const t=trigger(entry,rule,at);
  const scheduled=assignment?.checkAt&&assignment.checkAt<=at;
  if(t.upcoming&&(scheduled||!changed&&old?.phase===-1)){
   t.upcoming=false;t.phase=-1;t.start=scheduled?assignment.checkAt:old.start;
  }
  const activated=!old||changed||old.upcoming!==!!t.upcoming;
  const start=activated?t.start:old.start;
  const data={anchor,source:entry.source,start,upcoming:!!t.upcoming,phase:t.phase,createdAt:old?.createdAt??at,
   updatedAt:old?.updatedAt??at,ownerId:owner?.id||'',assigned:override?.id||'',
   picked:!!override&&!!old?.picked&&!changed,checkAt:assignment?.checkAt??null,
   generation:old?.generation||0,lastSentAt:old?.lastSentAt||0};
  const set=new Set();
  const add=users=>users.forEach(u=>set.add(u.id));
  const targets=recipientUsers(entry,rule,owner,!!override);
  if(!data.ownerId&&targets.length===1)data.ownerId=targets[0].id;
  let escalate=rule.escalateHours?afterWorkHours(start,rule.escalateHours):Infinity;
  if(event==='ready'&&rule.escalateHours&&entry.by)escalate=Math.min(escalate,entry.by-(prep.deadlineTime?2*HOUR:0));
  data.escalated=!data.upcoming&&at>=escalate;
  if(!data.upcoming){
   add(targets);
   if(event==='overdue'||event==='project.loss'||event==='ready'&&!owner)add(entry.admins);
   if(data.escalated)add(event==='overdue'?entry.chiefs:entry.admins);
  }
  if(scheduled){
   data.checkAt=null;
  }
  const repeat=rule.repeatHours*HOUR;
  const repeatDue=repeat&&data.lastSentAt+repeat<=at;
  const remind=!data.upcoming&&(activated||old.phase!==t.phase||scheduled||repeatDue);
  const recipients=[...set].sort();
  if(remind||!old||!same(old.recipients,recipients)||data.escalated!==old.escalated){
   data.updatedAt=at;
   if(remind){data.generation++;data.lastSentAt=at;}
   for(const user of old?.recipients||[])if(!set.has(user))run('DELETE FROM notification_popups WHERE task=? AND user=?',entry.id,user);
   for(const user of recipients)if(remind||!old?.recipients.includes(user)){
    run(`INSERT INTO notification_popups VALUES(?,?,?,NULL) ON CONFLICT(task,user) DO UPDATE SET generation=excluded.generation,claimed=NULL`,entry.id,user,data.generation);
   }
   if(data.escalated&&!old?.escalated)log(c,entry,event==='overdue'?'Geëscaleerd naar hoofdbeheer.':'Geëscaleerd naar bedrijfsbeheer.');
  }
  data.recipients=recipients;
  const next=Math.min(...[t.next,!data.upcoming&&escalate,data.checkAt,!data.upcoming&&repeat?data.lastSentAt+repeat:null].filter(v=>v>at));
  data.nextAt=Number.isFinite(next)?next:null;
  entry.data=data;
  if(!old||JSON.stringify(data)!==previous.data)store(entry);
  if(!old&&!data.upcoming||old?.upcoming&&!data.upcoming)log(c,entry,names.get(event)+' · taak geopend.');
  if(old&&old.ownerId!==data.ownerId)log(c,entry,'Verantwoordelijke gewijzigd naar '+(c.users.get(data.ownerId)?.name||'nog toe te wijzen')+'.');
  c.tasks.push(entry);
 }
 function preparations(c){
  for(const prep of all("SELECT * FROM calculation_preparations WHERE deletedAt IS NULL AND deadline<>''")){
   const company=prep.company,subject='preparation:'+prep.id;
   if(!c.companies.has(company)||one('SELECT 1 FROM notification_declined WHERE company=? AND subject=?',company,subject))continue;
   const by=deadlineAt(prep.deadline,prep.deadlineTime);
   if(!Number.isFinite(by))continue;
   const job=prep.offerId?one(`SELECT j.*,f.lossReason FROM steel_jobs j LEFT JOIN steel_offer_followup f ON f.job=j.id
    WHERE j.id=? AND j.company=?`,prep.offerId,company):null;
   if(prep.offerId&&(!job||job.won||job.lossReason))continue;
   const rule=event=>c.rule(company,prep.kind,event);
   const item={company,subject,prep,job,name:prep.name,by,requireReceipt:rule('due').requireReceipt};
   if(submission(item))continue;
   const fixed=c.users.get(c.fixed.get(company));
   if(ready(prep)&&rule('ready').enabled&&!eligible(c,c.users.get(prep.calculatorId),prep,'assign')&&eligible(c,fixed,prep,'assign')){
    changeCalculator(c,prep,fixed);
    log(c,item,'Toegewezen aan vaste calculator '+fixed.name+'.');
   }
   access(c,item);
   item.source=preparationOwner(c,item);
   if(ready(prep)&&rule('ready').enabled)syncTask(c,item,'ready',rule('ready'));
   const event=c.at>=by?'overdue':'due';
   if(event==='due'||rule(event).enabled)syncTask(c,item,event,rule(event));
  }
 }
 function reconcile(c){
  preparations(c);
  for(const project of steel.projectSignals(c.state)){
   const company=project.company;
   if(!project.risks.length||!c.companies.has(company))continue;
   const job=one('SELECT * FROM steel_jobs WHERE id=? AND company=?',project.id,company);
   if(!job)continue;
   for(const risk of project.risks){
    const event='project.'+risk.key,rule=c.rule(company,'project',event);
    if(!rule.enabled||!names.has(event))continue;
    // Houd het logboek van elk financieel risico apart, ook als het project
    // tegelijkertijd een ander signaal met ruimere leesrechten heeft.
    const item={company,subject:'project:'+project.id+':'+risk.key,project,job,source:project.ownerId||'',name:project.name,recipients:[],version:job.version,risk};
    access(c,item);
    syncTask(c,item,event,rule);
   }
  }
  const live=new Set(c.tasks.map(t=>t.id));
  for(const closed of all('SELECT * FROM notification_tasks WHERE active=1')){
   if(live.has(closed.id))continue;
   run('UPDATE notification_tasks SET active=0,data=json_set(data,\'$.closedAt\',?) WHERE id=?',c.at,closed.id);
   run('DELETE FROM notification_popups WHERE task=?',closed.id);
   if(!JSON.parse(closed.data).upcoming)log(c,closed,names.get(closed.event)+' · taak gesloten.');
  }
  return c;
 }
 function rights(item,u){
  const company=item.company,admin=manager(u,company),isProject=!!item.project;
  const isOffer=!isProject&&!!item.job;
  const allowed=key=>!u.rbac||can(u,key,company);
  const own=item.prep?.calculatorId===u.id||!item.job&&one('SELECT actor FROM preparation_events WHERE preparation=? ORDER BY eventId LIMIT 1',item.prep.id)?.actor===u.id;
  const edit=isProject?allowed('projects.alerts'):isOffer?allowed('offers.edit'):
   allowed(own?'calculator.editOwn':'calculator.editOthers');
  const transfer=admin||!item.job&&edit&&allowed('calculator.transfer');
  const canRegister=isOffer?steel.allowed(u,company,'verzenden'):edit;
  const actions=[];
  if(!item.data.upcoming&&(admin||edit)&&item.assignees.includes(u)&&!item.data.picked)actions.push('pickup');
  if(transfer&&item.assignees.length)actions.push('assign');
  if(admin||edit)actions.push('note');
  if(!isProject){
   if(edit)actions.push('delay');
   if(isOffer?allowed('offers.status'):edit)actions.push('decline');
   if(canRegister&&item.recipients.some(r=>!r.submitted))actions.push('external');
   if(canRegister&&item.requireReceipt&&item.recipients.some(r=>r.submitted&&!r.receipt))actions.push('receipt');
  }
  return actions;
 }
 function visibleTo(item,u){
  return item.visible.includes(u)&&(item.data.recipients.includes(u.id)||manager(u,item.company)||
    item.data.upcoming&&(item.data.ownerId===u.id||recipientUsers(item,item.rule,item.visible.find(v=>v.id===item.data.ownerId)).includes(u)));
 }
 function revision(item,logId){
  return JSON.stringify([logId,item.prep?.deadline,item.prep?.deadlineTime,item.prep?.offerId,
    item.version,item.data.ownerId,!!item.requireReceipt]);
 }
 function rowFor(c,item,closed=false){
  const {viewer:u}=c,{company,event,prep,data,project,risk}=item;
  const actions=closed?[]:rights(item,u);
  const popup=!closed&&one('SELECT generation FROM notification_popups WHERE task=? AND user=? AND claimed IS NULL',item.id,u.id);
  const log=all('SELECT id,at,author,text FROM notification_log WHERE company=? AND subject=? ORDER BY id DESC LIMIT 50',company,item.subject);
  const title=data.upcoming?upcomingTitle:risk?.label||names.get(event);
  const body=closed?'Taak gesloten.':data.phase===-1?'Het afgesproken controlemoment is bereikt.':
   risk?.action||(event==='ready'&&data.escalated?'Nog niet opgepakt. Wijs een calculator aan.':captions[event]);
  return {id:item.id,revision:revision(item,log[0]?.id),company,companyName:c.companies.get(company),kind:kindFor(item),event,title,body,name:item.name,
   urgent:!closed&&(event==='overdue'||data.escalated||risk?.severity==='critical'),
   preparationId:prep&&!item.job?prep.id:'',offerId:prep?.offerId||'',projectId:project?.id||'',
   deadline:prep?.deadline||'',deadlineTime:prep?.deadlineTime||'',createdAt:data.createdAt,updatedAt:closed?data.closedAt:data.updatedAt,
   nextAt:closed?null:data.nextAt,ownerId:data.ownerId,ownerName:c.users.get(data.ownerId)?.name||'',status:closed?'closed':data.upcoming?'upcoming':data.picked?'picked':'open',
   lastAction:log[0]?.text||'',popup:!!popup,actions,candidates:actions.includes('assign')?item.assignees.map(describe):[],
   recipients:item.recipients,version:item.version,requireReceipt:!!item.requireReceipt,log};
 }
 function history(c){
  const companies=[...c.companies.keys()].filter(cid=>manager(c.viewer,cid));
  if(!companies.length)return [];
  const found=[],seen=new Set();
  const closed=stmt(`SELECT * FROM notification_tasks n WHERE active=0
    AND company IN (SELECT value FROM json_each(?))
    AND NOT EXISTS(SELECT 1 FROM notification_tasks t WHERE t.company=n.company AND t.subject=n.subject AND t.active=1)
    ORDER BY json_extract(data,'$.closedAt') DESC`);
  for(const task of closed.iterate(JSON.stringify(companies))){
   const {company,subject,event}=task;
   if(seen.has(subject))continue;
   seen.add(subject);
   const data=JSON.parse(task.data);
   const item={id:task.id,company,subject,event,data,recipients:[]};
   if(subject.startsWith('project:')){
    const key=event.slice('project.'.length);
    const id=subject.slice('project:'.length,-key.length-1);
    item.job=one('SELECT * FROM steel_jobs WHERE id=? AND company=? AND won IS NOT NULL',id,company);
    if(!item.job||!eligible(c,c.viewer,item.job,'projects',key))continue;
    item.project=item.job;
    item.name=item.job.name;
   }else{
    const id=subject.slice('preparation:'.length);
    const prep=one('SELECT * FROM calculation_preparations WHERE id=? AND company=? AND deletedAt IS NULL',id,company);
    if(!prep)continue;
    const job=prep.offerId&&one('SELECT * FROM steel_jobs WHERE id=? AND company=?',prep.offerId,company);
    if(prep.offerId&&!job||!eligible(c,c.viewer,job||prep,job?'offers':'calculator'))continue;
    Object.assign(item,{prep,job,name:prep.name,requireReceipt:c.rule(company,prep.kind,'due').requireReceipt});
    submission(item);
   }
   found.push(rowFor(c,item,true));
   if(found.length===50)break;
  }
  return found;
 }
 function report(c){
  const rows=[],upcoming=[],managed=[];
  for(const item of c.tasks){
   if(!visibleTo(item,c.viewer))continue;
   const row=rowFor(c,item);
   if(item.data.upcoming)upcoming.push(row);
   else if(item.data.recipients.includes(c.viewer.id))rows.push(row);
   else managed.push(row);
  }
  const byUrgency=(a,b)=>Number(b.urgent)-Number(a.urgent)||b.updatedAt-a.updatedAt;
  upcoming.sort((a,b)=>deadlineAt(a.deadline,a.deadlineTime)-deadlineAt(b.deadline,b.deadlineTime));
  return {count:rows.length,rows:rows.sort(byUrgency),upcoming,managed:managed.sort(byUrgency),history:history(c)};
 }
 function text(value,message){
  if(typeof value!=='string'||!value.trim()||value.length>2000)fail(400,message);
  return value.trim();
 }
 function submit(c,item,p){
  const target=item.recipients.find(r=>r.id===p.recipientId);
  if(!target||p.version!==item.version)fail(409,'De versie of ontvanger is gewijzigd. Vernieuw het overzicht.');
  const ids=[item.company,item.subject,item.job?.id||'',item.version,target.id];
  const documentLabel=item.version?'offerteversie '+item.version:'traject zonder offerteversie';
  if(p.action==='receipt'){
   if(!target.submitted||target.receipt)fail(409,'Controleer de indiening en het ontvangstbewijs.');
   const receipt=text(p.receipt,'Vul de vindplaats of het kenmerk van het ontvangstbewijs in.');
   run(`INSERT INTO notification_submissions VALUES(?,?,?,?,?,NULL,NULL,?,?,?)
    ON CONFLICT(company,subject,offer,version,recipient) DO UPDATE SET receipt=excluded.receipt,actor=excluded.actor,at=excluded.at`,
   ...ids,receipt,c.viewer.id,c.at);
   log(c,item,'Ontvangstbewijs voor '+target.name+' · '+documentLabel+' · '+receipt,c.viewer);
  }else{
   if(target.submitted)fail(409,'De prijs is al ingediend voor deze ontvanger.');
   const stamp=typeof p.submittedAt==='string'?p.submittedAt.split('T'):[];
   const submitted=atAmsterdam(...stamp);
   if(stamp.length!==2||!Number.isFinite(submitted)||submitted>c.at||stamp[0]<item.prep.received)
    fail(400,'Kies het werkelijke indieningstijdstip na ontvangst van de aanvraag en niet in de toekomst.');
   const proof=text(p.proof,'Vul de vindplaats of het kenmerk van het indieningsbewijs in.');
   const receipt=p.receipt?text(p.receipt,'Controleer het ontvangstbewijs.'):null;
   run('INSERT INTO notification_submissions VALUES(?,?,?,?,?,?,?,?,?,?)',...ids,submitted,proof,receipt,c.viewer.id,c.at);
   log(c,item,'Extern ingediend voor '+target.name+' · '+documentLabel+' · '+localMinute(submitted).replace('T',' ')+' · '+proof+(receipt?' · ontvangstbewijs '+receipt:''),c.viewer);
  }
 }
 function modify(c,item,p){
  const {viewer:u,at}=c,{data,prep}=item;
  if(!rights(item,u).includes(p.action))fail(403,'Je kunt deze actie niet uitvoeren.');
  if(p.action==='external'||p.action==='receipt'){submit(c,item,p);return;}
  if(p.action==='delay'){
   const until=deadlineAt(p.deadline,p.deadlineTime??'');
   if(!Number.isFinite(until)||until<=item.by||until<=at)fail(400,'Kies een latere indieningstermijn in de toekomst.');
   const reason=text(p.reason,'Geef de reden voor het uitstel.');
   const deadlineTime=p.deadlineTime??'';
   const message='Uitstel'+(at>=item.by?' na overschrijding':'')+' van '+prep.deadline+' '+prep.deadlineTime+' naar '+p.deadline+' '+deadlineTime+' · '+reason;
   run('UPDATE calculation_preparations SET deadline=?,deadlineTime=?,revision=revision+1 WHERE id=?',p.deadline,deadlineTime,prep.id);
   record(c,prep,{deadline:[prep.deadline,p.deadline],deadlineTime:[prep.deadlineTime,deadlineTime]},message,u);
   log(c,item,message,u);
  }else if(p.action==='decline'){
   if(p.confirmed!==true)fail(400,'Bevestig het afzien van inschrijving.');
   const reason=text(p.reason,'Geef de reden voor het afzien van inschrijving.');
   run('INSERT INTO notification_declined VALUES(?,?,?,?,?)',item.company,item.subject,u.id,reason,at);
   const message='Afgezien van inschrijving · '+reason;
   record(c,prep,{status:[prep.status,'on_hold']},message,u);
   run("UPDATE calculation_preparations SET status='on_hold',revision=revision+1 WHERE id=?",prep.id);
   log(c,item,message,u);
  }else if(p.action==='note'){
   const note=text(p.note,'Leg de actie vast in maximaal 2000 tekens.');
   if(p.nextAt!=null&&(!Number.isSafeInteger(p.nextAt)||p.nextAt<=at||p.nextAt>8640000000000000))fail(400,'Kies een controlemoment in de toekomst.');
   if(p.nextAt!=null)data.checkAt=p.nextAt;
   log(c,item,note+(p.nextAt?' · controle op '+localMinute(p.nextAt).replace('T',' '):''),u);
  }else{
   const pickup=p.action==='pickup';
   const user=pickup?u:item.assignees.find(a=>a.id===p.userId);
   if(!user)fail(400,'Kies een beschikbare medewerker met toegang tot dit dossier.');
   if(prep&&!item.job){
    changeCalculator(c,prep,user,u);
    if(pickup&&ready(prep)){
     run("UPDATE calculation_preparations SET status='in_behandeling',revision=revision+1 WHERE id=?",prep.id);
     record(c,prep,{status:[prep.status,'in_behandeling']},'Opgepakt via Meldingen.',u);
    }
    data.source=user.id;
   }
   data.picked=pickup;
   data.assigned=user.id;
   data.ownerId=user.id;
   log(c,item,pickup?'Opgepakt door '+user.name+'.':'Toegewezen aan '+user.name+'.',u);
  }
  data.updatedAt=at;
  store(item);
 }
 function act(actor,p){
  return atomic(()=>{
   const c=reconcile(context(actor));
   const item=c.tasks.find(t=>t.id===p?.id&&visibleTo(t,c.viewer));
   if(!item)fail(404,'Deze melding is niet meer beschikbaar.');
   if(p.action==='claim'){
    const claimed=run('UPDATE notification_popups SET claimed=? WHERE task=? AND user=? AND claimed IS NULL',c.at,item.id,c.viewer.id).changes===1;
    return {...report(c),claimed};
   }
   if(p.revision!==undefined){
    const last=one('SELECT max(id) AS id FROM notification_log WHERE company=? AND subject=?',item.company,item.subject);
    if(p.revision!==revision(item,last.id))fail(409,'De melding is intussen gewijzigd. Vernieuw het overzicht en controleer de actuele gegevens.');
   }
   modify(c,item,p);
   return report(reconcile(context(actor)));
  });
 }
 function settings(actor,input){
  return atomic(()=>{
   const c=context(actor);
   if(input!==undefined){
    const rule=rules.validate(c.state,c.viewer,input);
    rules.save(rule);
    log(c,{company:rule.company,subject:'rules:'+rule.kind},names.get(rule.event)+' · meldingsregel '+(rule.enabled?'opgeslagen':'uitgezet')+'.',c.viewer);
   }
   return rules.data(c.state,c.viewer);
  });
 }
 function preview(actor,input){
  const c=context(actor),rule=rules.validate(c.state,c.viewer,input);
  if(!rule.enabled)return {users:[],note:'Deze melding staat uit.'};
  const {company,kind,event}=rule,users=new Set();
  let actual=false;
  function collect(item,owner){
   for(const u of recipientUsers(item,rule,owner))users.add(u);
   if(['overdue','project.loss'].includes(event)||event==='ready'&&!owner)for(const u of item.admins)users.add(u);
  }
  // Gebruik de huidige dossiers als voorbeeld zonder taken, toewijzingen of claims te wijzigen.
  if(kind==='project'){
   const risk={key:event.slice('project.'.length)};
   for(const project of steel.projectSignals(c.state)){
    if(project.company!==company)continue;
    const job=one('SELECT * FROM steel_jobs WHERE id=? AND company=?',project.id,company);
    if(!job||!eligible(c,c.viewer,job,'projects',risk.key))continue;
    const item={company,project,job,risk};
    access(c,item);
    collect(item,item.visible.find(u=>u.id===project.ownerId));actual=true;
   }
  }else{
   for(const prep of all("SELECT * FROM calculation_preparations WHERE deletedAt IS NULL AND company=? AND kind=? AND deadline<>''",company,kind)){
    if(event==='ready'&&!ready(prep))continue;
    const subject='preparation:'+prep.id;
    if(one('SELECT 1 FROM notification_declined WHERE company=? AND subject=?',company,subject))continue;
    const job=prep.offerId&&one('SELECT j.*,f.lossReason FROM steel_jobs j LEFT JOIN steel_offer_followup f ON f.job=j.id WHERE j.id=? AND j.company=?',prep.offerId,company);
    if(prep.offerId&&(!job||job.won||job.lossReason)||!eligible(c,c.viewer,job||prep,job?'offers':'calculator'))continue;
    const item={company,prep,job,subject,requireReceipt:event==='due'?rule.requireReceipt:c.rule(company,kind,'due').requireReceipt};
    if(submission(item))continue;
    const fixed=c.users.get(c.fixed.get(company));
    if(ready(prep)&&!eligible(c,c.users.get(prep.calculatorId),prep,'assign')&&eligible(c,fixed,prep,'assign'))prep.calculatorId=fixed.id;
    access(c,item);
    collect(item,c.users.get(preparationOwner(c,item)));actual=true;
   }
  }
  if(!actual){
   const visible=[...c.users.values()].filter(u=>rules.member(u,company));
   const admins=visible.filter(u=>manager(u,company)&&!isNavigationAdmin(u));
   const owner=kind!=='project'&&visible.find(u=>u.id===c.fixed.get(company));
   collect({company,visible,admins:admins.length?admins:visible.filter(isNavigationAdmin)},owner);
  }
  return {users:[...users].map(describe),note:(actual?'Voorbeeld op basis van de dossiers die je mag zien. ':'Zonder zichtbare dossiers zijn dit mogelijke ontvangers. ')+
   (rule.recipient==='owner'?'De verantwoordelijke verschilt per dossier. ':'')+'Bij ontbrekende toegang volgt de vervanger of bedrijfsbeheer.'};
 }
 return {settings,preview,act,tick:()=>atomic(()=>reconcile(context()).tasks.length),list:(actor,state)=>atomic(()=>report(reconcile(context(actor,state))))};
}
