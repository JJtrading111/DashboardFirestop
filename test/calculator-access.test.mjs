import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';

const origin='https://calculator.example.test';
const email='calculator-owner@example.test',password='Calculator-test-password-2026!';
let chromium;
try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{}
const executablePath=process.env.PRESENTATION_TEST_BROWSER_PATH||[
 'C:/Program Files/Google/Chrome/Application/chrome.exe',
 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',chromium?.executablePath()
].find(value=>value&&existsSync(value));

async function fixture(t){
 const app=createApp({dataDir:':memory:',publicOrigin:origin,publicOriginAliases:'',secureCookies:false,
  adminEmail:email,adminName:'Hoofdbeheerder',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false});
 t.after(()=>app.close());

 async function request(path,{method='GET',headers={},body,bytes}={}){
  const req=Object.assign(Readable.from(bytes?[bytes]:body?[Buffer.from(JSON.stringify(body))]:[]),{
   url:path,method,socket:{remoteAddress:'127.0.0.1'},
   headers:{host:new URL(origin).host,origin,'content-type':'application/json',...headers}
  });
  const res={headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=String(value);},
   writeHead(status,headers={}){this.status=status;this.headersSent=true;for(const [name,value] of Object.entries(headers))this.setHeader(name,value);},
   end(value){this.bytes=value===undefined?Buffer.alloc(0):Buffer.from(value);}};
  await app.handler(req,res);
  return{status:res.status,headers:res.headers,body:res.bytes,json:()=>JSON.parse(res.bytes.toString())};
 }

 const authHeaders=response=>{
  assert.equal(response.status,200);
  return{cookie:response.headers['set-cookie'].split(';')[0],'x-csrf-token':response.json().csrfToken};
 };
 const owner=authHeaders(await request('/api/auth/login',{method:'POST',body:{email,password}}));
 async function invite(role){
  const invitation=await request('/api/action',{method:'POST',headers:owner,body:{
   type:'invitation.create',companyId:'c-noord',
   payload:{role,companyId:'c-noord',name:role,email:role+'@example.test'}
  }});
  assert.equal(invitation.status,200);
  const {token}=invitation.json().result;
  return authHeaders(await request('/api/auth/activate',{method:'POST',body:{token,name:role,password}}));
 }
 return {request,owner,manager:await invite('bedrijfsbeheerder'),seller:await invite('verkoper')};
}

test('calculator content requires an active administrator session',async t=>{
 const f=await fixture(t);
 const guest=await f.request('/api/calculator');
 assert.equal(guest.status,401);
 const seller=await f.request('/api/calculator?role=hoofdbeheerder',{headers:f.seller});
 assert.equal(seller.status,403);
 assert.equal((await f.request('/api/calculator',{headers:f.manager})).status,403);
 for(const headers of [f.owner]){
  const response=await f.request('/api/calculator',{headers});
  assert.equal(response.status,200);
  assert.equal(response.headers['cache-control'],'no-store');
  assert.ok(response.json().users.some(u=>u.role==='Beheerder'));
 }
 const logout=await f.request('/api/auth/logout',{method:'POST',headers:f.owner});
 assert.equal(logout.status,200);
 assert.equal((await f.request('/api/calculator',{headers:f.owner})).status,401);
});

test('polling does not extend calculator access, but a user action does',async t=>{
 const f=await fixture(t),start=Date.now();
 let now=start;
 t.mock.method(Date,'now',()=>now);
 const read=()=>f.request('/api/calculator',{headers:f.owner});
 const touch=headers=>f.request('/api/calculator/activity',{method:'POST',headers,body:{}});
 assert.equal((await read()).status,200);
 now+=45*60000;
 assert.equal((await touch({cookie:f.owner.cookie})).status,403);
 assert.equal((await touch(f.seller)).status,403);
 assert.equal((await touch(f.owner)).status,200);
 now+=59*60000;
 assert.equal((await read()).status,200);
 now+=60000;
 assert.equal((await read()).status,401);
 assert.equal((await touch(f.owner)).status,401);
});

