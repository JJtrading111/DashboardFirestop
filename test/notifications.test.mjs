import {DatabaseSync} from 'node:sqlite';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNotifications} from '../steel/notifications.mjs';
import {preparationQueue} from '../steel/preparations.mjs';
import {atAmsterdam,deadlineAt,localMinute,afterWorkHours} from '../steel/notification-time.mjs';
import {createNotificationCenter,dutchTimestamp,notificationForm} from '../public/notification-center.mjs';
import {setImmediate as flush} from 'node:timers/promises';
let JSDOM;
try { ({JSDOM}=await import(process.env.MSGROUP_JSDOM||'jsdom')); }catch(error){
 if(process.env.MSGROUP_JSDOM)throw error;
}

const user=(id,role,companyId='a')=>({id,name:id,role,companyId,status:'actief'});
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const root=user('u-admin','hoofdbeheerder',null),management=user('beheer','bedrijfsbeheerder'),
  calc=user('calc','calculator'),other=user('ander','calculator'),outsider=user('b','calculator','b');
 const state={companies:[{id:'a',name:'A'},{id:'b',name:'B'}],users:[root,management,calc,other,outsider]};
 const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
 const clock={value:atAmsterdam('2026-03-27','15:00')};
 const set=(day,time)=>clock.value=atAmsterdam(day,time);
 const queue=preparationQueue(db,{linkedName:()=> 'Aannemer',details:()=>({contacts:[{id:'contact',values:{firstName:'Klant'}}]})},fail,{assign:()=> 'ST1',transfer:()=>{}});
 db.exec(`CREATE TABLE preparation_calculators(company TEXT PRIMARY KEY,user TEXT);
 INSERT INTO preparation_calculators VALUES('a','calc');
 CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT,lead TEXT,name TEXT,created INTEGER,won INTEGER,version INTEGER);
 CREATE TABLE steel_offer_followup(job TEXT PRIMARY KEY,lossReason TEXT);
 CREATE TABLE steel_contacts(job TEXT,email TEXT,closed INTEGER DEFAULT 0);
 CREATE TABLE steel_mail(job TEXT,v INTEGER,email TEXT,kind TEXT,status TEXT,sent_at INTEGER,created INTEGER);
 CREATE TABLE steel_job_owner(job TEXT,user TEXT);`);
 const signals=[];
 const steel={canNotify:(u,s,row,area)=>!u.blocked&&(!u.own||u.id===row.calculatorId||area==='assign'),allowed:()=>true,projectSignals:()=>signals};
 const getRoles=()=>['calculator','planner','beheerder'].map(id=>({id,name:id}));
 const options={db,readState:()=>state,fail,steel,getRoles,now:()=>clock.value};
 const n=createNotifications(options);
 const add=(extra={})=>queue.save({id:'06345120-e447-4659-af32-dd66fb18b4ce',company:'a',name:'School',kind:'ST',customerId:'klant',contactId:'contact',received:'2026-03-20',deadline:'2026-04-03',deadlineTime:'14:00',...extra},state.companies,root).id;
 const rule=(event,kind='ST')=>n.settings(root).companies[0].rules.find(r=>r.kind===kind&&r.event===event);
 return {db,n,set,root,management,calc,other,outsider,state,add,rule,signals,options,clock,queue};
}
test('Amsterdamse klok, werkweek, middag zonder tijd en overgang zomer/winter',()=>{
 assert.equal(localMinute(deadlineAt('2026-03-29')),'2026-03-30T00:00');
 assert.ok(Number.isNaN(atAmsterdam('2026-03-29','02:30')));
 assert.equal(new Date(atAmsterdam('2026-10-25','02:30')).toISOString(),'2026-10-25T00:30:00.000Z');
 assert.equal(localMinute(afterWorkHours(atAmsterdam('2026-03-27','15:00'),4)),'2026-03-30T11:00');
});
test('klaar, toewijzing, escalatie na vier werkuren, geen dubbele pop-up bij meer tabbladen, oppakken',t=>{
 const {n,add,set,root,management,calc,other,outsider,options,queue}=fixture(t);
 const id=add();
 n.tick();
 const first=n.list(calc);
 assert.equal(first.rows.length,1);
 assert.equal(first.upcoming.length,1);
 assert.equal(first.rows[0].preparationId,id);
 assert.equal(queue.get(id).calculatorId,calc.id);
 const claim={action:'claim',id:first.rows[0].id};
 assert.equal(n.act(calc,claim).claimed,true);
 assert.equal(createNotifications(options).act(calc,claim).claimed,false);
 assert.equal(n.list(calc).rows[0].popup,false);
 assert.deepEqual(n.list(outsider).rows,[]);
 assert.throws(()=>n.act(outsider,claim),{status:404});
 assert.equal(n.list(root).managed.length,1);
 set('2026-03-30','10:59');assert.equal(n.list(management).count,0);
 set('2026-03-30','11:00');assert.equal(n.list(management).count,1);
 assert.equal(n.list(calc).rows[0].popup,false);
 other.own=true;
 n.act(management,{id:claim.id,action:'assign',userId:other.id});
 assert.equal(n.list(calc).count,0);
 assert.equal(n.list(other).rows[0].popup,true);
 assert.equal(n.list(other).rows[0].ownerId,other.id);
 n.act(other,{id:claim.id,action:'pickup'});
 assert.equal(queue.get(id).status,'in_behandeling');
 assert.equal(n.list(other).count,0);
 assert.equal(n.list(other).upcoming[0].ownerId,other.id);
});
test('deadline na koppeling blijft bewaakt voor de actuele versie en elke ontvanger inclusief ontvangstbewijs',t=>{
 const {db,n,add,set,root,management,calc,queue,rule}=fixture(t);
 const id=add();
 n.tick();
 queue.link(id,'job');
 db.exec(`INSERT INTO steel_jobs VALUES('job','a',NULL,'School',1,NULL,2);
 INSERT INTO steel_contacts(job,email) VALUES('job','a@example.test'),('job','b@example.test');
 INSERT INTO steel_mail VALUES('job',1,'b@example.test','offerte','aangeboden',10,10),
 ('job',2,'a@example.test','offerte','aangeboden',20,20),('job',2,'b@example.test','offerte','onzeker',NULL,20);`);
 n.settings(root,{...rule('due'),requireReceipt:true});
 set('2026-04-02','08:59');assert.equal(n.list(calc).count,0);
 set('2026-04-02','09:00');
 const first=n.list(calc).rows[0];
 assert.equal(first.offerId,'job');assert.equal(first.preparationId,'');
 assert.equal(first.recipients.filter(r=>r.submitted).length,1);
 assert.ok(n.act(calc,{id:first.id,action:'claim'}).claimed);
 set('2026-04-03','11:59');assert.equal(n.list(calc).rows[0].popup,false);
 set('2026-04-03','12:00');assert.ok(n.act(calc,{id:first.id,action:'claim'}).claimed);
 set('2026-04-03','14:00');
 const overdue=n.list(management).rows[0];
 assert.equal(overdue.event,'overdue');
 assert.equal(n.list(root).count,0);
 set('2026-04-06','10:00');assert.equal(n.list(root).count,1);
 const external={action:'external',id:overdue.id,proof:'Projectmap/bewijs',recipientId:'b@example.test',version:2,submittedAt:'2026-04-03T13:45'};
 for(const change of [{version:1},{recipientId:'c@example.test'},{proof:''},{submittedAt:'2026-04-06T10:01'}])assert.throws(()=>n.act(calc,{...external,...change}));
 assert.equal(n.act(calc,external).count,1);
 for(const recipientId of ['a@example.test','b@example.test'])n.act(management,{id:overdue.id,action:'receipt',recipientId,version:2,receipt:'dossier/ontvangst'});
 assert.equal(n.list(calc).count,0);
 const closed=n.list(management).history[0];
 assert.ok(closed.log.some(l=>l.text.includes('offerteversie 2')&&l.text.includes('Projectmap/bewijs')));
 assert.equal(closed.log.filter(l=>l.text.includes('offerteversie 2')&&l.text.includes('dossier/ontvangst')).length,2);
 db.exec("UPDATE steel_jobs SET version=3");
 assert.equal(n.list(calc).count,1);
 assert.equal(n.list(calc).rows[0].recipients.some(r=>r.receipt||r.submitted),false);
});
test('uitstel en afzien vragen om een reden, overschrijding en bewijs zijn herleidbaar',t=>{
 const {n,add,set,root,queue,calc}=fixture(t);
 const prep=add({deadlineTime:'',deadline:'2026-03-27'});
 n.tick();
 set('2026-03-27','23:59');assert.equal(n.list(calc).rows.some(r=>r.event==='overdue'),false);
 set('2026-03-28','00:00');
 const {id}=n.list(root).managed.find(r=>r.event==='overdue');
 const delay={id,action:'delay',deadline:'2026-04-08',deadlineTime:'10:00'};
 assert.throws(()=>n.act(root,delay),{status:400});
 n.act(root,{...delay,reason:'Uitstel door opdrachtgever'});
 assert.equal(queue.get(prep).deadlineTime,'10:00');
 const future=n.list(root).upcoming[0];
 assert.ok(future.log.some(l=>l.text.includes('overschrijding')&&l.text.includes('opdrachtgever')));
 const decline={action:'decline',id:future.id,reason:'Geen capaciteit'};
 assert.throws(()=>n.act(root,decline),{status:400});
 n.act(root,{...decline,confirmed:true});
 assert.equal(n.list(calc).count,0);
 assert.deepEqual(n.list(root).upcoming,[]);
});
test('regels per traject en bedrijf, rolcombinaties, vervanging, herhaling en onmiddellijke intrekking',t=>{
 const {n,add,root,other,calc,management,outsider,rule,set}=fixture(t);
 calc.roleBinding={assignments:{a:['calculator','planner']}};
 other.roleBinding={assignments:{b:['planner'],a:['calculator']}};
 const r={...rule('ready'),recipient:'role',targetId:'planner',substituteId:other.id,repeatHours:1};
 assert.deepEqual(n.preview(root,r).users,[{id:calc.id,name:calc.name}]);
 n.settings(root,r);
 assert.equal(rule('ready','DV').targetId,'');
 assert.throws(()=>n.settings(outsider,r),{status:403});
 assert.throws(()=>n.settings(management,{...r,company:'b'}),{status:403});
 assert.throws(()=>n.settings(root,{...r,targetId:'onbekend'}),{status:400});
 assert.throws(()=>n.settings(root,{...r,repeatHours:169}),{status:400});
 add();
 const task=n.list(calc).rows[0];
 assert.ok(n.act(calc,{id:task.id,action:'claim'}).claimed);
 set('2026-03-27','15:59');assert.equal(n.list(calc).rows[0].popup,false);
 set('2026-03-27','16:00');assert.equal(n.list(calc).rows[0].popup,true);
 calc.blocked=true;
 assert.equal(n.list(calc).count,0);
 assert.equal(n.list(other).count,1);
 assert.throws(()=>n.act(calc,{id:task.id,action:'pickup'}),{status:404});
});
test('projectrisico volgt actuele toegang, bevat geen financiële getallen en sluit na herstel',t=>{
 const {db,n,signals,management,root,calc,other}=fixture(t);
 db.exec("INSERT INTO steel_jobs VALUES('project','a',NULL,'School',1,1,1)");
 const project={id:'project',name:'School',company:'a',result:-123456,ownerId:calc.id,
  risks:[{key:'loss',severity:'critical',label:'Verlies verwacht',action:'Actualiseer de raming.'}]};
 signals.push(project);
 const row=n.list(calc).rows[0];
 assert.equal(row.projectId,'project');
 assert.ok(row.urgent);
 assert.equal(JSON.stringify(row).includes('123456'),false);
 assert.equal(n.list(management).count,1);
 n.act(root,{id:row.id,action:'assign',userId:other.id});
 assert.equal(n.list(calc).count,0);
 assert.ok(n.list(other).rows[0].popup);
 n.act(other,{id:row.id,action:'pickup'});
 assert.equal(n.list(other).rows[0].status,'picked');
 project.risks=[];
 assert.equal(n.list(other).count,0);
});
test('bewijs vóór de eerste waarschuwing blijft na afsluiten uitsluitend zichtbaar voor bevoegd beheer',t=>{
 const {n,add,root,calc,management}=fixture(t);
 add({status:'in_behandeling'});
 const planned=n.list(root).upcoming[0];
 n.act(calc,{id:planned.id,action:'external',recipientId:planned.recipients[0].id,version:0,
  submittedAt:'2026-03-26T14:15',proof:'Map 123'});
 assert.equal(n.list(calc).history.length,0);
 const closed=n.list(management).history[0];
 assert.equal(closed.status,'closed');
 assert.deepEqual(closed.actions,[]);
 assert.equal(closed.popup,false);
 assert.ok(closed.log.some(l=>l.text.includes('Map 123')&&l.text.includes('traject zonder offerteversie')));
 assert.ok(!closed.log.some(l=>l.text.includes('versie 0')));
 management.blocked=true;
 assert.equal(n.list(management).history.length,0);
});
test('uitstel in traject zelf valideert Amsterdamse klok en logt oude afspraak met reden',t=>{
 const {add,queue,state,root}=fixture(t);
 assert.throws(()=>add({deadline:'2026-03-29',deadlineTime:'02:10'}),{status:400});
 const id=add();
 const p={id,revision:0,deadlineTime:'16:00',status:'klaar_voor_calculatie',note:'',followUp:'',calculatorId:''};
 assert.throws(()=>queue.update(p,state.companies,root,[]),{status:400});
 queue.update({...p,deadlineReason:'Extra bestek ontvangen'},state.companies,root,[]);
 const detail=queue.detail(id,state.companies);
 assert.equal(detail.row.deadlineTime,'16:00');
 assert.deepEqual(detail.events[0].changes.deadlineTime,['14:00','16:00']);
 assert.match(detail.events[0].note,/Extra bestek/);
});
test('echte workflow controleert eigen dossiers, financiële risico’s, logs en bevoegd bedrijf opnieuw',async t=>{
 const {steelWorkflow}=await import('../steel/workflow.mjs');
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const root=user('u-admin','hoofdbeheerder'),calc=user('calculator','calculator'),manager=user('beheerder','maatwerk');
 const permissions=['menu.notifications','admin.notifications','menu.projects','finance.results','menu.nieuw','menu.calculator','calculator.editOwn'];
 manager.rbac={byCompany:{a:{permissions,scopes:{projects:'selected',finance:'selected',calculator:'own',admin:'selected'}}}};
 manager.visibleCompanyIds=['a'];
 manager.roleBinding={assignments:{a:['planner']}};
 const state={companies:[{id:'a',name:'A',columns:[]}],users:[root,calc,manager],leads:[],callLog:[],workspaces:{}};
 const options={db,readState:()=>state,fail:(status,text)=>{throw Object.assign(Error(text),{status});},
  transaction:fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}},
  customerStore:{linkedName:()=> 'Aannemer',details:()=>({contacts:[{id:'persoon',values:{firstName:'Klant'}}]})},
  mail:{ready:()=>false,graphReady:()=>false}};
 const steel=steelWorkflow(options);
 const n=createNotifications({...options,steel,now:()=>atAmsterdam('2026-04-02','11:30')});
 const {id}=await steel.act({user:root},{action:'preparationSave',id:'06345120-e447-4659-af32-dd66fb18b4ce',company:'a',name:'Station',kind:'ST',
  customerId:'klant',contactId:'persoon',received:'2026-03-20',deadline:'2026-04-10',deadlineTime:'14:30'});
 assert.equal(n.settings(manager).companies.length,1);
 assert.equal(n.list(manager).managed.length,0);
 assert.equal(n.list(manager).upcoming.length,0);
 const ready=n.list(root).rows.find(r=>r.preparationId===id);
 n.act(root,{id:ready.id,action:'assign',userId:manager.id});
 assert.equal(n.list(manager).rows[0].deadlineTime,'14:30');
 permissions.splice(permissions.indexOf('calculator.editOwn'),1);
 const readOnly=n.list(manager).rows[0];
 assert.deepEqual(readOnly.actions.sort(),['assign','note']);
 for(const action of ['delay','decline','pickup','external'])assert.throws(()=>n.act(manager,{action,id:readOnly.id}),{status:403});
 const today=localMinute(Date.now()).slice(0,10);
 db.prepare("UPDATE calculation_preparations SET deadline=?,deadlineTime='00:00' WHERE id=?").run(today,id);
 assert.equal(steel.offerMonitor(root,state).companies[0].preparations.overdue[0].id,id);
 const expected=n.list(root).managed.find(row=>row.preparationId===id)||n.list(root).rows.find(row=>row.preparationId===id);
 n.act(root,{action:'external',id:expected.id,recipientId:expected.recipients[0].id,version:0,submittedAt:'2026-03-26T14:15',proof:'Bewijs 100'});
 assert.equal(steel.offerMonitor(root,state).companies[0].preparations.count,0);
 const dueRule=n.settings(root).companies[0].rules.find(r=>r.kind==='ST'&&r.event==='due');
 n.settings(root,{...dueRule,requireReceipt:true});
 assert.equal(steel.offerMonitor(root,state).companies[0].preparations.count,1);
 db.exec("INSERT INTO steel_jobs(id,company,name,created,won) VALUES('project','a','School',1,1)");
 const project={id:'project',name:'School',company:'a',ownerId:manager.id,
  risks:[{key:'loss',severity:'critical',label:'Verlies verwacht',action:'Actualiseer de raming.'},
   {key:'margin',severity:'warning',label:'Marge daalt',action:'Onderzoek de afwijking.'}]};
 const controlled=createNotifications({...options,steel:{...steel,projectSignals:()=>[project]}});
 const visible=controlled.list(manager).rows.filter(r=>r.projectId);
 assert.equal(visible.length,1);
 assert.equal(visible[0].event,'project.loss');
 assert.doesNotMatch(JSON.stringify(visible),/Marge daalt/);
 permissions.splice(permissions.indexOf('finance.results'),1,'finance.margins');
 const updated=controlled.list(manager).rows.filter(r=>r.projectId);
 assert.equal(updated[0].event,'project.margin');
 assert.doesNotMatch(JSON.stringify(updated),/Verlies verwacht/);
 assert.throws(()=>controlled.act(manager,{action:'claim',id:visible[0].id}),{status:404});
 project.risks=[];
 assert.doesNotMatch(JSON.stringify(controlled.list(manager).history),/Verlies verwacht/);
 permissions.splice(permissions.indexOf('menu.notifications'),1);
 assert.throws(()=>controlled.settings(manager),{status:403});
});
test('een beheerde afspraak is ook vóór de herinneringsdag actief en blijft bij de behandelaar als de termijn verloopt',t=>{
 const {n,add,set,root,other,calc,queue,db,rule}=fixture(t);
 const id=add();
 n.tick();
 queue.link(id,'job');
 db.exec("INSERT INTO steel_jobs VALUES('job','a',NULL,'School',1,NULL,0)");
 const planned=n.list(root).upcoming[0];
 n.act(root,{action:'assign',id:planned.id,userId:other.id});
 const nextAt=atAmsterdam('2026-03-30','10:00');
 n.act(root,{action:'note',id:planned.id,note:'Bel de aanvrager',nextAt});
 assert.equal(n.list(other).upcoming[0].nextAt,nextAt);
 set('2026-03-30','10:00');
 const reminder=n.list(other).rows[0];
 assert.equal(reminder.id,planned.id);
 assert.equal(reminder.popup,true);
 n.act(other,{action:'claim',id:planned.id});
 assert.equal(n.list(other).rows[0].popup,false);
 assert.equal(n.list(calc).count,0);
 set('2026-04-03','15:00');
 assert.equal(n.list(other).rows[0].event,'overdue');
 assert.equal(n.list(calc).count,0);
 calc.blocked=true;
 const before=db.prepare('SELECT total_changes() n').get().n;
 const preview=n.preview(root,{...rule('overdue'),recipient:'user',targetId:calc.id,substituteId:other.id});
 assert.ok(preview.users.some(u=>u.id===other.id));
 assert.ok(!preview.users.some(u=>u.id===calc.id));
 assert.equal(db.prepare('SELECT total_changes() n').get().n,before);
});

