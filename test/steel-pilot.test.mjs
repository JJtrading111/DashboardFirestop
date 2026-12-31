import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';
import {graphMail} from '../steel/mail.mjs';

const origin='https://pilot.example.test', password='Testaccount-Staal-2026!';
function browser(app){
  let cookie='',csrf='';
  async function request(url,body,expected=200){
    const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{method:body?'POST':'GET',url,socket:{remoteAddress:'127.0.0.1'},headers:{host:'pilot.example.test',origin,cookie,'content-type':'application/json','x-csrf-token':csrf}});
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},writeHead(s,h){this.status=s;this.headersSent=true;Object.assign(this.headers,h);},end(data){this.bytes=Buffer.from(data||'');}};
    await app.handler(req,res);
    let value;try{value=JSON.parse(res.bytes);}catch{value=res.bytes;}
    assert.equal(res.status,expected,url+' '+(value?.error||''));
    if(res.headers['set-cookie'])cookie=res.headers['set-cookie'].split(';')[0];
    if(value.csrfToken)csrf=value.csrfToken;
    return value;
  }
  return {request,act:(company,action,p={},code=200)=>request('/api/steel/action',{company,action,...p},code),
    cmd:async(companyId,type,payload)=>(await request('/api/action',{type,companyId,payload})).result,
    state:()=>request('/api/steel/state')};
}
test('Controlekamer telt offertes per bedrijf en aanvrager en houdt geopende aanvragen bij tot hun offerte bestaat',async t=>{
  const rows=[];
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password,
    steelCalculator:({purpose,exchange,code})=>{
      const ticket=exchange(code,purpose);
      if(purpose==='sent-list')return rows;
      assert.equal(purpose,'sent-snapshot');
      return {projectId:ticket.projectId,cents:87251,days:1,pdf:Buffer.from('%PDF-test').toString('base64')};
    }});
  t.after(()=>app.close());
  const admin=browser(app);await admin.request('/api/auth/login',{email:'beheer@example.test',password});
  await admin.request('/api/controlekamer',{changes:[{id:'u-admin',expected:[],sections:['offers']}]});
  const cid='c-noord';
  const other=(await admin.cmd(cid,'company.create',{name:'Bedrijf Zuid'})).company.id;
  const values={name:'Aanvrager Noord',streetAndNumber:'Bouwstraat 10',postalCode:'1234 AB',city:'Utrecht',country:'Nederland',email:'info@example.test',phone:'0301234567'};
  const {customer}=await admin.request('/api/customers',{values});
  const {contacts:[contact]}=await admin.request('/api/customers/'+customer.id+'/contacts',{
    values:{role:'calculator',salutation:'dhr',firstName:'Sam',lastName:'Proef',email:'sam@example.test'},
  });
  const cfg=(await admin.state()).companies.find(c=>c.id===cid).config;
  await admin.act(cid,'settings',{...cfg,nativeId:17});
  const old={id:randomUUID(),company:cid,kind:'DV',name:'Aanvraag met deadline',customerId:customer.id,contactId:contact.id,received:'2020-01-01',deadline:'2020-01-02'};
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(Date.now());
  await admin.act(cid,'preparationSave',old);
  await admin.act(other,'preparationSave',{...old,id:randomUUID(),company:other,name:'Aanvraag vandaag',deadline:today});
  assert.equal((await admin.act(cid,'preparationOpen',{id:old.id})).preparationId,old.id);
  const monitor=async()=>(await admin.request('/api/controlekamer')).offerMonitor;
  const row=async(id)=>(await monitor()).find(company=>company.id===id);
  assert.deepEqual((await row(cid)).preparations.overdue.map(entry=>entry.id),[old.id]);
  assert.deepEqual((await row(cid)).preparations.byType.DV.overdue.map(entry=>entry.id),[old.id]);
  assert.deepEqual((await row(cid)).preparations.byType.ST,{count:0,overdue:[]});
  assert.deepEqual((await row(other)).preparations.byType.DV,{count:1,overdue:[]});
  await admin.act(other,'createOffer',{preparationId:old.id,requestType:'opdracht'},404);
  const input={preparationId:old.id,requestType:'opdracht',manualAmount:'1234,56'};
  const {id}=await admin.act(cid,'createOffer',input);
  assert.equal((await admin.act(cid,'createOffer',input)).id,id);
  const record=await admin.act(cid,'createOffer',{offerType:'ST',requestType:'aanbesteding',name:'Tweede open offerte',customer:values.name.toLowerCase()});
  assert.deepEqual((await row(cid)).preparations.byType.DV,{count:0,overdue:[]});
  const {byType,contactGroups,...offers}=(await row(cid)).offers;
  assert.deepEqual(offers,{count:2,cents:123456,unpriced:1,applicants:[{name:values.name,count:2,cents:123456,unpriced:1}]});
  assert.equal(contactGroups.undated.count,2);
  assert.deepEqual(Object.fromEntries(Object.entries(byType).map(([kind,{contactGroups,...summary}])=>[kind,summary])),{
    ST:{count:1,cents:0,unpriced:1,applicants:[{name:values.name,count:1,cents:0,unpriced:1}]},
    DV:{count:1,cents:123456,unpriced:0,applicants:[{name:values.name,count:1,cents:123456,unpriced:0}]},
  });
  const second={...old,id:randomUUID(),name:'Rechtstreeks vanuit Calculator'};
  await admin.act(cid,'preparationSave',second);
  rows.push(...[old,second].map(({id},index)=>({calc:12+index,nativeId:17,name:'Hernoemd in Calculator '+index,customer:values.name,customerRef:customer.id,registeredAt:'2026-03-30T12:00:00Z',intake:{kind:'DV',preparationId:id}})));
  const synced=await admin.request('/api/steel/state?view=offers');
  assert.equal(synced.jobs.find(job=>job.sentCalc===12).id,id);
  assert.equal(synced.jobs.find(job=>job.id===id).offerType,'DV');
  const imported=await row(cid);
  assert.deepEqual(imported.preparations.byType.DV,{count:0,overdue:[]});
  assert.equal(imported.offers.count,3);
  assert.equal(imported.offers.byType.DV.count,2);
  await admin.act(cid,'reportOfferLost',{job:record.id,reason:'Prijs te hoog'});
  assert.equal((await row(cid)).offers.count,2);
  assert.equal((await row(cid)).offers.byType.ST.count,0);
  await admin.act(other,'restoreOffer',{job:record.id},404);
  await admin.act(cid,'restoreOffer',{job:record.id});
  await admin.act(cid,'restoreOffer',{job:record.id},409);
  assert.equal((await row(cid)).offers.count,3);
  const restored=(await admin.state()).jobs.find(job=>job.id===record.id);
  assert.equal(restored.closed,false);
  assert.equal(restored.lossReason,null);
  assert.match(restored.events[0].event,/Teruggezet naar Offertes/);
  assert.ok(restored.events.some(entry=>entry.event==='Niet gekregen · Prijs te hoog'));
  const invite=await admin.cmd(cid,'invitation.create',{name:'Verkoper test',email:'verkoper-test@example.test',companyId:cid,role:'verkoper'});
  const seller=browser(app);await seller.request('/api/auth/activate',{token:invite.token,name:'Verkoper test',password});
  assert.equal((await seller.request('/api/controlekamer')).offerMonitor,undefined);
});
test('zichtbare offertes kunnen worden opgevolgd zonder aanvraagrechten',async t=>{
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password});
  t.after(()=>app.close());
  const admin=browser(app);await admin.request('/api/auth/login',{email:'beheer@example.test',password});
  const own='c-noord', visible=(await admin.cmd(own,'company.create',{name:'Zichtbaar bedrijf'})).company.id;
  const hidden=(await admin.cmd(own,'company.create',{name:'Afgeschermd bedrijf'})).company.id;
  const make=company=>admin.act(company,'createOffer',{offerType:'ST',requestType:'opdracht',name:'Offerte',customer:'Voorbeeld'});
  const [a,b,c]=await Promise.all([make(own),make(visible),make(hidden)]);
  const invite=await admin.cmd(own,'invitation.create',{name:'Calculator',email:'calc@example.test',companyId:own,role:'calculator'});
  const viewer=browser(app);
  const {user}=await viewer.request('/api/auth/activate',{token:invite.token,name:'Calculator',password});
  await admin.cmd(own,'user.menu-access',{userId:user.id,permissions:{offers:true}});
  await admin.cmd(own,'user.visible-companies',{userId:user.id,companies:[own,visible]});
  assert.ok(!(await viewer.state()).jobs.some(job=>job.id===b.id));
  await viewer.act(visible,'saveOfferContact',{job:b.id,contact:{id:randomUUID(),day:'2026-12-17',kind:'note',note:'Geen toegang'}},403);
  await admin.cmd(own,'user.calc-companies',{userId:user.id,companies:[own,visible]});
  const state=await viewer.state();
  assert.ok(state.jobs.find(job=>job.id===a.id)?.canFollowOffer);
  assert.ok(state.jobs.find(job=>job.id===b.id)?.canFollowOffer);
  assert.ok(!state.jobs.some(job=>job.id===c.id));
  assert.ok(!state.companies.find(company=>company.id===visible).allowed.includes('aanvragen'));
  const day='2026-12-17';
  const contact={id:randomUUID(),day,kind:'note',note:'Belafspraak'};
  const saved=await viewer.act(visible,'saveOfferContact',{job:b.id,contact});
  assert.equal(saved.contact.status,'added');
  assert.equal(saved.history.entries.find(row=>row.id===contact.id).note,contact.note);
  const date='2026-12-18';
  const result=await viewer.act(visible,'updateOffer',{job:b.id,customer:'Voorbeeld',requestType:'opdracht',contactDate:date});
  assert.equal(result.offer.contactDate,date);
  await viewer.act(visible,'changeOfferAmount',{job:b.id,manualAmount:'150',originalAmountCents:''});
  assert.equal((await viewer.state()).jobs.find(job=>job.id===b.id).manualAmountCents,15000);
  await viewer.act(visible,'reportOfferLost',{job:b.id,reason:'Prijs te hoog'});
  await viewer.act(hidden,'saveOfferContact',{job:c.id,contact},403);
  await viewer.act(hidden,'updateOffer',{job:c.id,contactDate:date},403);
});

