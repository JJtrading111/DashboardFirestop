import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sqliteDB} from '../scripts/sqlite.mjs';
import {memoryBucket} from '../scripts/documents-bucket.mjs';
import {pdfReport} from '../db/formats.mjs';
import {handleApi} from '../db/api.mjs';
import {addDays, database, dayAt} from '../db/core.mjs';
import {amsterdamTime, runJobs} from '../db/jobs.mjs';

const origin='https://msgroup.test';
async function fixture(){
  const {db,sqlite}=sqliteDB();
  const env={DB:db,BUCKET:memoryBucket(),DEMO_MODE:'1',APP_URL:origin};
  const request=(path,body,cookie,owner='test-owner')=>handleApi(new Request(origin+'/api/'+path,{
    method:body?'POST':'GET',headers:{...(owner?{'oai-authenticated-user-id':owner}:{}),...(cookie?{cookie}:{}),...(body?{'content-type':'application/json',origin}:{})},
    body:body?JSON.stringify(body):undefined
  }),env);
  async function login(id){
    const res=await request('auth/demo',{id});
    assert.equal(res.status,200,await res.clone().text());
    return res.headers.get('set-cookie').split(';')[0];
  }
  async function action(path,body,cookie,status=200){
    const res=await request(path,body,cookie);
    assert.equal(res.status,status,await res.clone().text());
    return res.json();
  }
  const upload=(project,filename,bytes,cookie)=>handleApi(new Request(origin+'/api/admin/document?'+new URLSearchParams({project,filename}),{
    method:'POST',headers:{'oai-authenticated-user-id':'test-owner',cookie,origin,'content-type':'application/pdf'},body:bytes
  }),env);
  return {sqlite,db:database(db),env,request,action,login,upload};
}
test('roles, GPS consent, start, outside stop and idempotent synchronization',async()=>{
  const {request,action,login,sqlite}=await fixture();
  const session=await action('session');
  assert.equal(session.accounts.length,7);
  const admin=await login('demo-admin'),agency=await login('demo-agency'),worker=await login('worker-daan');
  const dashboard=await action('dashboard',null,admin);
  assert.equal(dashboard.projects.length,3);
  assert.equal(dashboard.agencies.length,2);
  assert.equal(dashboard.workers.length,4);
  assert.ok(dashboard.unread>0);
  const agencyData=await action('dashboard',null,agency);
  assert.deepEqual(agencyData.workers.map(u=>u.id),['worker-daan','worker-milan']);
  assert.ok(agencyData.records.every(r=>r.agency_id==='agency-noord'));
  assert.deepEqual(agencyData.notices,[]);
  await action('admin/read',{all:true},agency,403);
  await action('admin/project',{},worker,423);
  await action('worker',null,worker,423);
  await action('auth/pin',{pin:'123456'},worker);
  await action('admin/project',{},worker,403);
  await action('dashboard',null,worker,403);
  const {projects,records}=await action('worker',null,worker);
  assert.ok(records.every(r=>r.user_id==='worker-daan'));
  const p=projects[0];
  const make=(kind,extra={})=>({id:crypto.randomUUID(),kind,project:p.id,device:Date.now(),lat:p.lat,lng:p.lng,accuracy:9,simulated:true,...extra});
  const start=make('start');
  await action('worker/clock',start,worker,403);
  await action('worker/consent',{},worker);
  assert.equal((await action('worker/clock',start,worker)).id,start.id);
  await action('worker/clock',start,worker);
  await action('worker/clock',make('start'),worker,409);
  await action('worker/clock',make('pause',{registration:start.id}),worker,400);
  await action('worker/clock',make('resume',{registration:start.id}),worker,400);
  const stop=make('stop',{registration:start.id,lat:p.lat+.02,device:Date.now()-11*60000});
  assert.equal((await action('worker/clock',stop,worker,409)).code,'outside');
  await action('worker/clock',{...stop,confirm:true},worker);
  await action('worker/clock',{...stop,confirm:true},worker);
  const stored=sqlite.prepare('SELECT * FROM registraties WHERE id=?').get(start.id);
  assert.equal(stored.stop_outside,1);
  assert.equal(stored.stop_drift,1);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM meldingen WHERE registration_id=?').get(start.id).n,1);
  assert.ok((await action('dashboard',null,admin)).notices.some(n=>n.registration_id===start.id&&n.type==='stop'));
  await action('admin/read',{all:true},admin);
  assert.equal((await action('dashboard',null,admin)).unread,0);
  await action('auth/lock',{},worker);
  await action('worker',null,worker,423);
  assert.equal((await request('dashboard',null,admin,'different-owner')).status,401);
  assert.equal((await request('session',null,null,'')).status,403);
});
test('project, intermediary and worker management do not disclose another agency',async()=>{
  const {action,login,sqlite}=await fixture();
  const admin=await login('demo-admin'),agency=await login('demo-agency');
  await action('admin/rules',{after:1,minutes:30},admin,404);
  const current=await action('dashboard',null,admin);
  const project=current.projects[0];
  await action('admin/project',{...project,radius:720,active:true},admin);
  assert.equal((await action('dashboard',null,admin)).projects.find(p=>p.id===project.id).radius,720);
  await action('admin/project',{...project,radius:30},agency,403);
  const created=await action('admin/agency',{name:'Proefbouw',contact:'Eva Test',kvk:'99000123',emails:'eva@example.invalid; nina@example.invalid'},admin);
  const day=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format();
  const worker={name:'Alex Test',phone:'0612345678',email:'alex@example.invalid',agency:created.agency.id,from_day:day,active:true};
  const {id}=await action('admin/worker',worker,admin);
  assert.ok(!(await action('dashboard',null,agency)).workers.some(u=>u.id===id));
  await action('admin/worker',{...worker,id,agency:'agency-noord'},admin);
  assert.ok((await action('dashboard',null,agency)).workers.some(u=>u.id===id));
  await action('admin/anonymize',{id},admin);
  assert.equal(sqlite.prepare('SELECT email FROM gebruikers WHERE id=?').get(id).email,null);
  assert.ok(sqlite.prepare('SELECT count(*) AS n FROM auditlog WHERE target=?').get(id).n>=4);
});

