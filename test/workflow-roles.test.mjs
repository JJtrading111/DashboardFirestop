import test from 'node:test';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {steelWorkflow} from '../steel/workflow.mjs';
import {offerFooter} from '../public/offer-dialog.mjs';
import {restrictDetail,restrictJob} from '../steel/role-access.mjs';
import {projectFigures,projectPage} from '../public/project-page.mjs';

const entry=(permissions,opts={})=>({permissions,scopes:{offers:'selected',projects:'selected',calculator:'selected',finance:'selected',hours:'selected',...opts}});
const role=(id,byCompany)=>({id,name:'Zelfde naam',role:'maatwerk',companyId:'a',status:'actief',visibleCompanyIds:Object.keys(byCompany),rbac:{byCompany}});
const fixture=(t,transport)=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const admin={id:'u-admin',role:'hoofdbeheerder',name:'Beheerder',status:'actief',companyId:'a'};
  const org={companies:['a','b'].map(id=>({id,name:id,columns:[]})),users:[admin],leads:[],callLog:[],workspaces:{}};
  const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(error){db.exec('ROLLBACK');throw error;}};
  const flow=steelWorkflow({db,transport,readState:()=>org,transaction,fail:(status,m)=>{throw Object.assign(Error(m),{status});},customerStore:{linkedName:id=>id==='acme'?'Bouw BV':null,
    details:()=>({contacts:[{id:'p1',values:{firstName:'Hans'}}]})},mail:{ready:()=>true,graphReady:()=>true,send:async()=>{}}});
  const act=(user,p)=>flow.act({user},p);
  const create=(user,company='a')=>act(user,{action:'createOffer',company,offerType:'ST',requestType:'opdracht',name:'Testproject',customer:'Bouw BV',manualAmount:'1234,56'});
  return {db,org,flow,admin,act,create};
};

test('Alleen lezen en persoonlijke rechten worden per bedrijf op de server gecontroleerd',async t=>{
  const {flow,act,create,admin,org}=fixture(t);
  const actor=role('u1',{a:entry(['menu.offers','offers.callback']),b:entry(['menu.offers','offers.note','finance.sale'])});
  const {id:a}=await create(admin),{id:b}=await create(admin,'b');
  const jobs=flow.state(actor).jobs,first=jobs.find(j=>j.id===a),second=jobs.find(j=>j.id===b);
  assert.equal(first.manualAmountCents,undefined);
  assert.equal(second.manualAmountCents,123456);
  assert.doesNotMatch(offerFooter(first,{allowed:[]},true,'offers'),/data-accept|data-change-price|data-manual-reminder/);
  const p={action:'updateOffer',company:'a',job:a,customer:'Onbevoegde wijziging',contactDate:'2030-07-12'};
  await act(actor,p);
  assert.equal(flow.state(admin).jobs.find(j=>j.id===a).customer,'Bouw BV');
  assert.equal(flow.state(admin).jobs.find(j=>j.id===a).contactDate,'2030-07-12');
  await assert.rejects(act(actor,{...p,priority:'hoog'}),{status:403});
  await assert.rejects(act(actor,{...p,company:'b',job:b}),{status:403});
  await assert.rejects(act(actor,{...p,action:'saveOfferContact',contact:{}}),{status:403});
  await assert.rejects(act(actor,{...p,action:'acceptManualOffer'}),{status:403});
  await assert.rejects(act(actor,{...p,action:'changeOfferAmount',manualAmount:1}),{status:403});
  assert.deepEqual(flow.previewRecords(actor,org).map(j=>j.company),['a','b']);
});

test('Alleen eigen dossiers worden herkend via account-ID en gelden ook bij een directe aanvraag', async t=>{
  const {flow,act,create,org}=fixture(t);
  const access={a:entry(['menu.offers','offers.create','finance.sale'],{offers:'own'})};
  const owner=role('maker',access),colleague=role('collega',access);
  const {id}=await create(owner);
  assert.equal(flow.state(owner).jobs.length,1);
  assert.equal(flow.state(colleague).jobs.length,0);
  assert.equal(flow.previewRecords(colleague,org).length,0);
  await assert.rejects(act(colleague,{action:'offerHistory',job:id,company:'a'}),{status:404});
  const limited=role('lezer',{a:entry(['menu.offers','finance.sale'],{finance:'own'})});
  assert.equal(flow.state(limited).jobs[0].manualAmountCents,undefined);
});

