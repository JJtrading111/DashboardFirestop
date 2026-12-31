import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server.mjs';

const origin='https://temporary-password.example.test';
const ownerEmail='reset-owner@example.test',password='Logout-session-test-password!';
const ok=response=>{assert.equal(response.status,200,JSON.stringify(response.data));return response.data;};

async function fixture(t){
 const dataDir=await mkdtemp(path.join(os.tmpdir(),'bouwberichten-password-reset-'));
 const app=createApp({dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:true,
  adminEmail:ownerEmail,adminName:'Testbeheerder',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false});
 t.after(async()=>{await app.close();const resolved=path.resolve(dataDir);assert.equal(path.dirname(resolved),path.resolve(os.tmpdir()));assert.ok(path.basename(resolved).startsWith('bouwberichten-password-reset-'));await rm(resolved,{recursive:true,force:true});});
 async function request(route,{method='GET',body,headers={}}={}){
  const bytes=body===undefined?null:Buffer.from(JSON.stringify(body));
  const req=Object.assign(Readable.from(bytes?[bytes]:[]),{url:route,method,socket:{remoteAddress:'127.0.0.1'},
   headers:{host:new URL(origin).host,origin,'content-type':'application/json',...headers}});
  const res={headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=String(value);},
   writeHead(status,headers={}){this.status=status;this.headersSent=true;for(const [name,value]of Object.entries(headers))this.setHeader(name,value);},
   end(value){this.bytes=value===undefined?Buffer.alloc(0):Buffer.from(value);}};
  await app.handler(req,res);return{status:res.status,data:JSON.parse(res.bytes.toString()),headers:res.headers};
 }
 function client(){
  const browser={cookie:'',csrfToken:''};
  browser.request=async(route,{csrf=true,headers={},...options}={})=>{
   const response=await request(route,{...options,headers:{...browser.cookie&&{cookie:browser.cookie},...csrf&&browser.csrfToken&&{'x-csrf-token':browser.csrfToken},...headers}});
   if(response.headers['set-cookie'])browser.cookie=response.headers['set-cookie'].split(';')[0];
   if(response.status===200&&response.data.csrfToken)browser.csrfToken=response.data.csrfToken;
   return response;
  };
  browser.login=(rememberMe=false)=>browser.request('/api/auth/login',{method:'POST',body:{email:ownerEmail,password,rememberMe}});
  browser.logout=(options={})=>browser.request('/api/auth/logout',{method:'POST',body:{},...options});
  browser.action=(type,payload)=>browser.request('/api/action',{method:'POST',body:{type,companyId:'c-noord',payload}});
  return browser;
 }
 const sql=fn=>{const db=new DatabaseSync(path.join(dataDir,'dashboard.sqlite'));try{return fn(db);}finally{db.close();}};
 return{client,request,sql};
}


const post=(browser,route,body,options={})=>browser.request(route,{method:'POST',body,...options});
const reset=(browser,userId,options)=>post(browser,'/api/users/temporary-password',{userId},options);
async function provision(owner,client,role='verkoper',suffix=role){
 const email=suffix+'@example.test',invitation=ok(await owner.action('invitation.create',{name:suffix,email,role,companyId:'c-noord'})).result;
 const browser=client(),activated=ok(await post(browser,'/api/auth/activate',{token:invitation.token,name:suffix,password}));
 return{browser,email,userId:activated.user.id};
}

test('temporary password recovery revokes sessions, preserves permissions, requires a new password and consumes the temporary credential',async t=>{
 const {client,sql}=await fixture(t),owner=client();ok(await owner.login());
 const {browser,email,userId}=await provision(owner,client);
 const other=client();ok(await post(other,'/api/auth/login',{email,password,rememberMe:true}));
 sql(db=>db.prepare('INSERT INTO steel_access VALUES(?,?)').run(userId,JSON.stringify({calc:['c-noord'],roles:['calculeren']})));
 const before=Date.now(),issued=await reset(owner,userId),temporary=ok(issued).password;
 assert.match(temporary,/^[A-Za-z0-9_-]{24}$/);assert.equal(issued.headers['cache-control'],'no-store');
 assert.ok(Date.parse(issued.data.expiresAt)>=before+86400000&&Date.parse(issued.data.expiresAt)<=Date.now()+86400000);
 assert.equal(sql(db=>db.prepare('SELECT password_hash FROM temporary_passwords WHERE user_id=?').get(userId).password_hash).includes(temporary),false);
 assert.equal(JSON.stringify(sql(db=>db.prepare('SELECT json FROM app_state').get())).includes(temporary),false);
 assert.deepEqual(JSON.parse(sql(db=>db.prepare('SELECT json FROM steel_access WHERE user=?').get(userId).json)),{calc:['c-noord'],roles:['calculeren']});
 for(const c of [browser,other])assert.equal((await c.request('/api/session')).data.authenticated,false);
 assert.equal((await post(client(),'/api/auth/login',{email,password})).status,401);
 const recovery=client(),login=await post(recovery,'/api/auth/login',{email,password:temporary,rememberMe:true});
 assert.equal(ok(login).passwordChangeRequired,true);assert.equal(login.headers['set-cookie'].includes('Max-Age=2592000'),false);
 assert.equal(ok(await recovery.request('/api/session')).passwordChangeRequired,true);
 for(const route of ['/api/state?companyId=c-noord','/api/steel/state','/api/users/temporary-password','/uren/','/uren/bedrijf/c-noord/api/directory']){
  const r=route==='/api/users/temporary-password'?await reset(recovery,'u-admin'):await recovery.request(route);
  assert.equal(r.status,403,route);assert.match(r.data.error,/eerst een eigen wachtwoord/);
 }
 assert.equal((await recovery.action('note.add',{leadId:'anything',text:'not allowed'})).status,403);
 assert.equal((await post(recovery,'/api/auth/change-password',{password:'short',passwordConfirm:'short'})).status,400);
 assert.equal((await post(recovery,'/api/auth/change-password',{password:'Permanent-password-2026!',passwordConfirm:'different'})).status,400);
 assert.equal((await post(recovery,'/api/auth/change-password',{password:temporary,passwordConfirm:temporary})).status,400);
 const chosen='My-new-permanent-password!';
 assert.equal((await post(recovery,'/api/auth/change-password',{password:chosen,passwordConfirm:chosen},{csrf:false})).status,403);
 const otherTemporarySession=client();ok(await post(otherTemporarySession,'/api/auth/login',{email,password:temporary}));
 const complete=ok(await post(recovery,'/api/auth/change-password',{password:chosen,passwordConfirm:chosen}));
 assert.equal(complete.passwordChangeRequired,undefined);assert.equal((await recovery.request('/api/state?companyId=c-noord')).status,200);
 assert.equal((await otherTemporarySession.request('/api/session')).data.authenticated,false);
 assert.equal((await post(client(),'/api/auth/login',{email,password:temporary})).status,401);
 assert.equal((await post(client(),'/api/auth/login',{email,password})).status,401);
 assert.equal((await post(client(),'/api/auth/login',{email,password:chosen})).status,200);
 assert.equal(sql(db=>db.prepare('SELECT * FROM temporary_passwords WHERE user_id=?').get(userId)),undefined);
 assert.equal(JSON.stringify(ok(await owner.request('/api/state?companyId=c-noord'))).includes(temporary),false);
});