test('verzonden offerte wordt eenmaal een planbaar project voor het afgesproken bedrag',async t=>{
  const row={calc:7,nativeId:17,name:'Test opdracht',customer:'Testklant',calculatorName:'Testcalculator',registeredAt:'2026-12-04T10:00:00Z'};
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password,
    steelCalculator:({purpose,exchange,code})=>{
      const ticket=exchange(code,purpose);
      if(purpose==='sent-list')return [row];
      if(purpose==='project-summary')return {number:'26000001',laborCents:52000,materialCents:20000,otherCents:5000};
      if(purpose==='sent-snapshot')return {projectId:7,cents:123450,days:1,pdf:Buffer.from('%PDF-test').toString('base64')};
      assert.equal(purpose,'accept-sent');assert.equal(ticket.nativeId,17);assert.equal(ticket.projectId,7);
      Object.assign(row,{acceptedCents:ticket.acceptedCents,acceptedAt:'2026-12-04T12:00:00Z',acceptedBy:ticket.actor});
      return {cents:row.acceptedCents,acceptedAt:row.acceptedAt,actor:row.acceptedBy};
    }});
  t.after(()=>app.close());
  const u=browser(app);await u.request('/api/auth/login',{email:'beheer@example.test',password});
  const cfg=(await u.state()).companies.find(c=>c.id==='c-noord').config;
  await u.act('c-noord','settings',{...cfg,nativeId:17});
  const read=()=>u.request('/api/steel/state?view=offers');
  const job=(await read()).jobs.find(j=>j.sentCalc===7);
  assert.equal(job.sentAmountCents,123450);
  assert.equal(job.calculatorName,'Testcalculator');
  const launch=await u.act('c-noord','openOfferCalculation',{job:job.id,calc:999});
  assert.match(launch.url,/\/api\/dashboard\/embedded-open$/);
  const target=await u.request('/api/steel/identity',{code:launch.code,purpose:'open'});
  assert.equal(target.projectId,7);
  assert.equal((await u.state()).upsellDays,14);
  await u.act('c-noord','firstFollowup',{aanbesteding:'',opdracht:'',upsellDays:'10'});
  await u.act('c-noord','updateOffer',{job:job.id,customer:'Testklant',contactName:'Testpersoon',email:'test@example.test',phone:'0612345678',note:'Bestaande offertenotitie'});
  const input={job:job.id,calc:7,version:job.sentVersion,cents:120010};
  const inviteForAcceptance=await u.cmd('c-noord','invitation.create',{name:'Offerteopvolger',email:'offer-follower@example.test',companyId:'c-noord',role:'administratie'});
  const follower=browser(app);await follower.request('/api/auth/activate',{token:inviteForAcceptance.token,name:'Offerteopvolger',password});
  const followerState=await follower.request('/api/steel/state?view=offers');
  assert.equal(followerState.companies[0].allowed.includes('gunnen'),false);
  assert.equal(followerState.jobs.find(j=>j.id===job.id).canFollowOffer,true);
  await follower.act('c-noord','acceptSentOffer',{...input,cents:0},400);
  await follower.act('c-noord','acceptSentOffer',input);
  await follower.act('c-noord','acceptSentOffer',input,409);
  const result=(await read()).jobs.filter(j=>j.sentCalc===7);
  assert.equal(result.length,1);assert.equal(result[0].acceptedCents,120010);
  assert.ok(result[0].won);assert.equal(result[0].sentAmountCents,123450);

  assert.equal(result[0].projectStatus,'Wachten op order');
  const pendingOrder=await u.act('c-noord','purchaseOrderDetail',{job:job.id});
  assert.equal(pendingOrder.files.length,0);assert.equal(pendingOrder.canManage,true);
  await u.act('c-noord','purchaseOrderReady',{job:job.id},409);
  await u.act('c-noord','projectStatus',{job:job.id,status:'Ingepland'},409);
  await u.act('c-noord','projectInfoSave',{job:job.id,status:'Ingepland'},409);
  await u.act('c-noord','prepareProject',{job:job.id},409);
  await u.act('c-noord','plan',{job:job.id},409);
  await u.act('c-noord','scheduleProject',{job:job.id},409);
  for(const prefix of ['/uren','/uren/bedrijf/c-noord']){
    const planning=await u.request(prefix+'/api/planning?week=2027-01-04');
    assert.ok(!planning.projects.some(row=>row.id===job.id));
  }
  const invite=await u.cmd('c-noord','invitation.create',{name:'Orderverwerker',email:'orders@example.test',companyId:'c-noord',role:'verkoper'});
  const seller=browser(app);await seller.request('/api/auth/activate',{token:invite.token,name:'Orderverwerker',password});
  const other=(await u.cmd('c-noord','company.create',{name:'Ander orderbedrijf'})).company;
  const foreignInvite=await u.cmd(other.id,'invitation.create',{name:'Buitenstaander',email:'foreign-order@example.test',companyId:other.id,role:'verkoper'});
  const foreign=browser(app);await foreign.request('/api/auth/activate',{token:foreignInvite.token,name:'Buitenstaander',password});
  await foreign.act('c-noord','purchaseOrderDetail',{job:job.id},403);
  const upload={job:job.id,company:'c-noord',fileId:randomUUID(),name:'Inkooporder Groningen.pdf',content:Buffer.from('%PDF-bestelbon').toString('base64')};
  await foreign.request('/api/steel/purchase-order',upload,403);
  await u.request('/api/steel/purchase-order',{...upload,content:''},400);
  await u.request('/api/steel/purchase-order',{...upload,content:'geen geldig base64'},400);
  let uploaded=await seller.request('/api/steel/purchase-order',upload);
  assert.equal(uploaded.files.length,1);assert.equal(uploaded.files[0].name,upload.name);assert.equal(uploaded.files[0].actor,'Orderverwerker');
  assert.equal(uploaded.job.projectStatus,'Wachten op order');
  assert.ok(!('bytes' in uploaded.files[0]));
  assert.equal((await seller.request('/api/steel/purchase-order',upload)).files.length,1);
  await seller.request('/api/steel/purchase-order',{...upload,name:'Wijziging.pdf'},409);
  const fileUrl='/api/steel/purchase-order?job='+job.id+'&id='+upload.fileId;
  assert.equal((await seller.request(fileUrl)).toString(),'%PDF-bestelbon');
  await foreign.request(fileUrl,undefined,403);
  await seller.request('/api/steel/purchase-order?job='+job.id+'&id='+randomUUID(),undefined,404);
  const doc={...upload,fileId:randomUUID(),name:'Inkooporder.docx',content:Buffer.from('DOCX-bestelbon').toString('base64')};
  uploaded=await seller.request('/api/steel/purchase-order',doc);assert.equal(uploaded.files.length,2);
  const ready=await seller.act('c-noord','purchaseOrderReady',{job:job.id});
  assert.equal(ready.job.projectStatus,'Aan te maken');
  await seller.act('c-noord','purchaseOrderReady',{job:job.id});
  assert.equal((await read()).jobs.find(row=>row.id===job.id).projectStatus,'Aan te maken');
  await seller.request('/api/steel/purchase-order',{...doc,fileId:randomUUID()},409);

  await u.act('c-noord','prepareProject',{job:job.id,street:'Werkstraat',number:'14',zip:'1234AB',city:'Dokkum',lat:53,lng:6});
  const withoutDates=await u.request('/uren/api/planning?week=2027-01-04');
  assert.ok(withoutDates.projects.some(p=>p.id===job.id&&p.to_day===null));
  assert.equal(withoutDates.shifts.length,0);
  const detail=await u.act('c-noord','projectDetail',{job:job.id});
  assert.equal(detail.calculation.number,'26000001');
  assert.equal(detail.hours.minutes,0);
  assert.equal(detail.invoices.length,0);
  assert.equal(detail.purchaseOrders.length,2);
  assert.equal(detail.logbook.filter(row=>row.event.includes('klaar voor planning')).length,1);
  assert.equal(detail.logbook.filter(row=>row.event.includes('Inkooporder toegevoegd')).length,2);
  const invoice={job:job.id,invoiceId:randomUUID(),revision:0,number:'F-2026-001',day:'2026-12-09',amount:'400,25',note:'Eerste termijn'};
  const registered=await u.act('c-noord','projectInvoiceSave',invoice);
  assert.equal(registered.invoices[0].cents,40025);
  assert.ok(registered.logbook.some(row=>row.event.includes('F-2026-001 geregistreerd')));
  assert.equal((await u.act('c-noord','projectInvoiceSave',invoice)).invoices.length,1);
  await u.act('c-noord','projectInvoiceSave',{...invoice,invoiceId:randomUUID()},409);
  await u.act('c-noord','projectInvoiceSave',{...invoice,invoiceId:randomUUID(),number:'ongeldig',amount:'abc'},400);
  await u.act('c-noord','projectInvoiceSave',{...invoice,invoiceId:randomUUID(),number:'ongeldig',day:'2026-02-30'},400);
  const updated=await u.act('c-noord','projectInvoiceSave',{...invoice,revision:1,amount:'500,00'});
  assert.equal(updated.invoices[0].revision,2);assert.equal(updated.invoices[0].cents,50000);
  await u.act('c-noord','projectInvoiceSave',{...invoice,revision:1,amount:'600'},409);
  await u.act('c-noord','projectInvoiceSave',{...invoice,invoiceId:randomUUID(),number:'C-2026-001',amount:'-25,00'});
  const voided=await u.act('c-noord','projectInvoiceState',{job:job.id,invoiceId:invoice.invoiceId,revision:2,voided:true});
  assert.equal(voided.invoices.filter(row=>!row.voided).reduce((n,row)=>n+row.cents,0),-2500);
  const restored=await u.act('c-noord','projectInvoiceState',{job:job.id,invoiceId:invoice.invoiceId,revision:3,voided:false});
  assert.equal(restored.invoices.filter(row=>!row.voided).reduce((n,row)=>n+row.cents,0),47500);
  await u.act('c-noord','projectStatus',{job:job.id,status:'Ingepland'});
  assert.equal((await u.state()).jobs.find(j=>j.id===job.id).projectStatus,'Ingepland');

  const noted=await u.act('c-noord','projectNote',{job:job.id,note:'Interne projectnotitie <test>'});
  assert.equal(noted.notes[0].body,'Interne projectnotitie <test>');
  assert.ok(noted.notes[0].actor);
  assert.ok(noted.logbook.some(row=>row.event==='Interne projectnotitie toegevoegd'));
  assert.ok(noted.offerNotes.some(row=>row.body));
  await u.act('c-noord','projectNote',{job:job.id,note:'   '},400);
  await u.act('c-noord','projectStatus',{job:job.id,status:'In uitvoering'});
  assert.equal((await u.state()).jobs.find(j=>j.id===job.id).projectStatus,'In uitvoering');
  await u.act('c-noord','projectStatus',{job:job.id,status:'Afgerond'});
  assert.equal((await u.state()).jobs.find(j=>j.id===job.id).projectStatus,'Afgerond');
  await u.act('c-noord','projectStatus',{job:job.id,status:'onjuist'},400);
  const range={job:job.id,startDate:'2027-01-01',endDate:'2027-01-15'};
  await u.act('c-noord','scheduleProject',{...range,endDate:'2026-12-31'},400);
  await u.act('c-noord','scheduleProject',{...range,startDate:'2027-02-30'},400);
  await u.act('c-noord','scheduleProject',range);
  const scheduled=(await u.state()).jobs.find(j=>j.id===job.id);
  assert.ok(scheduled.planned);
  assert.equal(scheduled.projectStart,range.startDate);
  assert.equal(scheduled.projectEnd,range.endDate);
  const board=prefix=>u.request(prefix+'/api/planning?week=2027-01-04');
  for(const prefix of ['/uren','/uren/bedrijf/c-noord']){
    const planning=await board(prefix);
    const matching=planning.projects.filter(p=>p.id===job.id);
    assert.equal(matching.length,1);
    assert.deepEqual([matching[0].name,matching[0].from_day,matching[0].to_day],[job.name,range.startDate,range.endDate]);
    assert.equal(planning.shifts.length,0);
  }
  await u.act('c-noord','scheduleProject',{...range,endDate:'2027-01-12'});
  assert.deepEqual((await board('/uren')).projects.filter(p=>p.id===job.id).map(p=>p.to_day),['2027-01-12']);
  await u.act('c-noord','prepareProject',{job:job.id,street:'Werkstraat',number:'14',zip:'1234AB',city:'Dokkum',lat:53,lng:6});
  const prepared=(await u.state()).jobs.find(j=>j.id===job.id);
  assert.equal(prepared.street,'Werkstraat');
  for(const prefix of ['/uren','/uren/bedrijf/c-noord']){
    const planning=await board(prefix);
    const location=planning.projects.find(p=>p.id===job.id);
    assert.ok(location);
    assert.deepEqual([location.street,location.number,location.zip,location.city,location.lat,location.lng],['Werkstraat','14','1234AB','Dokkum',53,6]);
    assert.equal(planning.shifts.length,0);
    assert.ok(!planning.missingLocations.some(p=>p.id===job.id));
  }
  const workers=[];
  for(const name of ['PlannerEen','PlannerTwee']){
    const invite=await u.cmd('c-noord','invitation.create',{name,email:name+'@example.test',companyId:'c-noord',role:'verkoper'});
    const person=await browser(app).request('/api/auth/activate',{token:invite.token,name,password});
    await u.request('/uren/api/directory',{id:person.user.id,role:'worker'});
    workers.push(person.user.id);
  }
  const company='/uren/bedrijf/c-noord/api/planning',group='/uren/api/planning';
  const first={project:job.id,week:'2027-01-04',days:['2027-01-04'],workers:[workers[0]]};
  assert.equal(cfg.planningPercent,150);
  await u.request(company+'/save',first);
  await u.request(company+'/publish',{week:first.week});
  const next={...first,week:'2027-01-11',days:['2027-01-11'],workers:[workers[1]],starts:'08:00',ends:'12:00'};
  await u.request(group+'/save',next);
  assert.match((await u.request(company+'/save',{...first,days:['2027-01-05'],starts:'08:00',ends:'08:01'},409)).message,/maximaal 12 uur/);
  assert.match((await u.request(company+'/copy',{week:first.week,target:next.week},409)).message,/maximaal 12 uur/);
  const [shift]=(await u.request(group+'?week='+next.week)).shifts;
  await u.request(group+'/save',{...next,id:shift.id,ends:'12:01'},409);
  await u.act('c-noord','settings',{...cfg,nativeId:17,planningPercent:200});
  await u.request(group+'/save',{...next,id:shift.id,ends:''});
  await u.request(group+'/publish',{week:next.week});
  const editable=await u.act('c-noord','projectDetail',{job:job.id});
  const edits={job:job.id,version:editable.infoVersion,name:'Projectnaam aangepast',number:'PR-2026-7',description:'Nieuwe projectomschrijving',customer:'Nieuwe opdrachtgever',status:editable.job.projectStatus,street:'Werkstraat',houseNumber:'14',zip:'1234AB',city:'Dokkum',lat:53,lng:6};
  const saved=await u.act('c-noord','projectInfoSave',edits);
  assert.equal(saved.job.name,edits.name);
  assert.equal(saved.job.projectNumber,edits.number);
  assert.equal(saved.job.projectDescription,edits.description);
  assert.equal(saved.job.customer,edits.customer);
  assert.equal(saved.calculation.number,'26000001');
  assert.ok(saved.logbook.some(row=>row.event.includes('Projectnaam vastgelegd')));
  await u.act('c-noord','projectInfoSave',edits,409);
  const reopened=await u.act('c-noord','projectDetail',{job:job.id});
  assert.equal(reopened.job.name,edits.name);
  assert.equal((await board('/uren')).projects.find(p=>p.id===job.id).name,edits.name);
  const upsells=(await read()).jobs.filter(j=>j.upsellProject===job.id);
  assert.equal(upsells.length,1);
  const [dv]=upsells;
  assert.equal(dv.offerType,'DV');assert.equal(dv.name,job.name);assert.equal(dv.manualAmountCents,0);
  assert.equal(dv.contactDate,'2026-12-14');assert.equal(dv.customer,'Testklant');
  assert.deepEqual([dv.contactName,dv.phone,dv.email],['Testpersoon','0612345678','test@example.test']);
  assert.match(dv.note,/doorvoeringen/);
});
test('Eerste opvolging vanaf de Amsterdamse verzenddag per offertetype',async t=>{
  const rows=['aanbesteding','opdracht'].map((requestType,i)=>({calc:i+1,nativeId:17,name:'Test '+i,requestType,offerType:i?'DV':undefined,registeredAt:'2026-03-30T12:00:00Z',movedAt:'2026-03-28T23:30:00Z',customerRef:'crm-id',contactRef:'persoon-id',contactName:'Testpersoon'}));
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password,
    steelCalculator:({purpose})=>purpose==='sent-list'?rows:{}});
  t.after(()=>app.close());
  const u=browser(app);await u.request('/api/auth/login',{email:'beheer@example.test',password});
  const cfg=(await u.state()).companies.find(c=>c.id==='c-noord').config;
  await u.act('c-noord','settings',{...cfg,nativeId:17});
  await u.act('c-noord','firstFollowup',{aanbesteding:'7',opdracht:'0'});
  const read=()=>u.request('/api/steel/state?view=offers');
  const first=await read();
  assert.deepEqual(first.firstFollowup,{aanbesteding:7,opdracht:0});
  assert.equal(first.jobs.find(j=>j.requestType==='aanbesteding').contactDate,'2026-04-05');
  const job=first.jobs.find(j=>j.requestType==='opdracht');
  assert.equal(job.offerType,'DV');
  assert.equal(job.contactDate,'2026-03-29');
  assert.equal(job.sourceContactRef,'persoon-id');assert.ok(job.ownCompany);
  await u.act('c-noord','firstFollowup',{aanbesteding:'1',opdracht:''});
  assert.equal((await read()).jobs.find(j=>j.id===job.id).contactDate,job.contactDate);
});
test('Een bestaande Flameguard-werkplek krijgt één vaste koppeling en een nieuw bedrijf met een vergelijkbare naam krijgt geen toegang',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'msgroup-profile-'));
  let resolves=0;
  const opts={dataDir:dir,publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password,
    steelCalculator:({exchange,code,purpose})=>{assert.equal(purpose,'resolve-flameguard');assert.equal(exchange(code,purpose).companyName,'Flameguard');resolves++;return {id:17};}};
  const initial=createApp(opts);await initial.close();
  const db=new DatabaseSync(join(dir,'dashboard.sqlite'));
  const state=JSON.parse(db.prepare('SELECT json FROM app_state WHERE id=1').get().json);
  state.companies[0].name='Flameguard';
  db.prepare('UPDATE app_state SET json=? WHERE id=1').run(JSON.stringify(state));
  db.exec('DROP TABLE steel_profile_recovery');db.close();
  let instance=createApp(opts);
  t.after(async()=>{await instance.close();await rm(dir,{recursive:true,force:true});});
  let user=browser(instance);await user.request('/api/auth/login',{email:opts.adminEmail,password});
  const config=(await user.state()).companies.find(c=>c.id==='c-noord').config;
  await user.act('c-noord','settings',{...config,threshold:60});
  const first=await user.act('c-noord','open');
  assert.equal((await user.request('/api/steel/identity',{code:first.code,purpose:'open'})).nativeId,17);
  await instance.close();instance=createApp(opts);user=browser(instance);await user.request('/api/auth/login',{email:opts.adminEmail,password});
  await user.act('c-noord','open');assert.equal(resolves,1);
  const c=(await user.cmd('c-noord','company.create',{name:'Flameguard BV'})).company;
  await user.act(c.id,'open',{},409);assert.equal(resolves,1);
});

