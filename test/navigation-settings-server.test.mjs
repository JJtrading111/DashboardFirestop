import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server.mjs';
import {navigationSections,hasRouteAccess,hasSectionAccess,buildCallReport,reportRows} from '../public/model.mjs';

const origin='https://navigation-settings.example.test',password='Navigation-test-password-2026!',email='navigation-owner@example.test';
const routes=navigationSections.flatMap(section=>section.items.map(([route])=>route));
const accepted=response=>{assert.equal(response.status,200,JSON.stringify(response.data));return response.data;};

async function fixture(t){
 const dataDir=await mkdtemp(path.join(os.tmpdir(),'bouw-navigation-test-'));
 const options={dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminName:'Menuhoofdbeheerder',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false};
 let app=createApp(options);
 t.after(async()=>{await app.close();const target=path.resolve(dataDir);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.ok(path.basename(target).startsWith('bouw-navigation-test-'));await rm(target,{recursive:true,force:true});});
 function client(){
  const browser={cookie:'',csrf:'',user:null};
  browser.request=async(route,{method='GET',body,csrf=true,requestOrigin=origin}={})=>{
   const bytes=body===undefined?null:Buffer.from(JSON.stringify(body));
   const req=Object.assign(Readable.from(bytes?[bytes]:[]),{url:route,method,socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin:requestOrigin,'content-type':'application/json',...browser.cookie&&{cookie:browser.cookie},...csrf&&browser.csrf&&{'x-csrf-token':browser.csrf}}});
   const res={headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=String(value);},writeHead(status,headers={}){this.status=status;this.headersSent=true;for(const[name,value]of Object.entries(headers))this.setHeader(name,value);},end(value){this.bytes=value===undefined?Buffer.alloc(0):Buffer.from(value);}};
   await app.handler(req,res);let data;try{data=JSON.parse(res.bytes.toString());}catch{}
   if(res.headers['set-cookie'])browser.cookie=res.headers['set-cookie'].split(';')[0];if(res.status===200&&data?.csrfToken)browser.csrf=data.csrfToken;if(res.status===200&&data?.user)browser.user=data.user;
   return{status:res.status,data,headers:res.headers};
  };
  browser.action=(type,payload={},companyId=browser.user?.companyId??'',extra={})=>browser.request('/api/action',{method:'POST',body:{type,payload,companyId},...extra});
  browser.state=async(companyId='')=>accepted(await browser.request('/api/state'+(companyId?'?companyId='+encodeURIComponent(companyId):''))).state;
  return browser;
 }
 const owner=client();accepted(await owner.request('/api/auth/login',{method:'POST',body:{email,password}}));
 async function member(role='verkoper',companyId='c-noord',name='Gebruiker '+randomUUID()){
  const invitation=accepted(await owner.action('invitation.create',{name,email:randomUUID()+'@example.test',companyId,role})).result;
  const browser=client();accepted(await browser.request('/api/auth/activate',{method:'POST',body:{token:invitation.token,name,password}}));return browser;
 }
 const createLead=async(title='Menu testproject',companyId='c-noord')=>accepted(await owner.action('lead.create',{title,source:'bouw',organization:'Menu testorganisatie',city:'Utrecht',contact:'Contact',phone:'030-1234567',email:'contact@example.test',description:'Een project voor uitsluitend synthetische tests.'},companyId)).result.lead;
 function stored(){const db=new DatabaseSync(path.join(dataDir,'dashboard.sqlite'));try{return JSON.parse(db.prepare('SELECT json FROM app_state WHERE id=1').get().json);}finally{db.close();}}
 return{owner,member,createLead,stored,async restart(){await app.close();app=createApp(options);}};
}