test('project breakdown uses completed scoped hours and exports a separate spreadsheet tab',async()=>{
  const {action,login,request,sqlite}=await fixture();
  const admin=await login('demo-admin'),agency=await login('demo-agency');
  const {week}=await action('dashboard',null,admin);
  const previous=addDays(week,-7);
  const scoped=await action('dashboard?week='+previous,null,agency);
  assert.ok(scoped.records.length&&scoped.projectHours.length);
  assert.ok(scoped.projectHours.every(p=>p.agency_id==='agency-noord'));
  const excluded=scoped.records[0];
  sqlite.prepare('UPDATE registraties SET auto_closed=1,auto_confirmed=NULL WHERE id=?').run(excluded.id);
  const result=await action('dashboard?week='+previous,null,agency);
  const completed=result.records.filter(r=>r.stop_server&&r.work_minutes!=null);
  assert.equal(completed.length,scoped.records.length-1);
  for(const p of result.projectHours){
    const matched=completed.filter(r=>r.project_id===p.project_id&&r.user_id===p.user_id&&r.agency_id===p.agency_id);
    assert.ok(matched.length);
    assert.equal(p.work_minutes,matched.reduce((sum,r)=>sum+r.work_minutes,0));
    assert.equal(p.travel_minutes,matched.reduce((sum,r)=>sum+r.travel_minutes,0));
  }
  const xlsx=await request('export?week='+previous+'&format=xlsx',null,agency);
  assert.equal(xlsx.status,200);
  const workbook=new TextDecoder().decode(await xlsx.arrayBuffer());
  assert.match(workbook,/name="Uren per project"/);
  assert.match(workbook,/Project-ID/);
  assert.match(workbook,/worker-daan/);
  assert.doesNotMatch(workbook,/worker-sem|Vakwerk Nederland/);
  const pdf=await request('export?week='+previous+'&format=pdf',null,agency);
  assert.match(await pdf.text(),/Uren per project/);
});

test('hourly rates are effective by date and visible only in the linked company or to admins',async()=>{
  const {action,request,login,sqlite}=await fixture();
  const admin=await login('demo-admin'),north=await login('demo-agency'),west=await login('demo-agency-vak'),worker=await login('worker-daan');
  await action('auth/pin',{pin:'842130'},worker);
  const {week}=await action('dashboard',null,admin);
  const historical=addDays(week,-7),today=dayAt(Date.now());
  const rate={user:'worker-daan',agency:'agency-noord',from_day:historical,cents:5245};
  const history='rates?user='+rate.user;
  await action('rates/save',rate,worker,403);
  await action(history,null,worker,403);
  await action(history,null,west,403);
  await action('rates/save',{...rate,agency:'agency-vak'},west,403);
  await action('rates/save',{...rate,cents:123.4},north,400);
  await action('rates/save',rate,north);
  await action('rates/save',rate,north);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM auditlog WHERE target=? AND action='Uurtarief gewijzigd'").get(rate.user).n,1);
  const admins=await action('dashboard?week='+historical,null,admin);
  assert.ok(admins.records.filter(r=>r.user_id===rate.user).every(r=>r.rate_cents===5245));
  await action('rates/save',{...rate,from_day:today,cents:6123},admin);
  assert.deepEqual((await action(history,null,north)).rates,[{from_day:today,cents:6123},{from_day:historical,cents:5245}]);
  assert.doesNotMatch(JSON.stringify(await action('worker',null,worker)),/rate_cents|6123|5245/);
  const xlsx=await request('export?week='+historical+'&format=xlsx',null,north);
  assert.doesNotMatch(new TextDecoder().decode(await xlsx.arrayBuffer()),/Uurtarief|52[.,]45|61[.,]23/);
  const member=admins.workers.find(w=>w.id===rate.user);
  await action('admin/worker',{...member,agency:'agency-vak',from_day:today},admin);
  await action(history,null,north,403);
  await action('rates/save',{...rate,from_day:today},north,403);
  assert.deepEqual((await action(history,null,west)).rates,[]);
  await action('rates/save',{...rate,agency:'agency-vak',from_day:today,cents:7530},west);
  assert.equal((await action(history,null,west)).rates[0].cents,7530);
  const beforeTransfer=await action('dashboard?week='+historical,null,north);
  assert.ok(!beforeTransfer.rates.some(r=>r.user_id===rate.user));
  assert.ok(beforeTransfer.records.filter(r=>r.user_id===rate.user).every(r=>r.rate_cents===5245));
  await action('rates/save',{...rate,agency:'agency-vak',from_day:today,cents:null},admin);
  assert.equal((await action('dashboard',null,west)).rates.find(r=>r.user_id===rate.user).cents,null);
});

