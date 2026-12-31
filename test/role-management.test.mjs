import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../server.mjs';
import {areas,can,scopeFor} from '../public/permissions.mjs';
import {resolveRoles} from '../public/role-resolver.mjs';

const origin='https://rollen.example.test',password='Test-toewijzingen-2026!',email='rollen@example.test',cid='c-noord';
const makeRole=(name,permissions,scopes={})=>({name,permissions,description:'Test',color:'#245c70',archived:false,
 scopes:{...Object.fromEntries(areas.map(a=>[a.id,'selected'])),...scopes}});
async function fixture(t){
 const dataDir=await mkdtemp(join(tmpdir(),'dashboard-rollen-'));
 const start=()=>createApp({dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminPassword:password,steelCalculator:async()=>({offers:[]})});
 let app=start();
 t.after(async()=>{await app.close();await rm(dataDir,{recursive:true,force:true});});
 function client(){
  let cookie='',csrf='';
  return async(path,body,expected=200)=>{
   const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{
    method:body?'POST':'GET',url:path,socket:{remoteAddress:'127.0.0.1'},
    headers:{host:new URL(origin).host,origin,cookie,'content-type':'application/json','x-csrf-token':csrf}
   });
   const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},writeHead(s){this.status=s;},end(bytes){this.result=bytes?JSON.parse(bytes.toString()):null;}};
   await app.handler(req,res);
   if(res.headers['set-cookie'])cookie=res.headers['set-cookie'].split(';')[0];
   if(res.result?.csrfToken)csrf=res.result.csrfToken;
   assert.equal(res.status,expected,path+' '+body?.action+' '+(res.result?.error||res.result?.message||''));
   return res.result;
  };
 }
 const admin=client();
 await admin('/api/auth/login',{email,password});
 const action=(who,type,payload,companyId=cid,status)=>who('/api/action',{type,companyId,payload},status);
 const second=(await action(admin,'company.create',{name:'Hestia'})).result.company.id;
 const list=()=>admin('/api/roles',{action:'list'});
 const send=async(body,status)=>admin('/api/roles',{revision:(await list()).revision,confirm:true,...body},status);
 const create=async role=>(await send({action:'save',roles:[role]})).roles.find(r=>r.name===role.name);
 async function invite(role,name,central=true){
  const inv=(await action(admin,'invitation.create',{name,role,email:name+'@example.test',companyId:cid,central})).result;
  const who=client(),{user}=await who('/api/auth/activate',{token:inv.token,name,password});
  return {who,id:user.id};
 }
 const assign=(userId,assignments,exceptions={},other={},status)=>send({action:'assign',userId,companyId:cid,assignments,exceptions,...other},status);
 return {admin,client,list,send,create,action,invite,second,assign,restart:async()=>{await app.close();app=start();}};
}
test('werkelijke rechten per bedrijf, gecombineerde rollen, controle vooraf, live blokkade en herstel na herstart',async t=>{
 const f=await fixture(t),{admin,list,create,invite,second,assign,action,send}=f;
 const roles=await list();
 assert.equal(roles.roles.length,17);
 const reader=await create(makeRole('Lezer',['menu.leads']));
 const author=await create(makeRole('Schrijver',['menu.leads','leads.note','leads.callback']));
 const {who,id}=await invite(reader.id,'Arie');
 const lead=(await action(admin,'lead.create',{title:'Proef',organization:'Test',city:'Gouda',source:'bouw',contact:'Test',phone:'0123456789',email:'test@example.test',description:'Dossier'})).result.leadId;
 const note={leadId:lead,text:'Opvolgen'};
 await action(who,'note.add',note,cid,403);
 await who('/api/roles',{action:'list'},403);
 const binding={[cid]:[reader.id,author.id],[second]:[reader.id]};
 const denied={[cid]:{'leads.callback':false}};
 const {impact}=await assign(id,binding,denied,{confirm:false});
 assert.ok(impact.changes.some(x=>x.includes('Notities')));
 await action(who,'note.add',note,cid,403);
 const saved=await assign(id,binding,denied);
 assert.equal(saved.users.find(u=>u.id===id).effective[cid].permissions.includes('leads.callback'),false);
 await action(who,'note.add',note);
 await action(who,'note.add',note,second,403);
 await action(who,'workspace.save',{leadId:lead,changes:{priority:'high'}},cid,403);
 const one=await assign(id,binding,{...denied,[second]:{'leads.note':true}},{confirm:false});
 assert.deepEqual(one.impact.companies,['Hestia']);
 await assign(id,binding,{...denied,[second]:{'leads.note':true}});
 await action(who,'note.add',note,second);
 const preview=await send({action:'preview',userId:id});
 assert.deepEqual(preview.companies.find(c=>c.id===cid).records,['Proef']);
 await who('/api/roles',{action:'preview',userId:id},403);
 const earlier=(await list()).revision;
 await send({action:'save',roles:[{...author,permissions:['menu.leads','leads.edit','leads.callback']}]});
 await send({revision:earlier,action:'save',roles:[author]},409);
 await action(who,'note.add',note,cid,403);
 await action(who,'note.add',note,second);
 await f.restart();
 const state=(await who('/api/state')).state,actor=state.users.find(u=>u.id===id);
 assert.equal(can(actor,'leads.callback',cid),false);
 assert.equal(can(actor,'leads.edit',cid),true);
 assert.equal(can(actor,'leads.edit',second),false);
 assert.equal(can(actor,'leads.note',second),true);
 assert.ok((await list()).history.some(entry=>entry.changes.some(x=>x.includes('Blokkeren'))));
 await assign(id,binding);
 await action(who,'note.add',note,second,403);
 await action(who,'workspace.update',{leadId:lead,field:'priority',value:'high'});
});
test('bestaande accounts behouden hun menukeuzes bij een centrale wijziging',async t=>{
 const {admin,list,send,invite,action}=await fixture(t);
 const {who,id}=await invite('verkoper','Daan',false);
 await action(admin,'user.menu-access',{userId:id,permissions:{reports:false,leads:true}});
 const actor=async()=> (await who('/api/state')).state.users.find(u=>u.id===id);
 assert.equal((await actor()).rbac,undefined);
 const role=(await list()).roles.find(r=>r.id==='verkoper');
 const change={action:'save',roles:[{...role,permissions:role.permissions.filter(k=>k!=='menu.leads'&&k!=='leads.note')}]};
 const {impact}=await send({...change,confirm:false});
 assert.deepEqual(impact.users,['Daan']);
 assert.equal((await actor()).rbac,undefined);
 await send(change);
 const after=await actor();
 assert.ok(can(after,'menu.leads',cid));
 assert.ok(!can(after,'menu.reports',cid));
 assert.ok(!can(after,'leads.note',cid));
 await action(admin,'user.menu-access',{userId:id,permissions:{reports:true}},cid,409);
});
test('beschermde en gekoppelde rollen, delegatie en controle van rollen binnen eigen bevoegdheden',async t=>{
 const {admin,second,send,create,list,invite,assign}=await fixture(t);
 const owner=(await list()).roles.find(r=>r.protected);
 await send({action:'save',roles:[owner]},403);
 await assign('u-admin',{[cid]:['verkoper']},{},{},403);
 const manager=await create(makeRole('Rollenbeheer',['menu.roles','admin.roles','admin.users','menu.users','menu.leads']));
 const {who,id}=await invite(manager.id,'Loek');
 const reader=await create(makeRole('Alleen leads',['menu.leads']));
 const other=await invite(reader.id,'Sanne');
 const delegated=async(body,status)=>who('/api/roles',{revision:(await list()).revision,confirm:true,...body},status);
 await delegated({action:'save',roles:[manager]},403);
 await delegated({action:'assign',userId:id,assignments:{[cid]:[reader.id]},companyId:cid,exceptions:{}},403);
 await delegated({action:'save',roles:[makeRole('Te ruim',['finance.budget'])]},403);
 await delegated({action:'save',roles:[makeRole('Beperkt',['menu.leads'])]});
 await delegated({action:'assign',userId:other.id,companyId:cid,assignments:{[second]:[reader.id]},exceptions:{}},403);
 await delegated({action:'assign',userId:other.id,companyId:cid,assignments:{[cid]:[reader.id]},exceptions:{[cid]:{'finance.sale':true}}},400);
 await send({action:'delete',id:reader.id},409);
 await assign(other.id,{[cid]:['zzp']});
 await send({action:'save',roles:[{...reader,archived:true}]});
 await assign(other.id,{[cid]:[reader.id]},{},{},400);
 const saved=await send({action:'delete',id:reader.id});
 assert.ok(!saved.roles.some(r=>r.id===reader.id));
 await send({action:'save',roles:[makeRole('Ongeldig',['fake'])]},400);
});
test('gegevensbereik per module en rol blijft beperkt, all raakt alleen die module',()=>{
 const role={...makeRole('Voorbeeld',['menu.leads','menu.offers','menu.projects','menu.uren'],{leads:'own',offers:'company',projects:'all',hours:'none'}),id:'r'};
 const actor={companyId:'a'};
 actor.rbac=resolveRoles(actor,{assignments:{a:['r'],b:['r']},exceptions:{b:{'menu.leads':false}}},[role],[{id:'a'},{id:'b'},{id:'c'}]);
 assert.equal(can(actor,'menu.projects','c'),true);
 assert.equal(can(actor,'menu.offers','b'),false);
 assert.equal(scopeFor(actor,'leads','a'),'own');
 assert.equal(can(actor,'menu.leads','b'),false);
 assert.equal(can(actor,'menu.leads','c'),false);
 assert.equal(can(actor,'menu.uren','a'),false);
});
test('Alleen eigen beperkt de lijst, de directe toegang en het voorbeeld tot eigen leads en gebruikers',async t=>{
 const {admin,create,action,invite,send}=await fixture(t);
 const role=await create(makeRole('Eigen zaken',['menu.leads','leads.note','leads.create','menu.users','menu.roles','admin.users','admin.roles'],{leads:'own',admin:'own'}));
 const {who,id}=await invite(role.id,'Eva');
 await invite('inzage','Iris');
 const properties={organization:'Voorbeeld',city:'Gouda',source:'bouw',contact:'Contact',phone:'0123456789',email:'test@example.test',description:'Dossier'};
 const other=(await action(admin,'lead.create',{...properties,title:'Ander dossier'})).result.leadId;
 await action(who,'lead.create',{...properties,title:'Mijn dossier'});
 const {state}=await who('/api/state');
 assert.deepEqual(state.leads.map(l=>l.title),['Mijn dossier']);
 assert.deepEqual(state.users.map(u=>u.id),[id]);
 assert.ok(!JSON.stringify(state.feed).includes('Ander dossier'));
 await action(who,'note.add',{leadId:other,text:'Notitie'},cid,404);
 await who('/api/roles',{action:'list'},403);
 const preview=await send({action:'preview',userId:id});
 assert.deepEqual(preview.companies[0].records,['Mijn dossier']);
 assert.deepEqual(preview.companies[0].people,['Eva']);
});
test('Alle bedrijven bewaart de toewijzingen en het hoofdbedrijf bij vernieuwen, herstart en activatie',async t=>{
 const {admin,client,create,second,action,restart}=await fixture(t);
 const role=await create(makeRole('Notulist',['menu.leads','leads.note','menu.offers'],{offers:'company'}));
 const data={name:'Kim',email:'kim@example.test',companyId:second,role:role.id,central:true,allCompanies:true};
 assert.equal((await admin('/api/state')).state.roleAdmin.roles.find(r=>r.id===role.id).inviteAll,true);
 const first=(await action(admin,'invitation.create',data)).result;
 assert.equal(first.invitation.companyName,'Alle bedrijven');
 assert.equal(first.invitation.allCompanies,true);
 const who=client();
 const {token}=(await action(admin,'invitation.rotate',{invitationId:first.invitation.id})).result;
 await who('/api/invitations/preview',{token:first.token},410);
 const later=(await action(admin,'company.create',{name:'Nieuw bedrijf'})).result.company.id;
 await restart();
 const {invitation}=await who('/api/invitations/preview',{token});
 assert.equal(invitation.companyName,'Alle bedrijven');
 assert.equal(invitation.allCompanies,true);
 const {user}=await who('/api/auth/activate',{token,password});
 const actor=(await who('/api/state')).state.users.find(u=>u.id===user.id);
 assert.equal(actor.companyId,second);
 assert.deepEqual(actor.assignedRoles,{[cid]:[role.id],[second]:[role.id]});
 assert.equal(can(actor,'menu.offers',second),true);
 assert.equal(can(actor,'menu.offers',cid),false);
 const {leadId}=(await action(admin,'lead.create',{title:'Proef',organization:'Test',city:'Gouda',source:'bouw',contact:'Contact',phone:'0123456789',email:'test@example.test',description:'Dossier'})).result;
 for(const company of [cid,second]){
  await action(who,'note.add',{leadId,text:'Notitie'},company);
  await action(who,'workspace.update',{leadId,field:'priority',value:'high'},company,403);
 }
 await action(who,'note.add',{leadId,text:'Notitie'},later,403);
});
test('verwijderen van een tweede bedrijf trekt de link voor alle bedrijven in en laat de enkelvoudige link geldig',async t=>{
 const {admin,client,second,action}=await fixture(t);
 const data={name:'Kim',email:'kim@example.test',role:'verkoper',companyId:cid,central:true};
 const single=(await action(admin,'invitation.create',data)).result;
 const all=(await action(admin,'invitation.create',{...data,email:'alle@example.test',allCompanies:true})).result;
 const {result}=await action(admin,'company.delete',{companyId:second,confirmed:true});
 assert.equal(result.revokedInvitations,1);
 const who=client();
 await who('/api/auth/activate',{token:all.token,password},410);
 await who('/api/invitations/preview',{token:single.token});
});
test('uitnodigingen zijn per bedrijf begrensd, ook bij het vernieuwen van een bestaande link',async t=>{
 const {admin,action,invite,create,assign,second}=await fixture(t);
 const manager=await create(makeRole('Uitnodigen',['menu.users','admin.invite','menu.leads']));
 const reader=await create(makeRole('Bellijst lezen',['menu.leads']));
 const {who,id}=await invite(manager.id,'Sam');
 await assign(id,{[cid]:['inzage'],[second]:[manager.id]});
 const state=(await who('/api/state')).state;
 assert.deepEqual(state.roleAdmin.roles.find(r=>r.id===reader.id).inviteCompanies,[second]);
 assert.equal(state.roleAdmin.roles.find(r=>r.id===reader.id).inviteAll,false);
 await who('/api/customers');
 await who('/api/customers',{values:{name:'Voorbeeld'}},403);
 const data={name:'Nora',email:'nora@example.test',companyId:second,role:'directie'};
 const {invitation}=(await action(admin,'invitation.create',data,second)).result;
 await action(who,'invitation.rotate',{invitationId:invitation.id},second,403);
 await action(who,'invitation.create',{...data,role:reader.id,email:'piet@example.test',companyId:cid},cid,403);
 const all={...data,role:reader.id,email:'alle@example.test',central:true,allCompanies:true};
 await action(who,'invitation.create',all,second,403);
 const full=(await action(admin,'invitation.create',all,second)).result;
 assert.ok(!(await who('/api/state')).state.invitations.some(i=>i.id===full.invitation.id));
 for(const type of ['invitation.rotate','invitation.revoke','invitation.delete'])
  await action(who,type,{invitationId:full.invitation.id},second,403);
 const created=await action(who,'invitation.create',{...data,role:reader.id,email:'piet@example.test'},second);
 assert.equal(created.companyId,second);
 assert.equal(created.result.invitation.role,reader.id);
});
test('verlies van uitnodigingsrechten voor één bedrijf blokkeert een bestaande groepsuitnodiging',async t=>{
 const {client,action,invite,create,assign,second}=await fixture(t);
 const manager=await create(makeRole('Teambeheer',['menu.users','admin.invite','menu.leads']));
 const reader=await create(makeRole('Leads inzien',['menu.leads']));
 const {who,id}=await invite(manager.id,'Lena');
 await assign(id,{[cid]:[manager.id],[second]:[manager.id]});
 assert.equal((await who('/api/state')).state.roleAdmin.roles.find(r=>r.id===reader.id).inviteAll,true);
 const {token}=(await action(who,'invitation.create',{name:'Rik',role:reader.id,email:'rik@example.test',companyId:cid,allCompanies:true})).result;
 const recipient=client();
 await recipient('/api/invitations/preview',{token});
 await assign(id,{[cid]:[manager.id],[second]:[reader.id]});
 await recipient('/api/invitations/preview',{token},403);
 await recipient('/api/auth/activate',{token,password},403);
});
test('expliciet blokkeren van het rollenmenu overrulet gedelegeerd beheer',async t=>{
 const {assign,create,invite}=await fixture(t);
 const manager=await create(makeRole('Bevoegd',['menu.roles','admin.roles','admin.users']));
 const {who,id}=await invite(manager.id,'Mees');
 assert.ok((await who('/api/roles',{action:'list'})).canManage);
 await assign(id,{[cid]:[manager.id]},{[cid]:{'menu.roles':false}});
 await who('/api/roles',{action:'list'},403);
});