test('menu order is persisted for all accounts, including an account with settings disabled, and survives restart',async t=>{
 const f=await fixture(t),seller=await f.member();
 const order={sections:['calculator','management','sales','uren','offers','projects'],items:{sales:['reports','kanban'],management:['settings','team']}};
 const result=accepted(await f.owner.action('navigation.update',{order})).result.navigationOrder;
 assert.deepEqual(result.sections,['home','calculator','management','calls','sales','uren','offers','projects','nieuw','onderhoud']);assert.deepEqual(result.items.sales.slice(0,2),['reports','kanban']);
 assert.deepEqual(result.items.home,['dashboard']);
 assert.equal(result.items.sales.length,navigationSections.find(section=>section.key==='sales').items.length);
 accepted(await f.owner.action('user.menu-access',{userId:seller.user.id,permissions:{settings:false}}));
 const before=await seller.state();assert.deepEqual(before.settings.navigationOrder,result);assert.equal(hasRouteAccess(before.users.find(user=>user.id===seller.user.id),'settings'),false);
 assert.ok(f.stored().feed.some(item=>item.text==='Menuvolgorde bijgewerkt.'));
 await f.restart();assert.deepEqual((await seller.state()).settings.navigationOrder,result);assert.deepEqual((await f.owner.state()).settings.navigationOrder,result);
});

test('only unrestricted chiefs can save order or per-user menu access and protected owner access cannot be changed',async t=>{
 const f=await fixture(t),seller=await f.member(),manager=await f.member('bedrijfsbeheerder'),chief=await f.member('hoofdbeheerder');
 for(const browser of [seller,manager]){
  assert.equal((await browser.action('navigation.update',{order:{}})).status,403);
  assert.equal((await browser.action('user.menu-access',{userId:seller.user.id,permissions:{calculator:true}})).status,403);
 }
 accepted(await chief.action('navigation.update',{order:{sections:['management']}}));
 accepted(await chief.action('user.menu-access',{userId:seller.user.id,permissions:{calculator:true}}));
 assert.equal((await chief.action('user.menu-access',{userId:f.owner.user.id,permissions:{settings:false}})).status,403);
 accepted(await f.owner.action('user.menu-access',{userId:chief.user.id,permissions:{reports:false}}));
 assert.equal((await chief.action('navigation.update',{order:{}})).status,403);
 assert.equal((await chief.action('user.menu-access',{userId:chief.user.id,permissions:{reports:true}})).status,403);
 assert.equal((await chief.action('invitation.create',{name:'Escalatie',email:'escalation@example.test',role:'hoofdbeheerder',companyId:'c-noord'})).status,403);
 assert.equal((await chief.action('user.update',{userId:seller.user.id,companyId:'c-noord',role:'hoofdbeheerder'})).status,403);
});

test('unknown, duplicate, malformed and cross-section navigation payloads reject atomically',async t=>{
 const f=await fixture(t),seller=await f.member();
 for(const order of [null,[],{unknown:[]},{sections:['sales','sales']},{sections:['unknown']},{sections:'sales'},{items:[]},{items:{unknown:[]}},{items:{sales:['calls','calls']}},{items:{sales:['settings']}},{items:{calculator:[true]}}]){
  const before=f.stored();assert.equal((await f.owner.action('navigation.update',{order})).status,400,JSON.stringify(order));assert.deepEqual(f.stored(),before);
 }
 for(const permissions of [null,[],{unknown:true},{calls:'false'},{constructor:true},JSON.parse('{"__proto__":true}')]){
  const before=f.stored();assert.equal((await f.owner.action('user.menu-access',{userId:seller.user.id,permissions})).status,400,JSON.stringify(permissions));assert.deepEqual(f.stored(),before);
 }
 assert.equal((await f.owner.action('user.menu-access',{userId:'missing',permissions:{calls:true}})).status,404);
 for(const [type,payload]of [['navigation.update',{order:{}}],['user.menu-access',{userId:seller.user.id,permissions:{calls:false}}]]){
  const before=f.stored();assert.equal((await f.owner.action(type,payload,'c-noord',{csrf:false})).status,403);assert.deepEqual(f.stored(),before);
  assert.equal((await f.owner.action(type,payload,'c-noord',{requestOrigin:'https://foreign.example.test'})).status,403);assert.deepEqual(f.stored(),before);
 }
});