test('offline replay preserves device chronology and flags clock drift',async()=>{
  const {action,login,sqlite}=await fixture();
  const worker=await login('worker-sem');
  sqlite.prepare('INSERT INTO instellingen VALUES (?,?)').run('break',JSON.stringify({after:1,minutes:30}));
  await action('auth/pin',{pin:'842136'},worker);
  await action('worker/consent',{},worker);
  const {projects}=await action('worker',null,worker);
  const project=projects[0];
  const start={id:crypto.randomUUID(),kind:'start',project:project.id,lat:project.lat,lng:project.lng,accuracy:25,device:Date.now()-180*60000,queued:true,simulated:true};
  const stop={...start,id:crypto.randomUUID(),kind:'stop',registration:start.id,device:start.device+120*60000};
  await action('worker/clock',start,worker);
  await action('worker/clock',stop,worker);
  const result=sqlite.prepare('SELECT * FROM registraties WHERE id=?').get(start.id);
  assert.equal(result.work_minutes,120);
  assert.equal(result.break_minutes,0);
  assert.equal(result.start_device,start.device);
  assert.equal(result.stop_device,stop.device);
  assert.ok(result.start_server>result.start_device);
  assert.equal(result.start_drift,1);
  assert.equal(result.stop_drift,1);
});

test('test address, travel, invoice isolation, week approval and immutable corrections',async()=>{
  const {action,login,request,sqlite}=await fixture();
  const admin=await login('demo-admin'),agency=await login('demo-agency'),worker=await login('worker-daan');
  await action('auth/pin',{pin:'842137'},worker);
  await action('worker/consent',{},worker);
  const {addresses}=await action('worker/home-search',{zip:'1234 AB',number:'10'},worker);
  await action('worker/home',{addressId:addresses[0].id},worker);
  await action('worker/home',{addressId:addresses[0].id},worker);
  await action('admin/home?id=worker-daan',null,agency,403);
  assert.equal((await action('admin/home?id=worker-daan',null,admin)).homes.length,1);
  const dash=await action('dashboard',null,admin);
  assert.ok(!JSON.stringify(await action('dashboard',null,agency)).includes('Voorbeeldstraat'));
  const {projects}=await action('worker',null,worker);
  const p=projects[0];
  const rule={scope:'default',from_day:dayAt(Date.now()),method:'route',own:10,return:true};
  await action('admin/travel',rule,admin);
  const start={id:crypto.randomUUID(),kind:'start',project:p.id,lat:p.lat,lng:p.lng,accuracy:9,device:Date.now()+100,simulated:true};
  await action('worker/clock',start,worker);
  await action('worker/clock',{...start,id:crypto.randomUUID(),kind:'stop',registration:start.id},worker);
  const result=(await action('worker',null,worker)).records.find(r=>r.id===start.id);
  assert.ok(result.travel_minutes>0);
  assert.equal(result.travel_demo,1);
  assert.equal(result.travel_calculated,1);
  assert.equal(result.travel_own_minutes,20);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM reistijden').get().n,1);
  const second={...start,id:crypto.randomUUID()};
  await action('worker/clock',second,worker);
  await action('worker/clock',{...second,id:crypto.randomUUID(),kind:'stop',registration:second.id},worker);
  const secondRecord=(await action('worker',null,worker)).records.find(r=>r.id===second.id);
  assert.equal(secondRecord.travel_minutes,0);
  assert.equal(secondRecord.travel_calculated,0);
  assert.equal(secondRecord.travel_own_minutes,null);
  const firstRecord=async()=> (await action('worker',null,worker)).records.find(r=>r.id===start.id);
  await action('admin/travel',{...rule,own:0},admin);
  assert.equal((await firstRecord()).travel_own_minutes,20);
  sqlite.prepare('UPDATE reisvergoedingen SET own_minutes=NULL WHERE registration_id=?').run(start.id);
  assert.equal((await firstRecord()).travel_own_minutes,null);
  await action('admin/travel',rule,admin);
  assert.equal((await firstRecord()).travel_own_minutes,20);
  const week=addDays(dash.week,-7);
  await action('agency/invoices',{week,user:'worker-sem',minutes:480},agency,403);
  await action('agency/invoices',{week,rows:[{user:'worker-daan',minutes:480},{user:'worker-milan',minutes:510}]},agency);
  const scoped=await action('dashboard?week='+week,null,agency);
  assert.equal(scoped.invoices.length,2);
  assert.ok(scoped.workers.every(w=>!Object.hasOwn(w,'email')));
  for(const [format,signature] of [['xlsx','PK'],['pdf','%PDF'],['template','PK']]){
    const res=await request('export?week='+week+'&format='+format,null,agency);
    assert.equal(res.status,200);
    const bytes=await res.arrayBuffer();
    const decoded=new TextDecoder().decode(bytes);
    assert.equal(decoded.slice(0,signature.length),signature);
    assert.ok(decoded.includes('Daan van Dijk')&&!decoded.includes('Sem Bakker')&&!decoded.includes('Voorbeeldstraat 10'));
  }
  await action('agency/sign',{week},agency);
  await action('agency/invoices',{week,user:'worker-daan',minutes:500},agency,409);
  await action('admin/approve-week',{week,agency:'agency-noord'},agency,403);
  await action('admin/approve-week',{week,agency:'agency-noord'},admin);
  assert.ok((await action('dashboard?week='+week,null,agency)).weeks[0].approved_at);
  const old=sqlite.prepare('SELECT start_device,stop_device,work_minutes FROM registraties WHERE id=?').get(start.id);
  await action('worker/correction',{id:start.id,start:old.start_device,stop:old.start_device+5*60000,reason:'Een langere dienst.'},worker);
  const correction=(await action('dashboard',null,admin)).corrections.find(c=>c.registration_id===start.id);
  await action('admin/correction',{id:correction.id,approve:true},admin);
  assert.deepEqual(sqlite.prepare('SELECT start_device,stop_device,work_minutes FROM registraties WHERE id=?').get(start.id),old);
  assert.equal((await action('dashboard',null,admin)).records.find(r=>r.id===start.id).work_minutes,5);
  assert.equal((await firstRecord()).approved_work_minutes,5);
});

