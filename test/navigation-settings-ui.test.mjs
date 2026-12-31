import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';
import {navigationSections} from '../public/model.mjs';

let chromium;
try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{}
const executablePath=process.env.PRESENTATION_TEST_BROWSER_PATH||['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',chromium?.executablePath()].find(value=>value&&existsSync(value));
const origin='https://navigation-settings.example.test',email='navigation-owner@example.test',password='Navigation-browser-password-2026!';
const routeIds=navigationSections.flatMap(section=>section.items.map(([route])=>route));
const permissions=(allowed=true)=>Object.fromEntries(routeIds.map(route=>[route,allowed]));

test('menu order and per-user section visibility work through the real browser and API',{skip:!chromium||!executablePath?'Install scraper dependencies and Chromium for menu browser checks':false},async t=>{
 const browser=await chromium.launch({headless:true,executablePath});t.after(()=>browser.close());
 async function fixture(t,{role='hoofdbeheerder',mobile=false}={}){
  const app=createApp({dataDir:':memory:',publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminName:'Menu hoofdbeheerder',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false,scraperEncryptionKey:'',scraperWorkerToken:'',
   steelCalculator:({purpose,exchange,code})=>{assert.equal(purpose,'sent-list');exchange(code,purpose);return [];}});
  t.after(()=>app.close());
  let queue=Promise.resolve();
  function dispatch(path,{method='GET',headers={},body,bytes}={}){
   const task=queue.then(async()=>{
    const req=Object.assign(Readable.from(bytes?[bytes]:body?[Buffer.from(JSON.stringify(body))]:[]),{url:path,method,socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin,'content-type':'application/json',...headers}});
    const res={headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=String(value);},writeHead(status,headers={}){this.status=status;this.headersSent=true;for(const[name,value]of Object.entries(headers))this.setHeader(name,value);},end(value){this.bytes=value===undefined?Buffer.alloc(0):Buffer.from(value);}};
    await app.handler(req,res);return{status:res.status,headers:res.headers,bytes:res.bytes,json:()=>JSON.parse(res.bytes.toString())};
   });queue=task.catch(()=>{});return task;
  }
  const ok=response=>{assert.equal(response.status,200,response.bytes.toString());return response.json();};
  const login=await dispatch('/api/auth/login',{method:'POST',body:{email,password}}),logged=ok(login);
  const owner={user:logged.user,cookie:login.headers['set-cookie'].split(';')[0]};owner.headers={cookie:owner.cookie,'x-csrf-token':logged.csrfToken};
  const requestAction=(type,payload={},companyId='c-noord',actor=owner)=>dispatch('/api/action',{method:'POST',headers:actor.headers,body:{type,companyId,payload}});
  const action=async(...args)=>ok(await requestAction(...args));
  const snapshot=async(actor=owner)=>ok(await dispatch('/api/state',{headers:actor.headers})).state;
  const otherCompany=(await action('company.create',{name:'Verborgen Bedrijf Zuid'})).result.company;
  async function member(name,address,companyId,memberRole='verkoper'){
   const invitation=(await action('invitation.create',{name,email:address,companyId,role:memberRole})).result;
   const response=await dispatch('/api/auth/activate',{method:'POST',body:{token:invitation.token,name,password}}),activated=ok(response);
   const actor={user:activated.user,cookie:response.headers['set-cookie'].split(';')[0]};actor.headers={cookie:actor.cookie,'x-csrf-token':activated.csrfToken};return actor;
  }
  const seller=await member('Verkoper Noord','menu-seller@example.test','c-noord'),colleague=await member('Collega Noord','menu-colleague@example.test','c-noord'),manager=await member('Beheerder Noord','menu-manager@example.test','c-noord','bedrijfsbeheerder'),foreign=await member('Vertrouwelijke Zuid medewerker','menu-foreign@example.test',otherCompany.id);
  const current=role==='hoofdbeheerder'?owner:role==='bedrijfsbeheerder'?manager:seller;
  const lead=(await action('lead.create',{title:'Zichtbare opvolglead',organization:'Centrale aannemer',city:'Utrecht',source:'bouw',contact:'Contact Voorbeeld',phone:'030-2222222',email:'contact@example.test',description:'Uitsluitend synthetische testgegevens.'})).result.lead;
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:1000},reducedMotion:'reduce'});t.after(()=>context.close());
  await context.addCookies([{name:'bouw_session',value:current.cookie.slice('bouw_session='.length),url:origin+'/',httpOnly:true,sameSite:'Lax'}]);
  await context.addInitScript(()=>{window.__navigationTimers=[];window.setInterval=(callback,ms,...args)=>{window.__navigationTimers.push({callback:()=>callback(...args),ms});return window.__navigationTimers.length;};});
  const page=await context.newPage(),errors=[],requests=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async intercepted=>{const request=intercepted.request(),url=new URL(request.url());if(url.origin!==origin)return intercepted.abort();requests.push({path:url.pathname,method:request.method(),body:request.postData()});const response=await dispatch(url.pathname+url.search,{method:request.method(),headers:await request.allHeaders(),bytes:request.postDataBuffer()});await intercepted.fulfill({status:response.status,headers:response.headers,body:response.bytes});});
  const navigate=async route=>{await page.goto(origin+'/#'+route);await page.locator(route==='calculator'?'ms-calculator':'#main h1').waitFor({state:route==='calculator'?'attached':'visible'});};
  const tick=()=>page.evaluate(async()=>{for(const timer of window.__navigationTimers.filter(timer=>timer.ms===30000))await timer.callback();});
  await navigate('settings');
  return{page,context,current,owner,seller,colleague,manager,foreign,otherCompany,lead,errors,requests,action,requestAction,dispatch,snapshot,navigate,tick};
 }
 await t.test('Beheer opent Klantenbestand, Producten DV en Archief vanuit één menu',async t=>{
  const f=await fixture(t);
  for(const [route,name] of [['customers','Klantenbestand'],['dv-products','Producten DV'],['archive','Archief']]){
   const sidebar=f.page.locator('#dashboard-sidebar');
   assert.equal(await sidebar.locator('[data-route="'+route+'"]').count(),1);
   assert.equal(await sidebar.locator('[data-nav-section="management"]').getAttribute('aria-expanded'),'true');
   await sidebar.locator('#nav-panel-management').getByRole('button',{name,exact:true}).click();
   await f.page.waitForFunction(id=>location.hash==='#'+id,route);
   await sidebar.locator('[data-nav-section="management"].is-current').waitFor();
  }
  assert.deepEqual(f.errors,[]);
 });
 await t.test('Uitklapbare rij, zoeken, rolfilters, waarschuwing en gezamenlijke opslag',async t=>{
  const f=await fixture(t);await f.navigate('users');
  const page=f.page;
  await page.getByRole('searchbox',{name:'Zoek op naam, e-mailadres, rol of bedrijf'}).fill('Verkoper Noord');
  assert.equal(await page.locator('[data-up-open]').count(),1);
  await page.getByRole('searchbox').clear();
  await page.getByRole('button',{name:'Open de gegevens van Verkoper Noord',exact:true}).click();
  const panel=page.locator('#up-panel-'+f.seller.user.id);
  await panel.getByRole('checkbox',{name:f.otherCompany.name+' zichtbaar',exact:true}).check();
  await panel.getByRole('checkbox',{name:'Calculeren voor '+f.otherCompany.name,exact:true}).check();
  await panel.getByRole('status').getByText('Nog niet opgeslagen').waitFor();
  await page.getByRole('button',{name:'Open de gegevens van Collega Noord',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Niet-opgeslagen wijzigingen'});
  await dialog.getByRole('button',{name:'Annuleren'}).click();
  assert.equal(await panel.count(),1);
  await page.getByRole('button',{name:'Open de gegevens van Collega Noord',exact:true}).click();
  await dialog.getByRole('button',{name:'Opslaan',exact:true}).click();
  await page.getByRole('button',{name:'Sluit de gegevens van Collega Noord',exact:true}).waitFor();
  const saved=(await f.snapshot()).users.find(u=>u.id===f.seller.user.id);
  assert.ok(saved.visibleCompanyIds.includes(f.otherCompany.id));
  assert.ok(saved.calcCompanies.includes(f.otherCompany.id));
  await page.getByRole('button',{name:'Open de gegevens van Verkoper Noord',exact:true}).click();
  await panel.locator('[data-up-choice="role"][data-value="hoofdbeheerder"]').click();
  for(const checkbox of await panel.getByRole('checkbox').all()){assert.equal(await checkbox.isChecked(),true);assert.equal(await checkbox.isDisabled(),true);}
  await panel.getByRole('button',{name:'Ongedaan maken'}).click();
  await panel.getByRole('checkbox',{name:f.otherCompany.name+' zichtbaar',exact:true}).uncheck();
  assert.equal(await panel.getByRole('checkbox',{name:'Calculeren voor '+f.otherCompany.name,exact:true}).isChecked(),false);
  assert.equal(await panel.getByRole('checkbox',{name:'Calculeren voor '+f.otherCompany.name,exact:true}).isDisabled(),true);
  await panel.getByRole('button',{name:'Wijzigingen opslaan'}).click();
  await panel.getByText('Opgeslagen',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Gebruiker uitnodigen'}).click();
  await page.locator('[data-invite-choice="role"][data-value="hoofdbeheerder"]').click();
  await page.locator('[data-invite-choice="companyId"][data-value=""]').click();
  assert.equal(await page.locator('#invite-form [name=role]').inputValue(),'hoofdbeheerder');
  assert.equal(await page.locator('#invite-form [name=companyId]').inputValue(),'');
  assert.deepEqual(f.errors,[]);
 });
 await t.test('Bedrijfszichtbaarheid bundelt toegewezen bedrijven en laat nieuwe bedrijven uit tot toewijzing',async t=>{
  const f=await fixture(t);await f.navigate('users');
  await f.page.getByRole('button',{name:'Open de gegevens van Verkoper Noord',exact:true}).click();
  const panel=f.page.locator('#up-panel-'+f.seller.user.id);
  await panel.getByRole('checkbox',{name:f.otherCompany.name+' zichtbaar',exact:true}).check();
  await panel.getByRole('button',{name:'Wijzigingen opslaan',exact:true}).click();
  await panel.getByText('Opgeslagen',{exact:true}).waitFor();
  const added=(await f.action('company.create',{name:'Nieuw werkbedrijf'})).result.company;
  assert.deepEqual((await f.snapshot(f.seller)).companies.map(c=>c.id).sort(),['c-noord',f.otherCompany.id].sort());
  await f.action('user.visible-companies',{userId:f.seller.user.id,companies:[f.otherCompany.id]});
  const headers=f.seller.headers;
  assert.equal((await f.dispatch('/api/state?companyId=c-noord',{headers})).status,403);
  const overview=await f.dispatch('/api/state',{headers});
  assert.deepEqual(overview.json().state.companies.map(c=>c.id),[f.otherCompany.id]);
  assert.equal(overview.json().companyId,f.otherCompany.id);
  const steel=await f.dispatch('/api/steel/state',{headers});
  assert.deepEqual(steel.json().companies.map(c=>c.id),[f.otherCompany.id]);
  assert.equal(steel.json().companies[0].allowed.includes('calculeren'),false);
  const offers=await f.dispatch('/api/steel/state?view=offers',{headers});
  assert.deepEqual(offers.json().companies,[]);
  assert.equal((await f.requestAction('note.add',{leadId:f.lead.id,text:'Verborgen'},'c-noord',f.seller)).status,403);
  assert.equal((await f.requestAction('user.visible-companies',{userId:f.seller.user.id,companies:[added.id]},f.otherCompany.id,f.seller)).status,403);
  await f.action('user.visible-companies',{userId:f.seller.user.id,companies:[]});
  assert.equal((await f.snapshot(f.seller)).companies.length,0);
  assert.equal(await f.page.locator('#company-switch').count(),0);
 });
 await t.test('Een verkoper ziet toegewezen bedrijven samen en verliest toegang na intrekken',async t=>{
  const f=await fixture(t,{role:'verkoper'}),south=f.otherCompany.id;
  await f.action('user.visible-companies',{userId:f.seller.user.id,companies:['c-noord',south]});
  await f.page.reload();await f.navigate('leads');
  await f.page.getByRole('heading',{name:f.otherCompany.name,exact:true}).waitFor();
  assert.equal(await f.page.locator('#company-switch').count(),0);
  await f.action('user.visible-companies',{userId:f.seller.user.id,companies:[]});
  await f.page.reload();await f.page.getByRole('heading',{name:'Geen bedrijven toegewezen'}).waitFor();
  await f.navigate('customers');await f.page.getByRole('heading',{name:/klanten/i}).first().waitFor();
  assert.deepEqual(f.errors,[]);
 });
 const sections=page=>page.locator('#dashboard-sidebar [data-nav-section]').evaluateAll(nodes=>nodes.map(node=>node.dataset.navSection));
 const draftSections=page=>page.locator('#navigation-order-form [data-nav-order-section]').evaluateAll(nodes=>nodes.map(node=>node.dataset.navOrderSection));
 const draftItems=(page,key)=>page.locator('#navigation-order-form [data-nav-order-section="'+key+'"] [data-nav-order-item]').evaluateAll(nodes=>nodes.map(node=>node.dataset.navOrderItem));
 async function editPermissions(f,userId,values){
  await f.page.locator('#navigation-access-form [data-menu-user]').selectOption(userId);
  for(const [route,value]of Object.entries(values))await f.page.locator('#navigation-access-form [data-menu-permission][name="'+route+'"]').setChecked(value);
  await f.page.locator('#navigation-access-form [type="submit"]').click();
  await f.page.waitForFunction(()=>!document.querySelector('#navigation-access-form [type="submit"]')?.disabled);
 }
 async function assertNoForeign(f){
  const text=await f.page.locator('#main').innerText();
  for(const value of ['Verborgen Bedrijf Zuid','Vertrouwelijke Zuid medewerker','Zuid eigen vertrouwelijke notitie'])assert.equal(text.includes(value),false,value);
 }

 await t.test('Beheer toont het e-mailsjabloon en bewaart termijnen afzonderlijk per bedrijf',async t=>{
  const f=await fixture(t);await f.navigate('offer-settings');
  const panel=f.page.locator('steel-workspace[view="offer-settings"]');
  const selectCompany=id=>panel.locator('[data-os="company"][data-id="'+id+'"]').click();
  const term=step=>panel.locator('[data-kind="DV-aanbesteding"][data-step="'+step+'"]');
  const terms={first:'21',second:'7',third:'14',weeks:'3'};
  await selectCompany('c-noord');
  for(const [key,value] of Object.entries(terms))await term(key).fill(value);
  const banner=panel.locator('[data-os="layout"][data-id="banner"]');
  await banner.click();
  await panel.getByLabel('Koptekst').fill('Team {bedrijf}');
  await panel.locator('[data-design="footer"]').fill('Team Calculatie');
  assert.match(await panel.locator('[data-preview-mail]').innerText(),/Team Calculatie/);
  await panel.locator('header [data-os="save"]').click();
  await panel.locator('header [data-state]').getByText('Alles is opgeslagen',{exact:true}).waitFor();
  await f.page.reload();
  await selectCompany(f.otherCompany.id);
  for(const key of Object.keys(terms))assert.equal(await term(key).inputValue(),'');
  await selectCompany('c-noord');
  for(const [key,value] of Object.entries(terms))assert.equal(await term(key).inputValue(),value);
  assert.equal(await banner.getAttribute('aria-pressed'),'true');
  assert.equal(await panel.locator('[data-design="footer"]').inputValue(),'Team Calculatie');
 });
 await t.test('a chief selects a person and hides or shows menu groups before saving',async t=>{
  const f=await fixture(t);await f.navigate('users');
  await f.page.locator('[data-up-open="'+f.seller.user.id+'"]').click();
  assert.equal(await f.page.getByRole('heading',{name:'Kan zien in het menu'}).count(),1);
  assert.equal(await f.page.getByRole('heading',{name:'Mag doen'}).count(),1);
  await f.page.locator('[data-action="edit-access"][data-id="'+f.seller.user.id+'"]').click();
  const form=f.page.locator('#navigation-access-form');
  assert.equal(await form.locator('[data-menu-user]').inputValue(),f.seller.user.id);
  await form.getByRole('button',{name:'Alle onderdelen van Leads verbergen'}).click();
  assert.equal(await form.locator('[name="leads"]').isChecked(),false);
  await form.getByRole('button',{name:'Alle onderdelen van Leads tonen'}).click();
  assert.equal(await form.locator('[name="leads"]').isChecked(),true);
  await form.locator('[name="offers"]').uncheck();
  await form.locator('[name="projects"]').check();
  await form.locator('[name="uren"]').check();
  await form.getByRole('button',{name:'Toegang opslaan'}).click();
  await form.getByText('Opgeslagen toegang',{exact:true}).waitFor();
  await f.page.reload();await form.locator('[data-menu-user]').selectOption(f.seller.user.id);
  assert.equal(await form.locator('[name="offers"]').isChecked(),false);
  assert.equal(await form.locator('[name="projects"]').isChecked(),true);
  assert.equal(await form.locator('[name="uren"]').isChecked(),true);
  assert.equal((await f.snapshot()).users.find(u=>u.id===f.colleague.user.id).menuAccess,undefined);
 });

 await t.test('offerte-instellingen behouden focus, selectie en afzenderdialoog bij de 30-secondenverversing',async t=>{
  const {page,navigate,tick,requests}=await fixture(t);
  await navigate('offer-settings');
  const panel=page.locator('steel-workspace[view="offer-settings"]');
  const subject=panel.locator('[data-text="subject"]');
  await subject.fill('Voorstel met projectnaam');
  await subject.evaluate(el=>{el.setSelectionRange(3,8);window.offerSubject=el;});
  const reads=requests.filter(r=>r.path==='/api/state').length;
  await tick();
  assert(requests.filter(r=>r.path==='/api/state').length>reads);
  assert.deepEqual(await subject.evaluate(el=>[el===window.offerSubject,el.getRootNode().activeElement===el,el.selectionStart,el.selectionEnd,el.value]),[true,true,3,8,'Voorstel met projectnaam']);
  await panel.getByRole('button',{name:'Afzender toevoegen',exact:true}).click();
  const dialog=panel.locator('dialog[open]');
  await dialog.locator('[name="name"]').fill('Nieuwe afzender');
  await tick();
  assert.equal(await dialog.locator('[name="name"]').inputValue(),'Nieuwe afzender');
  assert.equal(await dialog.locator('[name="name"]').evaluate(el=>el.getRootNode().activeElement===el),true);
 });
 await t.test('de calculator opent vanzelf in het dashboard en behoudt het project tijdens het verversen',async t=>{
  const f=await fixture(t),cid='c-noord';
  const state=(await f.dispatch('/api/steel/state',{headers:f.owner.headers})).json();
  const config=state.companies.find(c=>c.id===cid).config;
  assert.equal((await f.dispatch('/api/steel/action',{method:'POST',headers:f.owner.headers,body:{...config,action:'settings',company:cid,nativeId:31}})).status,200);
  const launch='https://firestop-calculatie-production.up.railway.app/api/dashboard/embedded-open';
  let capture;
  const requestInfo=new Promise(resolve=>{capture=resolve;});
  const target=new URL('/werkplek-test',launch).href;
  let receivedCookie=false;
  await f.page.route(target,async route=>{
   receivedCookie=(await route.request().allHeaders()).cookie?.includes('msgroup.calculator=browser-fixture')===true;
   await route.fulfill({contentType:'text/plain',body:'OK'});
  });
  await f.page.route(launch,async route=>{
   const request=route.request();capture({origin:(await request.allHeaders()).origin,code:new URLSearchParams(request.postData()).get('code')});
   await route.fulfill({contentType:'text/html',headers:{'set-cookie':'msgroup.calculator=browser-fixture; Path=/; Secure; HttpOnly; SameSite=None; Partitioned'},body:'<title>Werkplek geopend</title><input aria-label="Projectnaam" disabled><script>fetch("/werkplek-test").then(()=>{document.querySelector("input").disabled=false})</script>'});
  });
  await f.navigate('calculator');
  const frame=f.page.frameLocator('iframe[title="Staalcalculator"]');
  await frame.getByRole('textbox').fill('Mijn onopgeslagen project');
  await f.page.locator('.page-footer').waitFor({state:'visible'});
  assert.equal(await f.page.locator('#company-switch,[name=chooseCompany]').count(),0);
  await f.tick();
  assert.equal(await frame.getByRole('textbox').inputValue(),'Mijn onopgeslagen project');
  assert.equal(f.context.pages().length,1);
  assert.ok(receivedCookie,'De aparte calculatorsessie blijft beschikbaar in het ingesloten venster.');
  const handoff=await requestInfo;
  assert.equal(handoff.origin,origin);
  const auth=await f.dispatch('/api/steel/identity',{method:'POST',body:{code:handoff.code,purpose:'open'}});
  assert.equal(auth.status,200);assert.ok(auth.json().profiles.some(c=>c.id===31));
 });

 await t.test('a lead request appears once under Nieuw while waiting for documents',async t=>{
  const f=await fixture(t);
  const panel=f.page.locator('steel-workspace[view="settings"]');
  await panel.getByText('Afzender, Calculator, urenmelding en planningsgrens',{exact:true}).click();
  await panel.getByLabel('Meldgrens (%)',{exact:true}).fill('71');
  await panel.getByRole('button',{name:'Bedrijfsinstellingen opslaan'}).click();
  await panel.getByText('Opgeslagen.',{exact:true}).waitFor();
  await f.navigate('leads');
  await f.page.locator('[data-action="open-lead"][data-id="'+f.lead.id+'"]').first().click();
  const result=f.page.waitForResponse(r=>r.url().endsWith('/api/steel/action')&&r.request().method()==='POST');
  await f.page.getByRole('button',{name:'Naar Nieuw · wachten op stukken'}).click();
  assert.equal((await result).status(),200);
  await f.page.getByRole('button',{name:'Lead sluiten',exact:true}).click();
  await f.navigate('nieuw');
  const rows=f.page.locator('[data-preparation-view] tbody tr');
  await rows.getByText(f.lead.title,{exact:true}).waitFor();
  assert.equal(await rows.count(),1);
  await rows.getByText('Wachten op stukken',{exact:true}).waitFor();
  assert.equal(await rows.getByRole('button',{name:'Calculatie openen'}).isDisabled(),true);
  assert.deepEqual(f.errors,[]);
 });

 await t.test('het offerteoverzicht toont alle bedrijven voor hoofdbeheer en alleen het eigen bedrijf voor bedrijfsbeheer',async t=>{
  for(const role of ['hoofdbeheerder','bedrijfsbeheerder']){
   const f=await fixture(t,{role}),other=f.otherCompany.id;
   const request=async company=>assert.equal((await f.dispatch('/api/steel/action',{method:'POST',headers:f.owner.headers,body:{company,action:'createOffer',offerType:'ST',requestType:'aanbesteding',name:f.lead.title,customer:'Bouw BV'}})).status,200);
   const now=Date.now(),clock=t.mock.method(Date,'now',()=>now-60000);
   try{await request('c-noord');clock.mock.mockImplementation(()=>now);await request(other);}finally{clock.mock.restore();}
   await f.navigate('offers');
   const panel=f.page.locator('steel-workspace[view="offers"]'),rows=panel.locator('.offer-open-row');
   await rows.first().getByRole('link').waitFor();
   assert.equal(await panel.locator('[name=chooseCompany]').count(),0);
   if(role==='hoofdbeheerder'){
    assert.equal(await f.page.locator('#company-switch').count(),0);
    assert.equal(await rows.count(),2);
    await rows.first().getByRole('link').click();
    assert.ok((await panel.getByRole('dialog').innerText()).includes(f.otherCompany.name));
   }else{
    assert.equal(await rows.count(),1);
    await rows.first().getByRole('link').click();
    assert.ok(!(await panel.getByRole('dialog').innerText()).includes(f.otherCompany.name));
   }
  }
 });

 await t.test('DV-dossier opslaan en het overzicht zoeken, sorteren en compact weergeven',async t=>{
  const f=await fixture(t,{mobile:true});
  await f.navigate('offers');
  const panel=f.page.locator('steel-workspace[view="offers"]');
  await panel.getByRole('button',{name:'Nieuwe offerte'}).click();
  const dialog=panel.getByRole('dialog');
  await dialog.getByLabel('Offertesoort').selectOption('DV');
  await dialog.getByLabel('Projectnaam').fill('Test Havenkwartier');
  await dialog.getByLabel('Bedrijf (klant)').fill('Test Bouwgroep');
  await dialog.getByLabel('Contactdatum').fill('2026-12-01');
  await dialog.getByLabel('Kans',{exact:true}).selectOption('hoog');
  await dialog.getByLabel('Aanbesteding / opdracht').selectOption('opdracht');
  await dialog.getByLabel('Offertebedrag (€)').fill('28600');
  await dialog.getByRole('button',{name:'Offerte opslaan',exact:true}).click();
  await dialog.getByRole('heading',{name:'Test Havenkwartier'}).waitFor();
  await dialog.getByRole('button',{name:'Wijzigen',exact:true}).click();
  await dialog.getByLabel('Naam',{exact:true}).fill('Test Contact');
  await dialog.getByLabel('E-mail',{exact:true}).fill('contact@example.test');
  await dialog.getByRole('button',{name:'Toepassen'}).click();
  await dialog.locator('[data-contact-type="note"]').click();
  await dialog.locator('[data-contact-note]').fill('Maandag bellen');
  await dialog.getByRole('button',{name:'Opslaan',exact:true}).click();
  await dialog.locator('[data-offers-message].is-saved').filter({hasText:'Opgeslagen'}).waitFor();
  await dialog.getByRole('button',{name:'Sluiten',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await panel.locator('tbody a').first().click();
  assert.equal(await dialog.getByRole('link',{name:'contact@example.test'}).getAttribute('href'),'mailto:contact@example.test');
  await dialog.locator('[data-history]').getByText('Maandag bellen',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Sluiten',exact:true}).click();
  await panel.getByRole('button',{name:'DV 1',exact:true}).click();
  await panel.getByRole('searchbox').fill('bouwgroep');
  assert.equal(await panel.locator('.offer-open-row').count(),1);
  await panel.locator('tbody').getByText('Test Havenkwartier',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Compact',exact:true}).click();
  assert.equal(await panel.locator('.offers-table-frame').getAttribute('data-density'),'compact');
  await panel.getByRole('button',{name:'Offertebedrag',exact:true}).click();
  assert.equal(await panel.getByRole('columnheader',{name:'Offertebedrag'}).getAttribute('aria-sort'),'descending');
  assert.ok(await panel.locator('.offers-scroll').evaluate(el=>el.scrollWidth>el.clientWidth));
  assert.ok(await f.page.evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth));
  await panel.locator('tbody a').click();
  await dialog.getByRole('button',{name:'Offerte niet gekregen'}).click();
  const loss=panel.locator('.offer-loss');
  const report=loss.getByRole('button',{name:'Melden als niet gekregen'});
  assert.equal(await report.isDisabled(),true);
  await loss.getByLabel('Reden',{exact:true}).selectOption('Andere reden');
  assert.equal(await report.isDisabled(),true);
  await loss.getByLabel('Andere reden of toelichting').fill('Uitgesteld tot volgend jaar');
  await report.click();
  await dialog.getByText('Niet gekregen · Uitgesteld tot volgend jaar',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Sluiten',exact:true}).click();
  await panel.getByText('Geen offertes gevonden met deze filters.',{exact:true}).waitFor();
  await f.navigate('archive');
  const archive=f.page.locator('steel-workspace[view="archive"]');
  await archive.locator('select[name=offerReasonFilter]').selectOption('Andere reden');
  const lostRow=archive.locator('tbody tr').filter({hasText:'Test Havenkwartier'});
  await lostRow.getByText('Andere reden',{exact:true}).waitFor();
  await lostRow.getByText('Uitgesteld tot volgend jaar',{exact:true}).waitFor();
  assert.equal(await archive.locator('[name=offerRequestFilter]').count(),0);
  await archive.getByRole('button',{name:'Afgeronde projecten',exact:true}).click();
  await archive.getByText('Er zijn nog geen afgeronde projecten.',{exact:true}).waitFor();
  await archive.getByRole('button',{name:'Offertes niet gekregen',exact:true}).click();
  await lostRow.waitFor();
  await lostRow.locator('[data-offer-open]').first().click();
  f.page.once('dialog',prompt=>prompt.accept());
  await archive.getByRole('button',{name:'Terugzetten naar Offertes'}).click();
  await lostRow.waitFor({state:'detached'});
  await f.navigate('offers');
  await panel.locator('tbody').getByText('Test Havenkwartier',{exact:true}).waitFor();
  await panel.getByRole('searchbox').fill('onbekende zoekterm');
  await panel.getByText('Geen offertes gevonden met deze filters.',{exact:true}).waitFor();
  assert.deepEqual(f.errors,[]);
 });

 await t.test('beheer voegt een klantveld toe en de gebruiker slaat een klant en contactpersoon op',async t=>{
  const f=await fixture(t,{mobile:true});
  await f.navigate('customer-fields');
  await f.page.getByRole('button',{name:'Veld toevoegen',exact:true}).click();
  const fields=f.page.getByRole('dialog',{name:'Veld toevoegen'});
  await fields.getByLabel(/Veldnaam/).fill('Klantreferentie');
  await fields.getByRole('button',{name:'Veld opslaan'}).click();
  await f.page.getByText('Klantvelden bijgewerkt.',{exact:true}).waitFor();
  await f.navigate('customers');
  await f.page.getByRole('button',{name:'Nieuwe klant',exact:true}).click();
  const dialog=f.page.getByRole('dialog');
  assert.equal(await dialog.getByLabel(/Werkbedrijf/).count(),0);
  for(const [label,value] of [
   ['Bedrijfsnaam','Proefklant Noord'],['Straat en huisnummer','Dorpsstraat 8'],['Postcode','1234 AB'],
   ['Plaats','Utrecht'],['Algemeen telefoonnummer','0318 51 01 07'],['Algemeen e-mailadres','info@example.test'],['Klantreferentie','AC-124'],
  ])await dialog.getByLabel(new RegExp(label)).fill(value);
  await dialog.getByRole('button',{name:'Klant opslaan'}).click();
  await dialog.getByRole('heading',{name:'Proefklant Noord'}).waitFor();
  await dialog.getByRole('button',{name:'Contactpersoon toevoegen'}).click();
  const salutation=dialog.getByLabel(/Aanhef/);
  assert.deepEqual(await salutation.locator('option').allTextContents(),['Kies een optie','Dhr.','Mevr.']);
  await salutation.selectOption('dhr');
  await dialog.getByLabel(/Voornaam/).fill('Sam');
  await dialog.getByLabel(/Achternaam/).fill('Proef');
  await dialog.locator('[data-contact-form]').getByLabel(/E-mailadres/).fill('sam@example.test');
  await dialog.getByRole('button',{name:'Contactpersoon opslaan'}).click();
  await dialog.getByText('Sam Proef',{exact:true}).waitFor();
  await f.tick();
  await dialog.getByText('Sam Proef',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Klaar',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await f.page.getByRole('cell',{name:'AC-124',exact:true}).waitFor();
  await f.page.getByRole('button',{name:'Proefklant Noord',exact:true}).click();
  f.page.once('dialog',confirmation=>confirmation.accept());
  await dialog.getByRole('button',{name:'Verwijder Sam Proef',exact:true}).click();
  await dialog.getByText('Contactpersoon verwijderd.',{exact:true}).waitFor();
  f.page.once('dialog',confirmation=>confirmation.accept());
  await dialog.getByRole('button',{name:'Klant verwijderen',exact:true}).click();
  await f.page.getByText('Klant verwijderd.',{exact:true}).waitFor();
  assert.ok(await f.page.evaluate(()=>document.documentElement.scrollWidth===document.documentElement.clientWidth));
  assert.deepEqual(f.errors,[]);
 });

 await t.test('klantenbestand opent een overeenkomende klant of contactpersoon vanuit de waarschuwing',async t=>{
  const f=await fixture(t);
  const post=(path,values)=>f.dispatch(path,{method:'POST',headers:f.owner.headers,body:{values}});
  const result=await post('/api/customers',{name:'Bestaand Bouwbedrijf',phone:'0318510107',streetAndNumber:'Dorpsstraat 8',postalCode:'1234 AB',city:'Utrecht',country:'Nederland',email:'info@example.test'});
  assert.equal(result.status,200);
  const {customer}=result.json();
  const saved=await post(`/api/customers/${customer.id}/contacts`,{role:'calculator',salutation:'dhr',firstName:'Sam',lastName:'Proef',email:'sam@example.test'});
  assert.equal(saved.status,200);
  await f.navigate('customers');
  await f.page.getByRole('button',{name:'Nieuwe klant',exact:true}).click();
  const dialog=f.page.getByRole('dialog');
  for(const [label,value] of [
   ['Bedrijfsnaam','Nieuwe Klant'],['Straat en huisnummer','dorpsstraat 8'],['Postcode','1234ab'],
   ['Plaats','Utrecht'],['Algemeen telefoonnummer','0318 51 01 07'],['Algemeen e-mailadres','nieuw@example.test'],
  ])await dialog.getByLabel(new RegExp(label)).fill(value);
  await dialog.getByRole('button',{name:'Klant opslaan',exact:true}).click();
  await dialog.getByText('Er bestaat al een klant op dit adres. Bedoel je deze klant?',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Open Bestaand Bouwbedrijf'}).click();
  await dialog.getByRole('heading',{name:'Bestaand Bouwbedrijf'}).waitFor();
  await dialog.getByRole('button',{name:'Contactpersoon toevoegen'}).click();
  const contact=dialog.locator('[data-contact-form]');
  await contact.getByLabel(/Aanhef/).selectOption('dhr');
  await contact.getByLabel(/Voornaam/).fill('sam');
  await contact.getByLabel(/Achternaam/).fill('PROEF');
  await contact.getByLabel(/E-mailadres/).fill('nieuw@example.test');
  await contact.getByRole('button',{name:'Contactpersoon opslaan',exact:true}).click();
  await contact.getByText('Er bestaat al een contactpersoon met deze naam bij dit klantbedrijf. Bedoel je deze contactpersoon?',{exact:true}).waitFor();
  await contact.getByRole('button',{name:'Open Sam Proef'}).click();
  await contact.getByRole('heading',{name:'Contactpersoon wijzigen'}).waitFor();
  assert.equal(await contact.getByLabel(/E-mailadres/).inputValue(),'sam@example.test');
  assert.equal(await dialog.locator('.customer-contacts li').count(),1);
  assert.equal(await f.page.getByRole('table').getByRole('row').count(),2);
  assert.deepEqual(f.errors,[]);
 });

 await t.test('klantenbeheer laat functieopties bekijken, hernoemen en toevoegen',async t=>{
  const f=await fixture(t);
  await f.navigate('customer-fields');
  await f.page.getByRole('button',{name:'Contactpersonen',exact:true}).click();
  await f.page.getByText('Calculator · Projectleider · Werkvoorbereider · Onbekend',{exact:true}).waitFor();
  await f.page.getByRole('button',{name:'Wijzig veld Functie'}).click();
  const dialog=f.page.getByRole('dialog',{name:'Veld wijzigen'});
  await dialog.getByLabel('Keuze 1',{exact:true}).fill('Technisch calculator');
  await dialog.getByRole('button',{name:'Keuze toevoegen',exact:true}).click();
  await dialog.getByLabel('Keuze 5',{exact:true}).fill('Inspecteur');
  await dialog.getByRole('button',{name:'Veld opslaan'}).click();
  await f.page.getByText('Technisch calculator · Projectleider · Werkvoorbereider · Onbekend · Inspecteur',{exact:true}).waitFor();
  await f.page.reload();
  await f.page.getByRole('button',{name:'Contactpersonen',exact:true}).click();
  await f.page.getByText('Technisch calculator · Projectleider · Werkvoorbereider · Onbekend · Inspecteur',{exact:true}).waitFor();
  assert.deepEqual(f.errors,[]);
 });

 await t.test('klant- en contactvelden blijven uitgelijnd op desktop en mobiel',async t=>{
  for(const mobile of [false,true]){
   const f=await fixture(t,{mobile});
   const status=await f.dispatch('/api/customer-fields',{method:'POST',headers:f.owner.headers,body:{
    action:'save',scope:'customer',key:'kvk',label:'Handelsregisternummer voor internationale projectadministratie',required:false,
   }});
   assert.equal(status.status,200);
   await f.navigate('customers');
   await f.page.getByRole('button',{name:'Nieuwe klant',exact:true}).click();
   const dialog=f.page.getByRole('dialog');
   async function assertGrid(selector){
    const bounds=await dialog.locator(selector+' .customer-field-grid > .field').evaluateAll(fields=>fields.map(field=>{
     const label=field.querySelector('span').getBoundingClientRect();
     const control=field.querySelector('input,select,textarea').getBoundingClientRect();
     return {labelTop:label.top,top:control.top,left:control.left,width:control.width};
    }));
    assert.ok(bounds.length>=6);
    if(mobile){
     for(let i=1;i<bounds.length;i++){
      assert.ok(Math.abs(bounds[i].left-bounds[0].left)<=1);
      assert.ok(bounds[i].top>bounds[i-1].top);
     }
    }else{
     for(let i=0;i+1<bounds.length;i+=2){
      const [left,right]=bounds.slice(i,i+2);
      assert.ok(Math.abs(left.labelTop-right.labelTop)<=1,JSON.stringify([left,right]));
      assert.ok(Math.abs(left.top-right.top)<=1,JSON.stringify([left,right]));
      assert.ok(Math.abs(left.width-right.width)<=1);
      assert.ok(left.left<right.left);
     }
    }
   }
   await assertGrid('[data-company-form]');
   for(const [label,value] of [
    ['Bedrijfsnaam','Test uitlijning'],['Straat en huisnummer','Dorpsstraat 8'],['Postcode','1234 AB'],
    ['Plaats','Utrecht'],['Algemeen telefoonnummer','0318 51 01 07'],['Algemeen e-mailadres','info@example.test'],
   ])await dialog.getByLabel(new RegExp(label)).fill(value);
   await dialog.getByRole('button',{name:'Klant opslaan'}).click();
   await dialog.getByRole('button',{name:'Contactpersoon toevoegen'}).click();
   await assertGrid('[data-contact-form]');
   assert.deepEqual(f.errors,[]);
  }
 });

 await t.test('artikelbestand DV laat artikelen zoeken, bijwerken en verwijderen en houdt de footer onderaan',async t=>{
  const f=await fixture(t,{mobile:true});
  await f.navigate('dv-products');
  const footer=f.page.locator('.page-footer-wrap');
  assert.ok(await footer.evaluate(node=>Math.abs(node.getBoundingClientRect().bottom-window.innerHeight)<=1));
  await f.page.getByRole('button',{name:'Nieuw artikel',exact:true}).click();
  const dialog=f.page.getByRole('dialog');
  await dialog.getByLabel(/Artikelnummer/).fill('DV-014');
  await dialog.getByLabel(/Artikelnaam/).fill('Brandmanchet');
  await dialog.getByLabel(/Eenheid/).fill('stuk');
  await dialog.getByLabel(/Inkoopprijs/).fill('12,30');
  await dialog.getByRole('button',{name:'Artikel opslaan',exact:true}).click();
  await f.page.getByRole('cell',{name:'Brandmanchet',exact:true}).waitFor();
  await f.page.getByRole('searchbox',{name:'Zoek een artikel'}).fill('dv-014');
  await f.page.getByRole('button',{name:'DV-014',exact:true}).click();
  await dialog.getByLabel(/Verkoopprijs/).fill('18,90');
  await dialog.getByRole('button',{name:'Artikel opslaan',exact:true}).click();
  await f.page.getByRole('cell',{name:/18,90/}).waitFor();
  await f.page.getByRole('button',{name:'DV-014',exact:true}).click();
  f.page.once('dialog',confirmation=>confirmation.accept());
  await dialog.getByRole('button',{name:'Artikel verwijderen',exact:true}).click();
  await f.page.getByText('Artikel verwijderd.',{exact:true}).waitFor();
  assert.equal(await f.page.getByRole('button',{name:'DV-014',exact:true}).count(),0);
  assert.deepEqual(f.errors,[]);
 });

 await t.test('menuvolgorde en menutoegang klappen onafhankelijk in zonder knoppen of wijzigingen te verliezen',async t=>{
  const f=await fixture(t);
  const order=f.page.locator('#navigation-order-form'),access=f.page.locator('#navigation-access-form');
  const toggleOrder=order.getByRole('button',{name:'Subsecties van Beheer',exact:true});
  const toggleAccess=access.getByRole('button',{name:'Subsecties van Beheer',exact:true});
  const group=order.locator('[data-nav-order-section="management"]');
  await toggleOrder.click();
  assert.equal(await toggleOrder.getAttribute('aria-expanded'),'false');
  assert.equal(await group.locator('[data-nav-order-item]').first().isVisible(),false);
  assert.equal(await group.getByRole('button',{name:'Beheer omhoog verplaatsen'}).isVisible(),true);
  await group.getByRole('button',{name:'Beheer omhoog verplaatsen'}).click();
  assert.equal(await toggleOrder.getAttribute('aria-expanded'),'false');
  assert.equal(await toggleAccess.getAttribute('aria-expanded'),'true');
  const permission=access.locator('[name=logbook]');
  await permission.check();
  await toggleAccess.click();
  assert.equal(await permission.isVisible(),false);
  await toggleAccess.click();
  assert.equal(await permission.isChecked(),true);
  assert.deepEqual(f.errors,[]);
 });

 await t.test('hoofdbeheer kan een account na bevestiging verwijderen en de historie blijft zichtbaar',async t=>{
  const f=await fixture(t),cid='c-noord',user=f.seller.user;
  await f.action('note.add',{leadId:f.lead.id,text:'Historische notitie'},cid,f.seller);
  await f.action('call.record',{leadId:f.lead.id},cid,f.seller);
  const payload={userId:user.id,confirmed:true};
  assert.equal((await f.requestAction('user.delete',payload,cid,f.manager)).status,403);
  assert.equal((await f.requestAction('user.delete',{userId:user.id})).status,400);
  assert.equal((await f.requestAction('user.delete',{userId:f.owner.user.id,confirmed:true})).status,403);
  await f.navigate('users');
  const account=f.page.locator('[data-up-open="'+user.id+'"]');
  await account.click();
  const remove=f.page.locator('[data-action="delete-user"][data-id="'+user.id+'"]');
  await remove.click();
  await f.page.getByRole('button',{name:'Annuleren',exact:true}).click();
  assert.ok((await f.snapshot()).users.some(u=>u.id===user.id));
  await remove.click();await f.page.getByRole('button',{name:'Gebruiker verwijderen',exact:true}).click();
  await account.waitFor({state:'detached'});
  const s=await f.snapshot();
  assert.ok(!s.users.some(u=>u.id===user.id));
  assert.ok(s.callLog.some(c=>c.userId===user.id&&c.userName===user.name));
  assert.ok(s.workspaces[cid][f.lead.id].notes.some(n=>n.authorId===user.id&&n.authorName===user.name));
  assert.equal((await f.dispatch('/api/session',{headers:f.seller.headers})).json().authenticated,false);
  assert.equal((await f.dispatch('/api/auth/login',{method:'POST',body:{email:user.email,password}})).status,401);
  assert.equal((await f.requestAction('invitation.create',{name:user.name,email:user.email,companyId:cid,role:'verkoper'})).status,200);
 });

 await t.test('the chief can reorder sections and children, and the saved order survives reload',async t=>{
  const f=await fixture(t);assert.deepEqual(await sections(f.page),['home','calls','sales','nieuw','calculator','offers','projects','onderhoud','uren','management']);
  await f.page.locator('[data-action="navigation-move-section"][data-id="calculator"][data-value="up"]').click();
  assert.deepEqual(await draftSections(f.page),['home','calls','sales','calculator','nieuw','offers','projects','onderhoud','uren','management']);
  await f.page.locator('[data-action="navigation-move-item"][data-id="callbacks"][data-value="up"]').click();
  assert.deepEqual((await draftItems(f.page,'sales')).slice(0,4),['leads','callbacks','kanban','feed']);
  assert.deepEqual(await sections(f.page),['home','calls','sales','nieuw','calculator','offers','projects','onderhoud','uren','management'],'draft movement must wait for Save');
  await f.page.locator('#navigation-order-form [type="submit"]').click();
  await f.page.waitForFunction(()=>document.querySelectorAll('#dashboard-sidebar [data-nav-section]')[3]?.dataset.navSection==='calculator');
  await f.page.reload();await f.page.locator('#navigation-order-form').waitFor({state:'visible'});
  assert.deepEqual(await sections(f.page),['home','calls','sales','calculator','nieuw','offers','projects','onderhoud','uren','management']);
  assert.deepEqual((await draftItems(f.page,'sales')).slice(0,4),['leads','callbacks','kanban','feed']);
  const state=await f.snapshot();assert.deepEqual(state.settings.navigationOrder.sections,['home','calls','sales','calculator','nieuw','offers','projects','onderhoud','uren','management']);assert.deepEqual(state.settings.navigationOrder.items.sales.slice(0,4),['leads','callbacks','kanban','feed']);assert.deepEqual(f.errors,[]);
 });

 await t.test('automatic refresh preserves a menu draft, and defaults apply only after saving',async t=>{
  const f=await fixture(t);
  await f.page.locator('[data-action="navigation-move-section"][data-id="sales"][data-value="down"]').click();
  await f.tick();assert.deepEqual(await draftSections(f.page),['home','calls','nieuw','sales','calculator','offers','projects','onderhoud','uren','management']);
  await f.page.locator('#navigation-order-form [type="submit"]').click();await f.page.waitForFunction(()=>document.querySelectorAll('#dashboard-sidebar [data-nav-section]')[2]?.dataset.navSection==='nieuw');
  await f.page.locator('[data-action="navigation-defaults"]').click();assert.deepEqual(await draftSections(f.page),['home','calls','sales','nieuw','calculator','offers','projects','onderhoud','uren','management']);assert.deepEqual(await sections(f.page),['home','calls','nieuw','sales','calculator','offers','projects','onderhoud','uren','management']);
  await f.page.locator('#navigation-order-form [type="submit"]').click();await f.page.waitForFunction(()=>document.querySelectorAll('#dashboard-sidebar [data-nav-section]')[2]?.dataset.navSection==='sales');assert.deepEqual(f.errors,[]);
 });

 await t.test('all existing routes can be configured individually for a seller without changing the role',async t=>{
  const f=await fixture(t);await f.page.locator('#navigation-access-form [data-menu-user]').selectOption(f.seller.user.id);
  const available=await f.page.locator('#navigation-access-form [data-menu-permission]').evaluateAll(nodes=>nodes.map(node=>node.name).sort());assert.deepEqual(available,[...routeIds].sort());
  assert.equal(await f.page.locator('#navigation-access-form [data-menu-user] option[value="u-admin"]').count(),0,'the owner remains protected');
  await editPermissions(f,f.seller.user.id,{...permissions(true),leads:false});
  const state=await f.snapshot(),saved=state.users.find(user=>user.id===f.seller.user.id);assert.equal(saved.role,'verkoper');assert.equal(saved.companyId,'c-noord');assert.equal(saved.menuAccess.calculator,true);assert.equal(saved.menuAccess.leads,false);assert.equal(saved.menuAccess['all-companies'],true);
  assert.equal(state.users.find(user=>user.id===f.colleague.user.id).menuAccess?.leads,undefined,'another account is not changed');assert.deepEqual(f.errors,[]);
 });

 await t.test('a failed settings save preserves the chosen menu order and user permissions for a successful retry',async t=>{
  const f=await fixture(t);let failType='navigation.update';
  await f.page.route('**/api/action',async intercepted=>{const payload=intercepted.request().postDataJSON();if(payload?.type===failType)return intercepted.fulfill({status:503,headers:{'content-type':'application/json'},body:JSON.stringify({error:'Testverbinding onderbroken. Probeer opnieuw.'})});return intercepted.fallback();});
  await f.page.locator('[data-action="navigation-move-section"][data-id="sales"][data-value="down"]').click();
  await f.page.locator('#navigation-order-form [type="submit"]').click();await f.page.locator('#navigation-order-form .auth-error:not([hidden])').waitFor({state:'visible'});
  assert.deepEqual(await draftSections(f.page),['home','calls','nieuw','sales','calculator','offers','projects','onderhoud','uren','management']);assert.deepEqual(await sections(f.page),['home','calls','sales','nieuw','calculator','offers','projects','onderhoud','uren','management']);
  failType='';await f.page.locator('#navigation-order-form [type="submit"]').click();await f.page.waitForFunction(()=>document.querySelectorAll('#dashboard-sidebar [data-nav-section]')[2]?.dataset.navSection==='nieuw');
  failType='user.menu-access';await f.page.locator('#navigation-access-form [data-menu-user]').selectOption(f.seller.user.id);await f.page.locator('#navigation-access-form [data-menu-permission][name="calls"]').uncheck();
  await f.page.locator('#navigation-access-form [type="submit"]').click();await f.page.locator('#navigation-access-form .auth-error:not([hidden])').waitFor({state:'visible'});
  assert.equal(await f.page.locator('#navigation-access-form [data-menu-permission][name="calls"]').isChecked(),false);assert.equal((await f.snapshot()).users.find(user=>user.id===f.seller.user.id).menuAccess?.calls,undefined);
  failType='';await f.page.locator('#navigation-access-form [type="submit"]').click();await f.page.waitForFunction(()=>document.querySelector('#navigation-access-form .auth-error')?.hidden===true);
  assert.equal((await f.snapshot()).users.find(user=>user.id===f.seller.user.id).menuAccess.calls,false);assert.deepEqual(f.errors,[]);
 });

 await t.test('granted seller routes stay within the own company while disabled routes cannot open directly',async t=>{
  const f=await fixture(t,{role:'verkoper'});
  await f.action('settings.update',{cooldownHours:0});
  await f.action('call.record',{leadId:f.lead.id},'c-noord',f.seller);await f.action('note.add',{leadId:f.lead.id,text:'Noord eigen gespreksnotitie'},'c-noord',f.seller);
  await f.action('call.record',{leadId:f.lead.id},f.otherCompany.id,f.foreign);await f.action('note.add',{leadId:f.lead.id,text:'Zuid eigen vertrouwelijke notitie'},f.otherCompany.id,f.foreign);
  await f.action('user.menu-access',{userId:f.seller.user.id,permissions:{...permissions(true),leads:false}});await f.page.reload();await f.page.locator('#main h1').waitFor({state:'visible'});
  assert.equal(await f.page.locator('#dashboard-sidebar .nav-item[data-route="leads"]').count(),0);
  for(const route of ['seller-overview','all-companies','reports','logbook','team']){
   await f.navigate(route);assert.doesNotMatch(await f.page.locator('#main h1').innerText(),/geen toegang/i,route);await assertNoForeign(f);
  }
  await f.navigate('leads');assert.match(await f.page.locator('#main').innerText(),/geen toegang|geen toegang tot/i);assert.equal(await f.page.locator('[data-action="open-lead"]').count(),0);
  await f.navigate('calculator');assert.equal(await f.page.locator('ms-calculator').count(),1,'Calculator can be granted without a chief role');
  const state=await f.snapshot(f.seller);assert.deepEqual(state.companies.map(company=>company.id),['c-noord']);assert.equal(state.users.some(user=>user.id===f.foreign.user.id),false);assert.equal(state.users.find(user=>user.id===f.seller.user.id).role,'verkoper');assert.deepEqual(f.errors,[]);
 });

 await t.test('a granted deleted-leads page shows only archived projects with own company history',async t=>{
  const f=await fixture(t,{role:'verkoper'});
  const foreignLead=(await f.action('lead.create',{title:'Uitsluitend Zuid archiefproject',organization:'Archief Aannemer',city:'Breda',source:'bouw',contact:'Testcontact',phone:'076-2222222',email:'archive@example.test',description:'Synthetische gegevens.'},f.otherCompany.id)).result.lead;
  await f.action('note.add',{leadId:f.lead.id,text:'Eigen historie voor archief'},'c-noord',f.seller);
  await f.action('lead.delete',{leadId:f.lead.id,confirmed:true,reason:'Eigen archiefreden'});await f.action('lead.delete',{leadId:foreignLead.id,confirmed:true,reason:'Verborgen Zuid archiefreden'});
  await f.action('user.menu-access',{userId:f.seller.user.id,permissions:{'deleted-leads':true}});await f.tick();await f.navigate('deleted-leads');
  const text=await f.page.locator('#main').innerText(),ownState=await f.snapshot(f.seller);assert.ok(text.includes(f.lead.title),JSON.stringify({text,archived:ownState.archivedLeads,account:ownState.users.find(user=>user.id===f.seller.user.id)}));assert.ok(text.includes('Eigen archiefreden'));assert.equal(text.includes(foreignLead.title),false);assert.equal(text.includes('Verborgen Zuid archiefreden'),false);
  assert.equal(await f.page.locator('[data-action="delete-lead"]').count(),0);assert.deepEqual(f.errors,[]);
 });

 await t.test('revoking the lead routes while a seller edits a lead clears private overlays on refresh',async t=>{
  const f=await fixture(t,{role:'verkoper'});await f.navigate('leads');await f.page.locator('#main [data-action="open-lead"][data-id="'+f.lead.id+'"]').first().click();await f.page.locator('.workbook-drawer').waitFor({state:'visible'});
  const settingsOnly=permissions(false);settingsOnly.settings=true;await f.action('user.menu-access',{userId:f.seller.user.id,permissions:settingsOnly});await f.tick();
  await f.page.locator('.workbook-drawer').waitFor({state:'hidden'});assert.equal(await f.page.locator('body.overlay-open').count(),0);await f.page.keyboard.press('Tab');assert.equal(await f.page.locator('#dashboard-sidebar .nav-item[data-route="leads"]').count(),0);assert.deepEqual(f.errors,[]);
 });

 for(const role of ['verkoper','bedrijfsbeheerder'])await t.test(role+' has no menu-administration controls even with settings read access',async t=>{
  const f=await fixture(t,{role});await f.action('user.menu-access',{userId:f.current.user.id,permissions:{settings:true}});await f.page.reload();await f.page.locator('#main h1').waitFor({state:'visible'});
  assert.equal(await f.page.locator('#navigation-order-form,#navigation-access-form').count(),0);
  assert.equal((await f.requestAction('navigation.update',{order:{sections:['calculator','management','sales','uren'],items:{}}},'c-noord',f.current)).status,403);
  assert.equal((await f.requestAction('user.menu-access',{userId:f.colleague.user.id,permissions:{calculator:true}},'c-noord',f.current)).status,403);assert.deepEqual(f.errors,[]);
 });

 await t.test('menu settings and movement controls fit a phone and remain keyboard reachable',async t=>{
  const f=await fixture(t,{mobile:true});await f.page.locator('#navigation-order-form').waitFor({state:'visible'});
  assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth),390);
  const button=f.page.locator('[data-action="navigation-move-section"][data-id="sales"][data-value="down"]');await button.focus();await f.page.keyboard.press('Enter');assert.deepEqual(await draftSections(f.page),['home','calls','nieuw','sales','calculator','offers','projects','onderhoud','uren','management']);
  await f.page.locator('#navigation-order-form [type="submit"]').click();await f.page.waitForFunction(()=>document.querySelectorAll('#dashboard-sidebar [data-nav-section]')[2]?.dataset.navSection==='nieuw');assert.equal(await f.page.evaluate(()=>document.documentElement.scrollWidth),390);assert.deepEqual(f.errors,[]);
 });
});