test('granting every route to a seller preserves role, company boundaries and destructive-action restrictions',async t=>{
 const f=await fixture(t),b=accepted(await f.owner.action('company.create',{name:'Ander bedrijf'})).result.company,seller=await f.member(),colleague=await f.member(),foreign=await f.member('verkoper',b.id),lead=await f.createLead();
 accepted(await f.owner.action('note.add',{leadId:lead.id,text:'Geheim van het andere bedrijf'},b.id));
 const permissions=Object.fromEntries(routes.map(route=>[route,true]));
 accepted(await f.owner.action('user.menu-access',{userId:seller.user.id,permissions}));
 const state=await seller.state(),account=state.users.find(user=>user.id===seller.user.id);
 assert.equal(account.role,'verkoper');assert.equal(account.companyId,'c-noord');assert.deepEqual(account.menuAccess,permissions);
 for(const route of routes)assert.equal(hasRouteAccess(account,route),!['bug-reports','dv-offer-texts','notifications'].includes(route),route);
 assert.equal((await seller.request('/api/notifications/settings')).status,403);
 assert.equal((await seller.request('/api/notifications')).status,200);
 assert.equal((await seller.request('/api/steel/action',{method:'POST',body:{company:'c-noord',action:'dvOfferTexts',profileId:1}})).status,403);
 assert.equal((await seller.request('/uren/api/session')).status,403,'Een zichtbaar menu kan geen urenrol verlenen.');
 assert.equal((await seller.request('/uren/bedrijf/c-noord/api/session')).status,403);
 assert.deepEqual(state.companies.map(company=>company.id),['c-noord']);assert.deepEqual(Object.keys(state.workspaces),['c-noord']);
 assert.equal(state.users.some(user=>user.id===foreign.user.id),false);assert.equal(JSON.stringify(state).includes('Geheim van het andere bedrijf'),false);
 assert.equal((await seller.request('/api/state?companyId='+b.id)).status,403);
 for(const [type,payload]of [['lead.delete',{leadId:lead.id,confirmed:true}],['company.create',{name:'Verboden'}],['source.create',{name:'Verboden'}],['settings.update',{cooldownHours:0}],['user.update',{userId:colleague.user.id,role:'hoofdbeheerder',companyId:'c-noord'}]])assert.equal((await seller.action(type,payload)).status,403,type);
 const otherState=await colleague.state();assert.equal(otherState.users.find(user=>user.id===seller.user.id).menuAccess,undefined);
 assert.deepEqual((await f.owner.state()).users.find(user=>user.id===seller.user.id).menuAccess,permissions);
 assert.ok(f.stored().feed.some(item=>item.text.includes('Menutoegang bijgewerkt voor')));
});

test('revoking the complete leads area immediately removes data and rejects stale writes without ending the session',async t=>{
 const f=await fixture(t),seller=await f.member(),lead=await f.createLead();
 accepted(await seller.action('call.record',{leadId:lead.id}));const before=await seller.state(),calls=buildCallReport(before),conversion=reportRows(before);
 const permissions=Object.fromEntries(routes.filter(route=>['dashboard','leads','kanban','calls','callbacks','feed','reports','seller-overview','all-companies','deleted-leads'].includes(route)).map(route=>[route,false]));
 accepted(await f.owner.action('user.menu-access',{userId:seller.user.id,permissions}));
 const hidden=await seller.state();assert.deepEqual(hidden.leads,[]);assert.deepEqual(hidden.workspaces,{});assert.deepEqual(hidden.callLog,[]);assert.equal((await seller.request('/api/session')).data.authenticated,true);
 assert.equal((await seller.action('note.add',{leadId:lead.id,text:'Verouderd scherm'})).status,403);
 assert.equal((await seller.action('call.record',{leadId:lead.id})).status,403);
 accepted(await f.owner.action('user.menu-access',{userId:seller.user.id,permissions:{reports:true}}));
 const restored=await seller.state();assert.equal(hasSectionAccess(restored.users.find(user=>user.id===seller.user.id),'leads'),true);assert.deepEqual(buildCallReport(restored),calls);assert.deepEqual(reportRows(restored),conversion);
 assert.equal(hasRouteAccess(restored.users.find(user=>user.id===seller.user.id),'leads'),false);
});