test('Staal van lead naar twee afzonderlijke mails, één opdracht, planning, klok en rolmelding',async t=>{
  const sent=[];
  const opts={dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password,seedDemoData:false,
    steelMail:{ready:()=>true,send:async m=>sent.push(m)},steelCalculator:async({exchange,code,purpose})=>{
      const actor=exchange(code,purpose);
      if(purpose==='catalog')return [{id:15,name:'Noord'},{id:16,name:'Zuid'}];
      if(purpose==='create'){assert.ok(actor.job.name);return {id:33};}
      assert.equal(actor.nativeId,15);assert.equal(actor.projectId,33);
      if(purpose==='worker-drawing'){assert.equal(actor.variantId,12);return Buffer.from('%PDF-werktekening');}
      return {projectId:33,variantId:12,cents:4000000,days:1,pdf:Buffer.from('%PDF-1.4\nTestbijlage').toString('base64')};
    }};
  const app=createApp(opts);t.after(()=>app.close());
  const admin=browser(app);await admin.request('/api/auth/login',{email:opts.adminEmail,password});
  const A='c-noord',B=(await admin.cmd(A,'company.create',{name:'Zuid'})).company.id;
  async function add(name,cid,role='verkoper'){
    const invitation=await admin.cmd(cid,'invitation.create',{name,email:name+'@example.test',companyId:cid,role});
    const client=browser(app),result=await client.request('/api/auth/activate',{token:invitation.token,name,password});return {...client,id:result.user.id};
  }
  const seller=await add('Verkoop',A),foreign=await add('Tweede',B),worker=await add('Monteur',A);
  await admin.request('/uren/api/directory',{id:worker.id,role:'worker',agency:null});
  const initial=await admin.state();
  const configure=(cid,nid)=>admin.act(cid,'settings',{...initial.companies.find(c=>c.id===cid).config,nativeId:nid,sender:'offertes@example.test',threshold:25});
  await configure(A,15);await configure(B,16);
  await admin.cmd(B,'user.menu-access',{userId:foreign.id,permissions:{calculator:false,uren:false,offers:false,projects:false}});
  await admin.cmd(B,'user.visible-companies',{userId:foreign.id,companies:[A,B]});
  await admin.act(B,'access',{user:foreign.id,roles:['verkoper'],companies:[A]});
  await foreign.act(A,'open',{},403);
  await admin.request('/uren/api/directory',{id:foreign.id,role:'worker'});
  await foreign.request('/uren/api/session',undefined,403);
  await admin.cmd(B,'user.menu-access',{userId:foreign.id,permissions:{calculator:true}});
  const lead=(await seller.cmd(A,'lead.create',{title:'Proefhal',source:'bouw',organization:'Opdrachtgever',description:'Staalwerk voor de integratieproef.',city:'Dokkum',contact:'Contact',phone:'0612345678',email:'bouw@example.test'})).lead;
  const {id:preparationId}=await seller.act(A,'request',{lead:lead.id});
  assert.equal((await seller.act(A,'request',{lead:lead.id})).id,preparationId);
  assert.equal((await admin.state()).jobs.length,0);
  const preparation=(await foreign.act(A,'preparationList')).rows.find(row=>row.id===preparationId);
  assert.equal(preparation.status,'wachten_op_stukken');
  await foreign.act(A,'preparationOpen',{id:preparationId},409);
  await admin.act(A,'createOffer',{preparationId,requestType:'aanbesteding'},409);
  const {customer}=await admin.request('/api/customers',{values:{name:'Opdrachtgever',streetAndNumber:'Bouwstraat 10',postalCode:'1234 AB',city:'Utrecht',country:'Nederland',email:'info@example.test',phone:'0301234567'}});
  await foreign.act(A,'preparationDocuments',{id:preparationId,revision:0,serverUrl:'https://server.example.test/proefhal',customerId:customer.id,deadline:'2099-12-31',ready:true});
  const prepared=await foreign.act(A,'preparationOpen',{id:preparationId});
  assert.equal(prepared.customerId,customer.id);
  const {id:job}=await admin.act(A,'createOffer',{preparationId,requestType:'aanbesteding'});
  assert.equal((await admin.state()).jobs.find(row=>row.id===job).lead,lead.id);
  await foreign.act(A,'request',{lead:lead.id},403);
  const opened=await foreign.act(A,'createCalc',{job});
  const id=await admin.request('/api/steel/identity',{code:opened.code,purpose:'open'});
  await admin.request('/api/steel/identity',{code:opened.code,purpose:'open'},401);
  assert.equal(id.userId,foreign.id);
  assert.equal((await admin.request('/api/steel/identity',{code:id.lease,purpose:'session'})).nativeId,15);
  await foreign.act(A,'snapshot',{job,calc:33});
  await foreign.act(A,'send',{job,version:1,to:['a@example.test']},403);
  const recipients=['a@example.test','b@example.test'];
  await admin.act(A,'send',{job,version:1,to:recipients});await admin.act(A,'send',{job,version:1,to:recipients});
  assert.deepEqual((await admin.state()).reports.find(r=>r.company===A),{company:A,processed:1,sent:1,open:1,openCents:4000000,won:0,decided:0});
  assert.equal(sent.length,2);assert.equal(sent[0].pdf,sent[1].pdf);assert.deepEqual(sent.map(x=>x.to),recipients);
  const js=(await admin.state()).jobs;assert.equal(js.length,1);assert.equal(js[0].issuedCents,4000000);assert.equal(js[0].minutes,480);
  assert.ok(!(await foreign.state()).jobs[0].contacts);
  await seller.act(A,'note',{job,to:recipients[0],note:'Dinsdag gebeld'});
  await admin.act(A,'remind',{job,version:1,to:[recipients[1]]});assert.equal(sent.length,3);
  await seller.act(A,'award',{job,to:recipients[1]});
  assert.equal((await admin.state()).reports.find(r=>r.company===A).won,1);
  assert.equal((await admin.state()).jobs.find(j=>j.id===job).projectStatus,'Wachten op order');
  await admin.request('/api/steel/purchase-order',{company:A,job,fileId:randomUUID(),name:'Order.eml',content:Buffer.from('Orderbevestiging').toString('base64')});
  await seller.act(A,'purchaseOrderReady',{job});
  await worker.request('/uren/api/dashboard',undefined,403);
  await foreign.act(A,'projectDetail',{job},403);
  await admin.act(A,'remind',{job,version:1,to:[recipients[0]]},409);
  const start=Date.parse(new Date(Date.now()-86400000).toISOString().slice(0,10)+'T08:00:00Z'),day=new Date(start).toISOString().slice(0,10);
  const p={job,worker:worker.id,day,street:'Teststraat',number:'1',zip:'1234AB',city:'Dokkum',lat:53,lng:6};
  await admin.act(A,'plan',p);await admin.act(A,'plan',p);
  const prefix='/uren/bedrijf/'+A+'/api/';
  await foreign.request(prefix+'session',undefined,403);
  await worker.request(prefix+'auth/pin',{pin:'123456',confirm:'123456'});await worker.request(prefix+'worker/consent',{});
  const shifts=(await worker.request(prefix+'planning?week='+day)).shifts;
  assert.equal(shifts.length,1);assert.equal(shifts[0].workDrawing,true);
  const drawingUrl=prefix+'work-drawing?shift='+encodeURIComponent(shifts[0].id);
  assert.equal((await worker.request(drawingUrl)).toString(),'%PDF-werktekening');
  await worker.request(prefix+'work-drawing?shift=onbekend',undefined,404);
  await admin.request(drawingUrl,undefined,403);
  await foreign.request(drawingUrl,undefined,403);
  t.mock.method(globalThis,'fetch',async()=>Response.json({response:{docs:[]}}));
  const startId=randomUUID();
  await worker.request(prefix+'worker/clock',{kind:'start',id:startId,project:job,device:start,queued:true,lat:53,lng:6,accuracy:10});
  assert.equal((await admin.state()).jobs.find(j=>j.id===job).alert,false);
  await worker.request(prefix+'worker/clock',{kind:'stop',id:randomUUID(),registration:startId,device:start+120*60000,queued:true,lat:53,lng:6,accuracy:10});
  const report=(await admin.state()).jobs.find(j=>j.id===job);assert.equal(report.used,120);assert.equal(report.alert,true);
  const listed=(await admin.request('/api/steel/projects')).jobs.find(j=>j.id===job);
  for(const field of ['used','minutes','acceptedCents','name','company','street','city','lat','lng'])
    assert.equal(listed[field],report[field],field);
  assert.ok(!('contacts' in listed)&&!('events' in listed)&&!('deliveries' in listed));
  const projectDetail=await admin.act(A,'projectDetail',{job});
  assert.equal(projectDetail.hours.minutes,120);
  assert.equal(projectDetail.hours.laborCents,null);
  assert.equal(projectDetail.hours.start,day);
  assert.equal(projectDetail.hours.appointments[0].day,day);

  // Meerwerk writes are scoped, versioned and included in project details.
  const extraId=randomUUID(),extra={job,extraId,revision:0,kind:'Materiaal',description:'Extra platen',cost:'1.234,56',sale:'2.000,00'};
  await foreign.act(A,'projectExtraSave',extra,403);
  let extraDetail=await admin.act(A,'projectExtraSave',extra);
  assert.equal(extraDetail.extras.length,1);assert.equal(extraDetail.extras[0].cost,123456);assert.equal(extraDetail.extras[0].sale,200000);
  assert.equal((await admin.act(A,'projectExtraSave',extra)).extras.length,1);
  await admin.act(A,'projectExtraSave',{...extra,cost:'onjuist',revision:1},400);
  await admin.act(A,'projectExtraSave',{...extra,kind:'Onbekend',revision:1},400);
  await admin.act(B,'projectExtraSave',{...extra,job},404);
  extraDetail=await admin.act(A,'projectExtraSave',{...extra,revision:1,sale:'2.100,50'});
  assert.equal(extraDetail.extras[0].revision,2);assert.equal(extraDetail.extras[0].sale,210050);
  await admin.act(A,'projectExtraSave',{...extra,revision:1},409);
  extraDetail=await admin.act(A,'projectExtraState',{job,extraId,revision:2,voided:true});
  assert.ok(extraDetail.extras[0].voided);
  await admin.act(A,'projectExtraSave',{...extra,revision:3},409);
  extraDetail=await admin.act(A,'projectExtraState',{job,extraId,revision:3,voided:false});
  assert.equal(extraDetail.extras[0].voided,null);
  for(const kind of ['Uren','Parkeerkosten','Overige kosten']){
    extraDetail=await admin.act(A,'projectExtraSave',{...extra,extraId:randomUUID(),kind,cost:'10',sale:'20'});
  }
  assert.equal(extraDetail.extras.length,4);
  assert.ok(extraDetail.logbook.some(row=>row.actor&&row.event.includes('Meerwerkregel')));
  const fileId=randomUUID(),file={job,fileId,name:'Meerwerk.pdf',pdf:Buffer.from('%PDF-meerwerk').toString('base64')};
  await foreign.act(A,'projectFileSave',file,403);
  await admin.act(A,'projectFileSave',{...file,pdf:Buffer.from('geen pdf').toString('base64')},400);
  const files=await admin.act(A,'projectFileSave',file);
  assert.equal(files.projectFiles.length,1);assert.ok(!('pdf' in files.projectFiles[0]));
  assert.equal((await admin.act(A,'projectFileSave',file)).projectFiles.length,1);
  await admin.act(A,'projectFileSave',{...file,name:'Anders.pdf'},409);
  const fileUrl='/api/steel/project-file?job='+job+'&id='+fileId;
  assert.equal((await admin.request(fileUrl)).toString(),'%PDF-meerwerk');
  await foreign.request(fileUrl,undefined,404);
  await admin.request('/api/steel/project-file?job=onbekend&id='+fileId,undefined,404);

  await foreign.act(A,'projectInvoiceSave',{job,invoiceId:randomUUID(),revision:0,number:'F',day,amount:'100'},403);
  assert.equal((await seller.state()).jobs.find(j=>j.id===job).alert,false);
  await admin.act(A,'handle',{job,note:'Besproken met uitvoering'});assert.ok((await admin.state()).jobs.find(j=>j.id===job).handled);
  await admin.act(B,'access',{user:foreign.id,roles:['verkoper'],companies:[]});
  await admin.request('/api/steel/identity',{code:id.lease,purpose:'session'},403);
  assert.equal((await foreign.state()).jobs.length,0);
  await foreign.request('/api/steel/pdf?job='+job+'&version=1',undefined,404);
  assert.ok((await admin.request('/api/steel/pdf?job='+job+'&version=1')).toString().startsWith('%PDF'));
  const login=await admin.act(A,'open'),auth=await admin.request('/api/steel/identity',{code:login.code,purpose:'open'});
  await admin.request('/api/auth/logout',{});await admin.request('/api/steel/identity',{code:auth.lease,purpose:'session'},401);
});

