import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Readable} from 'node:stream';
import {createMaintenance} from '../maintenance.mjs';
import {hoursCompany,hoursMembers,hoursRights} from '../uren/accounts.mjs';
import {hoursOverview,requireHoursAction} from '../uren/db/permissions.mjs';
import {urenHandler} from '../uren/dashboard.mjs';

const user=(id,permissions,scope='company')=>({
  id,name:id,email:id+'@example.test',companyId:'a',status:'actief',
  rbac:{byCompany:{a:{permissions,scopes:{hours:scope,maintenance:scope,finance:scope}}}}
});
const directory=(actor,...users)=>Object.assign(cid=>cid==='a',{actor,users:[actor,...users]});
const denied={status:403};
const missing={status:404};
function maintenance(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
  return createMaintenance({db,fail,text:value=>value,transaction:action=>{
    db.exec('BEGIN IMMEDIATE');
    try{const result=action();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}
  }});
}

test('Onderhoud scheidt bekijken, wijzigen, beoordelen, rapporteren en verkoopprijzen', t=>{
  const m=maintenance(t);
  const admin=directory(user('beheer',['menu.maintenance','maintenance.create','maintenance.contracts','finance.sale']));
  const viewer=directory(user('lezer',['menu.maintenance']));
  const reader=m.rights(viewer.actor,'a');
  assert.equal(reader.overview,true);
  assert.equal(reader.contracts,false);
  assert.equal(reader.inspect,false);
  const input={objectName:'Project Noord',kind:'DV',offerNumber:'42',offerAmountCents:5678};
  assert.throws(()=>m.create(input,'a',viewer),denied);
  const d=m.create(input,'a',admin);
  assert.equal(d.offerAmountCents,5678);
  assert.ok(!('offerAmountCents' in m.list(viewer)[0]));
  assert.ok(!('offerAmountCents' in m.details(d.id,viewer)));
  assert.throws(()=>m.remove(d.id,d.version,viewer),denied);
  assert.throws(()=>m.update(d.id,{version:d.version,values:{city:'Den Haag'}},viewer),denied);
  assert.throws(()=>m.advance(d.id,{version:d.version,stage:'uitgenodigd'},viewer),denied);
  assert.throws(()=>m.advance(d.id,{version:d.version,stage:'rapportage'},admin),denied);
  assert.throws(()=>m.createLink(d.id,{kind:'offerte'},admin.actor,admin),denied);
  const manager=directory(user('contracten',['menu.maintenance','maintenance.contracts','maintenance.report']));
  assert.throws(()=>m.update(d.id,{version:d.version,values:{offerAmountCents:null}},manager),denied);
  assert.throws(()=>m.createLink(d.id,{kind:'offerte'},manager.actor,manager),denied);
  assert.throws(()=>m.update(d.id,{version:d.version,values:{inspectorId:'onbekend'}},manager),{status:400});
  assert.equal(m.details(d.id,admin).offerAmountCents,5678);
});

test('Onderhoud beperkt dossiers en foto’s tot gekoppelde inspecteur, op ID en niet op naam', t=>{
  const m=maintenance(t);
  const inspector=user('inspecteur',['menu.maintenance-inspect','maintenance.inspect'],'own');
  const admin=directory(user('beheer',['menu.maintenance','maintenance.create','maintenance.contracts','finance.sale','maintenance.report']),inspector);
  const actor=directory(inspector);
  const lookalike=directory({...inspector,id:'andere-gebruiker'});
  const data={objectName:'Project Zuid',kind:'ST',inspectorId:inspector.id,offerNumber:'55',offerAmountCents:4000};
  let d=m.create(data,'a',admin);
  assert.equal(d.inspectorName,inspector.name);
  assert.equal(m.list(actor).length,0);
  d=m.advance(d.id,{stage:'uitgenodigd',version:d.version},admin);
  d=m.advance(d.id,{stage:'ingepland',version:d.version,plannedAt:'2026-12-30'},admin);
  assert.equal(m.list(actor).length,1);
  assert.equal(m.list(lookalike).length,0);
  assert.throws(()=>m.details(d.id,lookalike),missing);
  assert.throws(()=>m.savePart(d.id,{verdict:'goed',location:'Hal'},admin.actor,admin),denied);
  d=m.savePart(d.id,{verdict:'goed',location:'Hal',photos:['data:image/jpeg;base64,/9j/']},inspector,actor);
  assert.equal(d.parts.length,1);
  assert.ok(!('offerAmountCents' in d));
  assert.ok(!('links' in d));
  const photo=d.parts[0].photos[0];
  assert.ok(m.photo(photo,id=>m.canRead(id,actor)).bytes);
  assert.throws(()=>m.photo(photo,id=>m.canRead(id,lookalike)),missing);
  const report=m.createLink(d.id,{kind:'rapport',recipient:'Klant'},admin.actor,admin);
  assert.equal(m.customerView(report.token,()=> 'Noord').offer,null);
});

