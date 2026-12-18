// Per gebruiker vastleggen voor welke bedrijven hij mag calculeren (pagina Gebruikers).
// Alleen die bedrijven zijn zichtbaar in Offertes en in de Calculator.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createApp} from '../server.mjs';

const origin='https://calc-companies.example.test',password='Calculatie-test-wachtwoord-2026!',email='beheer@example.test';
const ok=response=>{assert.equal(response.status,200,JSON.stringify(response.data));return response.data;};

async function fixture(t){
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'bouw-calc-companies-'));
  const app=createApp({dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminName:'Beheer',adminPassword:password,
    bootstrapToken:'',demoCleanupId:'',seedDemoData:false,
    steelCalculator:({purpose,exchange,code})=>{
      const actor=exchange(code,purpose);
      if(purpose==='catalog')return [{id:15,name:'Noord'},{id:16,name:'Zuid'}];
      return {profiles:actor.profiles??null};
    }});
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
    browser.act=(company,action,p={})=>browser.request('/api/steel/action',{method:'POST',body:{company,action,...p}});
    browser.offers=async()=>ok(await browser.request('/api/steel/state?view=offers'));
    browser.users=async()=>(ok(await browser.request('/api/state')).state.users);
    return browser;
  }
  const owner=client();ok(await owner.request('/api/auth/login',{method:'POST',body:{email,password}}));
  const noord='c-noord',zuid=ok(await owner.action('company.create',{name:'Zuid'})).result.company.id;
  const settings=ok(await owner.request('/api/steel/state')).companies;
  for(const [cid,nativeId] of [[noord,15],[zuid,16]]) {
    ok(await owner.act(cid,'settings',{...settings.find(c=>c.id===cid).config,nativeId,sender:'offertes@example.test',threshold:25}));
  }
  async function member(role='verkoper',companyId=noord){
    const name='Gebruiker '+randomUUID();
    const invitation=ok(await owner.action('invitation.create',{name,email:randomUUID()+'@example.test',companyId,role})).result;
    const browser=client();ok(await browser.request('/api/auth/activate',{method:'POST',body:{token:invitation.token,name,password}}));
    // Het Calculator-menu staat standaard alleen voor de hoofdbeheerder aan.
    ok(await owner.action('user.menu-access',{userId:browser.user.id,permissions:{calculator:true}}));
    return browser;
  }
  /** Offerte in een bedrijf, zodat zichtbaarheid aantoonbaar is. */
  async function job(cid,title){
    return ok(await owner.act(cid,'createOffer',{offerType:'ST',requestType:'aanbesteding',name:title,customer:'Opdrachtgever'})).id;
  }
  return {owner,member,job,noord,zuid};
}

test('de hoofdbeheerder legt per gebruiker de calculatiebedrijven vast', async t => {
  const f=await fixture(t), seller=await f.member();
  await f.job(f.noord,'Hal Noord');
  await f.job(f.zuid,'Hal Zuid');

  // Zonder eigen keuze blijft het oude gedrag gelden: het eigen bedrijf is zichtbaar.
  assert.deepEqual((await seller.offers()).companies.map(c=>c.id),[f.noord]);
  assert.deepEqual((await f.owner.users()).find(u=>u.id===seller.user.id).calcCompanies,[f.noord]);

  // Een niet-zichtbaar bedrijf kan niet worden toegewezen.
  assert.equal((await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[f.zuid]})).status,400);
  ok(await f.owner.action('user.visible-companies',{userId:seller.user.id,companies:[f.noord,f.zuid]}));
  // Alleen het andere bedrijf: de offertes van het eigen bedrijf verdwijnen.
  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[f.zuid]}));
  const other=await seller.offers();
  assert.deepEqual(other.companies.map(c=>c.id),[f.zuid]);
  assert.equal(other.jobs.some(j=>j.company===f.noord),false);
  assert.deepEqual((await f.owner.users()).find(u=>u.id===seller.user.id).calcCompanies,[f.zuid]);

  // Beide bedrijven mag ook.
  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[f.noord,f.zuid]}));
  assert.deepEqual((await seller.offers()).companies.map(c=>c.id).sort(),[f.noord,f.zuid].sort());

  // Niets aangevinkt: geen offertes en geen calculaties meer.
  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[]}));
  const none=await seller.offers();
  assert.deepEqual(none.companies,[]);
  assert.deepEqual(none.jobs,[]);
});