test('a granted logbook is readable but cannot manage central sources or retry imports',async t=>{
 const f=await fixture(t),seller=await f.member();
 assert.equal((await seller.request('/api/source-logbook')).status,403);
 accepted(await f.owner.action('user.menu-access',{userId:seller.user.id,permissions:{logbook:true}}));
 const result=accepted(await seller.request('/api/source-logbook'));assert.ok(Array.isArray(result.entries));
 assert.equal((await seller.action('source.scraper.retry',{id:'bouw',jobId:'missing'})).status,403);
 assert.equal((await seller.action('source.import.rotate',{id:'bouw'})).status,403);
 accepted(await f.owner.action('user.menu-access',{userId:seller.user.id,permissions:{logbook:false}}));
 assert.equal((await seller.request('/api/source-logbook')).status,403);
});

test('own-company reports count distinct call IDs at the same instant before and during a foreign waiting period',async t=>{
 const f=await fixture(t),seller=await f.member(),lead=await f.createLead(),b=accepted(await f.owner.action('company.create',{name:'Andere bellerfirma'})).result.company;
 accepted(await f.owner.action('settings.update',{cooldownHours:0}));
 const nativeNow=Date.now,instant=nativeNow();
 try{
  Date.now=()=>instant;
  accepted(await seller.action('call.record',{leadId:lead.id,outcome:'reached',person:'Eigen gesprekspersoon',detail:'Eigen gespreksdetails'}));
  accepted(await seller.action('call.record',{leadId:lead.id,outcome:'unanswered'}));
 }finally{Date.now=nativeNow;}
 accepted(await seller.action('note.add',{leadId:lead.id,text:'Eigen notitie alleen zichtbaar bij een beschikbare lead.'}));
 const full=await f.owner.state(),expected=buildCallReport(full,{companyId:'c-noord'}),visible=await seller.state();
 const calls=visible.callLog.filter(call=>call.companyId==='c-noord'&&call.leadId===lead.id);
 assert.equal(calls.length,2);assert.equal(calls[0].at,calls[1].at);assert.notEqual(calls[0].id,calls[1].id);
 assert.equal(expected.totals.calls,2);assert.equal(buildCallReport(visible).totals.calls,2);assert.deepEqual(buildCallReport(visible).totals,expected.totals);
 accepted(await f.owner.action('call.record',{leadId:lead.id},b.id));accepted(await f.owner.action('settings.update',{cooldownHours:48}));
 const hidden=await seller.state();assert.equal(hidden.leads.some(item=>item.id===lead.id),false);
 assert.equal(hidden.callLog.length,2);assert.equal(hidden.callLog.every(call=>call.companyId==='c-noord'),true);
 assert.deepEqual(new Set(hidden.callLog.map(call=>call.id)),new Set(calls.map(call=>call.id)));
 assert.equal(JSON.stringify(hidden).includes('Eigen gesprekspersoon'),false);assert.equal(JSON.stringify(hidden).includes('Eigen gespreksdetails'),false);assert.equal(JSON.stringify(hidden).includes('Eigen notitie alleen zichtbaar'),false);
 assert.deepEqual(buildCallReport(hidden).totals,expected.totals);
 assert.equal((await seller.action('note.add',{leadId:lead.id,text:'Een verouderd venster'})).status,404);
});