test('Uren gebruikt de rechten van de aangevraagde werkplek en combineert plannen en eigen registratie',()=>{
  const mixed=user('planner',['menu.uren','hours.register','hours.plan']);
  mixed.rbac.byCompany.b={permissions:['menu.uren','hours.viewOthers','hours.approve','hours.export','finance.hourly'],scopes:{hours:'selected',finance:'selected'}};
  const a=hoursRights(mixed,'a'),b=hoursRights(mixed,'b');
  assert.equal(hoursCompany(mixed),'a');
  assert.equal(hoursRights(mixed,'c'),null);
  assert.equal(hoursMembers([mixed],'a')[0].urenRole,'worker');
  assert.equal(hoursMembers([mixed],'b')[0].urenRole,'admin');
  assert.equal(hoursMembers([mixed],'c').length,0);
  assert.equal(a.plan&&a.worker&&a.register,true);
  assert.equal(a.viewOthers||a.rates||a.export,false);
  assert.equal(b.viewOthers&&b.approve&&b.rates&&b.export,true);
  assert.equal(b.editRates||b.plan||b.register,false);
  const restricted=hoursRights(user('eigen',['menu.uren','hours.register','hours.manage','hours.viewOthers','hours.plan'],'own'),'a');
  assert.equal(restricted.admin,false);
  assert.equal(restricted.worker,true);
});

test('Uren geeft een planner geen uren- en tariefgegevens en een lezer geen schrijfrechten',()=>{
  const planner={role:'admin',rights:hoursRights(user('planner',['menu.uren','hours.plan']),'a')};
  const viewer={role:'admin',rights:hoursRights(user('viewer',['menu.uren','hours.viewOthers']),'a')};
  const sample={workers:[{id:'m',active:true,name:'M',business:'Privé'}],rates:[{cents:10000}],records:[{rate_cents:10000,work_minutes:360}]};
  const result=hoursOverview(planner,structuredClone(sample));
  assert.deepEqual(result.rates,[]);
  assert.deepEqual(result.records,[]);
  assert.equal(result.workers[0].business,undefined);
  const data=hoursOverview(viewer,structuredClone(sample));
  assert.deepEqual(data.rates,[]);
  assert.equal(data.records[0].work_minutes,360);
  assert.equal(data.records[0].rate_cents,undefined);
  for (const action of ['planning/save','planning/copy','planning/publish','admin/approve-week','admin/correction','admin/report','admin/agency','rates/save','admin/jobs','admin/document','onbekend']) {
    assert.throws(()=>requireHoursAction(viewer,action,false),denied);
  }
  for(const action of ['export','rates','admin/home','admin/operations','planning'])assert.throws(()=>requireHoursAction(viewer,action,true),denied);
  requireHoursAction(planner,'planning/save',false);
  requireHoursAction(viewer,'dashboard',true);
});

test('Uren-API controleert rechten in de gekozen bedrijfs- en medewerkersweergave',async t=>{
  const service=urenHandler(':memory:',{steel:true});
  t.after(()=>service.close());
  const actor=user('uitvoerder',['menu.uren','hours.plan','hours.register']);
  const session={user:actor,token_hash:'test',expires_at:Date.now()+10000,hoursCompany:'a'};
  const run=async(path,body)=>{
    const origin='https://uren.example.test';
    const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{method:body?'POST':'GET',headers:{origin,'content-type':'application/json'}});
    const res={setHeader(){},writeHead(status){this.status=status;},end(bytes){this.result=bytes?JSON.parse(bytes.toString()):null;}};
    await service.serve(req,res,new URL('/uren/api/'+path,origin),origin,session,hoursMembers([actor],'a',actor));
    return res;
  };
  assert.equal((await run('session')).result.user.role,'admin');
  assert.equal((await run('session?myHours=1')).result.user.role,'worker');
  assert.equal((await run('planning')).status,200);
  assert.equal((await run('admin/correction',{})).status,403);
  assert.equal((await run('worker/correction?myHours=1',{})).status,403);
  assert.equal((await run('dashboard')).status,200);
  assert.equal((await run('rates')).status,403);
  assert.equal((await run('export')).status,403);
  session.hoursCompany='b';
  assert.equal((await run('session')).status,403);
});