test('scheduled rules record simulated deliveries and hold auto-closed hours for approval',async()=>{
  const {action,login,db,env,sqlite}=await fixture();
  const admin=await login('demo-admin'),worker=await login('worker-daan');
  await action('auth/pin',{pin:'842138'},worker);
  await action('worker/consent',{},worker);
  await action('admin/recipient',{email:'test@voorbeeld.invalid',agency:'agency-noord'},admin);
  await action('admin/report',{enabled:true,weekday:1,time:'07:00'},admin);
  const rules={scope:'all',days:[1,2,3,4,5,6,7],enabled:true};
  await action('admin/push-rule',{...rules,kind:'auto',name:'Dag afsluiten'},admin);
  await action('admin/push-rule',{...rules,kind:'elapsed',name:'Na vijf minuten',elapsed:5,max:2,repeat:5,escalate:1},admin);
  const p=(await action('worker',null,worker)).projects[0];
  const yesterday=addDays(dayAt(Date.now()),-1);
  const start={id:crypto.randomUUID(),kind:'start',project:p.id,lat:p.lat,lng:p.lng,accuracy:9,queued:true,device:amsterdamTime(yesterday,'14:00'),simulated:true};
  await action('worker/clock',start,worker);
  const reminderTime=amsterdamTime(yesterday,'14:05');
  assert.equal((await runJobs(db,env,reminderTime)).reminders,1);
  assert.equal((await runJobs(db,env,reminderTime+60000)).reminders,0);
  assert.equal((await runJobs(db,env,reminderTime+5*60000)).reminders,1);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM bezorgingen WHERE kind='escalation' AND status='demo'").get().n,1);
  const next=amsterdamTime(yesterday,'23:59')+60000;
  assert.equal((await runJobs(db,env,next)).closed,1);
  const dash=await action('dashboard?week='+yesterday,null,admin);
  assert.equal(dash.records.find(r=>r.id===start.id).work_minutes,null);
  await action('admin/confirm-auto',{id:start.id},admin);
  assert.equal((await action('dashboard?week='+yesterday,null,admin)).records.find(r=>r.id===start.id).work_minutes,599);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM bezorgingen WHERE kind='week' AND status='demo'").get().n,1);
  assert.equal((await runJobs(db,env,next+60000)).reports,0);
});

test('week planning publishes drafts privately and delivers changes per worker and day',async()=>{
  const {action,login,sqlite}=await fixture();
  const admin=await login('demo-admin'),agency=await login('demo-agency'),worker=await login('worker-daan');
  await action('auth/pin',{pin:'842130'},worker);
  const {week,projects}=await action('planning',null,admin);
  const day=addDays(week,2),next=addDays(week,3);
  const assignment={week,workers:['worker-daan','worker-sem'],days:[day,next],project:projects[0].id,starts:'08:00',ends:'12:00'};
  await action('planning/save',assignment,agency,403);
  await action('planning/publish',{week},worker,403);
  assert.equal((await action('planning/save',assignment,admin)).count,4);
  assert.equal((await action('planning/save',assignment,admin)).count,0);
  assert.equal((await action('planning',null,worker)).shifts.length,0);
  assert.equal((await action('planning',null,agency)).shifts.length,0);
  const draft=(await action('planning',null,admin)).shifts;
  assert.equal(draft.length,4);
  assert.ok(draft.every(s=>s.status==='draft'));
  await action('planning/publish',{week},admin);
  assert.deepEqual((await action('planning',null,agency)).shifts.map(s=>s.user_id),['worker-daan','worker-daan']);
  const published=await action('planning',null,worker);
  assert.equal(published.shifts.length,2);
  assert.ok(published.shifts.every(s=>s.status==='published'&&s.street));
  assert.equal(published.messages.length,2);
  await action('planning/read',{},worker);
  assert.ok((await action('planning',null,worker)).messages.every(n=>n.seen));
  const id=published.shifts[0].id;
  const change={...assignment,id,workers:['worker-daan'],days:[day],project:projects[1].id};
  assert.equal((await action('planning/save',change,admin,409)).code,'planning-confirm-move');
  await action('planning/save',{...change,move:{from:projects[0].id,to:projects[1].id,day,
    worker:'worker-daan',toDay:day,toWorker:'worker-daan'}},admin);
  assert.equal((await action('planning',null,worker)).shifts[0].project_id,projects[0].id);
  await action('planning/publish',{week},admin);
  const changed=await action('planning',null,worker);
  assert.equal(changed.shifts[0].project_id,projects[1].id);
  assert.equal(changed.messages.filter(n=>n.changed&&!n.seen).length,1);
  await action('planning/cancel',{id},admin);
  assert.equal((await action('planning',null,agency)).shifts.length,2);
  await action('planning/publish',{week},admin);
  assert.equal((await action('planning',null,agency)).shifts.length,1);
  assert.equal((await action('planning/publish',{week},admin)).count,0);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM bezorgingen WHERE kind='planning' AND status='demo'").get().n,
    day>=dayAt(Date.now())?1:0);
});