test('a granted deleted-lead overview contains only own-company archival display metadata and reports stay exact',async t=>{
 const f=await fixture(t),seller=await f.member(),b=accepted(await f.owner.action('company.create',{name:'Andere archiefwerkplek'})).result.company;
 const own=await f.createLead('Eigen historisch project'),foreign=await f.createLead('Alleen andere firma historie',b.id);
 accepted(await seller.action('call.record',{leadId:own.id}));accepted(await seller.action('note.add',{leadId:own.id,text:'Eigen historie'}));
 accepted(await f.owner.action('note.add',{leadId:foreign.id,text:'Andere firma geheime historie'},b.id));
 accepted(await f.owner.action('lead.delete',{leadId:own.id,confirmed:true,reason:'Geen werkzaamheden voor de groep.'}));
 accepted(await f.owner.action('lead.delete',{leadId:foreign.id,confirmed:true,reason:'Andere firma verwijderreden.'}));
 const before=await seller.state(),calls=buildCallReport(before),conversion=reportRows(before);
 assert.deepEqual(before.archivedLeads.map(lead=>lead.id),[own.id]);assert.equal(before.archivedLeads[0].title,undefined);
 accepted(await f.owner.action('user.menu-access',{userId:seller.user.id,permissions:{'deleted-leads':true}}));
 const granted=await seller.state();assert.deepEqual(granted.archivedLeads.map(lead=>lead.id),[own.id]);
 const archived=granted.archivedLeads[0];assert.equal(archived.title,'Eigen historisch project');assert.equal(archived.deletionReason,'Geen werkzaamheden voor de groep.');assert.equal(archived.deletedById,f.owner.user.id);assert.ok(archived.deletedAt);assert.equal(archived.phone,undefined);assert.equal(archived.contact,undefined);
 assert.equal(JSON.stringify(granted.archivedLeads).includes('Alleen andere firma historie'),false);assert.equal(JSON.stringify(granted).includes('Andere firma geheime historie'),false);assert.equal(JSON.stringify(granted).includes('Andere firma verwijderreden.'),false);assert.deepEqual(buildCallReport(granted),calls);assert.deepEqual(reportRows(granted),conversion);
 accepted(await f.owner.action('user.menu-access',{userId:seller.user.id,permissions:{'deleted-leads':false}}));assert.equal((await seller.state()).archivedLeads[0].title,undefined);
});

test('the original administrator can change menu order after deleting the final empty company',async t=>{
 const f=await fixture(t);
 accepted(await f.owner.action('user.update',{userId:f.owner.user.id,companyId:null,role:'hoofdbeheerder'}));
 accepted(await f.owner.action('company.delete',{companyId:'c-noord',confirmed:true},'c-noord'));
 const result=accepted(await f.owner.action('navigation.update',{order:{sections:['management']}},''));
 assert.equal(result.state.companies.length,0);assert.deepEqual(result.state.settings.navigationOrder.sections.slice(0,2),['home','management']);
});

test('Uren uses dashboard identities and only the owner can assign roles',async t=>{
 const f=await fixture(t),worker=await f.member(),chief=await f.member('hoofdbeheerder');
 const get=(client,path)=>client.request('/uren/api/'+path);
 const post=(client,path,body)=>client.request('/uren/api/'+path,{method:'POST',body});
 const directory=accepted(await get(f.owner,'directory'));
 assert.ok(directory.canEdit);
 assert.equal(directory.users.find(u=>u.id===worker.user.id).role,'');
 assert.deepEqual(directory.users.filter(u=>u.role==='admin').map(u=>u.id),['u-admin']);
 assert.equal((await get(chief,'directory')).status,403);
 assert.equal((await get(worker,'session')).status,403);
 const owner=accepted(await get(f.owner,'session'));
 assert.equal(owner.user.id,'u-admin');assert.equal(owner.demo,false);assert.deepEqual(owner.accounts,[]);
 assert.equal((await post(f.owner,'auth/demo',{id:'demo-admin'})).status,403);
 assert.equal((await post(f.owner,'directory',{id:'u-admin',role:''})).status,400);
 accepted(await post(f.owner,'directory',{id:worker.user.id,role:'worker'}));
 const linked=accepted(await get(worker,'session'));
 assert.equal(linked.user.id,worker.user.id);assert.equal(linked.user.role,'worker');assert.equal(linked.user.needsPin,true);
 assert.equal((await get(worker,'directory')).status,403);
 assert.equal((await post(worker,'directory',{id:worker.user.id,role:'admin'})).status,403);
 accepted(await post(f.owner,'directory',{id:chief.user.id,role:'admin'}));
 assert.equal(accepted(await get(chief,'directory')).canEdit,false);
 assert.equal((await post(chief,'directory',{id:worker.user.id,role:'admin'})).status,403);
 await f.restart();
 assert.equal(accepted(await get(worker,'session')).user.id,worker.user.id);
 accepted(await post(f.owner,'directory',{id:worker.user.id,role:''}));
 assert.equal((await get(worker,'session')).status,403);
});
