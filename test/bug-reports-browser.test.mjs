import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createApp} from '../server.mjs';
let chromium;
try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{}
const executable=process.env.PRESENTATION_TEST_BROWSER_PATH||chromium?.executablePath();
const skip=!chromium||!existsSync(executable)||!existsSync(new URL('../public/html2canvas.mjs',import.meta.url))?'Install browser and capture dependency':false;
async function fixture(t){
 const app=createApp({dataDir:':memory:',publicOrigin:'',publicOriginAliases:'',secureCookies:false,adminEmail:'bug-owner@example.test',adminName:'Bugbeheerder',adminPassword:'Bug-report-test-password-2026!',bootstrapToken:'',demoCleanupId:'',seedDemoData:false,scraperEncryptionKey:'',scraperWorkerToken:''});
 t.after(()=>app.close());
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+app.server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:executable,args:['--no-sandbox']});t.after(()=>browser.close());
 const owner=await browser.newContext({viewport:{width:1100,height:750}}),seller=await browser.newContext({viewport:{width:1100,height:750}});
 const login=await owner.request.post(origin+'/api/auth/login',{data:{email:'bug-owner@example.test',password:'Bug-report-test-password-2026!'}});
 assert.equal(login.status(),200,await login.text());const identity=await login.json();
 return {origin,owner,seller,identity};
}

test('a seller captures and submits a screenshot; only chief can view it and change status',{skip},async t=>{
 const {origin,owner,seller,identity}=await fixture(t);
 const invite=await owner.request.post(origin+'/api/action',{headers:{'X-CSRF-Token':identity.csrfToken},data:{type:'invitation.create',companyId:'c-noord',payload:{name:'Bugmelder',email:'bug-seller@example.test',companyId:'c-noord',role:'verkoper'}}});
 assert.equal(invite.status(),200,await invite.text());
 const activated=await seller.request.post(origin+'/api/auth/activate',{data:{token:(await invite.json()).result.token,name:'Bugmelder',password:'Bug-report-test-password-2026!'}});
 assert.equal(activated.status(),200,await activated.text());
 const actor=await activated.json();
 const denied=await seller.request.get(origin+'/api/bug-reports');assert.equal(denied.status(),403);
 const invalid=await seller.request.post(origin+'/api/bug-reports',{data:{description:'No CSRF',priority:'normaal'}});assert.equal(invalid.status(),403);
 const page=await seller.newPage();await page.goto(origin+'/#leads');await page.locator('.page-footer #bug-report-button').waitFor();
 assert.doesNotMatch(await page.locator('.page-footer').innerText(),/tijdzone Amsterdam|Gedeeld opgeslagen/i);
 assert.equal(await page.locator('#bug-report-button').evaluate(b=>getComputedStyle(b).position),'static');
 await page.locator('#bug-report-button').click();await page.locator('#bug-report-dialog').waitFor();
 await page.locator('#bug-report-dialog img').waitFor({state:'visible',timeout:20000});
 assert.ok((await page.locator('#bug-report-dialog img').getAttribute('src')).startsWith('data:image/png;base64,'));
 await page.locator('#bug-report-dialog textarea').fill('De testknop werkt niet.');
 await page.getByRole('button',{name:'Bugmelding verzenden'}).click();await page.getByText('Bugmelding verzonden').waitFor();
 const list=await owner.request.get(origin+'/api/bug-reports');assert.equal(list.status(),200);
 const report=(await list.json()).reports[0];assert.equal(report.userName,'Bugmelder');assert.equal(report.hasImage,true);assert.equal(report.description,'De testknop werkt niet.');
 assert.equal((await seller.request.get(origin+'/api/bug-reports/'+report.id+'/image')).status(),403);
 const image=await owner.request.get(origin+'/api/bug-reports/'+report.id+'/image');assert.equal(image.status(),200);assert.equal(image.headers()['content-type'],'image/png');
 const adminPage=await owner.newPage();await adminPage.goto(origin+'/#bug-reports');await adminPage.getByRole('heading',{name:'Bugmeldingen',exact:true}).waitFor();await adminPage.getByRole('button',{name:'De testknop werkt niet.'}).click();await adminPage.locator('.bug-detail img').waitFor();
 const change=await owner.request.post(origin+'/api/bug-reports/'+report.id,{headers:{'X-CSRF-Token':identity.csrfToken},data:{status:'opgelost',priority:'normaal'}});
 assert.equal(change.status(),200);assert.equal((await (await owner.request.get(origin+'/api/bug-reports')).json()).reports[0].status,'opgelost');
 assert.equal(actor.user.role,'verkoper');
});