test('overlaps require confirmation and copying a week preserves existing services',async()=>{
  const {action,login}=await fixture();
  const admin=await login('demo-admin');
  const {week,projects}=await action('planning',null,admin);
  const base={week,workers:['worker-daan'],days:[week],project:projects[0].id,starts:'08:00',ends:'12:00'};
  await action('planning/save',base,admin);
  await action('planning/save',{...base,project:projects[1].id,starts:'12:00',ends:'17:00'},admin);
  const full={...base,project:projects[2].id,starts:'',ends:''};
  assert.equal((await action('planning/save',full,admin,409)).code,'planning-overlap');
  await action('planning/save',{...full,force:true},admin);
  const next=addDays(week,7);
  assert.equal((await action('planning/copy',{week,target:next},admin,409)).code,'planning-overlap');
  assert.equal((await action('planning/copy',{week,target:next,force:true},admin)).count,3);
  assert.equal((await action('planning/copy',{week,target:next},admin)).count,0);
  const copy=await action('planning?week='+next,null,admin);
  assert.ok(copy.shifts.every(s=>s.day===next&&s.status==='draft'));
});

test('clock-in records the reason for choosing another published project',async()=>{
  const {action,login,sqlite}=await fixture();
  const admin=await login('demo-admin'),agency=await login('demo-agency'),worker=await login('worker-daan');
  await action('auth/pin',{pin:'842131'},worker);
  await action('worker/consent',{},worker);
  const data=await action('worker',null,worker);
  const [planned,actual]=data.projects;
  await action('planning/save',{week:data.today,workers:['worker-daan'],days:[data.today],
    project:planned.id},admin);
  await action('planning/publish',{week:data.today},admin);
  assert.equal((await action('worker',null,worker)).planning.shifts[0].project_id,planned.id);
  const start={id:crypto.randomUUID(),kind:'start',project:actual.id,lat:actual.lat,lng:actual.lng,accuracy:9,device:Date.now(),simulated:true};
  const warning=await action('worker/clock',start,worker,409);
  assert.equal(warning.code,'planning-reason');
  assert.deepEqual(warning.projects,[planned.name]);
  assert.equal(sqlite.prepare('SELECT id FROM registraties WHERE id=?').get(start.id),undefined);
  await action('worker/clock',{...start,planningReason:'Op verzoek van de uitvoerder.'},worker);
  await action('worker/clock',{...start,id:crypto.randomUUID(),kind:'stop',registration:start.id},worker);
  const record=(await action('dashboard',null,admin)).records.find(r=>r.id===start.id);
  assert.equal(record.planning_reason,'Op verzoek van de uitvoerder.');
  assert.deepEqual(JSON.parse(record.planning_projects),[planned.name]);
  assert.equal((await action('dashboard',null,agency)).records.find(r=>r.id===start.id).planning_reason,null);
  const permitted={...start,id:crypto.randomUUID(),project:planned.id,lat:planned.lat,lng:planned.lng};
  await action('worker/clock',permitted,worker);
});

