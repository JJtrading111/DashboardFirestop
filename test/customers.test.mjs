import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {createApp} from '../server.mjs';
import {createCustomerStore} from '../customer-store.mjs';

const origin='https://crm.example.test', email='crm-owner@example.test', password='Crm-systeemproef-2026!';
function client(app) {
  let cookie='', csrf='';
  return async (url,{body,status=200,skipCsrf=false,method=body?'POST':'GET'}={}) => {
    const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{url,method,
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
const sample={phone:'0318510107',name:'Klant Noord',streetAndNumber:'Dorpsstraat 8',postalCode:'1234 AB',city:'Utrecht',country:'Nederland',email:'info@example.test'};

test('telefoonnummers worden bij opslaan genormaliseerd en zo teruggelezen',async t=>{
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:email,adminPassword:password,seedDemoData:false});
  t.after(()=>app.close());
  const request=client(app);
  await request('/api/auth/login',{body:{email,password}});
  await request('/api/customers',{body:{values:{...sample,phone:'  '}},status:400});
  const {customer}=await request('/api/customers',{body:{values:{...sample,phone:'0318 – 51 01 07'}}});
  const path='/api/customers/'+customer.id;
  const values={role:'calculator',salutation:'dhr',firstName:'Jan',lastName:'Proef',email:'jan@example.test',phone:'0031 (0)6‑12 34 56 78'};
  await request(path+'/contacts',{body:{values}});
  const saved=await request(path);
  assert.equal(saved.customer.values.phone,'0318510107');
  assert.equal(saved.contacts[0].values.phone,'+31612345678');
  await request(path+'/contacts',{body:{values:{...values,phone:'06-12O45678'}},status:400});
});

test('werkbedrijven delen klanten, contactpersonen en Calculator-keuzes met behoud van menutoegang en historische offertes',async t=>{
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:email,adminPassword:password,seedDemoData:false});
  t.after(()=>app.close());
  const admin=client(app),seller=client(app),otherSeller=client(app),anonymous=client(app);
  const post=(path,body,status)=>admin(path,{body,status});
  await post('/api/auth/login',{email,password});
  const action=(type,payload,companyId='c-noord')=>post('/api/action',{type,companyId,payload});
  const south=(await action('company.create',{name:'Klantteam Zuid'})).result.company.id;
  const invite=(await action('invitation.create',{name:'CRM verkoper',email:'crm-seller@example.test',companyId:'c-noord',role:'verkoper'})).result;
  const {user}=await seller('/api/auth/activate',{body:{token:invite.token,name:'CRM verkoper',password}});
  const inviteSouth=(await action('invitation.create',{name:'CRM Zuid',email:'crm-south@example.test',companyId:south,role:'verkoper'},south)).result;
  await otherSeller('/api/auth/activate',{body:{token:inviteSouth.token,name:'CRM Zuid',password}});
  await anonymous('/api/customers',{status:401});
  assert.deepEqual((await seller('/api/customers')).customers,[]);
  await seller('/api/customer-fields',{status:403});
  const added=await post('/api/customer-fields',{action:'save',scope:'customer',label:'Klantcode',type:'text'});
  const key=added.customer.find(field=>field.label==='Klantcode').key;
  const contactFields=await post('/api/customer-fields',{action:'save',scope:'contact',label:'Afdeling',type:'text'});
  const department=contactFields.contact.find(field=>field.label==='Afdeling').key;
  const north=(await seller('/api/customers',{body:{values:{...sample,[key]:'AC-124'}}})).customer;
  const west=(await otherSeller('/api/customers',{body:{values:{...sample,name:'Klant Zuid',streetAndNumber:'Dorpsstraat 10',billingEmail:'billing@example.test'}}})).customer;
  assert.equal(Object.hasOwn(west,'companyId'),false);
  await post('/api/customers',{values:{...sample,email:''}},400);
  await admin('/api/customers',{body:{values:sample},status:403,skipCsrf:true});
  const contact={role:'calculator',salutation:'dhr',firstName:'Jan',lastName:'Proef',email:'jan@example.test',[department]:'Techniek'};
  const saved=await otherSeller('/api/customers/'+north.id+'/contacts',{body:{values:contact}});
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

  assert.deepEqual(new Set((await seller('/api/customers')).customers.map(customer=>customer.id)),new Set([north.id,west.id]));
  assert.equal((await seller('/api/customers/'+west.id)).customer.values.name,'Klant Zuid');
  await action('user.menu-access',{userId:user.id,permissions:{customers:false}});
  await seller('/api/customers',{status:403});
  await seller('/api/customers/'+west.id,{method:'DELETE',body:{version:west.version},status:403});
  await action('user.menu-access',{userId:user.id,permissions:{customers:true}});
  await seller('/api/customer-fields',{status:403});
  await seller('/api/dv-products',{status:403});
  const product=await post('/api/dv-products',{articleNumber:'DV-1',name:'Manchet',unit:'stuk'});
  await action('user.menu-access',{userId:user.id,permissions:{'dv-products':true}});
  assert.equal((await seller('/api/dv-products')).products[0].id,product.id);
  await otherSeller('/api/dv-products/'+product.id,{method:'DELETE',body:{version:product.version},status:403});

  const firms=(await admin('/api/steel/state')).companies;
  const steel=(body,company='c-noord')=>post('/api/steel/action',{company,...body});
  await steel({action:'settings',...firms.find(company=>company.id==='c-noord').config,nativeId:31});
  await steel({action:'settings',...firms.find(company=>company.id===south).config,nativeId:32},south);
  const launch=await steel({action:'openWorkspace'});
  const {lease}=await anonymous('/api/steel/identity',{body:{code:launch.code,purpose:'open'}});
  const fromCalculator=await anonymous('/api/steel/customers',{body:{lease,nativeId:31}});
  assert.deepEqual(new Set(fromCalculator.customers.map(customer=>customer.id)),new Set([north.id,west.id]));
  assert.deepEqual(await anonymous('/api/steel/customers',{body:{lease,nativeId:32}}),fromCalculator);
  await anonymous('/api/steel/customers',{body:{lease:launch.code,nativeId:31},status:401});
  assert.equal((await anonymous('/api/steel/customers',{body:{lease,nativeId:31,id:west.id}})).customer.id,west.id);
  assert.equal((await anonymous('/api/steel/customers',{body:{lease,nativeId:31,id:north.id}})).contacts[0].values[department],'Techniek');
  const complete={phone:'0581234567',name:'Klant uit Calculator',streetAndNumber:'Kade 1',postalCode:'8900 AA',city:'Leeuwarden',country:'Nederland',email:'info@calculator.example'};
  const created=await anonymous('/api/steel/customers',{body:{lease,nativeId:31,create:complete}});
  assert.equal(created.customer.values.name,'Klant uit Calculator');
  assert.deepEqual(created.contacts,[]);
  const addContact={lease,nativeId:31,id:created.customer.id,addContact:contact};
  await anonymous('/api/steel/customers',{body:{...addContact,lease:launch.code},status:401});
  const viaCalculator=await anonymous('/api/steel/customers',{body:addContact});
  assert.equal(viaCalculator.contacts[0].id,viaCalculator.contactId);
  assert.equal((await seller('/api/customers/'+created.customer.id)).contacts[0].values[department],'Techniek');
  const sameContact=await anonymous('/api/steel/customers',{body:addContact,status:409});
  assert.equal(sameContact.matches[0].id,viaCalculator.contactId);
  assert.equal((await seller('/api/customers/'+created.customer.id)).customer.values.city,'Leeuwarden');
  assert.ok((await anonymous('/api/steel/customers',{body:{lease,nativeId:31}})).customers.some(customer=>customer.id===created.customer.id));
  await anonymous('/api/steel/customers',{body:{lease,nativeId:31,create:{name:'Zonder adres'}},status:400});
  await anonymous('/api/steel/customers',{body:{lease,nativeId:31,create:{...complete,name:'Overschrijven'},id:west.id},status:400});
  assert.equal((await seller('/api/customers/'+west.id)).customer.values.name,'Klant Zuid');
  await anonymous('/api/steel/customers',{body:{lease:launch.code,nativeId:31,create:complete},status:401});
  const sameAddress=await anonymous('/api/steel/customers',{body:{lease,nativeId:31,create:{...complete,name:'Buurman',postalCode:'8900aa'}},status:409});
  assert.equal(sameAddress.duplicate,'customer');
  assert.deepEqual(sameAddress.matches.map(match=>match.id),[created.customer.id]);
  const neighbour=await anonymous('/api/steel/customers',{body:{lease,nativeId:31,create:{...complete,name:'Buurman'},confirmedDuplicates:[created.customer.id]}});
  assert.equal(neighbour.customer.values.name,'Buurman');
  await seller('/api/customers/'+neighbour.customer.id,{method:'DELETE',body:{version:neighbour.customer.version}});
  await seller('/api/customers/'+created.customer.id,{method:'DELETE',body:{version:created.customer.version}});
  const offer=await steel({action:'createOffer',offerType:'ST',requestType:'opdracht',name:'Testofferte',customerId:north.id},south);
  const renamed=await otherSeller('/api/customers',{body:{id:north.id,version:updated.customer.version,values:{name:'Gedeelde nieuwe klantnaam'}}});
  assert.equal((await admin('/api/steel/state')).jobs.find(job=>job.id===offer.id).customer,'Gedeelde nieuwe klantnaam');
  await seller('/api/customers/'+north.id+'/contacts/'+person.id,{method:'DELETE',body:{version:0},status:409});
  const afterContact=await seller('/api/customers/'+north.id+'/contacts/'+person.id,{method:'DELETE',body:{version:person.version}});
  assert.deepEqual(afterContact.contacts,[]);
  await otherSeller('/api/customers/'+north.id,{method:'DELETE',body:{version:renamed.customer.version}});
  assert.deepEqual((await seller('/api/customers')).customers.map(customer=>customer.id),[west.id]);
  await anonymous('/api/steel/customers',{body:{lease,nativeId:31,id:north.id},status:404});
  assert.equal((await admin('/api/steel/state')).jobs.find(job=>job.id===offer.id).customer,'Klant Noord nieuw');
  await steel({action:'saveOfferDetails',job:offer.id,customer:'Historische klant'},south);
});

