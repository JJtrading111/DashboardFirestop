import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';

let chromium;
try{({chromium}=await import('../scraper/node_modules/playwright/index.mjs'));}catch{}
const executablePath=process.env.PRESENTATION_TEST_BROWSER_PATH||[chromium?.executablePath()].find(p=>p&&existsSync(p));

test('hoofdbeheer stelt in het dashboard een DV-afzender in, test hem en zet verzending aan',{
  skip:!chromium||!executablePath?'Playwright en Chromium vereist':false
},async t=>{
  const origin='https://email-settings.example.test',email='beheer@example.test',password='Email-test-wachtwoord-2026!';
  const attempts=[];
  const app=createApp({dataDir:':memory:',secureCookies:false,publicOrigin:origin,publicOriginAliases:'',
    adminEmail:email,adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false,
    steelMail:{ready:()=>true,graphReady:()=>false,serviceReady:()=>true,send:async()=>assert.fail('onverwachte live verzending'),
      test:async message=>attempts.push(message)}});
  t.after(()=>app.close());
  const browser=await chromium.launch({headless:true,executablePath});
  t.after(()=>browser.close());
  const context=await browser.newContext();
  await context.route(origin+'/**',async route=>{
    const request=route.request(),url=new URL(request.url()),body=request.postData();
    const req=Object.assign(Readable.from(body?[Buffer.from(body)]:[]),{url:url.pathname+url.search,method:request.method(),
      socket:{remoteAddress:'127.0.0.1'},headers:{host:url.host,origin,...await request.allHeaders()}});
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},
      writeHead(s,h={}){this.status=s;this.headersSent=true;Object.assign(this.headers,h);},
      end(data){this.bytes=Buffer.from(data||'');}};
    await app.handler(req,res);
    await route.fulfill({status:res.status,headers:res.headers,body:res.bytes});
  });
  const page=await context.newPage(),pageErrors=[];
  page.on('pageerror',error=>pageErrors.push(error.message));
  await page.goto(origin+'/login');
  await page.locator('#login-form [name=email]').fill(email);
  await page.locator('#login-form [name=password]').fill(password);
  await page.locator('#login-form [type=submit]').click();
  await page.locator('#dashboard-sidebar').waitFor();
  await page.goto(origin+'/#settings');
  const settings=page.locator('[data-email-settings]');
  const check=page.getByRole('button',{name:'Verzending aanzetten',exact:true});
  await settings.getByRole('button',{name:'Afzender toevoegen',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Afzender toevoegen',exact:true});
  await dialog.getByLabel('Afzenderadres',{exact:true}).fill('dv@example.test');
  await dialog.getByRole('button',{name:'Afzender opslaan',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  await settings.getByLabel('DV',{exact:true}).selectOption({label:'dv@example.test'});
  await settings.getByRole('button',{name:'Afzenders opslaan',exact:true}).click();
  await settings.getByText('Afzenders opgeslagen.',{exact:true}).waitFor();
  assert.equal(await check.isDisabled(),true);
  await settings.getByRole('button',{name:'Testmail sturen vanaf dv@example.test',exact:true}).click();
  await settings.getByText(/Testmail aangeboden aan beheer@example.test/).waitFor();
  await check.click();
  await settings.getByText('Verzending aan',{exact:true}).waitFor();
  assert.equal(attempts.length,1);
  assert.equal(attempts[0].to,email);
  assert.equal(attempts[0].withPdf,true);
  await page.reload();
  await settings.getByText('Verzending aan',{exact:true}).waitFor();
  assert.deepEqual(pageErrors,[]);
});
