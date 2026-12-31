// Lokale vergelijking in een geïsoleerde browser, zonder productiegegevens.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {chromium} from '../scraper/node_modules/playwright/index.mjs';

const root=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../',import.meta.url));
const runs=Number(process.argv[3]||5),verify=process.argv.includes('--verify');
const {createApp}=await import(pathToFileURL(join(root,'server.mjs')));
const {createDemoState}=await import(pathToFileURL(join(root,'public/model.mjs')));
const origin='https://meting.example.test',email='test@example.test',password='Meet-Dashboard-2026!';
const dataDir=await mkdtemp(join(tmpdir(),'dashboard-meting-'));
let app,browser;
try{
 app=createApp({dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:false,
  adminEmail:email,adminPassword:password,adminName:'Testbeheerder',bootstrapToken:'',demoCleanupId:'',
  steelCalculator:async()=>[],steelMail:{ready:()=>false,graphReady:()=>false}});
 const db=new DatabaseSync(join(dataDir,'dashboard.sqlite'));
 try{
  const state=JSON.parse(db.prepare('SELECT json FROM app_state').get().json),demo=createDemoState().leads;
  for(let n=1;n<6;n++){
   const id='bedrijf-'+n;
   state.companies.push({...state.companies[0],id,name:'Testbedrijf '+n});
   state.workspaces[id]={};
  }
  state.leads=Array.from({length:10648},(_,i)=>({...demo[i%demo.length],id:'lead-'+i,source:'bouw',
   title:'Testproject '+i,description:'Bouwbericht '.repeat(22)}));
  const content=JSON.stringify(state);
  db.prepare('UPDATE app_state SET json=? WHERE id=1').run(content);
  const job=db.prepare('INSERT INTO steel_jobs(id,company,lead,name,created,won,winner,planned) VALUES(?,?,?,?,?,?,?,?)');
  const accepted=db.prepare('INSERT INTO steel_accepted_offers(job,cents) VALUES(?,?)');
  const site=db.prepare('INSERT INTO steel_project_sites VALUES(?,?,?,?,?,?,?)');
  const now=Date.now();
  for(let i=0;i<80;i++){
   const id='test-'+i,cid=state.companies[i%6].id;
   job.run(id,cid,'lead-'+i,'Testproject '+i,now-i,i<4?now:null,'Testklant',i<4?now:null);
   if(i<4){accepted.run(id,123400);site.run(id,'Teststraat','1','1000 AA','Teststad',52,5);}
  }
  console.log(JSON.stringify({leads:state.leads.length,bedrijven:state.companies.length,bytes:Buffer.byteLength(content),trajecten:80,projecten:4}));
 }finally{db.close();}
 browser=await chromium.launch({headless:true,executablePath:process.env.PRESENTATION_TEST_BROWSER_PATH||undefined});
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:950}});
 const traffic=[],errors=[];
 await context.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin!==origin)return route.fulfill({status:200,contentType:'text/css',body:''});
  const body=request.postDataBuffer(),start=performance.now();
  const req=Object.assign(Readable.from(body?[body]:[]),{url:url.pathname+url.search,method:request.method(),
   socket:{remoteAddress:'127.0.0.1'},headers:{host:url.host,origin,...await request.allHeaders()}});
  const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},
   writeHead(s,h={}){this.status=s;this.headersSent=true;Object.assign(this.headers,h);},
   end(data){this.bytes=Buffer.from(data||'');}};
  await app.handler(req,res);
  traffic.push({path:url.pathname,ms:Math.round(performance.now()-start),size:res.bytes.length,status:res.status});
  if(res.status>=400)errors.push([url.pathname,res.status]);
  await route.fulfill({status:res.status,headers:res.headers,body:res.bytes});
 });
 const page=await context.newPage();
 if(verify)await page.addInitScript(()=>{
  if(window.top!==window)return;
  const interval=window.setInterval;
  window.setInterval=(callback,ms,...args)=>{
   if(ms===30000)window.checkWorkspace=callback;
   return interval.call(window,callback,ms,...args);
  };
 });
 page.setDefaultTimeout(25000);
 page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
 await page.goto(origin+'/login');
 await page.locator('#login-form [name=email]').fill(email);
 await page.locator('#login-form [name=password]').fill(password);
 await page.locator('#login-form [type=submit]').click();
 await page.locator('#dashboard-sidebar').waitFor();
 await page.waitForLoadState('networkidle');
 console.log('Start',JSON.stringify(traffic.filter(r=>r.path==='/api/state')));
 const measurements={projects:[],uren:[]};
 for(let i=0;i<runs;i++)for(const key of ['projects','uren']){
  const target=page.locator('#dashboard-sidebar [data-route="'+key+'"]');
  if(!await target.isVisible())await page.locator('.rail-section').filter({has:page.locator('[data-route="'+key+'"]')}).locator('.rail-trigger').click();
  const from=traffic.length;
  await target.evaluate((button,k)=>{
   button.addEventListener('click',()=>{
    const start=performance.now();
    window.testDuration=null;
    function frame(){
     const content=k==='projects'?document.querySelector('steel-workspace[view="projects"]')?.shadowRoot?.querySelector('[data-project-open]'):
      document.querySelector('.hours-frame')?.contentDocument?.querySelector('.agenda');
     if(content?.getBoundingClientRect().width)window.testDuration=performance.now()-start;
     else requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
   },{once:true,capture:true});
  },key);
  await target.click();
  try{await page.waitForFunction(()=>window.testDuration>0);}
  catch(e){console.error(errors,traffic.slice(-14),await page.locator('body').innerText().then(s=>s.slice(-300)));throw e;}
  const ms=Math.round(await page.evaluate(()=>window.testDuration));
  const requests=traffic.slice(from);
  if(key==='projects')assert.equal(await page.locator('[data-project-open]').count(),4);
  if(verify){
   assert.ok(!requests.some(r=>r.path==='/api/steel/state'||r.path==='/api/project-overview'));
   if(key==='uren'){
    assert.equal(await page.locator('steel-workspace[view="hours"]').count(),0);
    assert.equal(requests.filter(r=>r.path==='/uren/api/planning').length,1);
   }else assert.equal(requests.filter(r=>r.path==='/api/steel/projects').length,1);
  }
  measurements[key].push(ms);
  console.log(key,i+1,ms,JSON.stringify(requests.filter(r=>r.path.includes('/api/')||r.path.includes('/index.html'))));
 }
 if(verify){
  const check=async()=>{
   const before=traffic.length;
   await page.evaluate(()=>window.checkWorkspace());
   await page.waitForLoadState('networkidle');
   const batch=traffic.slice(before);
   const compact=batch.find(r=>r.path==='/api/state');
   assert.ok(compact&&compact.size<5000,JSON.stringify(batch));
   assert.ok(!batch.some(r=>r.path==='/api/steel/state'||r.path==='/uren/index.html'));
   console.log('Periodieke controle',JSON.stringify(compact));
   return batch;
  };
  const planner=page.frameLocator('.hours-frame');
  const next=planner.getByRole('button',{name:'Volgende week',exact:true});
  await next.click();
  await planner.locator('.agenda').waitFor();
  await page.waitForLoadState('networkidle');
  const frame=await page.locator('.hours-frame').elementHandle();
  const week=await planner.locator('.agenda').innerText();
  await check();
  assert.ok(await frame.evaluate(f=>f.isConnected));
  assert.equal(await planner.locator('.agenda').innerText(),week);
  const projects=page.locator('#dashboard-sidebar [data-route="projects"]');
  await page.locator('.rail-section').filter({has:page.locator('[data-route="projects"]')}).locator('.rail-trigger').click();
  await projects.click();
  const filter=page.locator('input[name=projectQuery]');
  await filter.fill('Testproject 1');await filter.blur();
  assert.equal(await page.locator('[data-project-open]').count(),1);
  const batch=await check();
  assert.equal(batch.filter(r=>r.path==='/api/steel/projects').length,1);
  assert.equal(await filter.inputValue(),'Testproject 1');
  await page.locator('[data-project-plan]').first().click();
  const field=page.locator('dialog[open] [name=street]');
  await field.fill('Niet opslaan');
  await check();
  assert.equal(await field.inputValue(),'Niet opslaan');
  await page.locator('dialog[open] [data-project-cancel]').first().click();
  const beforeSwitch=traffic.length;
  const capture=async name=>{
   if(process.env.PROJECT_PREVIEW)await page.screenshot({path:'work/project-'+name+'.png',fullPage:true});
  };
  await filter.fill('');
  await capture('planning');
  await page.locator('[data-show-attention]').click();
  assert.equal(await page.locator('[data-project-status="attention"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-project-view="profit"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-project-open]').count(),4);
  assert.ok(!traffic.slice(beforeSwitch).some(r=>r.path==='/api/project-overview'||r.path==='/api/steel/projects'));
  await capture('winst');
  await page.locator('[data-company="bedrijf-1"].mt-chip').click();
  assert.equal(await page.locator('[data-project-status="all"]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-project-open]').count(),1);
  await page.locator('.rail-project-links [data-route="waiting-orders"]').click();
  await page.locator('[data-orders-list]').waitFor();
  assert.equal(await page.locator('[data-company="bedrijf-1"].mt-chip').getAttribute('aria-pressed'),'true');
  await capture('orders');
  await page.locator('.rail-project-links [data-route="projects"]').click();
  await page.locator('[data-company="alle"].mt-chip').click();
  assert.equal(await page.locator('[data-project-open]').count(),4);
  await page.locator('[data-project-view="planning"]').click();
  await page.locator('[data-project-open]').first().click();
  await page.locator('.pj-phases').waitFor();
  for(const name of ['Prognose','Projectinfo','Afspraken','Meerwerk','Facturatie','Uren','Materiaal','Notities','Logboek','Overzicht']){
   await page.locator('.pd-tabs [data-project-tab="'+name+'"]').click();
   await page.locator('.pd-tabs [aria-current][data-project-tab="'+name+'"]').waitFor();
   assert.ok(await page.locator('.pd-card').count()>0,name);
   await capture(name);
  }
  await page.setViewportSize({width:390,height:844});
  await capture('mobiel');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.setViewportSize({width:1440,height:950});
  await page.locator('[data-project-back]').click();
  await page.locator('[data-project-open]').first().waitFor();
  // Herhaal de overstap met een verversing tijdens het laden van de planning.
  const before=traffic.length;
  const hours=page.locator('#dashboard-sidebar [data-route="uren"]');
  await hours.evaluate(button=>button.addEventListener('click',()=>{
   window.overlapStart=performance.now();
   requestAnimationFrame(()=>{window.overlapRefresh=window.checkWorkspace();});
  },{once:true}));
  await hours.click();
  await page.waitForFunction(()=>document.querySelector('.hours-frame')?.contentDocument?.querySelector('.agenda')?.getBoundingClientRect().width);
  const elapsed=await page.evaluate(()=>Math.round(performance.now()-window.overlapStart));
  await page.evaluate(()=>window.overlapRefresh);
  const overlap=traffic.slice(before);
  assert.ok(overlap.some(r=>r.path==='/api/state'&&r.size<5000));
  assert.equal(overlap.filter(r=>r.path==='/uren/index.html').length,1);
  assert.ok(!overlap.some(r=>r.path==='/api/steel/state'));
  console.log('Uren bij gelijktijdig verversen (ms)',elapsed);
  for(const param of ['','&week=2026-06-08']){
   const start=traffic.length;
   await page.goto(origin+'/uren/index.html?tab=planning'+param);
   await page.locator('.agenda').waitFor();
   assert.equal(traffic.slice(start).filter(r=>r.path==='/uren/api/planning').length,1);
   if(param)assert.match(await page.locator('.agenda .week-select').first().textContent(),/Week 24/);
  }
  console.log('OK: planning, filter, concept werkadres, projectbewaking en directe weeklinks');
 }
 assert.deepEqual(errors,[]);
 for(const [pageName,list] of Object.entries(measurements)){
  console.log(pageName,JSON.stringify({runs:list,average:Math.round(list.reduce((a,b)=>a+b,0)/list.length)}));
 }
}finally{
 await browser?.close();
 await app?.close();
 await rm(dataDir,{recursive:true,force:true,maxRetries:3});
}