test('nieuwe klanten en contactpersonen vragen om bevestiging bij een overeenkomst',async t=>{
  const app=createApp({dataDir:':memory:',publicOrigin:origin,secureCookies:false,adminEmail:email,adminPassword:password,seedDemoData:false});
  t.after(()=>app.close());
  const request=client(app);
  const post=(path,body,status)=>request(path,{body,status});
  await post('/api/auth/login',{email,password});
  const customers='/api/customers';
  const original=(await post(customers,{values:{...sample,streetAndNumber:'Dorpsstraat 8 A'}})).customer;
  const sameAddress={...sample,name:'Klant West',streetAndNumber:' dorpsstraat 8a ',postalCode:'1234ab'};
  const warning=await post(customers,{values:sameAddress},409);
  assert.equal(warning.duplicate,'customer');
  assert.deepEqual(warning.matches.map(({id,values})=>[id,values.name]),[[original.id,sample.name]]);
  assert.equal((await request(customers)).customers.length,1);
  const other=(await post(customers,{values:{...sameAddress,streetAndNumber:'Dorpsstraat 8 B'}})).customer;
  const confirmed=(await post(customers,{values:sameAddress,confirmedDuplicates:[original.id]})).customer;
  assert.notEqual(confirmed.id,original.id);
  assert.deepEqual(new Set((await post(customers,{values:sameAddress,confirmedDuplicates:[original.id]},409)).matches.map(match=>match.id)),new Set([original.id,confirmed.id]));

  const values={role:'calculator',salutation:'dhr',firstName:'Sam',lastName:'Van Dijk',email:'sam@example.test'};
  const contacts=`${customers}/${original.id}/contacts`;
  const person=(await post(contacts,{values})).contacts[0];
  const sameName={...values,firstName:' SAM ',lastName:'van   dijk',email:'andere-sam@example.test'};
  const matching=await post(contacts,{values:sameName},409);
  assert.equal(matching.duplicate,'contact');
  assert.deepEqual(matching.matches.map(({id,values})=>[id,values.email]),[[person.id,values.email]]);
  assert.equal((await request(`${customers}/${original.id}`)).contacts.length,1);
  assert.equal((await post(`${customers}/${other.id}/contacts`,{values:sameName})).contacts.length,1);
  assert.equal((await post(contacts,{values:sameName,confirmedDuplicates:[person.id]})).contacts.length,2);
});

