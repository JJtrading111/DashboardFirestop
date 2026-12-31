import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createApp} from '../server.mjs';
import {navigationSections,accessAreaForRoute} from '../public/model.mjs';
import {controlekamerSections} from '../public/controlekamer-model.mjs';

let chromium;
try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{}
const executablePath=process.env.PRESENTATION_TEST_BROWSER_PATH||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',chromium?.executablePath()].find(value=>value&&existsSync(value));
const origin='https://controlekamer-ui.example.test',email='controlekamer-owner@example.test',password='Controlekamer-ui-password-2026!';
const noteA='Receptioniste wil de informatie per mail. Morgen tb.';
const noteB='Alles is al geregeld, pand opgeleverd.';
const noteD='Vanmiddag terugbellen; graag een e-mail met informatie.';
const localDay=value=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(value));

test('the Controlekamer uses live authorized records, consistent company scopes and one refresh coordinator in Chrome',{skip:!chromium||!executablePath?'Install scraper dependencies and Chromium for Controlekamer browser checks':false},async t=>{
 const browser=await chromium.launch({headless:true,executablePath});t.after(()=>browser.close());
 async function fixture(t,{role='hoofdbeheerder',mobile=false,empty=false,extraNotes=0,reducedMotion='reduce',scraper=false}={}){
  const app=createApp({dataDir:':memory:',publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminName:'Hoofdbeheer Controlekamer',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false,scraperEncryptionKey:scraper?Buffer.alloc(32,7).toString('base64url'):'',scraperWorkerToken:scraper?'w'.repeat(43):'',
   steelCalculator:({purpose})=>{if(purpose==='catalog')return [{id:15,name:'Noord'},{id:16,name:'Zuid'}];assert.equal(purpose,'sent-list');return [];}});t.after(()=>app.close());
  async function dispatch(path,{method='GET',headers={},body,bytes}={}){
   const req=Object.assign(Readable.from(bytes?[bytes]:body?[Buffer.from(JSON.stringify(body))]:[]),{url:path,method,socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin,'content-type':'application/json',...headers}});
   const res={headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=String(value);},writeHead(status,headers={}){this.status=status;this.headersSent=true;for(const[name,value]of Object.entries(headers))this.setHeader(name,value);},end(value){this.bytes=value===undefined?Buffer.alloc(0):Buffer.from(value);}};
   await app.handler(req,res);return{status:res.status,headers:res.headers,bytes:res.bytes,json:()=>JSON.parse(res.bytes.toString())};
  }
  const login=await dispatch('/api/auth/login',{method:'POST',body:{email,password}});assert.equal(login.status,200);
  const cookie=login.headers['set-cookie'].split(';')[0],headers={cookie,'x-csrf-token':login.json().csrfToken};
  const initial=await dispatch('/api/controlekamer',{headers});
  assert.deepEqual(initial.json().visible,[]);
  const configured=await dispatch('/api/controlekamer',{method:'POST',headers,body:{changes:[
   {id:login.json().user.id,expected:[],sections:controlekamerSections.map(([id])=>id)},
  ]}});
  assert.equal(configured.status,200,configured.bytes.toString());
  async function action(type,payload={},companyId='c-noord',actorHeaders=headers){const response=await dispatch('/api/action',{method:'POST',headers:actorHeaders,body:{type,companyId,payload}});assert.equal(response.status,200,response.bytes.toString());return response.json();}
  async function snapshot(companyId='',actorHeaders=headers){const response=await dispatch('/api/state'+(companyId?'?companyId='+encodeURIComponent(companyId):''),{headers:actorHeaders});assert.equal(response.status,200,response.bytes.toString());return response.json().state;}
  async function member(name,address,companyId,memberRole='verkoper'){
   const invitation=(await action('invitation.create',{name,email:address,companyId,role:memberRole})).result;
   const activated=await dispatch('/api/auth/activate',{method:'POST',body:{token:invitation.token,name,password}});assert.equal(activated.status,200);
   const memberCookie=activated.headers['set-cookie'].split(';')[0];return{user:activated.json().user,cookie:memberCookie,headers:{cookie:memberCookie,'x-csrf-token':activated.json().csrfToken}};
  }
  let guard,seal,remond,jacco,maria,jan,alpha,beta,gamma,newLead,archived,current={user:login.json().user,cookie,headers};
  if(!empty){
   await action('company.update',{companyId:'c-noord',name:'Flamestop'});guard=(await action('company.create',{name:'Flameguard'})).result.company;seal=(await action('company.create',{name:'Flameseal'})).result.company;
   await action('user.update',{userId:'u-admin',role:'hoofdbeheerder',companyId:null});
   remond=await member('Remond Stop','remond@example.test','c-noord');maria=await member('Maria Zonder Belmoment','maria@example.test','c-noord');jacco=await member('Jacco Guard','jacco@example.test',guard.id);jan=await member('Jan Seal','jan@example.test',seal.id);
   await action('settings.update',{cooldownHours:0});const key=(await action('source.import.rotate',{id:'bouw'})).result.importToken;
   const imported=await dispatch('/api/import/sources/bouw/leads',{method:'POST',headers:{authorization:'Bearer '+key},body:{runId:'controlekamer-fixture',items:[['ck-alpha','Project Alpha'],['ck-beta','Project Beta'],['ck-gamma','Project Gamma'],['ck-new','Nieuw Project'],['ck-archive','Historisch Archiefproject']].map(([externalId,title])=>({externalId,title,city:'Utrecht',organization:'Testaannemer'}))}});assert.equal(imported.status,200);
   const state=await snapshot();[alpha,beta,gamma,newLead,archived]=['ck-alpha','ck-beta','ck-gamma','ck-new','ck-archive'].map(id=>state.leads.find(lead=>lead.importExternalId===id));
   await action('call.record',{leadId:alpha.id,outcome:'reached'},'c-noord',remond.headers);await action('call.record',{leadId:alpha.id,outcome:'unanswered'},'c-noord',remond.headers);
   await action('workspace.save',{leadId:alpha.id,changes:{status:'opvolgen'},note:{id:'note-'+randomUUID(),text:noteA}},'c-noord',remond.headers);
   await action('call.record',{leadId:beta.id,outcome:'reached'},guard.id,jacco.headers);await action('workspace.save',{leadId:beta.id,changes:{status:'offerte'},note:{id:'note-'+randomUUID(),text:noteB}},guard.id,jacco.headers);
   await action('note.add',{leadId:newLead.id,text:noteD});await action('workspace.update',{leadId:gamma.id,field:'priority',value:'high'});
   await action('callback.add',{leadId:beta.id,assigneeId:remond.user.id,dueAt:new Date(Date.now()-3600000).toISOString(),description:'Verlopen controlekamerafspraak'});
   await action('call.record',{leadId:archived.id},'c-noord',remond.headers);await action('workspace.save',{leadId:archived.id,changes:{status:'offerte'},note:{id:'note-'+randomUUID(),text:'Historische notitie blijft in rapportages.'}},'c-noord',remond.headers);await action('lead.delete',{leadId:archived.id,confirmed:true,reason:'Geen werkzaamheden'});
   const realNow=Date.now;try{Date.now=()=>realNow()-86400000;await action('note.add',{leadId:alpha.id,text:'Gisteren tb en mail; hoort niet bij vandaag.'},'c-noord',remond.headers);}finally{Date.now=realNow;}
   for(let index=0;index<extraNotes;index++)await action('note.add',{leadId:beta.id,text:'Extra actuele notitie '+index},guard.id,jacco.headers);
   const bad=await dispatch('/api/import/sources/bouw/leads',{method:'POST',headers:{authorization:'Bearer '+key},body:{runId:'controlekamer-invalid',items:[{externalId:'invalid'}]}});assert.equal(bad.status,400);
   if(role==='verkoper')current=remond;
   if(role==='bedrijfsbeheerder')current=await member('Beheerder Stop','manager@example.test','c-noord','bedrijfsbeheerder');
  }
  const clock=Date.now()+300000,context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000},isMobile:mobile,reducedMotion});t.after(()=>context.close());
  await context.addCookies([{name:'bouw_session',value:current.cookie.slice('bouw_session='.length),url:origin+'/',httpOnly:true,sameSite:'Lax'}]);
  await context.addInitScript(value=>{window.__ckClock=value;Date.now=()=>window.__ckClock;window.__ckTimers=[];window.setInterval=(callback,ms,...args)=>{const timer={id:90000+window.__ckTimers.length,callback:()=>callback(...args),ms,active:true};window.__ckTimers.push(timer);return timer.id;};window.clearInterval=id=>{const timer=window.__ckTimers.find(item=>item.id===id);if(timer)timer.active=false;};},clock);
  const page=await context.newPage(),errors=[],requests=[];let failRead=false,nextRead=null;
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async intercepted=>{
   const request=intercepted.request(),url=new URL(request.url());if(url.origin!==origin)return intercepted.abort();requests.push({path:url.pathname,method:request.method()});
   const read=url.pathname==='/api/controlekamer'&&request.method()==='GET',hold=read?nextRead:null;if(hold)nextRead=null;
   const response=read&&failRead?{status:503,headers:{'content-type':'application/json'},bytes:Buffer.from(JSON.stringify({error:'Verversen tijdelijk niet mogelijk'}))}:await dispatch(url.pathname+url.search,{method:request.method(),headers:await request.allHeaders(),bytes:request.postDataBuffer()});
   if(read)failRead=false;if(hold){hold.started();await hold.released;}
   try{await intercepted.fulfill({status:response.status,headers:response.headers,body:response.bytes});}catch(error){if(!request.failure()&&!page.isClosed())throw error;}finally{hold?.finished();}
  });
  await page.goto(origin+'/#dashboard');await page.locator('.ck-company-filters').waitFor({state:'visible'});
  return{page,context,errors,requests,current,guard,seal,remond,jacco,maria,jan,alpha,beta,gamma,newLead,archived,clock,action,snapshot,dispatch,
   failNextRead(){failRead=true;},
   reads(){return requests.filter(request=>request.path==='/api/controlekamer'&&request.method==='GET').length;},
   async tick(delta=1000,interval=1000){await page.evaluate(async({delta,interval})=>{window.__ckClock+=delta;for(const timer of window.__ckTimers.filter(timer=>timer.active&&timer.ms===interval))await timer.callback();},{delta,interval});},
   holdRead(){let start,release,finish;const started=new Promise(resolve=>start=resolve),released=new Promise(resolve=>release=resolve),done=new Promise(resolve=>finish=resolve);nextRead={started:start,released,finished:finish};t.after(()=>release());return{started,release,done};}
  };
 }
 const section=(f,key)=>f.page.locator('[data-ck-section="'+key+'"]');
 const chip=(f,id)=>f.page.locator('.ck-company-filters [data-action="ck-company"][data-company-id="'+id+'"]');
 const kpi=(f,key)=>f.page.locator('[data-ck-kpi="'+key+'"]');
 async function selectSection(f,id){
  const button=f.page.locator('[data-action="ck-section"][data-section="'+id+'"]');
  if(await button.getAttribute('aria-pressed')!=='true')await button.click();
  await f.page.locator('[data-ck-stage="'+id+'"]').waitFor();
 }
 async function number(locator){return Number(await locator.locator('[data-ck-number]').first().getAttribute('data-value'));}
 async function totals(f,expected){await selectSection(f,'kpis');for(const[key,value]of Object.entries(expected))assert.equal(await number(kpi(f,key)),value,key);}
 async function selectCompany(f,id){
  await chip(f,id).click();
  await f.page.locator('.ck-company-filters [data-company-id="'+id+'"][aria-pressed="true"]').waitFor();
 }
 async function back(f){const button=f.page.getByRole('button',{name:'Terug naar Controlekamer',exact:true});await button.click();await f.page.locator('.ck-company-filters').waitFor({state:'visible'});}

 await t.test('scraper alert survives slide changes, fits mobile and opens the affected source in the logbook',async t=>{
  const f=await fixture(t,{empty:true,scraper:true});
  const machine=async(path,body={})=>{
   const r=await f.dispatch('/api/scraper/'+path,{method:'POST',headers:{authorization:'Bearer '+'w'.repeat(43)},body});
   assert.equal(r.status,200);return r.json();
  };
  await f.action('source.update',{id:'bouw',filterUrl:'https://portal.bouwberichten.nl/projecten#projects%5Bfilters%5D%5BconstructionPhase%5D%5B%5D=Uitvoering'});
  await f.action('source.scraper.configure',{id:'bouw',username:'test@example.test',password:'fake-password'});
  const {job}=await machine('claim');
  await machine('jobs/'+job.id+'/fail',{leaseToken:job.leaseToken,code:'source_error',diagnostic:{stage:'listing',reason:'request_timeout'}});
  await f.tick(31000);
  const alert=f.page.locator('.ck-scraper-alert');
  await alert.waitFor({timeout:5000});
  assert.match(await alert.innerText(),/Scraper uitgevallen.*duurde langer/s);
  await selectSection(f,'kpis');assert.ok(await alert.isVisible());
  await f.page.setViewportSize({width:375,height:812});
  const bounds=await alert.boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=376);
  await alert.getByRole('button',{name:'Open logboek'}).click();await f.page.waitForURL('**/#logbook');
  assert.equal(await f.page.locator('[data-logbook-filter="source"]').inputValue(),'bouw');
  assert.equal(await f.page.locator('[data-logbook-filter="status"]').inputValue(),'all');
  assert.deepEqual(f.errors,[]);
 });

 await t.test('offertes per bedrijf en aanvrager en een te late offerte vanuit Nieuw',async t=>{
  const f=await fixture(t);
  const post=async(path,body)=>{const response=await f.dispatch(path,{method:'POST',headers:f.current.headers,body});assert.equal(response.status,200,response.bytes.toString());return response.json();};
  const company=f.guard.id, values={name:'Aanvrager voor controle',streetAndNumber:'Bouwstraat 10',postalCode:'1234 AB',city:'Utrecht',country:'Nederland',email:'info@example.test',phone:'0301234567'};
  const {customer}=await post('/api/customers',{values});
  const {contacts:[contact]}=await post('/api/customers/'+customer.id+'/contacts',{
   values:{role:'calculator',salutation:'dhr',firstName:'Sam',lastName:'Proef',email:'sam@example.test'},
  });
  const act=(action,p)=>post('/api/steel/action',{action,company,...p});
  await act('preparationSave',{id:randomUUID(),kind:'ST',name:'Verlopen aanvraag',customerId:customer.id,contactId:contact.id,received:'2020-01-01',deadline:'2020-01-03'});
  await act('createOffer',{offerType:'DV',requestType:'opdracht',name:'Al open',customerId:customer.id,manualAmount:'800,25'});
  await act('createOffer',{offerType:'ST',requestType:'opdracht',name:'Open ST-offerte',customer:'Aanvrager uitsluitend ST',manualAmount:'300,50'});
  await f.page.getByRole('button',{name:'Nu vernieuwen'}).click();
  await selectSection(f,'offers');
  const dashboard=section(f,'offer-monitor');
  await dashboard.getByText('Verlopen aanvraag').waitFor();
  await selectCompany(f,'c-noord');
  assert.equal(await dashboard.getByText('Verlopen aanvraag').count(),0);
  await selectCompany(f,company);
  const group=dashboard.locator('[data-ck-offer-applicants]');await group.locator('summary').click();
  await group.getByText('Aanvrager voor controle',{exact:true}).waitFor();
  assert.match(await group.innerText(),/800,25/);
  const total=dashboard.locator('tfoot');
  const filter=dashboard.getByRole('group',{name:'Filter op offertesoort'});
  const selectType=async name=>{
   const button=filter.getByRole('button',{name,exact:true});
   await button.click();
   assert.equal(await button.getAttribute('aria-pressed'),'true');
  };
  assert.match(await total.innerText(),/Totaal\s*2\s*€\s*1\.100,75\s*1\s*1/);
  await selectType('DV');
  assert.match(await total.innerText(),/Totaal\s*1\s*€\s*800,25\s*0\s*0/);
  assert.equal(await dashboard.getByText('Verlopen aanvraag').count(),0);
  assert.equal(await group.getByText('Aanvrager uitsluitend ST').count(),0);
  assert.equal(await group.getByText('Aanvrager voor controle',{exact:true}).isVisible(),true);
  const refresh=f.page.getByRole('button',{name:'Nu vernieuwen'});
  await refresh.click();
  await f.page.locator('[data-action="ck-refresh"]:enabled').waitFor();
  assert.equal(await filter.getByRole('button',{name:'DV',exact:true}).getAttribute('aria-pressed'),'true');
  await selectType('ST');
  assert.match(await total.innerText(),/Totaal\s*1\s*€\s*300,50\s*1\s*1/);
  assert.equal(await dashboard.getByText('Verlopen aanvraag').isVisible(),true);
  assert.equal(await group.getByText('Aanvrager voor controle',{exact:true}).count(),0);
  assert.equal(await group.getByText('Aanvrager uitsluitend ST').isVisible(),true);
  await selectType('Alle');
  await dashboard.getByRole('tab',{name:'Per bedrijf'}).press('ArrowRight');
  const steel=dashboard.locator('steel-workspace');
  await steel.locator('tbody tr').waitFor();
  assert.equal(await steel.locator('tbody tr').count(),1);
  assert.match(await steel.locator('tbody tr').innerText(),/Flameguard/);
  await dashboard.getByRole('tab',{name:'Staaltraject'}).press('ArrowLeft');
  assert.equal(await group.locator('summary').evaluate(node=>node.parentElement.open),true);
  await selectSection(f,'actions');
  await section(f,'actions').locator('[data-ck-action-id="preparations-overdue"]').getByRole('button',{name:'Open Nieuw'}).click();
  await f.page.getByRole('button',{name:'Offerte aanmaken',exact:true}).click();
  const dialog=f.page.getByRole('dialog',{name:'Nieuwe offerte'});
  assert.equal(await dialog.getByLabel('Projectnaam').inputValue(),'Verlopen aanvraag');
  assert.equal(await dialog.getByLabel('Eigen bedrijf').inputValue(),company);
  await dialog.getByLabel('Aanbesteding / opdracht').selectOption('opdracht');
  await dialog.getByRole('button',{name:'Offerte opslaan'}).click();
  await f.page.waitForFunction(()=>document.querySelector('steel-workspace')?.shadowRoot?.querySelector('.offer-detail[open]'));
  await f.page.goto(origin+'/#dashboard');
  await f.page.getByRole('button',{name:'Nu vernieuwen'}).click();
  await selectSection(f,'offers');
  await dashboard.getByText('Geen offertes over de indieningsdatum.').waitFor();
  assert.deepEqual(f.errors,[]);
 });

 await t.test('one section is shown at a time with the existing live totals',async t=>{
  const f=await fixture(t);assert.equal(await f.page.locator('#main h1').innerText(),'Controlekamer');
  assert.equal(await f.page.locator('[data-action="ck-section"]').count(),9);
  assert.equal(await section(f,'health').count(),1);
  assert.equal(await section(f,'actions').locator('[data-lead-id="'+f.archived.id+'"]').count(),0);
  assert.match(await section(f,'health').innerText(),/2.*4/s);
  await totals(f,{calls:4,notes:4,status:3,active:2});
  assert.equal(await section(f,'actions').count(),0);
  assert.match(await kpi(f,'active').innerText(),/2\s*\/\s*4/);
  assert.equal(await f.page.locator('.ck-company-filters [data-action="ck-company"]').count(),4);
  assert.match(await chip(f,'c-noord').innerText(),/3/);
  await selectSection(f,'team');
  for(const name of ['Remond Stop','Maria Zonder Belmoment','Jacco Guard','Jan Seal'])assert.ok((await section(f,'team').innerText()).includes(name));
  await selectSection(f,'signals');
  for(const [key,value] of [['mail',2],['callback',2],['done',1]])assert.equal(await number(section(f,'signals').locator('[data-ck-signal="'+key+'"]')),value);
  await selectSection(f,'pipeline');
  assert.match(await section(f,'pipeline').innerText(),/10 leads op Nieuw/);
  assert.deepEqual(await section(f,'pipeline').locator('.ck-stage-phase [data-ck-number]').evaluateAll(nodes=>nodes.map(node=>Number(node.dataset.value))),[0,1,1,0]);
  await selectSection(f,'hours');
  assert.deepEqual(await f.page.locator('[data-ck-hour]').evaluateAll(nodes=>nodes.map(node=>parseInt(node.dataset.ckHour))),[8,9,10,11,12,13,14,15,16,17]);
  const state=await f.snapshot(),today=localDay(f.clock);
  const events=[...Object.values(state.workspaces).flatMap(workspace=>Object.values(workspace).flatMap(work=>work.notes.map(note=>note.createdAt))),
   ...state.feed.filter(event=>event.type==='status').map(event=>event.at)].filter(at=>Date.parse(at)<=f.clock&&localDay(at)===today);
  const label=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Amsterdam',hour:'2-digit',hourCycle:'h23'});
  for(const hour of await f.page.locator('[data-ck-hour]').all()){
   const index=parseInt(await hour.getAttribute('data-ck-hour'));
   const expected=events.filter(at=>Number(label.format(new Date(at)))===index).length;
   assert.equal(Number(await hour.getAttribute('data-count')),expected);
   assert.equal(await hour.locator(expected?'.ck-hour-stack':'.ck-hour-zero').count(),1);
  }
  assert.deepEqual(f.errors,[]);
 });

 await t.test('company chips filter actions, calling data, timeline and pipeline',async t=>{
  const f=await fixture(t);
  assert.ok(await section(f,'actions').locator('[data-kind="logbook"]').count());
  await selectCompany(f,'c-noord');
  assert.equal(await section(f,'actions').locator('[data-kind="logbook"]').count(),0);
  await totals(f,{calls:3,notes:3,status:2,active:1});
  await selectSection(f,'team');
  assert.doesNotMatch(await section(f,'team').innerText(),/Jacco Guard/);
  await section(f,'companies').locator('summary').click();
  assert.match(await section(f,'companies').innerText(),/Flamestop/);
  await selectSection(f,'timeline');
  assert.doesNotMatch(await section(f,'timeline').innerText(),/Flameguard/);
  await selectCompany(f,f.seal.id);await totals(f,{calls:0,notes:0,status:0,active:0});
  await selectSection(f,'pipeline');assert.match(await section(f,'pipeline').innerText(),/100%/);
  await selectSection(f,'timeline');assert.equal(await f.page.locator('[data-ck-event-id]').count(),0);
  await selectCompany(f,'all');await totals(f,{calls:4,notes:4,status:3,active:2});assert.deepEqual(f.errors,[]);
 });

 await t.test('timeline filters show six rows, true counts and literal notes',async t=>{
  const f=await fixture(t,{extraNotes:12});
  await totals(f,{calls:4,notes:16,status:3});await selectSection(f,'timeline');
  assert.equal(await f.page.locator('[data-ck-event-id]').count(),6);
  await f.page.locator('[data-action="ck-type"][data-type="status"]').click();
  assert.equal(await f.page.locator('[data-ck-event-id]').count(),3);
  assert.equal(await f.page.locator('[data-ck-event-type="note"]').count(),0);
  await f.page.locator('[data-action="ck-type"][data-type="all"]').click();
  await f.page.getByRole('button',{name:'Toon alle 19'}).click();
  assert.equal(await f.page.locator('[data-ck-event-id]').count(),19);
  const text='Nieuwe notitie <img src=x onerror="window.ckXss=1">';
  await f.action('note.add',{leadId:f.alpha.id,text},'c-noord',f.remond.headers);
  await f.page.locator('[data-action="ck-refresh"]').click();
  await f.page.locator('[data-ck-event-id]').filter({hasText:text}).waitFor();
  assert.equal(await f.page.evaluate(()=>window.ckXss),undefined);
  assert.equal(await section(f,'timeline').locator('img,script').count(),0);assert.deepEqual(f.errors,[]);
 });

 await t.test('Pages, embedded workspaces and footers use all available space beside the menu on wide screens',async t=>{
  const {page,errors}=await fixture(t);
  await page.setViewportSize({width:2560,height:1200});
  const routes=await page.locator('#dashboard-sidebar .rail-links [data-route]').evaluateAll(links=>links.map(el=>el.dataset.route));
  const content={dashboard:'.controlekamer',projects:'.pj-frame','waiting-orders':'.pj-frame',users:'.up-page',roles:'.rp-page',notifications:'.nr','offer-settings':'.os',offers:'.offers-page',calculator:'ms-calculator'};
  for(const route of routes){
   await page.goto(origin+'/#'+route);
   await page.locator('#dashboard-sidebar .rail-links [data-route="'+route+'"][aria-current="page"]').waitFor();
   const main=page.locator('#main');
   const sizes=await main.evaluate(el=>{
    const css=getComputedStyle(el);
    return {available:document.documentElement.clientWidth-document.querySelector('#dashboard-sidebar').offsetWidth,
     main:el.offsetWidth,footer:document.querySelector('.page-footer-wrap').offsetWidth,
     inner:el.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)};
   });
   assert.equal(sizes.main,sizes.available,route);
   assert.equal(sizes.footer,sizes.available,route+' footer');
   if(content[route]){
    const panel=main.locator(content[route]).first();
    await panel.waitFor();
    assert.ok(Math.abs((await panel.boundingBox()).width-sizes.inner)<=1,route+' page content');
   }
   if(route==='uren'){
    const hours=page.frameLocator('.hours-frame').locator('main.content');
    await hours.waitFor();
    assert.ok(await hours.evaluate(el=>el.offsetWidth===document.documentElement.clientWidth));
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route);
  }
  assert.deepEqual(errors,[]);
 });

 await t.test('Inline submenus follow the active page and support keyboard navigation',async t=>{
  const f=await fixture(t),rail=f.page.getByRole('navigation',{name:'Hoofdmenu',exact:true}),sales=rail.getByRole('button',{name:'Leads',exact:true}),management=rail.getByRole('button',{name:'Beheer',exact:true});
  const salesPanel=rail.locator('#nav-panel-sales'),managementPanel=rail.locator('#nav-panel-management');
  const home=rail.getByRole('button',{name:'Controlekamer',exact:true});
  await f.page.goto(origin+'/');await f.page.reload();await f.page.locator('.controlekamer').waitFor();
  assert.equal(await rail.locator('.rail-trigger').first().getAttribute('data-route'),'dashboard');
  assert.equal(await home.getAttribute('aria-current'),'page');
  assert.equal((await rail.boundingBox()).width,224);
  assert.equal(await f.page.locator('.breadcrumbs').innerText(),'Controlekamer');
  assert.equal(await rail.evaluate(node=>getComputedStyle(node).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await salesPanel.isVisible(),false);assert.equal(await managementPanel.isVisible(),false);
  assert.equal(await home.locator('.rail-chevron').count(),0);
  assert.equal((await sales.locator('.rail-chevron svg').boundingBox()).width,10);
  await sales.hover();assert.equal(await sales.getAttribute('aria-expanded'),'false');
  const calculator=rail.getByRole('button',{name:'Calculator',exact:true});await calculator.click();
  await f.page.waitForURL('**/#calculator');
  await f.page.locator('ms-calculator').waitFor({state:'attached'});
  assert.equal(await rail.locator('#nav-panel-calculator').count(),0);
  assert.equal(await calculator.getAttribute('aria-current'),'page');
  await rail.locator('.brand').click();await f.page.waitForURL('**/#dashboard');
  await f.page.locator('ms-calculator').waitFor({state:'detached'});
  await sales.press('Enter');await salesPanel.waitFor({state:'visible'});
  assert.equal(await sales.getAttribute('aria-expanded'),'true');
  assert.equal(await salesPanel.locator('[data-route="dashboard"]').count(),0);
  const panelBox=await salesPanel.boundingBox(),railBox=await rail.boundingBox();
  assert.ok(panelBox.x>railBox.x&&panelBox.x+panelBox.width<=railBox.x+railBox.width);
  const salesBox=await sales.boundingBox();
  assert.ok(panelBox.y>=salesBox.y+salesBox.height);
  assert.ok((await rail.locator('[data-nav-section="nieuw"]').boundingBox()).y>=panelBox.y+panelBox.height);
  assert.equal(await rail.locator('[popover]').count(),0);
  assert.equal(await f.page.evaluate(()=>document.activeElement?.dataset.route),'leads');
  await f.page.keyboard.press('ArrowDown');
  assert.equal(await f.page.evaluate(()=>document.activeElement?.dataset.route),'kanban');
  await f.page.keyboard.press('ArrowUp');
  assert.equal(await f.page.evaluate(()=>document.activeElement?.dataset.route),'leads');
  await f.page.keyboard.press('Tab');
  assert.equal(await f.page.evaluate(()=>document.activeElement?.dataset.route),'kanban');
  await rail.click({position:{x:4,y:4}});assert.equal(await salesPanel.isVisible(),true);
  await sales.click();await salesPanel.waitFor({state:'hidden'});
  assert.equal(await sales.getAttribute('aria-expanded'),'false');
  await sales.click();
  await management.click();await managementPanel.waitFor({state:'visible'});assert.equal(await salesPanel.isVisible(),false);
  assert.equal(await home.getAttribute('aria-current'),'page');
  await f.page.keyboard.press('Escape');await managementPanel.waitFor({state:'hidden'});
  assert.equal(await management.evaluate(button=>button===document.activeElement),true);
  await sales.click();await f.page.locator('.topbar').click();assert.ok(await salesPanel.isVisible());
  await f.page.waitForURL('**/#dashboard');
  await management.click();await managementPanel.locator('[data-route="team"]').click();
  await f.page.waitForURL('**/#team');assert.ok(await managementPanel.isVisible());
  assert.equal(await f.page.locator('.breadcrumbs span').innerText(),'Beheer');
  assert.equal(await f.page.evaluate(()=>document.activeElement?.id),'main');
  assert.equal(await management.getAttribute('aria-expanded'),'true');
  assert.equal(await rail.locator('[aria-current="page"]').count(),1);
  assert.equal(await management.evaluate(button=>getComputedStyle(button).backgroundColor),'rgb(233, 238, 253)');
  assert.equal(await managementPanel.locator('.active').evaluate(button=>getComputedStyle(button).color),'rgb(22, 58, 158)');
  assert.equal(await managementPanel.locator('[data-route="team"]').getAttribute('aria-current'),'page');
  await sales.click();
  assert.equal(await management.getAttribute('aria-expanded'),'false');
  assert.notEqual(await management.evaluate(button=>getComputedStyle(button).backgroundColor),await sales.evaluate(button=>getComputedStyle(button).backgroundColor));
  await rail.getByRole('button',{name:'Projecten',exact:true}).click();
  await rail.getByRole('navigation',{name:'Projecten',exact:true}).getByRole('button',{name:'Projecten',exact:true}).click();
  await f.page.waitForURL('**/#projects');
  assert.equal(await f.page.locator('.breadcrumbs span').innerText(),'Projecten');
  assert.equal(await f.page.locator('.breadcrumbs strong').innerText(),'Overzicht');
  assert.ok(await rail.locator('#nav-panel-projects [data-route="projects"]').isVisible());
  await home.click();
  await f.page.locator('.controlekamer').waitFor();
  assert.equal(await f.page.locator('.breadcrumbs').innerText(),'Controlekamer');
  assert.equal(await home.getAttribute('aria-current'),'page');
  assert.equal(await salesPanel.isVisible(),false);assert.deepEqual(f.errors,[]);
 });

 await t.test('the original administrator can hide menu sections for a colleague',async t=>{
  const f=await fixture(t);await f.page.goto(origin+'/#settings');
  const form=f.page.locator('#navigation-access-form');
  await form.locator('[data-menu-user]').selectOption(f.jacco.user.id);
  assert.equal(await form.locator('[data-menu-user]').inputValue(),f.jacco.user.id);
  assert.equal(await form.locator('[data-menu-permission][name="dashboard"]').isChecked(),true);
  const leadRoutes=navigationSections.flatMap(group=>group.items.map(([route])=>route)).filter(route=>accessAreaForRoute(route)==='leads');
  for(const route of leadRoutes)await form.locator('[data-menu-permission][name="'+route+'"]').uncheck();
  await form.getByRole('button',{name:'Toegang opslaan'}).click();await f.page.waitForFunction(()=>document.querySelector('#navigation-access-form [type="submit"]')?.disabled===false);
  const saved=(await f.snapshot()).users.find(user=>user.id===f.jacco.user.id);
  for(const route of leadRoutes)assert.equal(saved.menuAccess[route],false,route);
  assert.equal(saved.role,'verkoper');assert.equal(saved.companyId,f.guard.id);
  const seller=await fixture(t,{role:'verkoper'});
  await seller.action('user.access',{userId:seller.current.user.id,sections:{leads:false}});
  await seller.page.goto(origin+'/#leads');await seller.page.reload();
  await seller.page.getByRole('heading',{name:'Geen toegang'}).waitFor();
  assert.equal(await seller.page.locator('[data-nav-section="sales"]').count(),0);
  assert.equal(await seller.page.locator('.lead-title').count(),0);
  await seller.page.goto(origin+'/');
  assert.equal(await seller.page.locator('[data-nav-section="home"]').count(),0);
  await seller.page.getByRole('heading',{name:'Geen toegang'}).waitFor({state:'hidden'});
  assert.deepEqual(f.errors,[]);assert.deepEqual(seller.errors,[]);
 });

 await t.test('playing, pausing and opening company action links work from the active section',async t=>{
  const f=await fixture(t,{reducedMotion:'no-preference'});
  assert.equal(await section(f,'actions').locator('[data-ck-action-id="pipeline-new"] button').count(),3);
  await f.tick(8000);
  assert.equal(await f.page.locator('[data-ck-stage="kpis"]').count(),1);
  await f.page.getByRole('button',{name:'Pauzeren',exact:true}).click();
  assert.equal(await f.page.locator('.ck-section-progress').count(),0);
  await f.tick(10000);assert.equal(await f.page.locator('[data-ck-stage="kpis"]').count(),1);
  await f.page.getByRole('button',{name:'Vorige sectie',exact:true}).click();
  assert.equal(await section(f,'actions').count(),1);
  await selectCompany(f,f.guard.id);
  assert.equal(await f.page.locator('.page-footer #bug-report-button').count(),1);
  await selectSection(f,'team');await section(f,'companies').locator('summary').click();
  await section(f,'companies').getByRole('button',{name:/Flameguard/}).click();
  await f.page.locator('.ck-company-filters [data-company-id="all"][aria-pressed="true"]').waitFor();
  await selectCompany(f,f.guard.id);await selectSection(f,'timeline');
  await section(f,'timeline').getByRole('button',{name:'Alle activiteit in het logboek'}).click();
  await f.page.waitForURL('**/#all-companies');
  assert.equal(await f.page.locator('[data-admin-filter="company"]').inputValue(),f.guard.id);
  assert.equal(await f.page.locator('[data-admin-filter="period"]').inputValue(),'today');
  assert.deepEqual(f.errors,[]);
 });

 await t.test('A long Beheer list scrolls within the sidebar without moving the page or footer',async t=>{
  const f=await fixture(t);
  await f.page.setViewportSize({width:1100,height:420});
  const rail=f.page.locator('.rail-links');
  assert.ok(await rail.evaluate(node=>node.scrollHeight>node.clientHeight));
  await rail.hover();await f.page.mouse.wheel(0,800);
  await f.page.waitForFunction(()=>document.querySelector('.rail-links')?.scrollTop>0);
  await rail.getByRole('button',{name:'Beheer',exact:true}).click();
  const panel=rail.getByRole('navigation',{name:'Beheer',exact:true});
  await panel.waitFor({state:'visible'});
  const before=await f.page.evaluate(()=>scrollY);
  const last=panel.locator('.nav-item').last();
  await rail.hover();await f.page.mouse.wheel(0,2000);
  await f.page.waitForFunction(()=>{
   const rail=document.querySelector('.rail-links');
   return rail.scrollTop+rail.clientHeight>=rail.scrollHeight-1;
  });
  const bounds=await last.boundingBox(),box=await rail.boundingBox();
  assert.ok(bounds.y>=box.y&&bounds.y+bounds.height<=box.y+box.height+1);
  assert.equal(await f.page.evaluate(()=>scrollY),before);
  await last.click();
  assert.equal(await last.getAttribute('aria-current'),'page');
  assert.ok((await last.boundingBox()).y>=box.y);
  assert.equal(await f.page.locator('.sidebar-footer').isVisible(),true);
 });

 await t.test('Menu openen still opens and closes the rail on a phone',async t=>{
  const f=await fixture(t,{mobile:true,reducedMotion:'no-preference'});
  const rail=f.page.getByRole('navigation',{name:'Hoofdmenu',exact:true});
  await f.page.getByRole('button',{name:'Menu openen',exact:true}).click();
  const sales=rail.getByRole('button',{name:'Leads',exact:true});
  await sales.click();
  const panel=rail.getByRole('navigation',{name:'Leads',exact:true});
  await panel.waitFor();
  assert.equal(await f.page.locator('.callback-toast:visible').count(),0);
  assert.equal((await rail.boundingBox()).width,224);
  assert.ok((await panel.boundingBox()).width<(await rail.boundingBox()).width);
  assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth),390);
  await f.page.getByRole('button',{name:'Menu sluiten',exact:true}).click();
  await panel.waitFor({state:'hidden'});
  assert.equal(await rail.isVisible(),false);
  assert.ok(await f.page.locator('.callback-toast').first().isVisible());
  await f.page.goto(origin+'/#seller-overview');await f.page.locator('.content-grid .table-wrap').first().waitFor();
  assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth),390);
  await f.page.getByRole('button',{name:'Menu openen',exact:true}).click();
  assert.ok(await rail.locator('#nav-panel-management [aria-current="page"]').isVisible());
  await rail.locator('[data-nav-section="onderhoud"]').click();
  const maintenance=rail.locator('#nav-panel-onderhoud');
  assert.equal(await rail.locator('.nav-panel:visible').count(),1);
  await maintenance.locator('[data-route="maintenance"]').click();
  await f.page.waitForURL('**/#maintenance');
  assert.equal(await rail.isVisible(),false);
  await f.page.getByRole('button',{name:'Menu openen',exact:true}).click();
  assert.ok(await maintenance.locator('[aria-current="page"]').isVisible());
  assert.deepEqual(f.errors,[]);
 });

 await t.test('action buttons open the actual logbook, call report, lead planning and filtered company Kanban',async t=>{
  const f=await fixture(t);await section(f,'actions').locator('[data-kind="logbook"]').first().click();await f.page.waitForURL('**/#logbook');await back(f);
  const report=section(f,'actions').locator('[data-kind="report"]').first(),companyId=await report.getAttribute('data-company-id'),userId=await report.getAttribute('data-user-id');await report.click();await f.page.waitForURL('**/#reports');assert.equal(await f.page.locator('.call-report-page').count(),1);
  if(companyId)assert.equal(await f.page.locator('[data-call-report-filter="company"]').inputValue(),companyId);if(userId)assert.equal(await f.page.locator('[data-call-report-filter="seller"]').inputValue(),userId);await back(f);
  const callback=section(f,'actions').locator('[data-kind="callback"]').first(),leadId=await callback.getAttribute('data-lead-id');await callback.click();await f.page.locator('#callback-form').waitFor({state:'visible'});assert.equal(await f.page.locator('#callback-form [name="leadId"]').inputValue(),leadId);
  await f.page.locator('#callback-form [name="description"]').fill('Mijn ingevoerde afspraak blijft staan');await f.tick(30000);assert.equal(await f.page.locator('#callback-form [name="description"]').inputValue(),'Mijn ingevoerde afspraak blijft staan');await f.page.keyboard.press('Escape');await f.page.locator('[data-action="close-drawer"]').last().click();
  const kanban=section(f,'actions').locator('[data-kind="kanban"]').first(),columnId=await kanban.getAttribute('data-column-id');await kanban.click();await f.page.waitForURL('**/#kanban');if(columnId)assert.equal(await f.page.locator('[data-field="status"]').inputValue(),columnId);await back(f);assert.deepEqual(f.errors,[]);
 });

 await t.test('head administrators see every Kanban board and edit the company shown on the card',async t=>{
  const f=await fixture(t);
  const key=(await f.action('source.import.rotate',{id:'bouw'})).result.importToken;
  const items=Array.from({length:8},(_,index)=>({externalId:'kanban-extra-'+index,title:'Project Kanban '+index}));
  const imported=await f.dispatch('/api/import/sources/bouw/leads',{method:'POST',headers:{authorization:'Bearer '+key},body:{runId:'kanban-extra',items}});
  assert.equal(imported.status,200);await f.page.goto(origin+'/#kanban');await f.page.reload();
  await f.page.locator('[data-kanban-board]').first().waitFor();
  assert.deepEqual(await f.page.locator('.kanban-company-heading h2').allTextContents(),['Flamestop','Flameguard','Flameseal']);
  assert.equal(await f.page.locator('#company-switch').count(),0);
  const board=id=>f.page.locator('[data-kanban-board="'+id+'"]');
  const column=(id,status)=>board(id).locator('[data-column="'+status+'"]');
  const alpha=id=>board(id).locator('[data-id="'+f.alpha.id+'"]');
  assert.equal(await alpha('c-noord').locator('xpath=..').getAttribute('data-column'),'opvolgen');
  const guardNew=column(f.guard.id,'nieuw'),expanded=guardNew.locator('.kanban-card');
  const count=Number(await guardNew.locator('.column-count').innerText());assert.ok(count>6);
  assert.equal(await expanded.count(),6);await guardNew.locator('[data-action="kanban-more"]').click();assert.equal(await expanded.count(),Math.min(count,12));
  const search=f.page.getByRole('searchbox',{name:'Zoek leads'});await search.fill('Project Alpha');
  await f.page.waitForFunction(()=>document.querySelectorAll('.kanban-card').length===3);
  assert.equal(await alpha(f.guard.id).locator('xpath=..').getAttribute('data-column'),'nieuw');
  await alpha(f.guard.id).click();
  const drawer=f.page.locator('.workbook-drawer');await drawer.waitFor();
  assert.match(await drawer.locator('.workbook-badges').innerText(),/Flameguard/);
  const status=drawer.locator('[data-work="status"]');await status.selectOption('offerte');
  await f.page.getByRole('button',{name:'Terugbelmelding sluiten'}).first().click({timeout:5000});
  await drawer.locator('[data-action="save-close-lead"]').click();
  await drawer.waitFor({state:'hidden'});
  assert.equal(await alpha(f.guard.id).locator('xpath=..').getAttribute('data-column'),'offerte');
  assert.equal(await alpha('c-noord').locator('xpath=..').getAttribute('data-column'),'opvolgen');
  assert.equal(await alpha(f.seal.id).locator('xpath=..').getAttribute('data-column'),'nieuw');
  const dragData=await f.page.evaluateHandle(()=>new DataTransfer());
  await alpha(f.guard.id).dispatchEvent('dragstart',{dataTransfer:dragData});
  await column(f.seal.id,'opvolgen').dispatchEvent('drop',{dataTransfer:dragData});
  await column(f.guard.id,'opvolgen').dispatchEvent('drop',{dataTransfer:dragData});
  await column(f.guard.id,'opvolgen').locator('[data-id="'+f.alpha.id+'"]').waitFor();
  assert.equal(await alpha(f.seal.id).locator('xpath=..').getAttribute('data-column'),'nieuw');
  const saved=await f.snapshot();assert.equal(saved.workspaces[f.guard.id][f.alpha.id].status,'opvolgen');
  assert.equal(saved.workspaces[f.seal.id]?.[f.alpha.id]?.status??'nieuw','nieuw');
  assert.deepEqual(f.errors,[]);
 });

 await t.test('callback planning merges companies by due date and keeps notes, edits and completion in the right workspace',async t=>{
  const f=await fixture(t),due=offset=>new Date(Date.now()+offset*86400000).toISOString();
  const add=async(companyId,assigneeId,description,offset)=>(await f.action('callback.add',{leadId:f.beta.id,assigneeId,dueAt:due(offset),description},companyId)).result.callback;
  const late=await add(f.guard.id,f.jacco.user.id,'Later bij Flameguard',4);
  const early=await add(f.seal.id,f.jan.user.id,'Eerder bij Flameseal',2);
  const completed=await add(f.seal.id,f.jan.user.id,'Afgeronde afspraak',3);
  await f.action('callback.complete',{leadId:f.beta.id,callbackId:completed.id},f.seal.id);
  await f.action('note.add',{leadId:f.beta.id,text:'Eerste seal-notitie\ntweede regel'},f.seal.id);
  await f.action('note.add',{leadId:f.beta.id,text:'Tweede seal-notitie'},f.seal.id);
  await f.page.goto(origin+'/#callbacks');await f.page.reload();
  const cards=f.page.locator('[data-callback-id]');await cards.first().waitFor();
  const card=id=>f.page.locator('[data-callback-id="'+id+'"]');
  assert.equal(await f.page.locator('#company-switch').count(),0);
  assert.match(await f.page.locator('.panel-head h2').innerText(),/Planning van alle bedrijven/);
  const order=await cards.evaluateAll(nodes=>nodes.map(node=>node.dataset.callbackId));
  assert.deepEqual(order.slice(1),[early.id,late.id]);
  assert.equal(await card(completed.id).count(),0);
  assert.equal(await f.page.locator('.panel-head .badge').innerText(),'3 afspraken');
  assert.match(await card(early.id).innerText(),/Flameseal[\s\S]*Eerder bij Flameseal/);
  assert.deepEqual(await card(early.id).locator('.callback-notes li p').allTextContents(),['Eerste seal-notitie\ntweede regel','Tweede seal-notitie']);
  assert.match(await card(late.id).locator('.callback-notes').innerText(),/Alles is al geregeld/);
  assert.equal(await card(early.id).getByText(noteB,{exact:true}).count(),0);
  assert.equal(await cards.getByRole('button',{name:'Open lead',exact:true}).count(),3);
  await card(early.id).getByRole('button',{name:'Wijzigen',exact:true}).click();
  let form=f.page.locator('#callback-form');assert.equal(await form.locator('[name="assigneeId"]').inputValue(),f.jan.user.id);
  await form.locator('[name="description"]').fill('Aangepast bij Flameseal');
  await form.getByRole('button',{name:'Afspraak opslaan',exact:true}).click();
  await card(early.id).getByText('Aangepast bij Flameseal',{exact:true}).waitFor();
  await card(early.id).getByRole('button',{name:'Afgehandeld',exact:true}).click();
  await card(early.id).waitFor({state:'detached'});
  assert.equal(await f.page.locator('.panel-head .badge').innerText(),'2 afspraken');
  let saved=await f.snapshot();assert.equal(saved.workspaces[f.seal.id][f.beta.id].callbacks.find(c=>c.id===early.id).done,true);
  assert.equal(saved.workspaces[f.guard.id][f.beta.id].callbacks.find(c=>c.id===late.id).done,false);
  await card(late.id).getByRole('button',{name:'Open lead',exact:true}).click();
  await f.page.locator('.workbook-badges').getByText('Flameguard',{exact:true}).waitFor();
  await f.page.locator('.workbook-drawer [data-action="close-drawer"]').click();
  await f.page.getByRole('button',{name:'Terugbelafspraak',exact:true}).click();
  form=f.page.locator('#callback-form');
  assert.equal(await form.locator('[name="companyId"]').inputValue(),'');
  await form.locator('[name="description"]').fill('Nieuw bij Flameseal');
  await form.locator('[name="companyId"]').selectOption(f.seal.id);
  assert.equal(await form.locator('[name="description"]').inputValue(),'Nieuw bij Flameseal');
  await form.locator('[name="leadId"]').selectOption(f.beta.id);
  await form.locator('[name="assigneeId"]').selectOption(f.jan.user.id);
  await form.getByRole('button',{name:'Afspraak opslaan',exact:true}).click();
  await cards.getByText('Nieuw bij Flameseal',{exact:true}).waitFor();
  saved=await f.snapshot();assert.ok(saved.workspaces[f.seal.id][f.beta.id].callbacks.some(c=>c.description==='Nieuw bij Flameseal'));
  assert.deepEqual(f.errors,[]);
  for(const role of ['bedrijfsbeheerder','verkoper']){
   const scoped=await fixture(t,{role});await scoped.page.goto(origin+'/#callbacks');
   await scoped.page.getByRole('heading',{name:'Planning van Flamestop'}).waitFor();
   assert.equal(await scoped.page.locator('[data-callback-id],.callback-notes').count(),0);
  }
 });

 await t.test('the countdown and manual refresh share one request schedule and failures are never reported as a successful live update',async t=>{
  const f=await fixture(t),before=f.reads();await f.tick(5000);assert.match(await f.page.locator('[data-ck-seconds]').innerText(),/25/);assert.equal(f.reads(),before);
  await f.tick(25000);await f.page.waitForFunction(()=>document.querySelector('[data-ck-seconds]')?.textContent.trim()==='30');assert.equal(f.reads(),before+1);
  await f.tick(0,30000);assert.equal(f.reads(),before+1,'The legacy interval must not issue a duplicate Controlekamer request');
  const hold=f.holdRead();await f.page.locator('[data-action="ck-refresh"]').click();await hold.started;assert.equal(await f.page.locator('[data-action="ck-refresh"]').isDisabled(),true);hold.release();await hold.done;await f.page.waitForFunction(()=>!document.querySelector('[data-action="ck-refresh"]')?.disabled);assert.equal(f.reads(),before+2);assert.match(await f.page.locator('[data-ck-updated]').innerText(),/Bijgewerkt/);
  f.failNextRead();await f.page.locator('[data-action="ck-refresh"]').click();await f.page.waitForFunction(()=>!document.querySelector('[data-action="ck-refresh"]')?.disabled);assert.match(await f.page.locator('[data-ck-refresh-error]').innerText(),/Verversen tijdelijk niet mogelijk|verbinding|mislukt/i);
  assert.equal(await f.page.locator('[data-ck-updated]').isVisible(),false);await f.page.locator('[data-action="ck-refresh"]').click();await f.page.waitForFunction(()=>!document.querySelector('[data-action="ck-refresh"]')?.disabled);assert.deepEqual(f.errors,[]);
 });

 await t.test('new users start with no sections and no configuration controls',async t=>{
  const empty=await fixture(t,{empty:true});await totals(empty,{calls:0,notes:0,status:0,active:0});
  await selectSection(empty,'timeline');assert.match(await section(empty,'timeline').innerText(),/niets vastgelegd/i);
  assert.doesNotMatch(await empty.page.locator('#main').innerText(),/NaN/);
  await empty.action('user.update',{userId:'u-admin',role:'hoofdbeheerder',companyId:null});
  await empty.action('company.delete',{companyId:'c-noord',confirmed:true});
  await empty.page.reload();await empty.page.locator('.ck-company-filters').waitFor();
  await totals(empty,{calls:0,notes:0,status:0,active:0});
  assert.equal(await empty.page.locator('.ck-company-filters [data-action="ck-company"]').count(),1);
  for(const role of ['verkoper','bedrijfsbeheerder']){
   const f=await fixture(t,{role});
   assert.equal(await f.page.locator('#main h1').innerText(),'Controlekamer');
   assert.match(await f.page.locator('.ck-stage-area').innerText(),/ziet nu geen enkele sectie/);
   assert.equal(await f.page.getByRole('button',{name:'Secties instellen'}).count(),0);
   assert.equal(await f.page.locator('.ck-company-filters [data-action="ck-company"]').count(),2);
   await f.page.goto(origin+'/#all-companies');
   assert.equal(await f.page.locator('.controlekamer,[data-admin-activity]').count(),0);
   assert.deepEqual(f.errors,[]);
  }
 });

 await t.test('section drafts preview the chosen user and save together without exposing hidden data',async t=>{
  const f=await fixture(t);
  const selectUser=async user=>{
   const button=f.page.locator('[data-action="ck-view-as"][data-user-id="'+user.id+'"]');
   await button.click();
   await f.page.locator('[data-action="ck-view-as"][data-user-id="'+user.id+'"][aria-pressed="true"]').waitFor();
  };
  const persisted=async member=>(await f.dispatch('/api/controlekamer',{headers:member.headers})).json();
  const remond=f.remond.user,jacco=f.jacco.user;
  await f.page.getByRole('button',{name:'Secties instellen',exact:true}).click();
  await selectUser(remond);
  assert.equal(await chip(f,f.guard.id).count(),0);
  assert.match(await f.page.locator('.ck-stage-area').innerText(),/Remond Stop ziet nu geen enkele sectie/);
  await f.page.getByRole('switch',{name:'Kerncijfers vandaag tonen voor '+remond.name,exact:true}).click();
  await f.page.locator('[data-ck-stage="kpis"]').waitFor();
  assert.deepEqual((await persisted(f.remond)).visible,[]);
  await selectUser(jacco);
  await f.page.getByRole('switch',{name:'Pijplijn tonen voor '+jacco.name,exact:true}).click();
  await f.page.locator('[data-ck-stage="pipeline"]').waitFor();
  await f.page.getByRole('button',{name:'Opslaan',exact:true}).click();
  await f.page.getByText('Opgeslagen',{exact:true}).waitFor();
  const north=await persisted(f.remond),guard=await persisted(f.jacco);
  assert.deepEqual(north.visible,['kpis']);assert.deepEqual(guard.visible,['pipeline']);
  assert.equal(north.kpis.calls,3);assert.ok(guard.pipeline);
  for(const key of ['users','actions','timeline','offerNotes','offerMonitor','pipeline'])assert.equal(north[key],undefined,key);
  assert.equal(guard.kpis,undefined);
  assert.equal((await f.dispatch('/api/controlekamer?sections=offers',{headers:f.remond.headers})).status,403);
  assert.equal((await f.dispatch('/api/controlekamer?userId='+jacco.id,{headers:f.remond.headers})).status,403);
  assert.equal((await f.dispatch('/api/controlekamer',{method:'POST',headers:f.remond.headers,body:{changes:[]}})).status,403);
  await f.page.getByRole('switch',{name:'Pijplijn tonen voor '+jacco.name,exact:true}).click();
  await f.page.getByText(jacco.name+' ziet nu geen enkele sectie.',{exact:true}).waitFor();
  assert.deepEqual((await persisted(f.jacco)).visible,['pipeline']);
  assert.deepEqual(f.errors,[]);
 });

 await t.test('offer notes use the seven-day history, respect the company filter and open the shared offer dialog',async t=>{
  const f=await fixture(t);
  await f.page.getByRole('button',{name:'Terugbelmelding sluiten'}).first().click({timeout:5000});
  const act=async(company,action,payload)=>{
   const res=await f.dispatch('/api/steel/action',{method:'POST',headers:f.current.headers,body:{company,action,...payload}});
   assert.equal(res.status,200,res.bytes.toString());return res.json();
  };
  const {id:job}=await act('c-noord','createOffer',{offerType:'ST',requestType:'opdracht',name:'Datacenter Controlekamer',customer:'Testaanvrager',manualAmount:'800,25'});
  const {id:other}=await act(f.guard.id,'createOffer',{offerType:'DV',requestType:'opdracht',name:'Ander bedrijf',customer:'Testaanvrager',manualAmount:'100,00'});
  const today=localDay(Date.now());
  const old=new Date(Date.parse(today)-8*86400000).toISOString().slice(0,10);
  const note=(company,job,day,text)=>act(company,'saveOfferContact',{job,contact:{id:randomUUID(),day,kind:'spoken',note:text}});
  await note('c-noord',job,old,'Vóór deze week');
  for(let i=1;i<=7;i++)await note('c-noord',job,today,'Contactmoment Noord '+i);
  await note(f.guard.id,other,today,'Contact bij Flameguard');
  await selectSection(f,'offer-notes');
  await selectCompany(f,'c-noord');
  const card=section(f,'offer-notes');
  await card.getByRole('button',{name:/Contactmomenten 7/}).click();
  assert.equal(await card.locator('[data-action="ck-open-offer"]').count(),6);
  await card.getByRole('button',{name:'Toon alle 7',exact:true}).click();
  assert.equal(await card.locator('[data-action="ck-open-offer"]').count(),7);
  assert.doesNotMatch(await card.innerText(),/Vóór deze week|Contact bij Flameguard/);
  const bars=await card.locator('[data-count]').evaluateAll(nodes=>nodes.map(node=>Number(node.dataset.count)));
  assert.deepEqual(bars,[0,0,0,0,0,0,7]);
  await card.getByRole('button',{name:/Contactmoment Noord 7/}).click();
  const dialog=f.page.locator('steel-workspace[popup-only] dialog[open]');
  await dialog.waitFor();await dialog.getByRole('button',{name:'Sluiten',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(f.errors,[]);
 });

 await t.test('a transferred employee report keeps the same historical company scope as its displayed count',async t=>{
  const f=await fixture(t);await f.action('user.update',{userId:f.remond.user.id,role:'verkoper',companyId:f.guard.id});await f.page.reload();await f.page.locator('.controlekamer').waitFor({state:'visible'});
  await selectSection(f,'team');
  const row=section(f,'team').locator('[data-ck-user="'+f.remond.user.id+'"]');assert.equal(await number(row),3);const report=row.locator('[data-action="ck-action"][data-kind="report"]');assert.equal(await report.getAttribute('data-company-id'),'all');await report.click();await f.page.waitForURL('**/#reports');assert.equal(await f.page.locator('[data-call-report-filter="company"]').inputValue(),'all');assert.equal(await f.page.locator('[data-call-report-filter="seller"]').inputValue(),f.remond.user.id);assert.equal(Number(await f.page.locator('[data-call-report-stat="calls"] .stat-value').innerText()),3);await back(f);
  await selectCompany(f,'c-noord');await totals(f,{calls:3,active:0});assert.match(await kpi(f,'active').innerText(),/0\s*\/\s*1/);await selectSection(f,'team');const historical=section(f,'team').locator('[data-ck-user="'+f.remond.user.id+'"]');assert.equal(await number(historical),3);assert.match(await historical.innerText(),/Buiten huidig team/);const scoped=historical.locator('[data-action="ck-action"][data-kind="report"]');assert.equal(await scoped.getAttribute('data-company-id'),'c-noord');await scoped.click();await f.page.waitForURL('**/#reports');assert.equal(await f.page.locator('[data-call-report-filter="company"]').inputValue(),'c-noord');assert.equal(Number(await f.page.locator('[data-call-report-stat="calls"] .stat-value').innerText()),3);assert.deepEqual(f.errors,[]);
 });

 await t.test('leaving the Controlekamer and logging out prevents late refreshes from restoring private UI',async t=>{
  const f=await fixture(t),hold=f.holdRead();await f.page.locator('[data-action="ck-refresh"]').click();await hold.started;await f.page.locator('.profile-button[data-action="account"]').click();await f.page.getByRole('button',{name:'Uitloggen',exact:true}).click();await f.page.locator('#login-form').waitFor({state:'visible'});hold.release();await hold.done;
  assert.equal(await f.page.locator('.controlekamer,.app-shell').count(),0);assert.equal(await f.page.evaluate(()=>document.body.classList.contains('ck-dashboard')),false);assert.deepEqual(f.errors,[]);
 });

 await t.test('manual refresh and company selection replay active metrics, automatic refresh keeps end values',async t=>{
  const f=await fixture(t,{reducedMotion:'no-preference'});
  await f.page.getByRole('button',{name:'Pauzeren',exact:true}).click();
  await totals(f,{calls:4});await selectCompany(f,'c-noord');
  await f.page.waitForFunction(()=>document.querySelector('[data-ck-kpi="calls"] [data-ck-number]')?.textContent.trim()==='3');
  assert.equal(await f.page.locator('.ck-stage-animate').count(),1);
  await f.tick(30000);
  assert.equal(await f.page.locator('.ck-stage-animate').count(),0);
  assert.equal(await kpi(f,'calls').locator('[data-ck-number]').innerText(),'3');
  const text='Nieuwe actuele notitie voor animatie';
  await f.action('note.add',{leadId:f.alpha.id,text},'c-noord',f.remond.headers);
  await f.page.locator('[data-action="ck-refresh"]').click();
  await f.page.waitForFunction(()=>!document.querySelector('[data-action="ck-refresh"]')?.disabled);
  assert.equal(await f.page.locator('.ck-stage-animate').count(),1);
  await selectSection(f,'timeline');
  await f.page.locator('[data-ck-event-id]').filter({hasText:text}).waitFor();
  assert.deepEqual(f.errors,[]);
 });

 for(const mobile of [false,true])await t.test((mobile?'mobile':'desktop')+': cards and navigation fit the viewport and reduced motion disables all decorative movement',async t=>{
  const f=await fixture(t,{mobile});await mkdir(fileURLToPath(new URL('../work/',import.meta.url)),{recursive:true});
  const columns=await f.page.locator('.ck-presentation').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').map(Number.parseFloat));
  assert.equal(columns.length,mobile?1:2);
  if(!mobile)assert.ok(columns[0]>=280&&columns[0]<=320&&columns[1]>columns[0]);
  assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  for(const card of await f.page.locator('[data-ck-section]').all()){const box=await card.boundingBox();assert.ok(box&&box.x>=-1&&box.x+box.width<=f.page.viewportSize().width+1,JSON.stringify(box));}
  assert.equal(await f.page.evaluate(()=>[...document.querySelectorAll('.controlekamer,.controlekamer *')].every(node=>{const style=getComputedStyle(node);return style.animationName==='none'&&style.transitionDuration.split(',').every(value=>Number.parseFloat(value)===0);})),true);
  assert.equal(await section(f,'actions').locator('.ck-actions').evaluate(node=>node.scrollHeight<=node.clientHeight+1),true,'Every action remains visible rather than being clipped inside a hidden inner list');
  if(mobile){
   const menu=f.page.getByRole('button',{name:'Menu openen',exact:true}),sidebar=f.page.locator('.rail-sidebar');
   assert.equal(await sidebar.isVisible(),false);
   await menu.click();await sidebar.waitFor({state:'visible'});
   await sidebar.getByRole('button',{name:'Leads',exact:true}).click();
   const panel=sidebar.getByRole('navigation',{name:'Leads',exact:true});await panel.waitFor();
   const box=await panel.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=f.page.viewportSize().width&&box.y>=0&&box.y+box.height<=f.page.viewportSize().height);
   await f.page.keyboard.press('Escape');await panel.waitFor({state:'hidden'});
   await f.page.getByRole('button',{name:'Menu sluiten',exact:true}).click();
   await sidebar.waitFor({state:'hidden'});
  }
  await f.page.evaluate(()=>document.querySelectorAll('[data-action="dismiss-callback"]').forEach(button=>button.click()));
  await f.page.screenshot({path:fileURLToPath(new URL('../work/controlekamer-'+(mobile?'mobile':'desktop')+'.png',import.meta.url)),fullPage:true});assert.deepEqual(f.errors,[]);
 });
});