test('Bewijs, toewijzing en uitstel zijn gebonden aan de geopende melding',t=>{
 const {n,add,root,other}=fixture(t);add();
 const first=n.list(root).upcoming[0];
 n.act(root,{id:first.id,action:'note',note:'Contact gelegd',revision:first.revision});
 const latest=n.list(root).upcoming[0];
 assert.notEqual(latest.revision,first.revision);
 for(const change of [
  {action:'delay',deadline:'2026-04-06',reason:'Nieuwe afspraak'},
  {action:'assign',userId:other.id},
  {action:'external',recipientId:first.recipients[0].id,submittedAt:'2026-03-26T14:00',proof:'Bewijs',version:first.version}
 ])assert.throws(()=>n.act(root,{id:first.id,revision:first.revision,...change}),{status:409});
 assert.deepEqual(n.list(root).upcoming[0],latest);
});

test('Nederlandse tijd en extern bewijs per ontvanger en versie',()=>{
 assert.throws(()=>dutchTimestamp('2026-03-29T02:30'),/bestaat niet/);
 assert.equal(new Date(dutchTimestamp('2026-10-25T02:30')).toISOString(),'2026-10-25T00:30:00.000Z');
 const row={actions:['external','receipt'],revision:'3',version:6,requireReceipt:true,
  recipients:[{id:'p',name:'<Peter>'},{id:'r',name:'Rita',submitted:true},{id:'k',name:'K',submitted:true,receipt:true}]};
 const html=notificationForm(row,'external');
 assert.match(html,/&lt;Peter&gt;/);assert.match(html,/offerteversie 6/);assert.doesNotMatch(html,/Rita/);
 const receipt=notificationForm(row,'receipt');
 assert.match(receipt,/Rita/);assert.doesNotMatch(receipt,/Peter|value="k"/);assert.equal(notificationForm(row,'delay'),'');
});

