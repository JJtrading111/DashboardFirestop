import {createApp} from './server.mjs';
import {chromium} from './scraper/node_modules/playwright/index.mjs';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
const password=randomUUID(),email='owner@example.invalid';
const app=createApp({dataDir:':memory:',secureCookies:false,publicOrigin:'',adminEmail:email,adminPassword:password,seedDemoData:false});
await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+app.server.address().port;
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:1280,height:800}});
 page.setDefaultTimeout(7500);
 page.on('pageerror',err=>console.error('UI error',err.message));
 const login=await page.request.post(base+'/api/auth/login',{data:{email,password}});
 assert.equal(login.status(),200);
 await page.goto(base+'/uren/',{waitUntil:'domcontentloaded'});
 const frame=page.frameLocator('iframe.hours-frame');
 await frame.getByRole('button',{name:'Gebruikers',exact:true}).click();
 await frame.getByRole('heading',{name:'Dashboardgebruikers'}).waitFor();
 assert(await frame.getByText(email,{exact:true}).isVisible());
 const rail=page.locator('#dashboard-sidebar');
 assert(await rail.getByRole('button',{name:'Uren',exact:true}).isVisible());
 await page.setViewportSize({width:390,height:844});
 await page.waitForFunction(()=>{const rail=document.querySelector('#dashboard-sidebar').getBoundingClientRect(),frame=document.querySelector('.hours-frame').getBoundingClientRect();return rail.x>=0&&frame.x>=rail.right-1&&frame.right<=innerWidth+1;});
 await rail.getByRole('button',{name:'Leads',exact:true}).click();
 await rail.getByRole('button',{name:'Alle leads',exact:true}).click();
 assert.equal(await page.locator('iframe.hours-frame').count(),0);
 console.log('Desktop and mobile hours navigation verified.');
}finally{await browser.close();await app.close();}