test('calculator navigation and direct links respect the signed-in role',{
 skip:!chromium||!executablePath?'Install scraper dependencies and a Chromium browser to run calculator DOM checks':false
},async t=>{
 const f=await fixture(t);
 const browser=await chromium.launch({headless:true,executablePath});
 t.after(()=>browser.close());
 for(const account of ['owner','manager','seller','guest']){
  const context=await browser.newContext();
  try{
   if(f[account])await context.addCookies([{url:origin,name:'bouw_session',value:f[account].cookie.slice('bouw_session='.length)}]);
   const page=await context.newPage(),errors=[];
   let calculatorRequests=0;
   page.on('pageerror',error=>errors.push(error.message));
   await page.route('**/*',async intercepted=>{
    const request=intercepted.request(),url=new URL(request.url());
    if(url.origin!==origin)return intercepted.abort();
    if(url.pathname==='/api/calculator')calculatorRequests++;
    const response=await f.request(url.pathname+url.search,{
     method:request.method(),headers:await request.allHeaders(),bytes:request.postDataBuffer()
    });
    await intercepted.fulfill({status:response.status,headers:response.headers,body:response.body});
   });
   const navigation=page.getByRole('navigation',{name:'Beheer'}).getByRole('button',{name:'Calculator',exact:true});
   if(account==='guest'){
    await page.goto(origin+'/#calculator');
    await page.locator('#login-form').waitFor({state:'visible'});
   }else{
    await page.goto(origin+'/#dashboard');
    await page.getByRole('navigation',{name:'Beheer'}).waitFor({state:'visible'});
    if(account==='seller'||account==='manager'){
     assert.equal(await navigation.count(),0);
     await page.goto(origin+'/#calculator');
     await page.getByRole('heading',{name:'Geen toegang'}).waitFor({state:'visible'});
    }else{
     await navigation.click();
     assert.equal(new URL(page.url()).hash,'#calculator');
     await page.getByRole('heading',{name:'Calculator',exact:true}).waitFor({state:'visible'});
     await page.getByRole('heading',{name:'Gebruikers en bedrijven'}).waitFor({state:'visible'});
     await page.reload();
     await page.getByRole('heading',{name:'Gebruikers en bedrijven'}).waitFor({state:'visible'});
     assert.equal(calculatorRequests,2);
    }
   }
   if(account!=='owner')assert.equal(calculatorRequests,0);
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
});
test('catalogusontwerp is alleen voor hoofdbeheerder en de conceptworkflow werkt',async t=>{
 const f=await fixture(t),path='/api/calculator/ontwerp';
 assert.equal((await f.request(path)).status,401);
 for(const headers of [f.seller,f.manager])assert.equal((await f.request(path,{headers})).status,403);
 const response=await f.request(path,{headers:f.owner});assert.equal(response.status,200);
 assert.match(response.headers['content-security-policy'],/sha256-/);
 if(!chromium||!executablePath)return;
 const browser=await chromium.launch({executablePath,headless:true});t.after(()=>browser.close());
 const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route(origin+'/**',r=>r.fulfill({status:200,headers:response.headers,body:response.body}));
 await page.goto(origin+path);
 const menu=page.locator('#zijbalk a');assert.equal(await menu.count(),25);
 for(const a of await menu.all()){await a.click();await page.locator('h1').waitFor();}
 await menu.filter({hasText:'Product toevoegen'}).click();
 await page.getByLabel('Productnaam').fill('Testplaat');await page.getByRole('button',{name:'Volgende'}).click();
 await page.getByLabel('Eenheid').fill('m²');await page.getByLabel('Toepassing').fill('Test');
 await page.getByRole('button',{name:'Volgende'}).click();await page.getByRole('button',{name:'Opslaan in concept'}).click();
 await page.getByRole('cell',{name:'Testplaat'}).waitFor();
 await menu.filter({hasText:'Controle'}).click();await page.getByRole('button',{name:'Controle uitvoeren'}).click();
 await menu.filter({hasText:'Versies'}).click();await page.getByRole('button',{name:'Concept publiceren'}).click();
 await page.getByText('Actief · v2',{exact:true}).waitFor();
 await menu.getByText('Nieuw project',{exact:true}).click();
 await page.getByLabel('Projectnaam').fill('Fase twee');
 await page.getByLabel('Bouwadres').fill('Testadres');
 await page.getByRole('button',{name:'Volgende'}).click();
 await page.getByRole('button',{name:'Volgende'}).click();
 await page.getByRole('button',{name:'Project aanmaken'}).click();
 await page.getByText('Catalogus v2 · vastgezet').waitFor();
 await menu.getByText('Tekening & objecten',{exact:true}).click();
 await page.locator('[data-board]').click({position:{x:35,y:35}});
 await menu.getByText('Objectenlijst',{exact:true}).click();
 await page.getByText('15 mm · R-1').waitFor();
 await menu.getByText('Calculatie & export',{exact:true}).click();
 await page.getByRole('button',{name:'Export',exact:true}).click();
 await page.getByLabel('Document').selectOption('Offerte');
 await page.getByRole('button',{name:'Offerte opmaken'}).click();
 await page.getByRole('heading',{name:'Voorbeeldofferte · Fase twee'}).waitFor();
 
 await menu.getByText('Gebruikers & rollen',{exact:true}).click();
 await page.getByLabel('Naam',{exact:true}).fill('Voorbeeldcollega');
 await page.getByLabel('E-mail',{exact:true}).fill('collega@example.test');
 await page.getByLabel('Publicatierecht voor calculator').check();
 await page.getByRole('button',{name:'Voorbeelduitnodiging aanmaken'}).click();
 await page.getByRole('row',{name:/Voorbeeldcollega.*Calculator.*Ja/}).waitFor();
 await page.getByRole('button',{name:'Wijzigen',exact:true}).click();
 await page.getByLabel('Rol',{exact:true}).selectOption('Alleen lezen');
 await page.getByRole('button',{name:'Wijzigingen opslaan'}).click();
 await page.getByRole('row',{name:/Voorbeeldcollega.*Alleen lezen.*Nee/}).waitFor();
 await menu.getByText('Bedrijf & account').click();
 await page.getByLabel('Bedrijfsnaam').fill('Testbedrijf');
 await page.getByRole('button',{name:'Bedrijfsgegevens opslaan'}).click();
 await menu.getByText('Offertes',{exact:true}).click();
 await page.getByRole('button',{name:'Offerte voor Fase twee'}).click();
 await page.getByLabel('Bedrijfsgegevens',{exact:true}).waitFor();
 assert.equal(await page.getByLabel('Bedrijfsgegevens',{exact:true}).inputValue(),'Testbedrijf');
 await menu.getByText('Bedrijf & account').click();
 await page.getByRole('button',{name:'Voorbeeldsessie uitloggen'}).click();
 await page.getByRole('heading',{name:'Voorbeeldaanmelding'}).waitFor();
 await page.evaluate(()=>{location.hash='/projecten';});
 await page.waitForURL('**/ontwerp#/inloggen');
 await page.getByRole('button',{name:'Wachtwoord vergeten?'}).click();
 await page.getByRole('button',{name:'Herstelverzoek simuleren'}).click();
 await page.getByRole('heading',{name:'Herstelverzoek afgerond'}).waitFor();
 await page.getByRole('button',{name:'Terug naar inloggen'}).click();
 await page.getByLabel('Testcode').fill('DEMO');
 await page.getByRole('button',{name:'Voorbeeldsessie starten'}).click();
 await page.getByRole('heading',{name:'Overzicht',exact:true}).waitFor();
 assert.deepEqual(errors,[]);
});