test('bestaande klanten komen in de gedeelde lijst en de keuzelijst bewaart gebruikte opties',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec(`CREATE TABLE crm_customers (id TEXT PRIMARY KEY,company_id TEXT NOT NULL,values_json TEXT NOT NULL,version INTEGER NOT NULL DEFAULT 1);
      INSERT INTO crm_customers VALUES('one','verwijderd-bedrijf','{"name":"Bestaand bedrijf"}',1)`);
    const transaction=fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}};
    const text=raw=>raw.trim(),fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const store=createCustomerStore({db,transaction,text,fail});
    assert.equal(store.list().customers[0].values.name,'Bestaand bedrijf');
    const next=store.saveCustomer({values:sample}).customer;
    assert.equal(db.prepare('SELECT company_id FROM crm_customers WHERE id=?').get(next.id).company_id,'');
    const person={role:'calculator',salutation:'dhr',firstName:'Sam',lastName:'Proef',email:'sam@example.test'};
    const contact=store.saveContact(next.id,{values:person}).contacts[0];
    const initial=store.schema(false).contact.find(field=>field.key==='role');
    const edited=store.saveField({action:'save',scope:'contact',key:'role',label:'Functie',required:true,options:[
      ...initial.options.map(([key,label])=>({key,label:key==='calculator'?'Kostenadviseur':label,hidden:key==='calculator'})),
      {label:'Inspecteur'},
    ]}).contact.find(field=>field.key==='role');
    assert.deepEqual(edited.options.find(([key])=>key==='calculator'),['calculator','Kostenadviseur',true]);
    assert.equal(store.saveContact(next.id,{id:contact.id,version:contact.version,values:{role:'calculator',phone:'06 12345678'}}).contacts[0].values.role,'calculator');
    assert.throws(()=>store.saveContact(next.id,{values:person}),{status:400});
    const inspector=edited.options.find(([,label])=>label==='Inspecteur')[0];
    assert.ok(store.saveContact(next.id,{values:{...person,firstName:'Robin',role:inspector}}).contacts.some(item=>item.values.role===inspector));
    const custom=store.saveField({action:'save',scope:'customer',type:'select',label:'Klantsegment',options:[{label:'Zakelijk'}]});
    assert.equal(custom.customer.find(field=>field.label==='Klantsegment').options[0][1],'Zakelijk');
  }finally{db.close();}
});