test('Microsoft Graph verstuurt exact één pdf naar één ontvanger via de bedrijfsafzender',async()=>{
  const calls=[];
  const mail=graphMail({STEEL_GRAPH_TENANT:'t',STEEL_GRAPH_CLIENT:'c',STEEL_GRAPH_SECRET:'test'},async(url,request)=>{
    calls.push({url,request});return calls.length===1?Response.json({access_token:'testtoken'}):new Response(null,{status:202});
  });
  await mail.send({from:'offertes@example.test',to:'klant@example.test',subject:'Offerte',text:'Voorbeeld',pdf:'JVBERg=='});
  assert.match(calls[1].url,/users\/offertes%40example.test\/sendMail$/);
  const {message}=JSON.parse(calls[1].request.body);assert.deepEqual(message.toRecipients,[{emailAddress:{address:'klant@example.test'}}]);assert.equal(message.attachments.length,1);
});

test('Automatische herinnering per bedrijf, offertesoort en aanvraagtype gebruikt het sjabloon en logt één verzending',async t=>{
  const intervals=[];
  const schedule=setInterval;
  t.mock.method(globalThis,'setInterval',(fn,ms,...args)=>{if(ms===60000)intervals.push(fn);return schedule(fn,ms,...args);});
  const messages=[],rows=['aanbesteding','opdracht'].map((requestType,i)=>({calc:10+i,nativeId:3,name:'Hal <'+i+'>',customer:'Bouw',requestType,registeredAt:new Date(Date.now()-3*86400000).toISOString()}));
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password,
    steelMail:{ready:()=>true,send:async m=>messages.push(m)},steelCalculator:({purpose,code,exchange})=>{
      const ticket=exchange(code,purpose);
      if(purpose==='sent-list')return rows;
      return {projectId:ticket.projectId,cents:10000,days:1,pdf:Buffer.from('%PDF-test').toString('base64')};
    }});
  t.after(()=>app.close());
  const admin=browser(app);await admin.request('/api/auth/login',{email:'beheer@example.test',password});
  const company='c-noord',state=await admin.state();
  await admin.act(company,'settings',{...state.companies.find(c=>c.id===company).config,nativeId:3,sender:'team@example.test'});
  const pf=state.mailCompanies.find(c=>c.id===company).profile;
  await admin.act(company,'saveReminderProfile',{...pf,rules:{...pf.rules,'ST-opdracht':1},design:{layout:'banner',color:'#135790',heading:'{bedrijf}',footer:'Groeten'},reminderSubject:'Even over {project}',reminder:'Beste klant, hoe gaat het met {project}?'});
  const imported=(await admin.request('/api/steel/state?view=offers')).jobs.filter(j=>j.sentCalc);
  for(const j of imported)await admin.act(company,'updateOffer',{job:j.id,customer:'Bouw',requestType:j.requestType,email:'inkoop@example.test'});
  for(let i=0;i<2;i++)for(const fn of intervals)await fn();
  assert.equal(messages.length,1);assert.equal(messages[0].to,'inkoop@example.test');assert.equal(messages[0].subject,'Even over Hal <1>');
  assert.match(messages[0].html,/#135790/);assert.match(messages[0].html,/Hal &lt;1&gt;/);
  const result=await admin.state(),job=result.jobs.find(j=>j.sentCalc===11);
  assert.equal(job.events.filter(e=>e.event.includes('Automatische offerteherinnering verzonden aan inkoop@example.test')).length,1);
  const current=(await admin.state()).mailCompanies.find(c=>c.id===company).profile;
  await admin.act(company,'saveReminderProfile',{...current,followups:{'ST-opdracht':{second:2,third:3,weeks:2}}});
  const start=Date.now();let now=start;
  t.mock.method(Date,'now',()=>now);
  for(const [day,total] of [[1,1],[2,2],[4,2],[5,3],[18,3],[19,4],[33,5]]){
    now=start+day*86400000;
    for(let twice=0;twice<2;twice++)for(const fn of intervals)await fn();
    assert.equal(messages.length,total,'aantal verzendingen op dag '+day);
  }
  now=start;
  const history=(await admin.state()).jobs.find(j=>j.id===job.id).events;
  assert.equal(history.filter(e=>e.event.includes('Automatische offerteherinnering verzonden')).length,5);
  await admin.act(company,'saveReminderProfile',{...current,rules:{...current.rules,'ST-opdracht':null},followups:{'ST-opdracht':{},'ST-aanbesteding':{weeks:1}}});
  for(const [day,total] of [[3,5],[5,6],[11,6],[12,7]]){
    now=start+day*86400000;
    for(const fn of intervals)await fn();
    assert.equal(messages.length,total,'wekelijkse herhaling op dag '+day);
  }
  assert.equal(messages.at(-1).subject,'Even over Hal <0>');
});


