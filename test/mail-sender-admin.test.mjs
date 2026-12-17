// Afzenders beheren in het dashboard: toevoegen, koppelen aan bedrijven en
// gebruikers, testen, en wie dat mag.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Readable} from 'node:stream';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createApp} from '../server.mjs';

const origin='https://afzenders.example.test',password='Calculatie-test-wachtwoord-2026!',email='beheer@example.test';
const KEY=Buffer.alloc(32,5).toString('base64url');
const ok=response=>{assert.equal(response.status,200,JSON.stringify(response.data));return response.data;};
const smtp={route:'smtp',host:'smtp.flamestop.nl',port:587,security:'starttls',username:'offertes@flamestop.nl',password:'geheim'};

async function fixture(t,{verstuur}={}){
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'bouw-afzenders-'));
  const verzonden=[];
  const app=createApp({dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminName:'Beheer',adminPassword:password,
    bootstrapToken:'',demoCleanupId:'',seedDemoData:false,mailEncryptionKey:KEY,
    steelMail:{ready:()=>true,graphReady:()=>false,serviceReady:()=>true,
      send:async opdracht=>{verzonden.push(opdracht);},
      test:async opdracht=>{verzonden.push({...opdracht,test:true});if(verstuur)await verstuur(opdracht);}},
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
    browser.steel=async()=>ok(await browser.request('/api/steel/state'));
    return browser;
  }
  const owner=client();ok(await owner.request('/api/auth/login',{method:'POST',body:{email,password}}));
  const noord='c-noord',zuid=ok(await owner.action('company.create',{name:'Zuid'})).result.company.id;
  async function member(role='verkoper',companyId=noord){
    const name='Gebruiker '+randomUUID();
    const invitation=ok(await owner.action('invitation.create',{name,email:randomUUID()+'@example.test',companyId,role})).result;
    const browser=client();ok(await browser.request('/api/auth/activate',{method:'POST',body:{token:invitation.token,name,password}}));
    return browser;
  }
  /** Een Calculator-aanmelding (lease) zoals de Calculator die krijgt bij het openen. */
  async function lease(browser){
    const open=ok(await browser.act('openWorkspace'));
    const identity=ok(await browser.request('/api/steel/identity',{method:'POST',body:{code:open.code,purpose:'open'}}));
    return identity.lease;
  }
  return {owner,member,client,noord,zuid,verzonden,lease};
}

test('een afzender toevoegen, koppelen en terugzien in het dashboard', async t=>{
  const f=await fixture(t);
  const bewaard=ok(await f.owner.act('sender.save',{name:'Flamestop Offertes',email:'Offertes@Flamestop.nl',replyTo:'erwin@flamestop.nl',
    ...smtp,companies:[f.noord],users:[],defaultFor:['company:'+f.noord]})).sender;
  assert.equal(bewaard.email,'offertes@flamestop.nl');
  assert.equal(bewaard.hasSecret,true);
  const state=await f.owner.steel();
  assert.equal(state.senders.length,1);
  assert.deepEqual(state.senders[0].companies,[f.noord]);
  assert.deepEqual(state.senders[0].defaultFor,['company:'+f.noord]);
  // Het wachtwoord staat nergens in wat de browser krijgt.
  assert.equal(JSON.stringify(state).includes('geheim'),false);
  assert.equal(state.mailSetup.secrets,true);
});

test('een afzender kan bij meerdere gebruikers horen', async t=>{
  const f=await fixture(t);
  const een=await f.member(),twee=await f.member();
  ok(await f.owner.act('sender.save',{name:'Gedeeld',email:'offertes@flamestop.nl',route:'service',
    companies:[f.noord],users:[een.user.id,twee.user.id],defaultFor:['user:'+een.user.id]}));
  const state=await f.owner.steel();
  assert.deepEqual(state.senders[0].users.sort(),[een.user.id,twee.user.id].sort());
  assert.deepEqual(state.senders[0].defaultFor,['user:'+een.user.id]);
});

test('onjuiste gegevens en onbekende koppelingen worden geweigerd', async t=>{
  const f=await fixture(t);
  const fout=async p=>(await f.owner.act('sender.save',p)).data.error;
  assert.match(await fout({name:'X',email:'krom',...smtp,companies:[f.noord]}),/geldig afzenderadres/);
  assert.match(await fout({name:'X',email:'o@b.nl',route:'smtp',username:'u',password:'p',companies:[f.noord]}),/mailserver/);
  assert.match(await fout({name:'X',email:'o@b.nl',route:'service',companies:['bestaat-niet']}),/geldige bedrijven/);
  assert.match(await fout({name:'X',email:'o@b.nl',route:'service',users:['u-bestaat-niet']}),/geldige gebruikers/);
  assert.match(await fout({name:'X',email:'o@b.nl',route:'service',companies:[],users:[]}),/minstens één bedrijf of gebruiker/);
});