test('bestaande neutrale aanhef blijft bewaard en kan bij een nieuw contact niet worden gekozen',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE app_migrations(id TEXT PRIMARY KEY, applied_at TEXT NOT NULL, result_json TEXT NOT NULL)');
    const transaction=fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}};
    const text=raw=>raw.trim(),fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const make=()=>createCustomerStore({db,transaction,text,fail});
    const initial=make();
    const customer=initial.saveCustomer({values:sample}).customer;
    const oldChoices=[['dhr','Dhr.'],['mevr','Mevr.'],['neutraal','Neutraal'],['doctor','Dr.']];
    db.prepare("UPDATE crm_fields SET options_json=? WHERE scope='contact' AND key='salutation'").run(JSON.stringify(oldChoices));
    const values={role:'calculator',salutation:'neutraal',firstName:'Sam',lastName:'Proef',email:'sam@example.test'};
    const contact=initial.saveContact(customer.id,{values}).contacts[0];
    const migrated=make(), field=migrated.schema(false).contact.find(item=>item.key==='salutation');
    assert.deepEqual(field.options.filter(([, ,hidden])=>!hidden).map(([,label])=>label),['Dhr.','Mevr.','Dr.']);
    assert.equal(migrated.details(customer.id).contacts[0].values.salutation,'neutraal');
    assert.throws(()=>migrated.saveContact(customer.id,{values}),{status:400});
    assert.equal(migrated.saveContact(customer.id,{id:contact.id,version:contact.version,values:{salutation:'neutraal'}}).contacts[0].id,contact.id);
    make();
    assert.equal(db.prepare('SELECT count(*) AS count FROM app_migrations').get().count,1);
  }finally{db.close();}
});
