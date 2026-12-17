// Onderhoud & hercertificering: dossiers, inspectie, klantlinks, akkoord en de tijdlijn.
import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createApp} from '../server.mjs';
import {nextStep,defaultTimeline} from '../maintenance.mjs';
import {hasRouteAccess} from '../public/model.mjs';

const origin='https://onderhoud.example.test',password='Onderhoud-test-wachtwoord-2026!',email='beheer@example.test';
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.data));return r.data;};
const jpeg='data:image/jpeg;base64,'+Buffer.from([0xff,0xd8,0xff,0xe0,0,16,74,70,73,70,0,1]).toString('base64');
const signature=[[[10,40],[40,80],[80,30],[120,90],[160,50],[200,70]]];

async function fixture(t,{send=async()=>{},serviceReady=false}={}){
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'onderhoud-'));
  const app=createApp({dataDir,publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:email,adminName:'Beheer',adminPassword:password,
    bootstrapToken:'',demoCleanupId:'',seedDemoData:false,
    steelMail:{ready:()=>true,graphReady:()=>false,serviceReady:()=>serviceReady,send,test:async()=>{}}});
  t.after(async()=>{await app.close();await rm(dataDir,{recursive:true,force:true});});
  const browser={cookie:'',csrf:''};
  async function request(route,{method='GET',body,anonymous=false}={}){
    const bytes=body===undefined?null:Buffer.from(JSON.stringify(body));
    const req=Object.assign(Readable.from(bytes?[bytes]:[]),{url:route,method,socket:{remoteAddress:'127.0.0.1'},
      headers:{host:new URL(origin).host,origin,'content-type':'application/json',...(!anonymous&&browser.cookie)&&{cookie:browser.cookie},...(!anonymous&&browser.csrf)&&{'x-csrf-token':browser.csrf}}});
    const res={headers:{},setHeader(n,v){this.headers[n.toLowerCase()]=String(v);},writeHead(s,h={}){this.status=s;this.headersSent=true;for(const[n,v]of Object.entries(h))this.setHeader(n,v);},end(v){this.bytes=Buffer.from(v||'');}};
    await app.handler(req,res);
    let data;try{data=JSON.parse(res.bytes.toString());}catch{}
    if(!anonymous&&res.headers['set-cookie'])browser.cookie=res.headers['set-cookie'].split(';')[0];
    if(res.status===200&&data?.csrfToken)browser.csrf=data.csrfToken;
    return {status:res.status,data,headers:res.headers,bytes:res.bytes};
  }
  ok(await request('/api/auth/login',{method:'POST',body:{email,password}}));
  const list=ok(await request('/api/maintenance'));
  return {request,companyId:list.companies[0].id,companies:list.companies};
}