test('alleen hoofdbeheer beheert afzenders en ziet de serverinstellingen', async t=>{
  const f=await fixture(t);
  const calculator=await f.member();
  const geweigerd=await calculator.act('sender.save',{name:'X',email:'o@b.nl',route:'service',companies:[f.noord]});
  assert.equal(geweigerd.status,403);
  const state=await calculator.steel();
  assert.equal(state.senders,undefined);
  assert.equal((await f.owner.steel()).senders.length,0);
});

test('de testmail gaat via de gekozen afzender en wordt onthouden', async t=>{
  const f=await fixture(t);
  const sender=ok(await f.owner.act('sender.save',{name:'Flamestop',email:'offertes@flamestop.nl',route:'service',companies:[f.noord]})).sender;
  const uitkomst=ok(await f.owner.act('sender.test',{sender:sender.id,to:'erwin@msgroup.nl'}));
  assert.equal(uitkomst.to,'erwin@msgroup.nl');
  assert.deepEqual(f.verzonden.at(-1),{sender:sender.id,to:'erwin@msgroup.nl',test:true});
  assert.ok((await f.owner.steel()).senders[0].tested);
});

test('een mislukte testmail blijft bij de afzender staan', async t=>{
  const f=await fixture(t,{verstuur:async()=>{throw Error('De verzenddienst weigert offertes@flamestop.nl: is het domein al geverifieerd?');}});
  const sender=ok(await f.owner.act('sender.save',{name:'Flamestop',email:'offertes@flamestop.nl',route:'service',companies:[f.noord]})).sender;
  const mislukt=await f.owner.act('sender.test',{sender:sender.id,to:'erwin@msgroup.nl'});
  assert.equal(mislukt.status,400);
  assert.match(mislukt.data.error,/geverifieerd/);
  const na=(await f.owner.steel()).senders[0];
  assert.equal(na.tested,null);
  assert.match(na.lastError,/geverifieerd/);
});

test('een verwijderde gebruiker laat geen koppeling achter', async t=>{
  const f=await fixture(t);
  const lid=await f.member();
  const sender=ok(await f.owner.act('sender.save',{name:'X',email:'o@b.nl',route:'service',companies:[f.noord],users:[lid.user.id]})).sender;
  ok(await f.owner.action('user.delete',{userId:lid.user.id,confirmed:true}));
  assert.deepEqual((await f.owner.steel()).senders[0].users,[]);
  ok(await f.owner.act('sender.delete',{sender:sender.id}));
  assert.deepEqual((await f.owner.steel()).senders,[]);
});

test('de Calculator haalt de afzenders op en laat het dashboard versturen', async t=>{
  const f=await fixture(t);
  // Het bedrijf moet aan een Calculator-bedrijf gekoppeld zijn; dat nummer gebruikt de Calculator.
  const configs=ok(await f.owner.request('/api/steel/state')).companies;
  ok(await f.owner.act('settings',{...configs.find(c=>c.id===f.noord).config,nativeId:15,threshold:25,company:f.noord}));
  const sender=ok(await f.owner.act('sender.save',{name:'Flamestop Offertes',email:'offertes@flamestop.nl',route:'service',
    companies:[f.noord],defaultFor:['company:'+f.noord]})).sender;

  const beheerder=f.owner, code=await f.lease(beheerder);
  const lijst=ok(await beheerder.request('/api/steel/offer-mail',{method:'POST',body:{lease:code,nativeId:15,action:'list'}}));
  assert.equal(lijst.canSend,true);
  assert.equal(lijst.defaultSender,sender.id);
  assert.deepEqual(lijst.senders.map(s=>s.email),['offertes@flamestop.nl']);

  const verstuurd=ok(await beheerder.request('/api/steel/offer-mail',{method:'POST',body:{lease:code,nativeId:15,action:'send',
    sender:sender.id,to:'klant@example.nl',subject:'Offerte Hal Noord',text:'Beste,\n\nBijgaand de offerte.',
    attachments:[{filename:'Offerte.pdf',content:Buffer.from('%PDF-1.4').toString('base64')}]}}));
  assert.deepEqual(verstuurd.sent,['klant@example.nl']);
  assert.equal(verstuurd.from,'offertes@flamestop.nl');
  const opdracht=f.verzonden.at(-1);
  assert.equal(opdracht.sender,sender.id);
  assert.equal(opdracht.to,'klant@example.nl');
  assert.equal(opdracht.subject,'Offerte Hal Noord');
  assert.equal(opdracht.attachments.length,1);
  assert.equal(Buffer.from(opdracht.attachments[0].content,'base64').toString(),'%PDF-1.4');
});

test('de Calculator kan geen afzender van een ander bedrijf gebruiken', async t=>{
  const f=await fixture(t);
  const configs=ok(await f.owner.request('/api/steel/state')).companies;
  for(const [cid,nativeId] of [[f.noord,15],[f.zuid,16]])ok(await f.owner.act('settings',{...configs.find(c=>c.id===cid).config,nativeId,threshold:25,company:cid}));
  const vreemd=ok(await f.owner.act('sender.save',{name:'Zuid',email:'offertes@zuid.nl',route:'service',companies:[f.zuid]})).sender;
  ok(await f.owner.act('sender.save',{name:'Noord',email:'offertes@noord.nl',route:'service',companies:[f.noord],defaultFor:['company:'+f.noord]}));
  const code=await f.lease(f.owner);
  const geweigerd=await f.owner.request('/api/steel/offer-mail',{method:'POST',body:{lease:code,nativeId:15,action:'send',
    sender:vreemd.id,to:'klant@example.nl',subject:'Offerte',text:'x',attachments:[]}});
  assert.equal(geweigerd.status,403);
  assert.match(geweigerd.data.error,/hoort niet bij jouw bedrijf/);
});