test('Projecten, uren, budget en financieel resultaat hebben onafhankelijke rechten',async t=>{
  const {flow,act,create,admin,db}=fixture(t);
  const {id}=await create(admin);
  db.prepare('UPDATE steel_jobs SET won=1 WHERE id=?').run(id);
  const viewer=role('u1',{a:entry(['menu.projects'])});
  const job=flow.state(viewer).jobs[0];
  assert.equal(job.id,id);
  await assert.rejects(act(viewer,{company:'a',job:id,action:'projectNote',note:'Geen toestemming'}),{status:403});
  await assert.rejects(act(viewer,{company:'a',job:id,action:'projectStatus',status:'Afgerond'}),{status:403});
  const user=role('u2',{a:entry(['menu.projects','projects.edit','menu.uren','hours.viewOthers','finance.purchase','finance.budget'])});
  const detail=await act(user,{company:'a',job:id,action:'projectNote',note:'Wijziging mag wel'});
  assert.equal(detail.notes[0].body,'Wijziging mag wel');
  await assert.rejects(act(user,{company:'a',job:id,action:'projectStatus',status:'Afgerond'}),{status:403});
  const projected=restrictDetail(user,{job:restrictJob(user,{company:'a',acceptedCents:10000}),calculation:{materialCents:600,laborCents:12},hours:{records:[{rate:800}],laborCents:800},extras:[{sale:987,cost:345}],logbook:[{event:'Factuur 1 geregistreerd · 876 euro excl. btw'}]});
  assert.equal(projected.extras[0].sale,undefined);
  assert.equal(projected.extras[0].cost,345);
  assert.equal(projected.hours.records[0].rate,undefined);
  assert.equal(projected.calculation.materialCents,600);
  assert.equal(projected.calculation.laborCents,undefined);
  assert.equal(projected.logbook.length,0);
  assert.equal(projectFigures(projected).result,null);
  assert.doesNotMatch(projectPage(projected,'Bedrijf'),/data-project-status-change="Afgerond"/);
});

test('Resultaat en marge kunnen los worden getoond zonder tarief, verkoopprijs of materiaalregels',()=>{
  const data=key=>{
    const actor=role('inspectie',{a:entry(['menu.projects',key])});
    return restrictDetail(actor,{job:{company:'a'},calculation:{materialCents:3000,materialDetails:{totalCents:3000}},
      hours:{minutes:120,laborCents:2000,records:[{rate:1000,minutes:120}]},extras:[],logbook:[],invoices:[],
      control:{baseline:{contractCents:10000,materialCents:3000,laborCents:2000,otherCents:0,minutes:120},
        estimate:{at:0,posts:[{name:'Bekleding',minutes:0,quantity:1,done:1,materialCents:0,otherCents:0}]},
        costs:[{type:'invoice',kind:'material',cents:3000}]}},10000);
  };
  const result=data('finance.results'),margin=data('finance.margins');
  for(const record of [result,margin]){
    assert.equal(record.job.acceptedCents,undefined);
    assert.equal(record.calculation.materialDetails,undefined);
    assert.equal(record.hours,null);
  }
  assert.equal(projectFigures(result).result,5000);
  assert.equal(projectFigures(result).margin,null);
  assert.equal(projectFigures(margin).result,null);
  assert.equal(projectFigures(margin).margin,50);
});

