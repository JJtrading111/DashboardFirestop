import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';
let chromium;
try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{try{({chromium}=await import('../../kanban-stukken/scraper/node_modules/playwright/index.mjs'));}catch{}}
const executablePath=process.env.PRESENTATION_TEST_BROWSER_PATH||[chromium?.executablePath()].find(p=>p&&existsSync(p));
test('Bedrijven: conceptwizard, tien stappen en hervatten', {skip:!chromium||!executablePath?'Playwright en Chromium vereist':false},async t=>{
  const origin='https://company-install.example.test',email='beheer@example.test',password='Installatie-test-2026!';
  const app=createApp({dataDir:':memory:',secureCookies:false,publicOrigin:origin,publicOriginAliases:'',adminEmail:email,adminPassword:password,seedDemoData:false,
    steelCalculator:({purpose,exchange,code})=>{const id=exchange(code,purpose);if(purpose==='sent-list')return [];assert.equal(purpose,'company-install');if(id.job.action==='apply')return {id:456};return {catalog:[],central:{dayRateEur:650,materialPricingRules:[]}};}});
  t.after(()=>app.close());
  const browser=await chromium.launch({headless:true,executablePath});t.after(()=>browser.close());
  const context=await browser.newContext({viewport:{width:1440,height:900}});
  await context.route(origin+'/**',async route=>{
    const request=route.request(),url=new URL(request.url()),body=request.postData();
    const req=Object.assign(Readable.from(body?[Buffer.from(body)]:[]),{url:url.pathname+url.search,method:request.method(),socket:{remoteAddress:'127.0.0.1'},headers:{host:url.host,origin,...await request.allHeaders()}});
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},writeHead(s,h={}){this.status=s;this.headersSent=true;Object.assign(this.headers,h);},end(data){this.bytes=Buffer.from(data||'');}};
    await app.handler(req,res);await route.fulfill({status:res.status,headers:res.headers,body:res.bytes});
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('pageerror',e.message);});page.on('console',m=>{if(m.type()==='error')console.error('console',m.text());});page.on('response',r=>{if(r.status()>=400)console.error('http',r.status(),r.url());});
  await page.goto(origin+'/login');await page.locator('#login-form [name=email]').fill(email);await page.locator('#login-form [name=password]').fill(password);await page.locator('#login-form [type=submit]').click();await page.locator('#dashboard-sidebar').waitFor();
  await page.goto(origin+'/#team');await page.waitForLoadState('networkidle');await page.getByRole('button',{name:'Nieuw bedrijf',exact:true}).click();
  const dialog=page.locator('.company-installation-dialog');await dialog.waitFor();
  assert.equal(await dialog.locator('.setup-nav button').count(),10);
  await dialog.getByLabel('Naam in het dashboard').fill('Hestia testconcept');
  await dialog.getByLabel('Officiële bedrijfsnaam').fill('Hestia test BV');
  await dialog.getByLabel('Algemeen e-mailadres').fill('test@example.test');
  await dialog.getByRole('button',{name:'Volgende',exact:true}).click();await dialog.locator('.setup-main>h2').getByText('Huisstijl & logo',{exact:true}).waitFor();
  await dialog.locator('[data-file=logo]').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5sAAAAASUVORK5CYII=','base64')});
  await dialog.getByText('Afbeelding opgeslagen.',{exact:true}).waitFor();
  await dialog.locator('.setup-nav button').nth(3).click();await dialog.getByRole('button',{name:'Calculator-gegevens ophalen'}).click();await dialog.getByText('Calculator-gegevens opgehaald.',{exact:true}).waitFor();
  await dialog.locator('.setup-nav button').nth(5).click();
  await dialog.locator('.setup-main>h2').getByText('Offertenummers',{exact:true}).waitFor();await dialog.getByLabel('Nummerreeks',{exact:true}).selectOption('split');await dialog.getByLabel('Volgend nummer',{exact:true}).first().fill('101');
  await dialog.getByRole('button',{name:'Concept opslaan',exact:true}).click();await dialog.getByText('Concept opgeslagen.',{exact:true}).waitFor();
  if(process.env.INSTALL_SCREENSHOT)await page.screenshot({path:process.env.INSTALL_SCREENSHOT});
  await dialog.getByRole('button',{name:'Sluiten',exact:true}).click();await dialog.waitFor({state:'detached'});
  await page.locator('.setup-draft').getByText('Hestia testconcept',{exact:true}).waitFor();
  await page.locator('.setup-draft').getByRole('button',{name:'Concept hervatten'}).click();
  await dialog.locator('.setup-main>h2').getByText('Offertenummers',{exact:true}).waitFor();
  assert.equal(await dialog.getByLabel('Volgend nummer',{exact:true}).first().inputValue(),'101');
  await dialog.locator('.setup-nav button').nth(7).click();await dialog.locator('.setup-main>h2').getByText('E-mail & opvolging',{exact:true}).waitFor();
  await dialog.locator('.setup-nav button').nth(9).click();await dialog.locator('.setup-main>h2').getByText('Eindcontrole',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Bedrijf activeren'}).click();await dialog.getByText('Vul bedrijfsnaam, officiële naam, adres, KvK en e-mailadres in.',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
});