test('een dossier doorloopt inspectie, rapport, offerte en akkoord met handtekening', async t=>{
  const f=await fixture(t);
  let d=ok(await f.request('/api/maintenance',{method:'POST',body:{companyId:f.companyId,values:{objectName:'Prins Mauritsschool',city:'Leeuwarden',kind:'DV',certValidUntil:'2027-02-04',contactName:'Afd. Technisch beheer'}}}));
  assert.equal(d.stage,'plannen');
  assert.deepEqual(d.next,{label:'Uitnodiging versturen',due:'2026-12-10',late:d.next.due<new Date().toISOString().slice(0,10)});
  d=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'advance',stage:'uitgenodigd',version:d.version}}));
  assert.equal((await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'advance',stage:'ingepland',version:d.version}})).status,400,'zonder afspraakdatum niet inplannen');
  d=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'advance',stage:'ingepland',version:d.version,plannedAt:'2027-01-08T09:00'}}));

  const missing=await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'part',location:'Kelder',verdict:'afkeur',reasons:['Niet rookdicht']}});
  assert.equal(missing.status,400,'afkeur zonder foto wordt geweigerd');
  assert.match(missing.data.error,/foto/);
  d=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'part',location:'Kelder / techniekruimte',verdict:'afkeur',reasons:['Niet rookdicht'],quantity:'4',size:'110 mm',photos:[jpeg]}}));
  d=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'part',location:'Kelder / trapopgang',verdict:'goed'}}));
  assert.equal(d.stage,'inspectie');
  assert.equal(d.partCount,2);assert.equal(d.rejectedCount,1);
  const foto=await f.request('/api/maintenance/foto/'+d.parts[0].photos[0]);
  assert.equal(foto.status,200);assert.equal(foto.headers['content-type'],'image/jpeg');

  d=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'advance',stage:'rapportage',version:d.version}}));
  d=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'advance',stage:'calculatie',version:d.version}}));
  assert.equal((await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'link',kind:'offerte'}})).status,409,'geen offertelink zonder bedrag');
  d=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'update',version:d.version,values:{offerNumber:'26052',offerAmountCents:288000}}}));
  d=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'advance',stage:'offerte',version:d.version}}));
  const linked=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'link',kind:'offerte',recipient:'J. Bakker'}}));
  const url=new URL(linked.newLink.url);
  assert.equal(url.origin,origin);
  const token=url.pathname.split('/').pop();
  assert.ok(!JSON.stringify(linked.links).includes(token),'het token wordt niet bewaard of teruggegeven in de lijst');

  const page=await f.request('/klant/'+token,{anonymous:true});
  assert.equal(page.status,200);assert.match(page.headers['content-type'],/text\/html/);
  const view=ok(await f.request('/api/klant/'+token,{anonymous:true}));
  assert.equal(view.kind,'offerte');assert.equal(view.canAccept,true);assert.equal(view.offer.amountCents,288000);
  assert.equal(view.parts.length,2);
  assert.equal((await f.request('/api/klant/'+token+'/foto/'+d.parts[0].photos[0],{anonymous:true})).status,200);

  const first=ok(await f.request('/api/klant/'+token+'/bezoek',{method:'POST',anonymous:true,body:{seconds:0,section:'offerte'}}));
  ok(await f.request('/api/klant/'+token+'/bezoek',{method:'POST',anonymous:true,body:{visitId:first.visitId,seconds:500,section:'offerte'}}));
  let details=ok(await f.request('/api/maintenance/'+d.id));
  assert.equal(details.visits.length,1);
  assert.equal(details.visits[0].seconds,60,'één melding telt hooguit 60 seconden');

  assert.equal((await f.request('/api/klant/'+token+'/akkoord',{method:'POST',anonymous:true,body:{name:'J. Bakker',agree:true,signature:[]}})).status,400,'zonder handtekening geen akkoord');
  assert.equal((await f.request('/api/klant/'+token+'/akkoord',{method:'POST',anonymous:true,body:{name:'J. Bakker',agree:false,signature}})).status,400,'zonder vinkje geen akkoord');
  ok(await f.request('/api/klant/'+token+'/akkoord',{method:'POST',anonymous:true,body:{name:'J. Bakker',role:'Hoofd technisch beheer',agree:true,signature}}));
  assert.equal((await f.request('/api/klant/'+token+'/akkoord',{method:'POST',anonymous:true,body:{name:'J. Bakker',agree:true,signature}})).status,409,'geen tweede akkoord');
  details=ok(await f.request('/api/maintenance/'+d.id));
  assert.equal(details.stage,'akkoord');
  assert.equal(details.acceptance.name,'J. Bakker');
  assert.match(details.acceptance.signature,/^M10 40 L40 80/);

  const revoked=ok(await f.request('/api/maintenance/'+d.id,{method:'POST',body:{action:'revoke',linkId:details.links[0].id}}));
  assert.ok(revoked.links[0].revokedAt);
  assert.equal((await f.request('/api/klant/'+token,{anonymous:true})).status,404,'een ingetrokken link werkt niet meer');
  assert.equal((await f.request('/api/klant/'+'x'.repeat(43),{anonymous:true})).status,404);
});

test('de automatische tijdlijn is per bedrijf aan te passen in de instellingen', async t=>{
  const f=await fixture(t);
  let settings=ok(await f.request('/api/maintenance-settings'));
  assert.equal(settings.editable,true);
  assert.equal(settings.standard.uitnodiging.days,56);
  const timeline=structuredClone(settings.standard);
  timeline.uitnodiging.days=30;
  assert.equal((await f.request('/api/maintenance-settings',{method:'POST',body:{companyId:f.companyId,timeline:{...timeline,signaal:{days:20,active:true}}}})).status,400,'uitnodiging niet vóór het signaal');
  assert.equal((await f.request('/api/maintenance-settings',{method:'POST',body:{companyId:f.companyId,timeline:{...timeline,offerte:{days:-1,active:true}}}})).status,400);
  settings=ok(await f.request('/api/maintenance-settings',{method:'POST',body:{companyId:f.companyId,timeline}}));
  assert.equal(settings.companies.find(c=>c.id===f.companyId).own,true);
  assert.equal(settings.standard.uitnodiging.days,56,'de standaard blijft ongewijzigd');
  const d=ok(await f.request('/api/maintenance',{method:'POST',body:{companyId:f.companyId,values:{objectName:'Sporthal De Kei',kind:'ST',certValidUntil:'2027-02-04'}}}));
  assert.equal(d.next.due,'2027-01-05','de uitnodiging volgt de eigen tijdlijn van het bedrijf');
  settings=ok(await f.request('/api/maintenance-settings',{method:'POST',body:{companyId:f.companyId,reset:true}}));
  assert.equal(settings.companies.find(c=>c.id===f.companyId).own,false);
  assert.equal(ok(await f.request('/api/maintenance/'+d.id)).next.due,'2026-12-10');
});