test('push is only scheduled for confirmed moves within the worker preference window',async()=>{
  const {action,login,sqlite,db,env}=await fixture();
  const admin=await login('demo-admin'),worker=await login('worker-daan'),other=await login('worker-sem');
  await action('auth/pin',{pin:'842133'},worker);
  await action('auth/pin',{pin:'842134'},other);
  const day=dayAt(Date.now()),tomorrow=addDays(day,1),later=addDays(day,2);
  const {projects}=await action('planning',null,admin);
  const [origin,destination]=projects;
  await action('planning/preferences',{enabled:true,days:1,user:'worker-sem'},worker);
  await action('planning/preferences',{enabled:false,days:30},other);
  assert.equal((await action('worker',null,worker)).planning.preferences.days,1);
  assert.equal((await action('worker',null,other)).planning.preferences.enabled,false);
  await action('planning/preferences',{enabled:true,days:366},worker,400);
  await action('planning/preferences',{enabled:true,days:5},admin,403);
  const plan=(day,user,project,changes={})=>({week:day,days:[day],workers:[user],project,...changes});
  const known=async(day,user)=>(await action('planning?week='+day,null,admin)).shifts.find(s=>s.day===day&&s.user_id===user);
  for(const [date,user] of [[day,'worker-daan'],[tomorrow,'worker-daan'],[later,'worker-daan'],[day,'worker-sem']]){
    await action('planning/save',plan(date,user,origin.id),admin);
    await action('planning/publish',{week:date},admin);
  }
  assert.equal(sqlite.prepare("SELECT count(*) n FROM bezorgingen WHERE kind='planning'").get().n,0);
  for(const [date,user] of [[day,'worker-daan'],[tomorrow,'worker-daan'],[later,'worker-daan'],[day,'worker-sem']]){
    const current=await known(date,user);
    const request=plan(date,user,destination.id,{id:current.id});
    const confirm=await action('planning/save',request,admin,409);
    assert.equal(confirm.code,'planning-confirm-move');
    assert.equal(confirm.originProject.id,origin.id);
    assert.equal((await known(date,user)).project_id,origin.id);
    const move={from:origin.id,to:destination.id,day:date,worker:user,toDay:date,toWorker:user};
    await action('planning/save',{...request,move:{...move,from:'stale-project'}},admin,409);
    await action('planning/save',{...request,move},admin);
    assert.equal(sqlite.prepare("SELECT count(*) n FROM bezorgingen WHERE kind='planning' AND id LIKE ?").get('%:'+user+':'+date).n,0);
    await action('planning/publish',{week:date},admin);
  }
  assert.deepEqual(sqlite.prepare('SELECT user_id,day FROM planning_meldingen WHERE push_eligible=1 ORDER BY day').all().map(r=>[r.user_id,r.day]),[['worker-daan',day],['worker-daan',tomorrow]]);
  const now=await known(day,'worker-daan');
  await action('planning/save',plan(day,'worker-daan',destination.id,{id:now.id,starts:'08:00',ends:'16:00'}),admin);
  await action('planning/publish',{week:day},admin);
  await runJobs(db,env);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM bezorgingen WHERE kind='planning' AND status='demo'").get().n,2);

  const duplicateAddress=sqlite.prepare('SELECT * FROM projecten WHERE id=?').get(destination.id);
  const {project}=await action('admin/project',{...duplicateAddress,id:'',name:'Bouwwerk op hetzelfde adres',active:true},admin);
  const sameAddress=plan(day,'worker-daan',project.id,{id:now.id,starts:'08:00',ends:'16:00'});
  await action('planning/save',{...sameAddress,move:{from:destination.id,to:project.id,day,worker:'worker-daan',toDay:day,toWorker:'worker-daan'}},admin);
  await action('planning/publish',{week:day},admin);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM planning_meldingen WHERE push_eligible=1').get().n,2);
});

test('a project PDF must be signed once, with the exact document version recorded when work starts',async()=>{
  const {action,request,upload,login,sqlite}=await fixture();
  const admin=await login('demo-admin'),agency=await login('demo-agency'),worker=await login('worker-daan');
  await action('auth/pin',{pin:'123456'},worker);
  await action('worker/consent',{},worker);
  const {projects:[project,other]}=await action('worker',null,worker);
  const pdf=pdfReport('Projectinstructies','Test',[],[],[]);
  const documents='admin/documents?project='+project.id;
  assert.equal((await upload(project.id,'werk.pdf',pdf,agency)).status,403);
  assert.equal((await upload(project.id,'werk.pdf','<html>',admin)).status,400);
  await action(documents,null,worker,403);
  const firstUpload=await upload(project.id,'werk v1.pdf',pdf,admin);
  assert.equal(firstUpload.status,200,await firstUpload.clone().text());
  const first=(await firstUpload.json()).id;
  const firstPdf='project-document?id='+first;
  assert.equal((await request(firstPdf)).status,401);
  assert.equal((await request(firstPdf,null,agency)).status,403);
  const ownPdf=await request(firstPdf,null,worker);
  assert.equal(ownPdf.headers.get('content-type'),'application/pdf');
  assert.deepEqual(new Uint8Array(await ownPdf.arrayBuffer()),new Uint8Array(pdf));

  const make=(target,kind,device=Date.now(),extra={})=>({
    id:crypto.randomUUID(),kind,project:target.id,device,lat:target.lat,lng:target.lng,
    accuracy:8,simulated:true,planningReason:'Proef van projectinstructies',...extra
  });
  const yesterday=Date.now()-86400000;
  const start=make(project,'start',yesterday,{queued:true});
  const needed=await action('worker/clock',start,worker,409);
  assert.equal(needed.code,'project-signature');
  assert.deepEqual(needed.document,{id:first,filename:'werk v1.pdf'});
  assert.equal(sqlite.prepare('SELECT 1 FROM registraties WHERE id=?').get(start.id),undefined);
  await action('worker/clock',{...start,signature:{document:first,strokes:[[[20,20],[20,20]]]}},worker,400);
  const nextUpload=await upload(project.id,'werk v2.pdf',pdf,admin);
  assert.equal(nextUpload.status,200);
  const second=(await nextUpload.json()).id;
  const strokes=[[[20,20],[60,180],[100,65]],[[140,360],[240,365]]];
  const replaced=await action('worker/clock',{...start,signature:{document:first,strokes}},worker,409);
  assert.equal(replaced.document.id,second);
  const signed={...start,signature:{document:second,strokes}};
  await action('worker/clock',signed,worker);
  await action('worker/clock',signed,worker);
  await action('worker/clock',make(project,'stop',yesterday+60000,{queued:true,registration:start.id}),worker);
  assert.equal((await request(firstPdf,null,worker)).status,404);
  assert.equal((await request(firstPdf,null,admin)).status,200);

  assert.equal((await upload(project.id,'werk v3.pdf',pdf,admin)).status,200);
  const later=make(project,'start');
  await action('worker/clock',later,worker);
  const workdays=sqlite.prepare('SELECT work_day FROM registraties WHERE id IN (?,?) ORDER BY work_day').all(start.id,later.id);
  assert.deepEqual(workdays.map(r=>r.work_day),[dayAt(yesterday),dayAt(Date.now())]);
  const view=await action(documents,null,admin);
  assert.equal(view.document.filename,'werk v3.pdf');
  assert.equal(view.signatures.length,1);
  assert.equal(view.signatures[0].document_id,second);
  const detail=await action('admin/document-signature?project='+project.id+'&worker=worker-daan',null,admin);
  assert.deepEqual(detail.strokes,strokes);
  assert.equal(detail.filename,'werk v2.pdf');
  await action('worker/clock',make(project,'stop',Date.now(),{registration:later.id}),worker);
  assert.equal((await upload(other.id,'ander project.pdf',pdf,admin)).status,200);
  assert.equal((await action('worker/clock',make(other,'start'),worker,409)).code,'project-signature');
  await action('admin/anonymize',{id:'worker-daan'},admin);
  assert.deepEqual((await action(documents,null,admin)).signatures,[]);
});