test('zonder geldige aanmelding verstuurt het dashboard niets', async t=>{
  const f=await fixture(t);
  const zonder=await f.owner.request('/api/steel/offer-mail',{method:'POST',body:{lease:'x'.repeat(43),nativeId:15,action:'list'}});
  assert.equal(zonder.status,401);
  assert.equal(f.verzonden.length,0);
});

test('beheer test en activeert afzenders van één bedrijf per trajectsoort',async t=>{
  const f=await fixture(t);
  const admin=(action,body={})=>f.owner.request('/api/email-settings',{
    method:'POST',body:{company:f.noord,action,...body}
  });
  const settings=async()=>ok(await f.owner.request('/api/email-settings')).companies.find(c=>c.id===f.noord);
  const config=(await f.owner.steel()).companies.find(c=>c.id===f.noord).config;
  ok(await f.owner.act('settings',{...config,nativeId:15,company:f.noord}));
  const lease=await f.lease(f.owner);
  const calculator=(action,kind,body={})=>f.owner.request('/api/steel/offer-mail',{
    method:'POST',body:{lease,nativeId:15,action,kind,...body}
  });
  assert.equal((await settings()).enabled,false);
  const st=ok(await admin('sender',{version:0,email:'st@example.test',route:'service'}));
  const dv=ok(await admin('sender',{version:st.view.version,email:'dv@example.test',route:'service'}));
  const other=ok(await f.owner.act('sender.save',{email:'onderhoud@example.test',route:'service',companies:[f.zuid]})).sender;
  assert.equal((await admin('save',{version:dv.view.version,routes:{maintenance:other.id}})).status,400);
  const saved=ok(await admin('save',{version:dv.view.version,routes:{default:st.id,DV:dv.id}}));
  assert.equal(ok(await calculator('list','DV')).canSend,false);
  assert.equal((await admin('activate',{version:saved.view.version})).status,409);
  ok(await admin('test',{sender:st.id,to:'beheer@example.test'}));
  assert.deepEqual(f.verzonden.at(-1),{sender:st.id,to:'beheer@example.test',withPdf:true,test:true});
  assert.equal((await admin('activate',{version:saved.view.version})).status,409);
  ok(await admin('test',{sender:dv.id,to:'beheer@example.test'}));
  const active=ok(await admin('activate',{version:saved.view.version}));
  assert.equal(active.view.enabled,true);
  assert.equal(ok(await calculator('list','ST')).defaultSender,st.id);
  assert.equal(ok(await calculator('list','DV')).defaultSender,dv.id);
  const mail={to:'klant@example.test',subject:'Offerte Hal Noord',text:'Bijgaand de offerte.',
    attachments:[{filename:'Offerte.pdf',content:Buffer.from('%PDF-1.4').toString('base64')}]};
  assert.equal((await calculator('send','DV',{...mail,sender:st.id})).status,409);
  assert.equal(ok(await calculator('send','DV',{...mail,sender:dv.id})).from,'dv@example.test');
  assert.equal(f.verzonden.at(-1).sender,dv.id);
  ok(await admin('sender',{version:active.view.version,sender:dv.id,email:'dvaangepast@example.test',route:'service'}));
  assert.equal(ok(await calculator('list','DV')).canSend,false,'een gewijzigde afzender moet opnieuw worden getest');
  assert.equal(ok(await calculator('list','ST')).canSend,true);
  ok(await admin('deactivate',{version:active.view.version}));
  assert.equal((await calculator('send','ST',mail)).status,409);
  assert.equal((await (await f.member()).request('/api/email-settings')).status,403);
});

test('een testfout houdt de verzending uit en blijft beschikbaar in beheer',async t=>{
  const f=await fixture(t,{verstuur:async()=>{throw Error('Domein niet geverifieerd.');}});
  const admin=(action,body={})=>f.owner.request('/api/email-settings',{method:'POST',body:{company:f.noord,action,...body}});
  const sender=ok(await admin('sender',{version:0,email:'offertes@example.test',route:'service'}));
  const config=ok(await admin('save',{version:sender.view.version,routes:{ST:sender.id}})).view;
  assert.equal((await admin('test',{sender:sender.id,to:'beheer@example.test'})).status,502);
  const company=ok(await f.owner.request('/api/email-settings')).companies.find(c=>c.id===f.noord);
  assert.equal(company.senders[0].tested,null);
  assert.match(company.senders[0].error,/Domein niet geverifieerd/);
  assert.equal((await admin('activate',{version:config.version})).status,409);
});