test('Meldingen blijven bedienbaar boven de nieuwe lead, de leadkaart en Bug melden',{skip},async t=>{
 const {origin,owner,identity}=await fixture(t);
 const page=await owner.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(origin+'/#leads');
 await page.locator('#main [data-action="new-lead"]').first().click();
 const form=page.locator('#lead-form');
 const values={title:'Testproject',organization:'Testbouw',city:'Delft',contact:'Testpersoon',phone:'0612345678',email:'test@bedrijf',description:'Nieuwe lead voor de weergavetest.'};
 for(const [name,value] of Object.entries(values))await form.locator('[name="'+name+'"]').fill(value);
 // Een zichtbare melding kan nog steeds áchter een vervaagde achtergrond staan.
 // Klik daarom echt op de sluitknop, zonder force.
 for(const viewport of [{width:1440,height:960},{width:390,height:844}]){
  await page.setViewportSize(viewport);
  await form.locator('[type="submit"]').click();
  const warning=page.locator('.toast.amber').filter({hasText:'Vul een geldig e-mailadres in.'});
  await warning.locator('.toast-close').click({timeout:4000});
  assert.equal(await warning.count(),0);
  assert.equal(await form.isVisible(),true);
  assert.equal(await form.locator('[name="email"]').inputValue(),values.email);
  assert.equal(await form.locator('[name="description"]').inputValue(),values.description);
 }
 await form.locator('[name="email"]').fill('test@bedrijf.example');
 const created=page.waitForResponse(r=>r.url()===origin+'/api/action'&&r.request().postDataJSON().type==='lead.create');
 await form.locator('[type="submit"]').click();
 const {result,companyId}=await (await created).json();
 await page.locator('.workbook-drawer').waitFor();
 await page.locator('.toast.green .toast-close').click({timeout:4000});
 assert.equal(await page.locator('.workbook-drawer').isVisible(),true);

 const callback=await owner.request.post(origin+'/api/action',{headers:{'X-CSRF-Token':identity.csrfToken},data:{
  type:'callback.add',companyId:companyId||'c-noord',payload:{leadId:result.leadId,assigneeId:identity.user.id,dueAt:new Date(Date.now()-60000).toISOString()}
 }});
 assert.equal(callback.status(),200,await callback.text());
 await page.setViewportSize({width:1440,height:960});
 await page.reload();
 const reminder=page.locator('.callback-toast');
 await reminder.waitFor();
 await page.locator('#bug-report-button').press('Enter');
 const report=page.locator('#bug-report-dialog');
 await report.locator('textarea').fill('Test van de meldingen');
 assert.equal(await reminder.locator('[data-action="open-lead"]').isDisabled(),true);
 // Dialoogvensters zoals Inkooporder vervangen na het laden de volledige inhoud.
 const nested=await report.evaluateHandle(parent=>{
  const dialog=document.createElement('dialog');
  parent.append(dialog);
  dialog.innerHTML='<button>Laden</button>';
  dialog.showModal();
  return dialog;
 });
 await reminder.locator('.toast-close').click({trial:true,timeout:4000});
 await nested.evaluate(dialog=>{dialog.innerHTML='<button>Geladen</button>';});
 await reminder.locator('.toast-close').click({trial:true,timeout:4000});
 await nested.evaluate(dialog=>dialog.close());
 await reminder.locator('.toast-close').click({timeout:4000});
 assert.equal(await reminder.count(),0);
 assert.equal(await report.locator('textarea').inputValue(),'Test van de meldingen');
 assert.deepEqual(errors,[]);
});
