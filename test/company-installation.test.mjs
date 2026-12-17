import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';

const origin='https://pilot.example.test', password='Testaccount-Staal-2026!';
const logo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR5sAAAAASUVORK5CYII=';
function browser(app){
  let cookie='',csrf='';
  async function request(url,body,expected=200){
    const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{method:body?'POST':'GET',url,socket:{remoteAddress:'127.0.0.1'},headers:{host:'pilot.example.test',origin,cookie,'content-type':'application/json','x-csrf-token':csrf}});
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},writeHead(s,h){this.status=s;this.headersSent=true;Object.assign(this.headers,h);},end(data){this.bytes=Buffer.from(data||'');}};
    await app.handler(req,res);
    let value;try{value=JSON.parse(res.bytes);}catch{value=res.bytes;}
    assert.equal(res.status,expected,url+' '+(value?.error||''));if(res.headers['set-cookie'])cookie=res.headers['set-cookie'].split(';')[0];if(value.csrfToken)csrf=value.csrfToken;return value;
  }
  return {request,install:(body,status=200)=>request('/api/company-onboarding',body,status),act:(company,action,p={},status=200)=>request('/api/steel/action',{company,action,...p},status),state:()=>request('/api/state')};
}
function fixture(t){
  const calls=[];
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:'beheer@example.test',adminPassword:password,seedDemoData:false,steelCalculator:({purpose,exchange,code})=>{
    if(purpose==='sent-list'){exchange(code,purpose);return [];}
    const identity=exchange(code,purpose);calls.push({purpose,job:identity.job});
    assert.equal(purpose,'company-install');
    if(identity.job.action==='apply')return {id:12345,version:'v2'};
    return {catalog:[{id:12345,name:'Testbedrijf'}],central:{dayRateEur:650,materialPricingRules:[]},profile:identity.job.profileId?{id:12345,version:'v1',details:{weergavenaam:'Testbedrijf BV'},terms:{standard:'Testvoorwaarden',dv:''},dvTexts:['Een tekst'],pricing:{dayRateEur:650}}:null};
  }});
  t.after(()=>app.close());
  return {a:browser(app),calls};
}
async function draft(a,view,{mode='joint',st=true,dv=true}={}){
  const d=view.data;
  Object.assign(d,{name:'Testbedrijf',logo,terms:{standard:'Testvoorwaarden',dv:''},calculator:{mode:'new',profileId:null,loaded:true,version:''},reviewed:true});
  Object.assign(d.details,{weergavenaam:'Testbedrijf BV',straatHuisnummer:'Teststraat 1',postcode:'1234 AB',plaats:'Test',email:'test@example.test',kvk:'12345678'});
  d.modules.ST=st;d.modules.DV=dv;d.modules.maintenance=false;d.series.mode=mode;d.series.joint.next=100;
  d.series.ST.next=101;d.series.DV.next=501;d.series.ST.formats=['TEST-ST-{0000}'];d.series.DV.formats=['TEST-DV-{0000}'];
  return a.install({action:'save',id:view.id,revision:view.revision,data:d});
}
test('concept blijft onzichtbaar, PDF en logo worden opgeslagen en pas na controle geactiveerd',async t=>{
  const {a,calls}=fixture(t);await a.request('/api/auth/login',{email:'beheer@example.test',password});
  let v=await a.install({action:'start'});const id=v.id;
  assert.ok(!(await a.state()).state.companies.some(c=>c.id===id));
  await a.install({action:'apply',id,revision:v.revision},400);
  const remote=await a.install({action:'calculator',id,profileId:null});assert.equal(remote.catalog.length,1);
  v=await draft(a,v,{mode:'split'});
  const file=await a.install({action:'document',id,filename:'voorbeeld.pdf',label:'Voorbeeldofferte',data:'data:application/pdf;base64,'+Buffer.from('%PDF-1.4\n%%EOF').toString('base64')});
  assert.equal(file.documents.length,1);
  const result=await a.install({action:'apply',id,revision:v.revision});assert.equal(result.company.id,id);
  assert.equal(calls.filter(c=>c.job.action==='apply').length,1);
  const state=await a.state();assert.ok(state.state.companies.some(c=>c.id===id&&c.logoUrl));
  assert.ok(!state.state.companyInstallation.drafts.some(c=>c.id===id));
  assert.equal((await a.request('/api/company-onboarding')).companies.find(c=>c.id===id).configured,true);
  const create=async(kind)=>a.act(id,'createOffer',{offerType:kind,requestType:'opdracht',name:'Test '+kind,customer:'Test',manualAmount:'100'});
  const first=await create('ST'),second=await create('DV'),third=await create('ST');
  const offers=(await a.request('/api/steel/state?view=offers')).jobs;
  assert.equal(offers.find(j=>j.id===first.id).offerNumber,'TEST-ST-0101');
  assert.equal(offers.find(j=>j.id===second.id).offerNumber,'TEST-DV-0501');
  assert.equal(offers.find(j=>j.id===third.id).offerNumber,'TEST-ST-0102');
  await a.request('/api/maintenance',{companyId:id,values:{objectName:'Test',kind:'DV'}},409);
  const existing=await a.install({action:'start',id});assert.equal(existing.existing,true);assert.equal(existing.data.series.DV.next,502);assert.equal(existing.data.series.ST.next,103);assert.equal(existing.documents.length,1);
  await a.install({action:'discard',id});assert.ok((await a.state()).state.companies.some(c=>c.id===id));
});
test('uitgeschakelde trajectsoort wordt geweigerd; conceptwijzigingen zijn niet live',async t=>{
  const {a}=fixture(t);await a.request('/api/auth/login',{email:'beheer@example.test',password});
  let v=await a.install({action:'start'});v=await draft(a,v,{dv:false});
  await a.install({action:'apply',id:v.id,revision:v.revision});
  await a.act(v.id,'createOffer',{offerType:'DV',requestType:'opdracht',name:'Test',customer:'Test',manualAmount:'100'},409);
  const existing=await a.install({action:'start',id:v.id});
  existing.data.name='Nieuwe conceptnaam';await a.install({action:'save',id:v.id,revision:existing.revision,data:existing.data});
  assert.equal((await a.state()).state.companies.find(c=>c.id===v.id).name,'Testbedrijf');
});