test('Controlekamer combineert persoonlijke secties met rolrechten per bedrijf en schermt andere bedrijven af',async t=>{
 const {admin,create,invite,second,assign}=await fixture(t);
 const view=await create(makeRole('Kerncijfers',['menu.dashboard','dashboard.kpis']));
 const other=await create(makeRole('Klantbeheer',['menu.customers','admin.customers']));
 const {who,id}=await invite(view.id,'Tess');
 await assign(id,{[cid]:[view.id],[second]:[other.id]});
 const before=await who('/api/controlekamer');
 assert.deepEqual(before.visible,[]);
 await admin('/api/controlekamer',{changes:[{id,expected:[],sections:['kpis','actions','timeline','offers']}]});
 const board=await who('/api/controlekamer');
 assert.deepEqual(board.companies.map(c=>c.id),[cid]);
 assert.deepEqual(board.visible,['kpis']);
 assert.ok(board.kpis);
 for(const key of ['timeline','actions','offerMonitor','users'])assert.ok(!(key in board),key);
 assert.deepEqual((await who('/api/controlekamer?companyId='+second)).companies.map(c=>c.id),[cid]);
 await who('/api/controlekamer?sections=offers',undefined,403);
 await assign(id,{[cid]:[view.id]},{[cid]:{'dashboard.kpis':false}});
 assert.deepEqual((await who('/api/controlekamer')).visible,[]);
});
