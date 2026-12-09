import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';

let chromium;try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{}
const executablePath=process.env.PRESENTATION_TEST_BROWSER_PATH||['C:/Program Files/Google/Chrome/Application/chrome.exe',chromium?.executablePath()].find(p=>p&&existsSync(p));
const origin='https://call-list.example.test',email='owner@example.test',password='Call-list-browser-test-2026!';
const ok=r=>{assert.equal(r.status,200,r.bytes.toString());return r.json();};
test('Mijn bellijst werkt in twee browsers, met beheer, eigen filters, teller, notitieplicht en waarschuwing',{skip:!chromium||!executablePath?'Playwright en Chromium nodig':false},async t=>{
 const app=createApp({dataDir:':memory:',publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminName:'Beheer',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false,steelCalculator:({purpose,exchange,code})=>{exchange(code,purpose);return [];}});t.after(()=>app.close());
 let queue=Promise.resolve();
 function dispatch(path,{method='GET',headers={},body,bytes}={}){
  const task=queue.then(async()=>{
   const req=Object.assign(Readable.from(bytes?[bytes]:body?[Buffer.from(JSON.stringify(body))]:[]),{url:path,method,socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin,'content-type':'application/json',...headers}});
   const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},writeHead(s,h={}){this.status=s;this.headersSent=true;for(const[k,v]of Object.entries(h))this.setHeader(k,v);},end(b){this.bytes=Buffer.from(b||'');}};
   await app.handler(req,res);return {status:res.status,headers:res.headers,bytes:res.bytes,json:()=>JSON.parse(res.bytes.toString())};
  });queue=task.catch(()=>{});return task;
 }
 const response=await dispatch('/api/auth/login',{method:'POST',body:{email,password}}),session=ok(response);
 const owner={user:session.user,headers:{cookie:response.headers['set-cookie'].split(';')[0],'x-csrf-token':session.csrfToken}};
 const request=(actor,path,body)=>dispatch(path,{headers:actor.headers,...body!==undefined?{method:'POST',body}:{}});
 const action=(type,payload={},companyId='c-noord')=>request(owner,'/api/action',{type,payload,companyId}).then(ok);
 async function member(name){const invite=(await action('invitation.create',{name,email:name.toLowerCase()+'@example.test',companyId:'c-noord',role:'verkoper'})).result;
  const r=await dispatch('/api/auth/activate',{method:'POST',body:{token:invite.token,name,password}}),s=ok(r);return {user:s.user,headers:{cookie:r.headers['set-cookie'].split(';')[0],'x-csrf-token':s.csrfToken}};
 }
 const a=await member('VerkoperA'),b=await member('VerkoperB');
 const makeLead=async title=>(await action('lead.create',{title,source:'bouw',organization:'Aannemer',city:'Utrecht',contact:'Contact Voorbeeld',phone:'0612345678',email:'contact@example.test',description:'Synthetische testlead.'})).result.lead;
 const follow=await makeLead('Achterstallig project'),fresh=await makeLead('Nieuwe scraperlead');
 await action('note.add',{leadId:follow.id,text:'Eerste introductie verstuurd door de beheerder.'});
 ok(await request(a,'/api/action',{type:'note.add',companyId:'c-noord',payload:{leadId:follow.id,text:'Oorspronkelijke notitie van verkoper A: klant wil meer informatie.'}}));
 await action('callback.add',{leadId:follow.id,assigneeId:a.user.id,dueAt:new Date(Date.now()-7*86400000).toISOString(),description:'Afspraak bespreken'});
 const browser=await chromium.launch({headless:true,executablePath});t.after(()=>browser.close());
 const errors=[];
 async function pageFor(actor,mobile=false){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1400,height:1000}});t.after(()=>context.close());
  await context.addCookies([{name:'bouw_session',value:actor.headers.cookie.split('=')[1],url:origin+'/',httpOnly:true,sameSite:'Lax'}]);
  await context.addInitScript(()=>{window.__testTimers=[];window.setInterval=(callback,ms)=>{window.__testTimers.push({callback,ms});return window.__testTimers.length;};window.clearInterval=()=>{};});
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{const r=route.request(),url=new URL(r.url());if(url.origin!==origin)return route.abort();const result=await dispatch(url.pathname+url.search,{method:r.method(),headers:await r.allHeaders(),bytes:r.postDataBuffer()});await route.fulfill({status:result.status,headers:result.headers,body:result.bytes});});
  return page;
 }
 const pa=await pageFor(a),pb=await pageFor(b,true),admin=await pageFor(owner);
 await pa.goto(origin+'/#calls');await pa.locator('[data-cl-open]').first().waitFor();
 assert.equal(await pa.locator('.cl-row').count(),1);assert.equal(await pa.getByRole('heading',{name:'Mijn bellijst',exact:true}).count(),1);
 const sections=await pa.locator('#dashboard-sidebar [data-nav-section]').evaluateAll(nodes=>nodes.map(node=>node.dataset.navSection));
 assert.ok(sections.indexOf('calls')<sections.indexOf('sales'));
 assert.equal(await pa.locator('[data-nav-section="calls"][data-route="calls"]').count(),1);
 assert.equal(await pa.locator('#nav-panel-sales [data-route="calls"]').count(),0);
 if(process.env.CALL_LIST_SCREENSHOTS)await pa.screenshot({path:process.env.CALL_LIST_SCREENSHOTS+'-desktop.png',fullPage:true});
 await pa.locator('[data-cl-open]').first().click();await pa.locator('.cl-dialog').waitFor({state:'visible'});
 assert.equal(await pa.getByRole('heading',{name:'Leadgegevens',exact:true}).isVisible(),true);
 assert.match(await pa.locator('[data-cl-lead]').innerText(),/Synthetische testlead\./);
 assert.match(await pa.locator('[data-cl-lead]').innerText(),/Eerste introductie verstuurd/);
 assert.match(await pa.locator('[data-cl-lead]').innerText(),/Oorspronkelijke notitie van verkoper A/);
 const desktopColumns=await pa.locator('.cl-call-layout').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').map(Number.parseFloat));assert.equal(desktopColumns.length,2);assert.ok(desktopColumns[0]>300&&desktopColumns[1]>300);
 if(process.env.CALL_LIST_SCREENSHOTS)await pa.screenshot({path:process.env.CALL_LIST_SCREENSHOTS+'-lead.png',fullPage:true});
 await pb.goto(origin+'/#calls');await pb.locator('[data-cl-open]').first().waitFor();
 assert.match(await pb.locator('.cl-row').first().innerText(),/Opvolging van VerkoperA/);
 await pb.locator('[data-cl-open]').first().click();
 await pb.locator('.cl-warning').waitFor({state:'visible'});assert.match(await pb.locator('.cl-warning').innerText(),/VerkoperA heeft deze belactie ook openstaan\./);
 if(process.env.CALL_LIST_SCREENSHOTS)await pb.screenshot({path:process.env.CALL_LIST_SCREENSHOTS+'-mobile.png',fullPage:true});
 await pb.locator('.cl-warning button').click();assert.equal(await pb.locator('.cl-dialog').isVisible(),true);
 assert.match(await pb.locator('.cl-dialog header').innerText(),/Opvolging van VerkoperA/);
 assert.match(await pb.locator('[data-cl-lead]').innerText(),/Oorspronkelijke notitie van verkoper A/);
 const mobileLeadHeading=await pb.locator('#cl-lead-title').boundingBox();assert.ok(mobileLeadHeading.y>=0&&mobileLeadHeading.y<844,'Na de waarschuwing blijft de lead bovenaan zichtbaar');
 if(process.env.CALL_LIST_SCREENSHOTS)await pb.screenshot({path:process.env.CALL_LIST_SCREENSHOTS+'-mobile-lead.png',fullPage:true});
 await pb.locator('[data-cl-to-outcome]').click();assert.equal(await pb.locator('[name=outcome]').evaluate(node=>node===document.activeElement),true);
 await pb.locator('.cl-dialog [name=note]').fill('Niet meer geïnteresseerd.');
 await pb.locator('.cl-dialog [name=outcome]').selectOption('no-interest');
 await pb.locator('.cl-dialog [type=submit]').click();await pb.getByRole('heading',{name:'Nieuwe scraperlead',exact:true}).last().waitFor();
 assert.equal(ok(await request(b,'/api/call-list')).items[0].leadId,fresh.id);
 // A still has the old action open. Background refresh must keep its note and modal intact.
 await pa.locator('.cl-dialog [name=note]').fill('Concept van verkoper A');
 await pa.evaluate(async()=>{for(const t of window.__testTimers.filter(t=>t.ms===30000))await t.callback();});
 assert.equal(await pa.locator('.cl-dialog').isVisible(),true);assert.equal(await pa.locator('.cl-dialog [name=note]').inputValue(),'Concept van verkoper A');
 await pa.locator('.cl-dialog [name=outcome]').selectOption('no-interest');await pa.locator('.cl-dialog [type=submit]').click();
 await pa.locator('[data-cl-dialog-error]').filter({hasText:'gewijzigd'}).waitFor();
 assert.equal(await pa.locator('.cl-dialog [name=note]').inputValue(),'Concept van verkoper A');
 await pa.locator('[data-cl-close]').click();
 await admin.goto(origin+'/#dashboard');await admin.locator('[data-call-counter]').waitFor();assert.match(await admin.locator('[data-call-counter]').innerText(),/Mijn bellijst/);
 await admin.goto(origin+'/#settings');await admin.locator('[data-cl-settings]').waitFor();
 await admin.locator('[data-cl-settings] [name=waitDays]').fill('4');
 await admin.locator('[data-cl-move="offers"][data-direction="1"]').click();
 await admin.locator('[data-cl-settings] [type=submit]').click();await admin.getByText('Bellijstinstellingen opgeslagen.',{exact:true}).waitFor();
 const cfg=ok(await request(owner,'/api/call-list/settings')).config;assert.equal(cfg.waitDays,4);assert.equal(cfg.order[0],'upsell');
 const requestedLead=await makeLead('Offerte via bellijst');
 const offerAction=ok(await request(a,'/api/call-list')).items.find(item=>item.leadId===requestedLead.id);
 const created=ok(await request(a,'/api/call-list/process',{...offerAction,outcome:'offer',note:'Klant wil een prijsopgave.'}));
 assert.ok(created.offerId);assert.ok(ok(await request(a,'/api/steel/state?view=offers')).jobs.some(j=>j.id===created.offerId));
 assert.equal((await request(a,'/api/call-list/settings',cfg)).status,403);
 assert.equal((await dispatch('/api/call-list/preferences',{method:'POST',headers:{cookie:a.headers.cookie},body:{companies:{}}})).status,403,'CSRF verplicht');
 assert.equal((await request(a,'/api/call-list/preferences',{companies:{foreign:{offers:true}}})).status,400);
 await pb.locator('[data-cl-close]').click();await pb.locator('[data-cl-refresh]').click();await pb.locator('[data-cl-preferences]').waitFor({state:'attached'});
 await pb.locator('.cl-filters summary').click();await pb.locator('input[data-category=new]').uncheck();
 await pb.locator('[data-cl-preferences] [type=submit]').click();await pb.getByText('Selectie opgeslagen.',{exact:true}).waitFor();assert.equal(await pb.locator('.cl-row').count(),0);
 assert.equal(await pb.evaluate(()=>document.documentElement.scrollWidth),390);
 assert.deepEqual(errors,[]);
});