test('admins can remove travel rules and future calculations fall back without changing existing reimbursements',async()=>{
  const {action,login,sqlite}=await fixture();
  const admin=await login('demo-admin'),agency=await login('demo-agency'),worker=await login('worker-daan');
  await action('auth/pin',{pin:'842137'},worker);
  await action('worker/consent',{},worker);
  const {projects:[project]}=await action('worker',null,worker);
  const yesterday=Date.now()-86400000;
  const base={from_day:dayAt(yesterday),method:'fixed',return:false};
  const projectRule={...base,scope:'project',target:project.id,fixed:80,own:20};
  await action('admin/travel',{...base,scope:'default',fixed:25,own:5},admin);
  await action('admin/travel',projectRule,admin);
  const rules=async()=> (await action('admin/operations',null,admin)).travel;
  const {id}= (await rules()).find(rule=>rule.scope==='project');
  const capture=(device,queued=false)=>({id:crypto.randomUUID(),kind:'start',project:project.id,lat:project.lat,lng:project.lng,
    accuracy:9,device,simulated:true,queued,planningReason:'Voorbeeld van een reisvergoedingsregel'});
  async function register(start){
    await action('worker/clock',start,worker);
    await action('worker/clock',{...start,id:crypto.randomUUID(),kind:'stop',registration:start.id},worker);
  }
  const historical=capture(yesterday,true);
  await register(historical);
  const record=async id=> (await action('worker',null,worker)).records.find(r=>r.id===id);
  assert.equal((await record(historical.id)).travel_minutes,60);
  assert.equal((await record(historical.id)).travel_own_minutes,20);
  sqlite.prepare('UPDATE reisvergoedingen SET own_minutes=NULL WHERE registration_id=?').run(historical.id);
  await action('admin/travel-remove',{id},agency,403);
  await action('admin/travel-remove',{id},worker,403);
  await action('admin/travel-remove',{},admin,400);
  await action('admin/travel-remove',{id},admin);
  await action('admin/travel-remove',{id},admin);
  assert.deepEqual((await rules()).map(rule=>rule.scope),['default']);
  assert.equal(sqlite.prepare("SELECT count(*) AS n FROM auditlog WHERE target=? AND action='Vergoedingsregel verwijderd'").get(id).n,1);
  const newer=capture(Date.now());
  await register(newer);
  const reimbursement=await record(newer.id);
  assert.equal(reimbursement.travel_minutes,20);
  assert.equal(reimbursement.travel_own_minutes,5);

  await action('admin/travel',{...projectRule,fixed:90,own:30},admin);
  assert.notEqual((await rules()).find(rule=>rule.scope==='project').id,id);
  await action('admin/travel-remove',{id},admin);
  assert.equal((await rules()).length,2);
  const preserved=await record(historical.id);
  assert.equal(preserved.travel_minutes,60);
  assert.equal(preserved.travel_own_minutes,20);
});