test('Dashboard handhaaft bedrijfsrollen voor Uren en Onderhoud gedurende een actieve sessie',async t=>{
  const {createApp}=await import('../server.mjs');
  const origin='https://bedrijfsrollen.example.test',password='Bedrijfsrollen-Integratie-2026!',email='beheer@example.test';
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:email,adminPassword:password});
  t.after(()=>app.close());
  function client(){
    let cookie='',csrf='';
    return async(path,body,expected=200)=>{
      const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{
        method:body?'POST':'GET',url:path,socket:{remoteAddress:'127.0.0.1'},
        headers:{host:new URL(origin).host,origin,cookie,'content-type':'application/json','x-csrf-token':csrf}
      });
      const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},writeHead(s){this.status=s;},end(bytes){this.result=bytes?JSON.parse(bytes.toString()):null;}};
      await app.handler(req,res);
      if(res.headers['set-cookie'])cookie=res.headers['set-cookie'].split(';')[0];
      if(res.result?.csrfToken)csrf=res.result.csrfToken;
      assert.equal(res.status,expected,path+' '+(res.result?.error||res.result?.message||''));
      return res.result;
    };
  }
  const admin=client(),employee=client(),cid='c-noord';
  await admin('/api/auth/login',{email,password});
  const south=(await admin('/api/action',{type:'company.create',companyId:cid,payload:{name:'Zuid'}})).result.company.id;
  const invitation=(await admin('/api/action',{type:'invitation.create',companyId:cid,
    payload:{companyId:cid,name:'Planner',email:'planner@example.test',role:'planner'}})).result;
  const {user}=await employee('/api/auth/activate',{token:invitation.token,name:'Planner',password});
  const list=()=>admin('/api/roles',{action:'list'});
  const assign=async(assignments,exceptions={})=>admin('/api/roles',{
    action:'assign',revision:(await list()).revision,userId:user.id,companyId:cid,assignments,exceptions,confirm:true
  });
  const a='/uren/bedrijf/'+cid+'/api/',b='/uren/bedrijf/'+south+'/api/';
  await employee(a+'planning');
  await employee(b+'session',undefined,403);
  await employee('/api/maintenance',undefined,403);
  await assign({[cid]:['planner'],[south]:['monteur','inspecteur']});
  assert.equal((await employee(a+'session')).user.role,'admin');
  assert.equal((await employee(b+'session')).user.role,'worker');
  await employee(a+'rates',undefined,403);
  await employee(a+'admin/approve-week',{},403);
  await employee(b+'planning/save',{},403);
  await employee(b+'directory',undefined,403);
  await employee('/uren/api/dashboard',undefined,403);
  await admin('/uren/api/directory',{id:user.id,role:'admin'},409);
  const own=await employee('/api/maintenance');
  assert.deepEqual(own.companies.map(c=>c.id),[south]);
  assert.equal(own.companies[0].access.inspect,true);
  await employee('/api/maintenance',{companyId:south,values:{objectName:'Project Oost',kind:'DV'}},403);
  let d=await admin('/api/maintenance',{companyId:south,values:{objectName:'Project Oost',kind:'DV',inspectorId:user.id,offerAmountCents:1900}});
  await employee('/api/maintenance/'+d.id,undefined,404);
  const transition=stage=>admin('/api/maintenance/'+d.id,{action:'advance',stage,version:d.version,plannedAt:'2026-12-30'});
  d=await transition('uitgenodigd');
  d=await transition('ingepland');
  const inspected=await employee('/api/maintenance/'+d.id,{action:'part',location:'Hal',verdict:'goed'});
  assert.equal(inspected.parts.length,1);
  assert.ok(!('offerAmountCents' in inspected));
  await employee('/api/maintenance/'+d.id,{action:'update',version:inspected.version,values:{city:'Den Haag'}},403);
  await assign({[cid]:['inzage'],[south]:['monteur','inspecteur']},{[south]:{'maintenance.inspect':false}});
  assert.equal((await employee('/uren/api/session')).user.role,'worker');
  await employee(a+'session',undefined,403);
  await employee('/api/maintenance/'+d.id,{action:'part',location:'Dak',verdict:'goed'},403);
});
