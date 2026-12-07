// De Calculator haalt de prijslijst Producten DV op met zijn aanmelding.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createApp} from '../server.mjs';

const origin='https://dv.example.test',password='Calculatie-test-wachtwoord-2026!',email='beheer@example.test';
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};

async function fixture(t){
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'bouw-dv-'));
  const app=createApp({dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminName:'Beheer',adminPassword:password,
    bootstrapToken:'',demoCleanupId:'',seedDemoData:false,
    steelMail:{ready:()=>true,graphReady:()=>false,serviceReady:()=>false,send:async()=>{},test:async()=>{}},
    steelCalculator:({purpose,exchange,code})=>{const actor=exchange(code,purpose);return purpose==='catalog'?[]:{profiles:actor.profiles??null};}});
  t.after(async()=>{await app.close();await rm(dataDir,{recursive:true,force:true});});
  function client(){
    const browser={cookie:'',csrf:'',user:null};
    browser.request=async(route,{method='GET',body}={})=>{
      const bytes=body===undefined?null:Buffer.from(JSON.stringify(body));
      const req=Object.assign(Readable.from(bytes?[bytes]:[]),{url:route,method,socket:{remoteAddress:'127.0.0.1'},
        headers:{host:new URL(origin).host,origin,'content-type':'application/json',...browser.cookie&&{cookie:browser.cookie},...browser.csrf&&{'x-csrf-token':browser.csrf}}});
      const res={headers:{},setHeader(n,v){this.headers[n.toLowerCase()]=String(v);},writeHead(s,h={}){this.status=s;this.headersSent=true;for(const[n,v]of Object.entries(h))this.setHeader(n,v);},end(v){this.bytes=Buffer.from(v||'');}};
      await app.handler(req,res);
      let data;try{data=JSON.parse(res.bytes.toString());}catch{}
      if(res.headers['set-cookie'])browser.cookie=res.headers['set-cookie'].split(';')[0];
      if(res.status===200&&data?.csrfToken)browser.csrf=data.csrfToken;
      if(res.status===200&&data?.user)browser.user=data.user;
      return {status:res.status,data};
    };
    browser.action=(type,payload={},companyId=browser.user?.companyId??'')=>browser.request('/api/action',{method:'POST',body:{type,payload,companyId}});
    browser.act=(action,p={})=>browser.request('/api/steel/action',{method:'POST',body:{action,...p}});
    return browser;
  }
  const owner=client();ok(await owner.request('/api/auth/login',{method:'POST',body:{email,password}}));
  const noord='c-noord';
  const configs=ok(await owner.request('/api/steel/state')).companies;
  ok(await owner.act('settings',{...configs.find(c=>c.id===noord).config,nativeId:15,threshold:25,company:noord}));
  async function lease(browser){
    const open=ok(await browser.act('openWorkspace'));
    return ok(await browser.request('/api/steel/identity',{method:'POST',body:{code:open.code,purpose:'open'}})).lease;
  }
  return {owner,client,noord,lease};
}

test('de prijslijst komt met artikelnummer, maatvoering en verkoopprijs mee', async t=>{
  const f=await fixture(t);
  ok(await f.owner.request('/api/dv-products',{method:'POST',body:{name:'Brandmanchet Ø110',unit:'stuks',dimensions:'Ø110',salePrice:'18,50',purchasePrice:'9,25'}}));
  ok(await f.owner.request('/api/dv-products',{method:'POST',body:{name:'Kabeldoorvoer Ø50',unit:'stuks',dimensions:'Ø50',salePrice:'7,95'}}));
  const code=await f.lease(f.owner);
  const lijst=ok(await f.owner.request('/api/steel/dv-products',{method:'POST',body:{lease:code,nativeId:15}})).products;
  assert.equal(lijst.length,2);
  const manchet=lijst.find(p=>p.name==='Brandmanchet Ø110');
  assert.equal(manchet.dimensions,'Ø110');
  assert.equal(manchet.saleCents,1850);
  assert.equal(manchet.unit,'stuks');
  assert.match(manchet.articleNumber,/^DV-\d{4}$/);
});

test('zonder geldige aanmelding komt er geen prijslijst', async t=>{
  const f=await fixture(t);
  const zonder=await f.owner.request('/api/steel/dv-products',{method:'POST',body:{lease:'x'.repeat(43),nativeId:15}});
  assert.equal(zonder.status,401);
});