test('Een bestaande Calculator-sessie volgt wijzigingen meteen en ontvangt alleen de relevante rechten',async t=>{
  const {flow,db,org,admin,create}=fixture(t);
  const user=role('calculator',{a:entry(['menu.calculator','calculator.editOwn','finance.sale','admin.deleteUsers'],{calculator:'own',finance:'own'}),b:entry(['menu.offers'])});
  org.users.push(user);
  await create(admin);
  assert.equal(flow.state(user).jobs.length,0);
  db.exec('CREATE TABLE sessions (token_hash TEXT, user_id TEXT, expires_at INTEGER)');
  const session={token_hash:'token-1',user,expires_at:Date.now()+60_000};
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(session.token_hash,user.id,session.expires_at);
  const code=flow.identity.issue(session,'','open');
  const {profiles,lease}=flow.identity.exchange(code,'open');
  assert.equal(profiles.length,1);
  assert.deepEqual(profiles[0].policy,{permissions:['calculator.editOwn','finance.sale'],ownOnly:true,ownFinance:true});
  user.rbac.byCompany.a=entry(['menu.calculator']);
  assert.deepEqual(flow.identity.exchange(lease,'session').profiles[0].policy,{permissions:[],ownOnly:false,ownFinance:false});
  user.rbac.byCompany.a=entry([]);
  assert.throws(()=>flow.identity.exchange(lease,'session'),{status:403});
});

test('Nieuw toont alleen toegestane opties en weigert een overdracht, verwijdering of wijziging zonder recht',async t=>{
  const {act}=fixture(t);
  const menus=['menu.nieuw','menu.calculator'];
  const actor=role('calculator',{a:entry([...menus,'calculator.create','calculator.editOwn'],{calculator:'own'}),b:entry(menus)});
  const viewer=role('lezer',{a:entry(menus)});
  const form={action:'preparationSave',company:'a',id:'2ff788a0-fae4-45ca-97df-9ad4029273bc',kind:'ST',name:'Taak',
    received:'2026-03-10',deadline:'2026-03-20',customerId:'acme',contactId:'p1'};
  await act(actor,form);
  await assert.rejects(act(actor,{...form,company:'b'}),{status:403});
  const list=await act(actor,{action:'preparationList'});
  assert.deepEqual(list.companies.map(c=>c.canCreate),[true,false]);
  assert.deepEqual(list.rows[0].preparationRights,{edit:true,open:true,remove:false,transfer:false});
  const params={id:form.id,revision:list.rows[0].revision};
  const item=await act(viewer,{action:'preparationDetail',...params});
  assert.deepEqual(item.row.preparationRights,{edit:false,open:false,remove:false,transfer:false});
  const edit={action:'preparationUpdate',...params,status:'klaar_voor_calculatie',note:'Controle',followUp:''};
  await assert.rejects(act(actor,{action:'preparationDelete',...params}),{status:403});
  await assert.rejects(act(actor,{...edit,calculatorId:'ander'}),{status:403});
  await assert.rejects(act(actor,{...edit,targetCompany:'b'}),{status:403});
  await assert.rejects(act(viewer,edit),{status:403});
  await assert.rejects(act(viewer,{action:'calculationApplicants'}),{status:403});
  await act(actor,edit);
  assert.equal((await act(actor,{action:'preparationDetail',...params})).events[0].note,'Controle');
});

test('Verzonden calculaties blijven herkenbaar voor de maker, ook bij identieke namen in hetzelfde bedrijf',async t=>{
  const byCompany={a:entry(['menu.offers','menu.calculator'],{calculator:'own',offers:'own'})};
  const user=role('maker',byCompany),other=role('ander',byCompany);
  const remote={calc:42,nativeId:17,name:'Constructie',calculatorName:user.name,
    calculatorAccount:createHash('sha256').update('maker/workspace').digest('hex'),registeredAt:new Date().toISOString()};
  const {flow,db,org}=fixture(t,async ({purpose})=>purpose==='sent-list'?[remote]:
    {projectId:remote.calc,cents:10000,days:1,pdf:Buffer.from('%PDF-voorbeeld').toString('base64')});
  db.prepare('INSERT INTO steel_settings VALUES(?,?,?)').run('a',17,'{}');
  await flow.sentOffers.synchronize();
  assert.equal(flow.sentOffers.failed(),false);
  assert.equal(flow.state(user).jobs.length,1);
  assert.equal(flow.state(other).jobs.length,0);
  assert.deepEqual(flow.previewRecords(user,org).map(r=>r.kind),['offers','calculator']);
  remote.calculatorAccount=null;
  await flow.sentOffers.synchronize();
  assert.equal(flow.state(user).jobs.length,0);
});
