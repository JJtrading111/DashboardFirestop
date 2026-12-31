import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';

let chromium;
try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{}
const executablePath=process.env.PRESENTATION_TEST_BROWSER_PATH||[chromium?.executablePath()].find(p=>p&&existsSync(p));
test('chief generates a temporary password and the user must choose a permanent password before dashboard access',{
 skip:!chromium||!executablePath?'Playwright and Chromium required':false
},async t=>{
 const origin='https://password-recovery.example.test',email='collega@example.test',oldPassword='Old-password-for-fixture!',ownerPassword='Owner-password-for-fixture!';
 const app=createApp({dataDir:':memory:',secureCookies:false,publicOrigin:origin,publicOriginAliases:'',adminEmail:'owner@example.test',adminPassword:ownerPassword,bootstrapToken:'',demoCleanupId:'',seedDemoData:false});
 t.after(()=>app.close());
 async function dispatch(path,{method='GET',headers={},body}={}){
  const req=Object.assign(Readable.from(body?[Buffer.from(body)]:[]),{url:path,method,socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin,'content-type':'application/json',...headers}});
  const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},writeHead(s,h={}){this.status=s;this.headersSent=true;Object.assign(this.headers,h);},end(data){this.bytes=Buffer.from(data||'');}};
  await app.handler(req,res);return res;
 }
 const login=await dispatch('/api/auth/login',{method:'POST',body:JSON.stringify({email:'owner@example.test',password:ownerPassword})});assert.equal(login.status,200);
 const ownerSession=JSON.parse(login.bytes),cookie=login.headers['set-cookie'].split(';')[0],headers={cookie,'x-csrf-token':ownerSession.csrfToken};
 const invite=await dispatch('/api/action',{method:'POST',headers,body:JSON.stringify({companyId:'c-noord',type:'invitation.create',payload:{name:'Collega',email,role:'verkoper',companyId:'c-noord'}})});assert.equal(invite.status,200);
 const activated=await dispatch('/api/auth/activate',{method:'POST',body:JSON.stringify({token:JSON.parse(invite.bytes).result.token,name:'Collega',password:oldPassword})});assert.equal(activated.status,200);
 const browser=await chromium.launch({headless:true,executablePath});t.after(()=>browser.close());
 const errors=[],requests=[];
 async function context(){
  const c=await browser.newContext();t.after(()=>c.close());
  await c.route(origin+'/**',async route=>{
   const request=route.request(),url=new URL(request.url());
   requests.push({path:url.pathname,method:request.method()});
   const r=await dispatch(url.pathname+url.search,{method:request.method(),headers:await request.allHeaders(),body:request.postData()});
   await route.fulfill({status:r.status,headers:r.headers,body:r.bytes});
  });
  const page=await c.newPage();page.on('pageerror',error=>errors.push(error.message));return{c,page};
 }
 const admin=await context();await admin.c.addCookies([{name:'bouw_session',value:cookie.split('=')[1],url:origin}]);
 await admin.page.goto(origin+'/#users');
 const row=admin.page.locator('.up-user-row').filter({hasText:email});
 await row.locator('[data-up-open]').click();
 await row.getByRole('button',{name:'Tijdelijk wachtwoord',exact:true}).click();
 const dialog=admin.page.getByRole('dialog',{name:'Tijdelijk wachtwoord',exact:true});
 await dialog.getByRole('button',{name:'Wachtwoord genereren',exact:true}).click();
 const field=dialog.locator('#temporary-password-value');await field.waitFor();
 const temporary=await field.inputValue();assert.match(temporary,/^[A-Za-z0-9_-]{24}$/);
 assert.equal(requests.filter(r=>r.path==='/api/users/temporary-password').length,1);
 await dialog.getByRole('button',{name:'Sluiten',exact:true}).click();
 const oldLogin=await dispatch('/api/auth/login',{method:'POST',body:JSON.stringify({email,password:oldPassword})});assert.equal(oldLogin.status,401);
 const colleague=await context();await colleague.page.goto(origin+'/login');
 await colleague.page.locator('#login-form [name=email]').fill(email);await colleague.page.locator('#login-form [name=password]').fill(temporary);
 await colleague.page.locator('#login-form [type=submit]').click();
 const change=colleague.page.locator('#password-change-form');await change.waitFor();
 await colleague.page.reload();await change.waitFor();
 await change.locator('[name=password]').fill('short');await change.locator('[name=passwordConfirm]').fill('different');
 await change.locator('[type=submit]').click();
 assert.equal(requests.filter(r=>r.path==='/api/auth/change-password').length,0);
 await change.locator('[data-activation-password-error]').waitFor({state:'visible'});
 const chosen='My-permanent-browser-password!';
 await change.locator('[name=password]').fill(chosen);await change.locator('[name=passwordConfirm]').fill(chosen);
 const completed=colleague.page.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/change-password');
 await change.locator('[type=submit]').click();assert.equal((await completed).status(),200);
 await change.waitFor({state:'detached'});
 await colleague.page.locator('#dashboard-sidebar').waitFor();
 const relogin=await dispatch('/api/auth/login',{method:'POST',body:JSON.stringify({email,password:chosen})});
 assert.equal(relogin.status,200);assert.equal(JSON.parse(relogin.bytes).passwordChangeRequired,undefined);
 const reused=await dispatch('/api/auth/login',{method:'POST',body:JSON.stringify({email,password:temporary})});assert.equal(reused.status,401);
 assert.deepEqual(errors,[]);
});
