import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';

let chromium;
try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{}
const executablePath=['C:/Program Files/Google/Chrome/Application/chrome.exe',chromium?.executablePath()].find(p=>p&&existsSync(p));

test('Kanban stuurt de lead naar Nieuw; stukken gereedmelden en calculatie openen werken in de browser',{
  skip:!chromium||!executablePath?'Playwright en Chromium nodig':false
},async t=>{
  const origin='https://stukken.example.test';
  const app=createApp({dataDir:':memory:',secureCookies:false,publicOrigin:origin,adminEmail:'stukken@example.test',adminPassword:'Stukken-browser-2026!',seedDemoData:false});
  t.after(()=>app.close());
  const browser=await chromium.launch({headless:true,executablePath});t.after(()=>browser.close());
  const context=await browser.newContext(),page=await context.newPage();
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  async function dispatch(path,{method='GET',headers={},body}={}){
    const req=Object.assign(Readable.from(body?[Buffer.from(body)]:[]),{url:path,method,socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin,'content-type':'application/json',...headers}});
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},writeHead(s,h={}){this.status=s;this.headersSent=true;Object.assign(this.headers,h);},end(data){this.bytes=Buffer.from(data||'');}};
    await app.handler(req,res);return res;
  }
  const login=await dispatch('/api/auth/login',{method:'POST',body:JSON.stringify({email:'stukken@example.test',password:'Stukken-browser-2026!'})});
  assert.equal(login.status,200);
  const session=JSON.parse(login.bytes),cookie=login.headers['set-cookie'].split(';')[0],headers={origin,cookie,'x-csrf-token':session.csrfToken};
  await context.addCookies([{name:cookie.split('=')[0],value:cookie.split('=')[1],url:origin}]);
  async function post(path,data){const r=await dispatch(path,{method:'POST',headers,body:JSON.stringify(data)});assert.equal(r.status,200,r.bytes.toString());return JSON.parse(r.bytes);}
  await context.route(origin+'/**',async route=>{
    const req=route.request(),url=new URL(req.url());
    const r=await dispatch(url.pathname+url.search,{method:req.method(),headers:await req.allHeaders(),body:req.postData()});
    delete r.headers['set-cookie'];
    await route.fulfill({status:r.status,headers:r.headers,body:r.bytes});
  });
  const {result:{lead}}=await post('/api/action',{type:'lead.create',companyId:'c-noord',payload:{title:'Kanban testhal',source:'bouw',organization:'Bouw BV',description:'Nieuwe staalhal voor de test',city:'Dokkum',contact:'Contact',phone:'0612345678',email:'bouw@example.test'}});
  const {customer}=await post('/api/customers',{values:{name:'Bouw BV',streetAndNumber:'Bouwstraat 10',postalCode:'1234 AB',city:'Utrecht',country:'Nederland',email:'info@example.test',phone:'0301234567'}});
  const steel=JSON.parse((await dispatch('/api/steel/state',{headers})).bytes);
  await post('/api/steel/action',{action:'settings',company:'c-noord',...steel.companies.find(c=>c.id==='c-noord').config,nativeId:17});
  let intake;
  await context.route('https://firestop-calculatie-production.up.railway.app/**',async route=>{
    intake=JSON.parse(new URLSearchParams(route.request().postData()).get('preparation'));
    await route.fulfill({contentType:'text/html',body:'<p>Calculatie geopend</p>'});
  });
  await page.goto(origin+'/#kanban');await page.waitForLoadState('networkidle');
  await page.locator('[data-action="open-lead"][data-id="'+lead.id+'"]').click();
  await page.getByRole('button',{name:'Naar Nieuw · wachten op stukken'}).click();
  await page.getByText('Toegevoegd aan Nieuw met de status Wachten op stukken.',{exact:true}).waitFor();
  await page.goto(origin+'/#nieuw');
  let row=page.locator('tbody tr').filter({hasText:'Kanban testhal'});
  await row.getByText('Wachten op stukken',{exact:true}).waitFor();
  assert.equal(await row.getByRole('button',{name:'Calculatie openen'}).isDisabled(),true);
  await row.getByRole('button',{name:'Stukken op server',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Stukken op server'});
  await dialog.getByLabel('Link naar de stukken').fill('https://server.example.test/kanban-testhal');
  await dialog.getByLabel('Indieningsdatum').fill('2099-12-31');
  await dialog.getByRole('button',{name:'Link opslaan'}).click();
  await row.getByRole('link',{name:'Stukken op server'}).waitFor();
  assert.equal(await row.getByRole('link',{name:'Stukken op server'}).getAttribute('href'),'https://server.example.test/kanban-testhal');
  assert.equal(await row.getByRole('button',{name:'Calculatie openen'}).isDisabled(),true);
  await row.getByRole('button',{name:'Klaar voor calculatie',exact:true}).click();
  await dialog.getByRole('button',{name:'Klaar voor calculatie',exact:true}).click();
  await row.getByText('Klaar voor calculatie',{exact:true}).waitFor();
  await page.reload();await row.getByText('Klaar voor calculatie',{exact:true}).waitFor();
  await row.getByRole('button',{name:'Calculatie openen'}).click();
  await page.frameLocator('iframe').getByText('Calculatie geopend').waitFor();
  assert.equal(intake.name,'Kanban testhal');assert.equal(intake.customerId,customer.id);assert.equal(intake.nativeCompanyId,17);
  assert.deepEqual(errors,[]);
});