test('Belletje, actie opslaan en versiecontrole met het echte meldingsformulier en SQLite',
 {skip:!JSDOM&&'jsdom niet geïnstalleerd'},async t=>{
 const {db,n,add,set,calc,queue}=fixture(t);
 const prep=add();
 n.tick();
 const {window}=new JSDOM('<button id="bell"><b hidden></b></button>',{pretendToBeVisual:true});
 const old=new Map(['document','FormData','confirm'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.assign(globalThis,{document:window.document,FormData:window.FormData,confirm(){throw Error('Onverwacht dialoogvenster');}});
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
 const $=selector=>window.document.querySelector(selector);
 const writes=[];
 const api=async(path,{body}={})=>{
  assert.equal(path,'/api/notifications');
  if(body){writes.push(body);return n.act(calc,body);}
  return n.list(calc);
 };
 const center=createNotificationCenter({api,open(){},notify(){}});
 try{
  center.mount($('#bell'),calc.id,1);await flush();
  assert.ok($('.mn-toast'));$('.mn-toast [data-mn="close"]').click();
  await center.refresh();assert.equal($('.mn-toast'),null);
  assert.equal($('#bell b').textContent,'1');assert.equal(writes.length,1);
  $('#bell').click();await flush();$('[data-mn-row]').click();$('[data-mn="note"]').click();
  $('textarea').value='Overleg om 16 uur';$('button[type="submit"]').click();await flush();
  assert.equal(writes[1]?.note,'Overleg om 16 uur');
  assert.equal(n.list(calc).rows[0].lastAction,'Overleg om 16 uur');
  queue.link(prep,'job');
  db.exec("INSERT INTO steel_jobs VALUES('job','a',NULL,'School',1,NULL,1); INSERT INTO steel_contacts(job,email) VALUES('job','a@example.test')");
  set('2026-04-02','13:00');
  await center.refresh();$('[data-mn-row]').click();await flush();$('[data-mn="external"]').click();
  $('[name="submittedAt"]').value='2026-03-25T14:00';$('[name="proof"]').value='Kenmerk 332';
  db.exec('UPDATE steel_jobs SET version=2');
  await center.refresh();$('button[type="submit"]').click();await flush();
  assert.match($('[data-mn-feedback]').textContent,/gewijzigd/);
  assert.equal($('[name="proof"]').value,'Kenmerk 332');
  assert.equal(db.prepare('SELECT count(*) AS total FROM notification_submissions').get().total,0);
  $('[data-mn="cancel"]').click();$('[data-mn="external"]').click();
  assert.match($('form').textContent,/offerteversie 2/);
  $('[name="submittedAt"]').value='2026-03-25T14:00';$('[name="proof"]').value='Kenmerk 471';
  $('button[type="submit"]').click();await flush();
  assert.equal(writes.at(-1).version,2);
  assert.deepEqual({...db.prepare('SELECT version,proof FROM notification_submissions').get()},{version:2,proof:'Kenmerk 471'});
  assert.equal(n.list(calc).count,0);
 }finally{
  center.reset();window.close();
  for(const [key,descriptor] of old)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];
 }
});