test('Niet meer bellen blijft gelden als een offerte teruggaat naar Offertes',async t=>{
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password,seedDemoData:false});
  t.after(()=>app.close());
  const admin=browser(app),company='c-noord';
  await admin.request('/api/auth/login',{email:'beheer@example.test',password});
  const {id}=await admin.act(company,'createOffer',{offerType:'ST',requestType:'aanbesteding',name:'Hersteltest',customer:'Voorbeeld',contactDate:'2025-01-01',manualAmount:'22587,00'});
  const calls=async()=> (await admin.request('/api/call-list')).items.find(item=>item.jobId===id);
  const item=await calls();
  assert.ok(item);
  await admin.request('/api/call-list/process',{...item,outcome:'do-not-call',note:'Geen telefonisch contact.'});
  const offer=async()=> (await admin.state()).jobs.find(job=>job.id===id);
  const archived=await offer();
  assert.equal(archived.lossReason,'Niet meer bellen');
  await admin.act(company,'restoreOffer',{job:id});
  const active=await offer();
  assert.equal(active.closed,false);
  assert.equal(active.lossReason,null);
  assert.ok(archived.offerNumber);
  assert.equal(active.offerNumber,archived.offerNumber);
  assert.equal(active.manualAmountCents,2258700);
  assert.equal(active.note,'Geen telefonisch contact.');
  assert.equal(await calls(),undefined);
});