test('de eerstvolgende stap volgt de fase en de ingestelde termijnen', ()=>{
  const timeline=defaultTimeline();
  assert.equal(nextStep({stage:'rapportage',inspectedAt:'2027-01-08T10:00:00Z'},timeline,'2027-01-08').due,'2027-01-10');
  assert.equal(nextStep({stage:'offerte',offerSentAt:'2027-01-16T10:00:00Z'},timeline,'2027-01-20').label,'Herinnering offerte');
  assert.equal(nextStep({stage:'offerte',offerSentAt:'2027-01-16T10:00:00Z'},timeline,'2027-01-24').label,'Beltaak kantoor');
  timeline.herinneringOfferte.active=false;
  assert.equal(nextStep({stage:'offerte',offerSentAt:'2027-01-16T10:00:00Z'},timeline,'2027-01-17').label,'Beltaak kantoor');
});

test('onderhoud staat voor verkopers standaard uit en is per gebruiker aan te zetten', ()=>{
  const seller={id:'u-1',role:'verkoper',companyId:'c-noord'};
  assert.equal(hasRouteAccess(seller,'maintenance'),false);
  assert.equal(hasRouteAccess({...seller,sectionAccess:{onderhoud:true}},'maintenance'),true);
  assert.equal(hasRouteAccess({id:'u-2',role:'hoofdbeheerder'},'maintenance-inspect'),true);
});

test('een onderhoudsofferte gebruikt de geteste afzender en registreert de e-mail eenmaal',async t=>{
  const messages=[];
  const f=await fixture(t,{send:async message=>messages.push(message),serviceReady:true});
  const email=(action,data={})=>f.request('/api/email-settings',{method:'POST',body:{company:f.companyId,action,...data}});
  const sender=ok(await email('sender',{version:0,email:'service@example.test',route:'service'}));
  const settings=ok(await email('save',{version:sender.view.version,routes:{maintenance:sender.id}}));
  ok(await email('test',{sender:sender.id,to:'beheer@example.test'}));
  const d=ok(await f.request('/api/maintenance',{method:'POST',body:{companyId:f.companyId,values:{
    objectName:'School',kind:'DV',contactEmail:'klant@example.test',offerNumber:'26052',offerAmountCents:10000
  }}}));
  const action=(action,data={})=>f.request('/api/maintenance/'+d.id,{method:'POST',body:{action,...data}});
  const invited=ok(await action('advance',{version:d.version,stage:'uitgenodigd'}));
  ok(await action('advance',{version:invited.version,stage:'ingepland',plannedAt:'2026-12-17T09:00'}));
  const inspected=ok(await action('part',{location:'Kelder',verdict:'afkeur',reasons:['Niet rookdicht'],photos:[jpeg]}));
  const report=ok(await action('advance',{version:inspected.version,stage:'rapportage'}));
  ok(await action('advance',{version:report.version,stage:'calculatie'}));
  const linked=ok(await action('link',{kind:'offerte',recipient:'Technisch beheer'}));
  const message={token:linked.newLink.token,from:'service@example.test',to:'klant@example.test'};
  assert.equal((await action('sendLink',message)).status,409);
  ok(await email('activate',{version:settings.view.version}));
  const sent=ok(await action('sendLink',message));
  assert.equal(sent.stage,'offerte');
  assert.equal(sent.links[0].mailFrom,'service@example.test');
  assert.ok(sent.links[0].mailSentAt);
  assert.equal(messages[0].sender,sender.id);
  assert.match(messages[0].text,new RegExp(linked.newLink.token));
  assert.equal((await action('sendLink',message)).status,409);
  assert.equal(messages.length,1);
});
