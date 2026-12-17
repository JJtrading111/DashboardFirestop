import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createApp} from '../server.mjs';

const origin='https://user-dossiers.example.test',email='owner@example.test',password='Test-password-dossier-2026!';
const ok=r=>{assert.equal(r.status,200,r.bytes.toString());return r.json();};
const act=(c,type,payload,companyId='c-noord')=>c.request('/api/action',{method:'POST',body:{type,payload,companyId}});
const post=(c,route,body,options={})=>c.request(route,{method:'POST',body,...options});
test('roles, dossier endpoints, notifications and files integrate with real dashboard sessions and persist',async t=>{
 const dataDir=await mkdtemp(path.join(tmpdir(),'msgroup-user-dossiers-'));
 let app;
 const start=()=>createApp({dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:true,adminEmail:email,adminName:'Beheerder test',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false});
 app=start();
 t.after(async()=>{await app?.close();await rm(dataDir,{recursive:true,force:true});});
 function client(){
  const c={cookie:'',csrf:''};
  c.request=async(url,{method='GET',body,csrf=true,headers={}}={})=>{
   const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{url,method,socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin,'content-type':'application/json',...c.cookie&&{cookie:c.cookie},...csrf&&c.csrf&&{'x-csrf-token':c.csrf},...headers}});
   const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},writeHead(status,headers){this.status=status;this.headersSent=true;for(const [k,v]of Object.entries(headers||{}))this.setHeader(k,v);},end(data){this.bytes=Buffer.from(data||'');}};
   await app.handler(req,res);
   if(res.headers['set-cookie'])c.cookie=res.headers['set-cookie'].split(';')[0];
   const r={status:res.status,headers:res.headers,bytes:res.bytes,json:()=>JSON.parse(res.bytes.toString())};
   if(res.headers['content-type']?.includes('application/json')&&r.json().csrfToken)c.csrf=r.json().csrfToken;
   return r;
  };
  return c;
 }
 const owner=client();ok(await post(owner,'/api/auth/login',{email,password}));
 async function provision(role,suffix,companyId='c-noord'){
  const invitation=ok(await act(owner,'invitation.create',{name:suffix,email:suffix+'@example.test',companyId,role})).result;
  const c=client(),user=ok(await post(c,'/api/auth/activate',{token:invitation.token,name:suffix,password})).user;
  return {c,user};
 }
 const otherCompanyResult=ok(await act(owner,'company.create',{name:'Andere organisatie'}));
 const otherCompany=otherCompanyResult.state.companies.find(c=>c.name==='Andere organisatie').id;
 const zzp=await provision('zzp','zzp'),admin=await provision('administratie','administratie'),remote=await provision('administratie','remote',otherCompany),calc=await provision('calculator','calculator'),inspector=await provision('inspecteur','inspecteur');
 const state=async(c,companyId='c-noord')=>ok(await c.request('/api/state?companyId='+companyId)).state;
 assert.equal((await state(zzp.c)).users.find(u=>u.id===zzp.user.id).urenRole,'worker');
 assert.equal((await state(calc.c)).users.find(u=>u.id===calc.user.id).role,'calculator');
 assert.equal((await state(inspector.c)).users.find(u=>u.id===inspector.user.id).role,'inspecteur');
 assert.equal((await act(admin.c,'invitation.create',{name:'Onbevoegd',email:'no@example.test',role:'bedrijfsbeheerder',companyId:'c-noord'})).status,403);
 const endpoint='/api/user-dossiers',body={action:'add',userId:zzp.user.id,label:'VCA',filename:'VCA.pdf',base64:Buffer.from('%PDF-1.7 document').toString('base64'),expiresOn:'2020-01-01'};
 assert.equal((await client().request(endpoint)).status,401);
 assert.equal((await post(owner,endpoint,body,{csrf:false})).status,403);
 assert.equal((await post(zzp.c,endpoint,body)).status,404);
 const saved=ok(await post(owner,endpoint,body)).documents[0],download=endpoint+'/'+saved.id+'/download';
 assert.equal((await state(owner)).documentAlerts[0].label,'VCA');
 assert.equal((await state(zzp.c)).documentAlerts.length,0);
 assert.equal((await state(owner)).documentSummaries[zzp.user.id].expired,1);
 assert.equal(ok(await zzp.c.request(endpoint)).documents[0].label,'VCA');
 assert.equal((await zzp.c.request(download)).bytes.toString(),'%PDF-1.7 document');
 assert.match((await owner.request(download)).headers['content-disposition'],/^attachment/);
 assert.equal((await owner.request(download)).headers['cache-control'],'no-store');
 assert.equal((await admin.c.request(download)).status,404);
 assert.equal((await remote.c.request(endpoint+'?userId='+zzp.user.id)).status,404);
 const settings='/api/user-dossier-settings',rules=ok(await owner.request(settings)).rules;
 rules.zzp={days:10,recipients:['administratie']};
 assert.equal((await post(admin.c,settings,{rules})).status,403);
 ok(await post(owner,settings,{rules}));
 assert.equal((await state(owner)).documentAlerts.length,0);
 assert.equal((await state(admin.c)).documentAlerts[0].userId,zzp.user.id);
 assert.equal((await state(remote.c,otherCompany)).documentAlerts.length,0);
 assert.equal((await state(admin.c)).documentAlerts[0].canOpen,false);
 assert.equal((await admin.c.request(download)).status,404);
 await app.close();app=start();
 assert.equal(ok(await owner.request(endpoint+'?userId='+zzp.user.id)).documents.length,1);
 assert.equal((await state(admin.c)).documentAlerts.length,1);
 ok(await post(owner,endpoint,{action:'update',id:saved.id,label:'VCA VOL',expiresOn:''}));
 assert.equal((await state(admin.c)).documentAlerts.length,0);
 ok(await act(owner,'user.update',{userId:zzp.user.id,role:'calculator',companyId:'c-noord'}));
 assert.equal((await zzp.c.request(endpoint)).status,401);
 assert.equal(ok(await owner.request(endpoint+'?userId='+zzp.user.id)).documents[0].label,'VCA VOL');
 ok(await act(owner,'user.delete',{userId:zzp.user.id,confirmed:true}));
 assert.equal((await owner.request(download)).status,404);
 // The new client module is actually served, not just present on disk.
 assert.equal((await owner.request('/user-dossiers-ui.mjs')).status,200);
});