test('zonder toegewezen bedrijf werken de offerteacties en de Calculator-aanmelding niet meer', async t => {
  const f=await fixture(t), seller=await f.member();
  const job=await f.job(f.noord,'Hal Noord');
  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[f.noord]}));
  assert.equal((await seller.act(f.noord,'open')).status,200);

  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[]}));
  for(const [action,payload] of [['open',{}],['createCalc',{job}],['award',{job,cents:1000}]]) {
    assert.equal((await seller.act(f.noord,action,payload)).status,403,action);
  }
  assert.equal((await seller.request('/api/steel/attachment?job='+job+'&v=1')).status,404);

  // Weer toewijzen geeft de toegang terug.
  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[f.noord]}));
  assert.equal((await seller.act(f.noord,'open')).status,200);
});

test('de Calculator krijgt alleen de toegewezen bedrijven mee', async t => {
  const f=await fixture(t), seller=await f.member();
  ok(await f.owner.action('user.visible-companies',{userId:seller.user.id,companies:[f.noord,f.zuid]}));
  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[f.noord,f.zuid]}));
  const open=ok(await seller.act('','openWorkspace'));
  const both=ok(await f.owner.request('/api/steel/identity',{method:'POST',body:{code:open.code,purpose:'open'}}));
  assert.deepEqual(both.profiles.map(p=>p.id).sort(),[15,16]);

  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[f.zuid]}));
  const one=ok(await seller.act('','openWorkspace'));
  const after=ok(await f.owner.request('/api/steel/identity',{method:'POST',body:{code:one.code,purpose:'open'}}));
  assert.deepEqual(after.profiles.map(p=>p.id),[16]);

  ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[]}));
  assert.equal((await seller.act('','openWorkspace')).status,403);
});

test('alleen een onbeperkte hoofdbeheerder stelt calculatiebedrijven in', async t => {
  const f=await fixture(t), seller=await f.member(), manager=await f.member('bedrijfsbeheerder');
  for(const browser of [seller,manager]) {
    assert.equal((await browser.action('user.calc-companies',{userId:seller.user.id,companies:[f.zuid]})).status,403);
  }
  assert.equal((await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:['c-bestaat-niet']})).status,400);
  assert.equal((await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:'alles'})).status,400);
  assert.equal((await f.owner.action('user.calc-companies',{userId:'u-bestaat-niet',companies:[]})).status,404);
  assert.equal((await f.owner.action('user.calc-companies',{userId:f.owner.user.id,companies:[]})).status,403);
  // De hoofdbeheerder zelf blijft alles zien.
  assert.equal((await f.owner.offers()).companies.length,2);
});


test('alle bedrijfsbeheerders en berekeningsselecties volgen de gekozen bedrijfsgrenzen', async t=>{
 const f=await fixture(t), chief=await f.member('hoofdbeheerder'), seller=await f.member();
 assert.equal((await f.owner.action('user.visible-companies',{userId:chief.user.id,companies:[f.noord]})).status,403);
 assert.deepEqual((await f.owner.users()).find(u=>u.id===chief.user.id).calcCompanies.sort(),[f.noord,f.zuid].sort());
 ok(await f.owner.action('user.visible-companies',{userId:seller.user.id,companies:[f.noord,f.zuid]}));
 ok(await f.owner.action('user.calc-companies',{userId:seller.user.id,companies:[f.noord,f.zuid]}));
 ok(await f.owner.action('user.visible-companies',{userId:seller.user.id,companies:[f.noord]}));
 assert.deepEqual((await f.owner.users()).find(u=>u.id===seller.user.id).calcCompanies,[f.noord]);
 assert.equal((await seller.act(f.zuid,'open')).status,403);
 ok(await f.owner.action('user.visible-companies',{userId:seller.user.id,companies:[f.noord,f.zuid]}));
 assert.deepEqual((await f.owner.users()).find(u=>u.id===seller.user.id).calcCompanies,[f.noord]);
 assert.deepEqual((await seller.offers()).companies.map(c=>c.id),[f.noord]);
 ok(await f.owner.action('user.update',{userId:seller.user.id,role:'hoofdbeheerder',companyId:''}));
 const promoted=(await f.owner.users()).find(u=>u.id===seller.user.id);
 assert.equal(promoted.visibleCompanyIds,undefined);
 assert.deepEqual(promoted.calcCompanies.sort(),[f.noord,f.zuid].sort());
 ok(await f.owner.action('user.update',{userId:seller.user.id,role:'calculator',companyId:f.noord}));
 const demoted=(await f.owner.users()).find(u=>u.id===seller.user.id);
 assert.equal(demoted.visibleCompanyIds,undefined);
 assert.deepEqual(demoted.calcCompanies,[f.noord]);
 assert.equal(demoted.menuAccess,undefined);
});

