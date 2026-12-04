import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';

const origin='https://crm.example.test', email='crm-owner@example.test', password='Crm-systeemproef-2026!';
function client(app) {
  let cookie='', csrf='';
  return async (url,{body,status=200,skipCsrf=false}={}) => {
    const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{url,method:body?'POST':'GET',
      socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host,origin,cookie,'content-type':'application/json','x-csrf-token':skipCsrf?'':csrf}});
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=v;},writeHead(s,h){this.status=s;this.headersSent=true;Object.assign(this.headers,h);},end(data){this.bytes=Buffer.from(data||'');}};
    await app.handler(req,res);
    const result=JSON.parse(res.bytes.toString());
    assert.equal(res.status,status,url+' '+(result.error??''));
    if(res.headers['set-cookie'])cookie=res.headers['set-cookie'].split(';')[0];
    if(result.csrfToken)csrf=result.csrfToken;
    return result;
  };
}
const sample={name:'Klant Noord',streetAndNumber:'Dorpsstraat 8',postalCode:'1234 AB',city:'Utrecht',country:'Nederland',email:'info@example.test'};

test('klanten, contactpersonen en klantvelden volgen werkbedrijfrechten, versiecontrole en de Calculator-koppeling',async t=>{
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:email,adminPassword:password,seedDemoData:false});
  t.after(()=>app.close());
  const admin=client(app),seller=client(app),anonymous=client(app);
  const post=(path,body,status)=>admin(path,{body,status});
  await post('/api/auth/login',{email,password});
  const action=(type,payload,companyId='c-noord')=>post('/api/action',{type,companyId,payload});
  const south=(await action('company.create',{name:'Klantteam Zuid'})).result.company.id;
  const invite=(await action('invitation.create',{name:'CRM verkoper',email:'crm-seller@example.test',companyId:'c-noord',role:'verkoper'})).result;
  const {user}=await seller('/api/auth/activate',{body:{token:invite.token,name:'CRM verkoper',password}});
  await anonymous('/api/customers',{status:401});
  await seller('/api/customers',{status:403});
  await seller('/api/customer-fields',{status:403});
  const added=await post('/api/customer-fields',{action:'save',scope:'customer',label:'Klantcode',type:'text'});
  const key=added.customer.find(field=>field.label==='Klantcode').key;
  const contactFields=await post('/api/customer-fields',{action:'save',scope:'contact',label:'Afdeling',type:'text'});
  const department=contactFields.contact.find(field=>field.label==='Afdeling').key;
  const north=(await post('/api/customers',{companyId:'c-noord',values:{...sample,[key]:'AC-124'}})).customer;
  const west=(await post('/api/customers',{companyId:south,values:{...sample,name:'Vertrouwelijk Zuid',billingEmail:'billing@example.test'}})).customer;
  await post('/api/customers',{companyId:'c-noord',values:{...sample,email:''}},400);
  await admin('/api/customers',{body:{companyId:'c-noord',values:sample},status:403,skipCsrf:true});
  const contact={role:'calculator',salutation:'dhr',firstName:'Jan',lastName:'Proef',email:'jan@example.test',[department]:'Techniek'};
  const saved=await post('/api/customers/'+north.id+'/contacts',{values:contact});
  const person=saved.contacts[0];
  assert.equal(saved.customer.contactCount,1);
  assert.equal(person.values[department],'Techniek');
  await post('/api/customers/'+west.id+'/contacts',{id:person.id,version:person.version,values:contact},404);
  await post('/api/customers/'+north.id+'/contacts',{values:{...contact,email:'geen-mail'}},400);
  await post('/api/customers',{id:north.id,version:0,values:sample},409);
  await post('/api/customer-fields',{action:'hide',scope:'customer',key:'name'},400);
  await post('/api/customer-fields',{action:'hide',scope:'customer',key});
  await post('/api/customer-fields',{action:'hide',scope:'contact',key:department});
  const hidden=await admin('/api/customers/'+north.id);
  assert.equal(hidden.customer.values[key],undefined);
  assert.equal(hidden.contacts[0].values[department],undefined);
  const updated=await post('/api/customers',{id:north.id,version:north.version,values:{name:'Klant Noord nieuw',[key]:'Mag verborgen niet wijzigen'}});
  await post('/api/customer-fields',{action:'restore',scope:'customer',key});
  await post('/api/customer-fields',{action:'restore',scope:'contact',key:department});
  const restored=await admin('/api/customers/'+north.id);
  assert.equal(restored.customer.values[key],'AC-124');
  assert.equal(restored.contacts[0].values[department],'Techniek');

  await action('user.menu-access',{userId:user.id,permissions:{customers:true}});
  assert.deepEqual((await seller('/api/customers')).customers.map(customer=>customer.id),[north.id]);
  await seller('/api/customers/'+west.id,{status:404});
  await seller('/api/customers',{body:{companyId:south,values:sample},status:403});
  await seller('/api/customer-fields',{status:403});

  const co=(await admin('/api/steel/state')).companies.find(company=>company.id==='c-noord');
  const steel=body=>post('/api/steel/action',{company:'c-noord',...body});
  await steel({action:'settings',...co.config,nativeId:31});
  const launch=await steel({action:'openWorkspace'});
  const {lease}=await anonymous('/api/steel/identity',{body:{code:launch.code,purpose:'open'}});
  const fromCalculator=await anonymous('/api/steel/customers',{body:{lease,nativeId:31}});
  assert.deepEqual(fromCalculator.customers.map(customer=>customer.id),[north.id]);
  await anonymous('/api/steel/customers',{body:{lease:launch.code,nativeId:31},status:401});
  await anonymous('/api/steel/customers',{body:{lease,nativeId:31,id:west.id},status:404});
  assert.equal((await anonymous('/api/steel/customers',{body:{lease,nativeId:31,id:north.id}})).contacts[0].values[department],'Techniek');
  const offer=await steel({action:'createOffer',offerType:'ST',requestType:'opdracht',name:'Testofferte',customerId:north.id});
  await post('/api/customers',{id:north.id,version:updated.customer.version,values:{name:'Gedeelde nieuwe klantnaam'}});
  assert.equal((await admin('/api/steel/state')).jobs.find(job=>job.id===offer.id).customer,'Gedeelde nieuwe klantnaam');
});