test('the general agreement fills the current business profile and records a separate signature at every clock-in',async()=>{
  const {action,request,login,sqlite,env}=await fixture();
  const admin=await login('demo-admin'),agency=await login('demo-agency');
  const worker=await login('worker-daan'),other=await login('worker-milan');
  await action('auth/pin',{pin:'842130'},worker);
  await action('auth/pin',{pin:'842131'},other);
  await action('worker/consent',{},worker);
  const {projects:[project]}=await action('worker',null,worker);
  assert.equal((await action('admin/documents?project='+project.id,null,admin)).agreement,null);
  assert.equal((await request('admin/agreement-template',null,worker)).status,403);
  assert.equal((await request('admin/agreement-template',null,admin)).headers.get('content-type'),'application/pdf');
  await action('admin/agreement-activate',{},agency,403);
  const {id:template}=await action('admin/agreement-activate',{},admin);

  const local=await action('worker',null,worker);
  assert.equal(local.requiresAgreement,true);
  const start=()=>({id:crypto.randomUUID(),kind:'start',project:project.id,device:Date.now(),lat:project.lat,lng:project.lng,
    accuracy:8,simulated:true,planningReason:'Test van de algemene overeenkomst'});
  const attempt=start();
  const clockRequest=(event,status=200)=>action('worker/clock',event,worker,status);
  assert.equal((await clockRequest(attempt,409)).code,'agreement-profile');
  assert.equal(sqlite.prepare('SELECT 1 FROM registraties WHERE id=?').get(attempt.id),undefined);

  const business={company:'Test Montage B.V.',businessAddress:'Werkstraat 12, 1234 AB Dokkum',kvk:'01234567'};
  await action('worker/agreement-profile',{...business,kvk:'12345'},worker,400);
  assert.deepEqual((await action('worker/agreement-profile',business,worker)).user.business,business);
  const first=(await clockRequest(attempt,409)).document;
  assert.equal(first.id,template);
  assert.deepEqual(first.details,{name:'Daan van Dijk',...business,project:project.name});
  const preview='worker/agreement-preview?'+new URLSearchParams({project:project.id,template,action:attempt.id,proof:first.fingerprint});
  const pdf=await request(preview,null,worker);
  assert.equal(pdf.status,200,await pdf.clone().text());
  assert.equal(pdf.headers.get('content-type'),'application/pdf');
  assert.match(new TextDecoder().decode((await pdf.arrayBuffer()).slice(0,8)),/^%PDF-/);
  assert.notEqual((await request(preview,null,other)).status,200);
  const strokes=[[[150,220],[250,410],[800,135]]];
  const signature={document:template,fingerprint:first.fingerprint,strokes};
  const changed={...business,company:'Nieuwe Montage B.V.'};
  await action('worker/agreement-profile',changed,worker);
  const fresh=(await clockRequest({...attempt,signature},409)).document;
  assert.notEqual(fresh.fingerprint,first.fingerprint);
  const sent={...attempt,signature:{...signature,fingerprint:fresh.fingerprint}};
  assert.equal((await clockRequest(sent)).id,attempt.id);
  await clockRequest(sent);
  await clockRequest({...attempt,id:crypto.randomUUID(),kind:'stop',registration:attempt.id});
  const next=start();
  const nextAgreement=(await clockRequest({...next,signature:sent.signature},409)).document;
  assert.notEqual(nextAgreement.fingerprint,fresh.fingerprint);
  await clockRequest({...next,signature:{...signature,fingerprint:nextAgreement.fingerprint}});
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM overeenkomst_handtekeningen WHERE user_id=?').get('worker-daan').n,2);

  const signedUrl='agreement-signed?registration='+attempt.id;
  await action('admin/agreement-activate',{},admin);
  const signed=await request(signedUrl,null,worker);
  assert.equal(signed.status,200);
  assert.match(signed.headers.get('content-disposition'),/ondertekend/);
  assert.equal((await request(signedUrl,null,admin)).status,200);
  assert.equal((await request(signedUrl,null,agency)).status,403);
  assert.equal((await request(signedUrl,null,other)).status,404);
  const stored=sqlite.prepare('SELECT profile,template_id FROM overeenkomst_handtekeningen WHERE registration_id=?').get(attempt.id);
  assert.equal(JSON.parse(stored.profile).company,changed.company);
  assert.equal(stored.template_id,template);
  assert.equal((await action('admin/documents?project='+project.id,null,admin)).agreementSignatures.length,2);

  const invalid=await handleApi(new Request(origin+'/api/admin/agreement?filename=plat.pdf',{
    method:'POST',headers:{'oai-authenticated-user-id':'test-owner',cookie:admin,origin,'content-type':'application/pdf'},
    body:pdfReport('Zonder invulvelden','Test',[],[],[])
  }),env);
  assert.equal(invalid.status,400);
});

test('een roosterklik verdubbelt een bestaande dienst met tijden niet en laat een ander project toe',async()=>{
  const {action,login}=await fixture();
  const admin=await login('demo-admin');
  const {week,projects}=await action('planning',null,admin);
  const request={week,workers:['worker-daan'],days:[week],project:projects[0].id};
  await action('planning/save',{...request,starts:'07:00',ends:'15:30'},admin);
  assert.equal((await action('planning/save',{...request,quick:true,force:true},admin)).count,0);
  assert.equal((await action('planning/save',{...request,project:projects[1].id,quick:true,force:true},admin)).count,1);
  await action('planning/publish',{week},admin);
  const original=(await action('planning',null,admin)).shifts.find(s=>s.project_id===request.project);
  await action('planning/save',{...request,id:original.id,starts:original.starts,ends:original.ends,saveDraft:true,force:true},admin);
  assert.equal((await action('planning',null,admin)).shifts.find(s=>s.id===original.id).status,'draft');
});