test('offertefooteracties volgen menutoegang en dossierbereik, niet de werkrol',async t=>{
  const f=await fixture(t), member=await f.member('administratie');
  const job=await f.job(f.noord,'Offerte Noord'),other=await f.job(f.zuid,'Offerte Zuid');
  const menu=permissions=>f.owner.action('user.menu-access',{userId:member.user.id,permissions}).then(ok);
  const select=companies=>f.owner.action('user.calc-companies',{userId:member.user.id,companies}).then(ok);
  await menu({offers:true,archive:true,calculator:false});
  const row=()=>member.offers().then(state=>state.jobs.find(row=>row.id===job));
  assert.equal((await row()).canFollowOffer,true);
  assert.equal((await row()).canEditAmount,true);
  assert.equal((await row()).canManageOffer,false);
  const edit={job,customer:'Opdrachtgever',requestType:'opdracht',priority:'hoog',contactDate:'2026-12-30'};
  const contact={id:randomUUID(),kind:'note',day:'2026-12-18',note:'Contact vastgelegd door administratie'};
  ok(await member.act(f.noord,'saveOfferContact',{job,contact}));
  ok(await member.act(f.noord,'updateOffer',edit));
  assert.equal((await row()).contactDate,edit.contactDate);
  assert.equal((await row()).offerPriority,'hoog');
  ok(await member.act(f.noord,'changeOfferAmount',{job,manualAmount:'1234,56',originalAmountCents:''}));
  assert.equal((await row()).manualAmountCents,123456);
  const loss={job,reason:'Prijs te hoog',detail:''};
  assert.equal((await member.act(f.zuid,'reportOfferLost',{...loss,job:other})).status,403);
  assert.equal((await member.act(f.noord,'updateOffer',{...edit,targetCompany:f.zuid})).status,403);
  assert.equal((await member.act(f.noord,'openOfferCalculation',{job})).status,403);
  ok(await member.act(f.noord,'reportOfferLost',loss));
  assert.equal((await row()).lossReason,loss.reason);
  await menu({archive:false});
  assert.equal((await member.act(f.noord,'restoreOffer',{job})).status,403);
  await menu({archive:true});
  ok(await member.act(f.noord,'restoreOffer',{job}));
  assert.equal((await row()).closed,false);
  await menu({offers:false});
  for(const [action,payload] of [['updateOffer',edit],['reportOfferLost',loss],['saveOfferContact',{job,contact}],['changeOfferAmount',{job,manualAmount:'10',originalAmountCents:'123456'}],['acceptManualOffer',{job,cents:10000,originalAmountCents:'123456'}]]){
    assert.equal((await member.act(f.noord,action,payload)).status,403,action);
  }
  await menu({offers:true});
  await select([]);
  assert.equal((await member.act(f.noord,'reportOfferLost',loss)).status,403);
  assert.equal(await row(),undefined);
  await select([f.noord]);
  ok(await member.act(f.noord,'acceptManualOffer',{job,cents:120000,originalAmountCents:'123456'}));
  assert.equal((await row()).acceptedCents,120000);
  assert.equal((await member.act(f.noord,'changeOfferAmount',{job,manualAmount:'20',originalAmountCents:'123456'})).status,409);
  // Een tweede toegewezen bedrijf heeft dezelfde footeracties; geen toegang tot andere bedrijven.
  ok(await f.owner.action('user.visible-companies',{userId:member.user.id,companies:[f.noord,f.zuid]}));
  await select([f.noord,f.zuid]);
  const south=(await member.offers()).jobs.find(row=>row.id===other);
  assert.equal(south.canFollowOffer,true);
  ok(await member.act(f.zuid,'reportOfferLost',{...loss,job:other}));
  assert.equal((await member.offers()).jobs.find(row=>row.id===other).lossReason,loss.reason);
});