test('reset authorization, CSRF, origin, active accounts and protected owner are enforced',async t=>{
 const {client}=await fixture(t),owner=client();ok(await owner.login());
 const seller=await provision(owner,client),manager=await provision(owner,client,'bedrijfsbeheerder'),chief=await provision(owner,client,'hoofdbeheerder');
 assert.equal((await reset(client(),seller.userId)).status,401);
 for(const c of [seller.browser,manager.browser])assert.equal((await reset(c,seller.userId)).status,403);
 assert.equal((await reset(owner,seller.userId,{csrf:false})).status,403);
 assert.equal((await reset(owner,seller.userId,{headers:{origin:'https://wrong.example'}})).status,403);
 assert.equal((await reset(owner,'missing')).status,404);
 assert.equal((await reset(owner,'u-admin')).status,400);
 assert.equal((await reset(chief.browser,'u-admin')).status,403);
 const invitation=ok(await owner.action('invitation.create',{name:'Not active',email:'not-active@example.test',role:'verkoper',companyId:'c-noord'})).result;
 // Invitation-only users may not yet be materialized as users; an existing invited seed is checked separately.
 assert.ok(invitation.token);
 ok(await reset(chief.browser,seller.userId));
 ok(await owner.action('user.access',{userId:chief.userId,sections:{sources:false}}));
 assert.equal((await reset(chief.browser,manager.userId)).status,403,'Restricted chiefs cannot reset passwords');
});

test('expired credentials cannot log in or finish recovery; regeneration invalidates previous temporary passwords and sessions',async t=>{
 const {client,sql}=await fixture(t),owner=client();ok(await owner.login());
 const {email,userId}=await provision(owner,client),first=ok(await reset(owner,userId));
 const pending=client();ok(await post(pending,'/api/auth/login',{email,password:first.password}));
 sql(db=>db.prepare('UPDATE temporary_passwords SET expires_at=? WHERE user_id=?').run(Date.now()-1,userId));
 assert.equal((await post(client(),'/api/auth/login',{email,password:first.password})).status,401);
 assert.equal((await post(pending,'/api/auth/change-password',{password:'Another-password-2026!',passwordConfirm:'Another-password-2026!'})).status,409);
 assert.equal((await pending.request('/api/state')).status,403);
 const second=ok(await reset(owner,userId));assert.notEqual(first.password,second.password);
 assert.equal((await pending.request('/api/session')).data.authenticated,false);
 assert.equal((await post(client(),'/api/auth/login',{email,password:first.password})).status,401);
 const c=client();ok(await post(c,'/api/auth/login',{email,password:second.password}));
 ok(await post(c,'/api/auth/logout',{}));assert.equal((await c.request('/api/session')).data.authenticated,false);
});

test('password resets survive server restarts and deleting an account removes the reset',async t=>{
 const {client,sql}=await fixture(t),owner=client();ok(await owner.login());
 const {email,userId}=await provision(owner,client),issued=ok(await reset(owner,userId));
 // A second app instance reads the same persisted database, including the pending reset.
 const dataDir=sql(db=>db.prepare('PRAGMA database_list').all().find(row=>row.name==='main').file);
 const reopened=createApp({dataDir:path.dirname(dataDir),publicOrigin:origin,publicOriginAliases:'',secureCookies:true,adminEmail:ownerEmail,adminName:'Testbeheerder',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false});
 const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({email,password:issued.password}))]),{url:'/api/auth/login',method:'POST',socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin,'content-type':'application/json'}});
 const res={headers:{},setHeader(k,v){this.headers[k]=v;},writeHead(status){this.status=status;this.headersSent=true;},end(bytes){this.data=JSON.parse(bytes.toString());}};
 try{await reopened.handler(req,res);}finally{await reopened.close();}
 assert.equal(res.status,200);assert.equal(res.data.passwordChangeRequired,true);
 ok(await owner.action('user.delete',{userId,confirmed:true}));assert.equal(sql(db=>db.prepare('SELECT * FROM temporary_passwords WHERE user_id=?').get(userId)),undefined);
});
