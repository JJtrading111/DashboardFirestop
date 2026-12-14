import {offerNumbering} from '../steel/offer-numbers.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {preparationQueue} from '../steel/preparations.mjs';

const details=()=>({contacts:[{id:'persoon',values:{firstName:'Eva',lastName:'Bouw'}}]});

test('Leadaanvraag wacht op stukken, bewaart de serverlink en opent pas na gereedmelden',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT,created INTEGER); CREATE TABLE steel_offer_details(job TEXT PRIMARY KEY,official_number TEXT,kind TEXT,sequence INTEGER);');
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const customers={details,linkedName:id=>id==='klant'?'Bouw BV':'',list:()=>({customers:[{id:'klant',values:{name:'Bouw BV'}}]})};
    const numbers=offerNumbering({db,settings:()=>({nativeId:null}),fail});
    const queue=preparationQueue(db,customers,fail,numbers),companies=[{id:'a',name:'Bedrijf A'}];
    const lead={id:'lead',title:'Nieuwbouw',organization:'Bouw BV'};
    const {id}=queue.requestLead(lead,'a','2026-12-11');
    assert.equal(queue.requestLead(lead,'a','2026-12-11').id,id);
    assert.notEqual(queue.requestLead(lead,'b','2026-12-11').id,id);
    let row=queue.get(id);
    assert.equal(row.status,'wachten_op_stukken');
    assert.equal(row.customerId,'klant');
    assert.equal(queue.list(companies).rows.length,1);
    assert.equal(db.prepare('SELECT count(*) AS n FROM steel_jobs').get().n,0);
    await assert.rejects(queue.open(id,companies,()=>17),{status:409});
    const input={id,revision:0,serverUrl:'https://server.example.test/project',deadline:'2026-12-20'};
    assert.throws(()=>queue.documents(input,[{id:'b'}]),{status:404});
    for(const url of ['javascript:alert(1)','file:///server/stukken','https://user:pass@example.test','ongeldig']){
      assert.throws(()=>queue.documents({...input,serverUrl:url},companies),{status:400});
    }
    queue.documents(input,companies);
    assert.equal(queue.get(id).status,'wachten_op_stukken');
    assert.throws(()=>queue.documents({...input,ready:true},companies),{status:409});
    assert.throws(()=>queue.documents({...input,revision:1,serverUrl:'',ready:true},companies),{status:400});
    queue.documents({...input,revision:1,ready:true},companies);
    row=preparationQueue(db,customers,fail,numbers).get(id);
    assert.equal(row.status,'klaar_voor_calculatie');
    assert.equal(row.serverUrl,input.serverUrl);
    assert.equal((await queue.open(id,companies,()=>17)).preparationId,id);
    queue.documents({...input,revision:3,serverUrl:''},companies);
    await assert.rejects(queue.open(id,companies,()=>17),{status:409});
    const missing=queue.requestLead({...lead,id:'onbekend',organization:'Onbekende klant'},'a','2026-12-11');
    assert.equal(queue.get(missing.id).customerId,'');
    assert.throws(()=>queue.documents({...input,id:missing.id,ready:true},companies),{status:400});
    queue.documents({...input,id:missing.id,customerId:'klant',ready:true},companies);
    assert.equal((await queue.open(missing.id,companies,()=>17)).customerId,'klant');
  }finally{db.close();}
});

test('Opgeslagen traject is overdraagbaar binnen het bedrijf en blijft uniek bij herhalen',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const customers={details,linkedName:id=>id==='klant'?'Bouw BV':null};
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    db.exec('CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT,created INTEGER); CREATE TABLE steel_offer_details(job TEXT PRIMARY KEY,official_number TEXT,kind TEXT,sequence INTEGER);');
    const numbers=offerNumbering({db,settings:()=>({nativeId:null}),fail});
    const cfg=numbers.forCompany('a');
    numbers.save('a',{seriesKey:cfg.key,originalFormats:JSON.stringify(cfg.formats),formats:['A/{type}/{000}'],originalNext:1,next:42});
    const queue=preparationQueue(db,customers,fail,numbers);
    const companies=[{id:'a',name:'Bedrijf A'}],other=[{id:'b',name:'Bedrijf B'}];
    const entry={id:'06345120-e447-4659-af32-dd66fb18b4ce',company:'a',name:'Project Noord',kind:'DV',projectType:'opdracht',customerId:'klant',contactId:'persoon',received:'2026-12-06',deadline:'2027-01-11'};
    const alternate={...entry,name:'Ander traject',offerNumber:' EXT-2026-001 ',serverUrl:'https://server.example.test/map 1',id:'f2b0aa1e-b63c-46e8-aa65-b7ce65aaa021',projectType:undefined};
    assert.throws(()=>queue.save({...alternate,contactId:''},companies),{status:400});
    assert.throws(()=>queue.save({...alternate,contactId:'andere-klant'},companies),{status:400});
    assert.throws(()=>queue.save({...alternate,serverUrl:'javascript:alert(1)'},companies),{status:400});
    assert.throws(()=>queue.save({...alternate,offerNumber:'A'.repeat(81)},companies),{status:400});
    const saved=queue.save(alternate,companies);
    assert.equal(saved.offerNumber,'EXT-2026-001');
    assert.deepEqual(queue.save(alternate,companies),saved);
    assert.equal(queue.list(companies).rows[0].serverUrl,'https://server.example.test/map%201');
    assert.equal((await queue.open(alternate.id,companies,()=>17)).offerNumber,saved.offerNumber);
    db.exec('BEGIN');
    assert.throws(()=>queue.save({...entry,offerNumber:saved.offerNumber},companies),{status:409});
    db.exec('ROLLBACK');
    assert.equal(queue.get(alternate.id).projectType,'aanbesteding');
    queue.link(alternate.id,'offerte-standaard');
    assert.throws(()=>queue.save({...entry,projectType:'onbekend'},companies),{status:400});
    queue.save(entry,companies);
    queue.save(entry,companies);
    const later=preparationQueue(db,customers,fail,numbers);
    assert.equal(later.list(companies).rows.length,1);
    assert.deepEqual(later.list(other).rows,[]);
    await assert.rejects(later.open(entry.id,other,()=>17),{status:404});
    assert.throws(()=>later.save({...entry,name:'Ander project'},companies),{status:409});
    assert.throws(()=>later.save({...entry,deadline:'2026-11-31'},companies),{status:400});
    const {id,company,...prepared}=entry;
    await assert.rejects(later.open(id,companies,()=>null),{status:409});
    assert.equal(later.list(companies).rows[0].openedAt,null);
    assert.deepEqual(await later.open(id,companies,companyId=>{
      assert.equal(companyId,company);
      return 17;
    }),{...prepared,nativeCompanyId:17,preparationId:id,offerNumber:'A/DV/043'});
    assert.ok(later.list(companies).rows[0].openedAt);
    assert.equal(later.forCalculator('a','Hernoemd','klant',{kind:entry.kind,preparationId:id}).id,id);
    assert.equal(later.forCalculator('b',entry.name,'klant',{kind:entry.kind,preparationId:id}),null);
    assert.equal(later.forCalculator('a',entry.name,'klant',entry).id,id);
    assert.equal(numbers.forCompany('a').next,44);
    db.prepare('INSERT INTO steel_offer_details(job) VALUES(?)').run('offerte-test');
    later.link(id,'offerte-test');
    assert.equal(db.prepare("SELECT official_number FROM steel_offer_details WHERE job='offerte-test'").get().official_number,'A/DV/043');
    assert.deepEqual(later.list(companies).rows,[]);
    await assert.rejects(later.open(id,companies,()=>17),{status:409});
  }finally{db.close();}
});


test('Verwijderen uit Nieuw beschermt gewijzigde trajecten, offertes en bestaande calculaties',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT,created INTEGER); CREATE TABLE steel_offer_details(job TEXT PRIMARY KEY,official_number TEXT,kind TEXT,sequence INTEGER);');
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const customers={details,linkedName:()=> 'Bouw BV',list:()=>({customers:[]})};
    const numbers=offerNumbering({db,settings:()=>({nativeId:null}),fail});
    const queue=preparationQueue(db,customers,fail,numbers);
    const companies=[{id:'a'}];
    const entry={id:'06345120-e447-4659-af32-dd66fb18b4ce',company:'a',name:'Project Noord',kind:'DV',customerId:'klant',contactId:'persoon',received:'2026-12-06',deadline:'2027-01-11'};
    const saved=queue.save(entry,companies);
    const initial=queue.get(entry.id);
    assert.throws(()=>queue.remove(initial,[{id:'b'}]),{status:404});
    const intake=await queue.open(entry.id,companies,()=>17);
    assert.throws(()=>queue.remove(initial,companies),{status:409});
    const opened=queue.get(entry.id);
    assert.throws(()=>queue.remove({...opened,revision:99},companies),{status:409});
    queue.remove(opened,companies);
    queue.remove(opened,companies);
    assert.deepEqual(queue.list(companies).rows,[]);
    assert.equal(queue.get(entry.id),undefined);
    assert.throws(()=>queue.save(entry,companies),{status:409});
    assert.throws(()=>queue.documents(opened,companies),{status:404});
    await assert.rejects(queue.open(entry.id,companies,()=>17),{status:404});
    assert.equal(queue.forCalculator('a',entry.name,'klant',intake).offerNumber,saved.offerNumber);
    assert.notEqual(numbers.preview('a','DV'),saved.offerNumber);
    const lead={id:'lead',title:'Nieuwbouw',organization:'Bouw BV'};
    const first=queue.requestLead(lead,'a',entry.received);
    queue.remove(queue.get(first.id),companies);
    const second=queue.requestLead(lead,'a',entry.received);
    assert.notEqual(second.id,first.id);
    queue.link(second.id,'offerte');
    assert.throws(()=>queue.remove(queue.get(second.id),companies),{status:409});
  } finally {db.close();}
});

test('Opvolging registreert notities, toewijzing en status per traject met versiecontrole',async()=>{
  const db=new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT,created INTEGER); CREATE TABLE steel_offer_details(job TEXT PRIMARY KEY,official_number TEXT,kind TEXT,sequence INTEGER);');
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const numbers=offerNumbering({db,settings:()=>({nativeId:null}),fail});
    const queue=preparationQueue(db,{details,linkedName:()=> 'Bouw BV'},fail,numbers);
    const companies=[{id:'a'}],user={id:'u',name:'Eva'};
    const {id}=queue.save({id:'06345120-e447-4659-af32-dd66fb18b4ce',company:'a',name:'Noord',kind:'ST',customerId:'klant',contactId:'persoon',received:'2026-12-06',deadline:'2027-01-11'},companies,user);
    const intake={id:'b9378eb3-dd8e-444a-8c48-6d63ad75d5ef',company:'a',name:'Zuid',kind:'DV',customerId:'klant',contactId:'persoon',received:'2026-12-06',deadline:'2027-01-11',status:'wachten_klant'};
    assert.throws(()=>queue.save(intake,companies,user),{status:400});
    assert.throws(()=>queue.save({...intake,status:'onbekend'},companies,user),{status:400});
    const waiting={...intake,followUp:'2026-12-16'};
    queue.save(waiting,companies,user);
    queue.save(waiting,companies,user);
    const detail=queue.detail(waiting.id,companies);
    assert.equal(detail.row.status,waiting.status);
    assert.equal(detail.row.followUp,waiting.followUp);
    assert.equal(detail.events.length,1);
    assert.deepEqual(detail.events[0].changes,{status:['',waiting.status],followUp:['',waiting.followUp]});
    const change={id,revision:0,calculatorId:'u',status:'wachten_klant',followUp:'2026-12-16',note:'Vraag over de tekening'};
    assert.throws(()=>queue.update(change,companies,user,[]),{status:400});
    assert.throws(()=>queue.detail(id,[{id:'b'}]),{status:404});
    assert.throws(()=>queue.update({...change,followUp:''},companies,user,[user]),{status:400});
    queue.update(change,companies,user,[user]);
    assert.throws(()=>queue.update(change,companies,user,[user]),{status:409});
    await queue.open(id,companies,()=>17,user);
    const {events,row}=queue.detail(id,companies);
    assert.equal(row.status,'wachten_klant');
    assert.equal(row.followUp,change.followUp);
    assert.equal(events[0].author,'Eva');
    assert.equal(events[0].note,change.note);
    assert.deepEqual(events[0].changes.calculator,['','Eva']);
    queue.update({...change,revision:1,followUp:'',status:'klaar_voor_calculatie',note:'Antwoord binnen'},companies,user,[user]);
    await queue.open(id,companies,()=>17,user);
    assert.equal(queue.get(id).status,'in_behandeling');
    assert.equal(queue.get(id).followUp,'');
    assert.equal(queue.detail(id,companies).events.length,4);
  } finally {db.close();}
});

test('Traject wijzigen verplaatst nummer, controleert rechten en registreert wijzigingen',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    db.exec('CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT,created INTEGER); CREATE TABLE steel_offer_details(job TEXT PRIMARY KEY,official_number TEXT,kind TEXT,sequence INTEGER);');
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const numbers=offerNumbering({db,settings:()=>({nativeId:null}),fail});
    const queue=preparationQueue(db,{details:id=>id==='a'?details():{contacts:[{id:'p2',values:{firstName:'Jo'}}]},linkedName:id=>id+' BV'},fail,numbers);
    const companies=[{id:'a',name:'A'},{id:'b',name:'B'}],user={id:'u',name:'Eva'};
    const input={id:'06345120-e447-4659-af32-dd66fb18b4ce',company:'a',name:'Noord',kind:'ST',customerId:'a',contactId:'persoon',received:'2026-12-06',deadline:'2027-01-11'};
    const {id}=queue.save(input,companies,user);
    queue.save({...input,id:'b9378eb3-dd8e-444a-8c48-6d63ad75d5ef',offerNumber:'BEZET'},companies,user);
    const edit={id,revision:0,calculatorId:'',status:'on_hold',followUp:'',note:'Wijziging',targetCompany:'b',offerNumber:'B-12',name:'Zuid',kind:'DV',projectType:'opdracht',customerId:'b',contactId:'p2',serverUrl:'https://example.org/map',received:'2026-12-12',deadline:'2027-01-21'};
    assert.throws(()=>queue.update(edit,companies.slice(0,1),user,[]),{status:403});
    assert.throws(()=>queue.update({...edit,contactId:'persoon'},companies,user,[]),{status:400});
    assert.throws(()=>queue.update({...edit,targetCompany:'a',offerNumber:'BEZET'},companies,user,[]),{status:409});
    queue.update(edit,companies,user,[]);
    const {row,events}=queue.detail(id,companies);
    for(const key of ['offerNumber','name','kind','projectType','customerId','contactId','serverUrl','received','deadline'])assert.equal(row[key],edit[key]);
    assert.deepEqual(events[0].changes.company,['A','B']);
    assert.equal(row.applicant,'b BV');
    assert.equal(row.company,'b');
    assert.throws(()=>queue.update(edit,companies,user,[]),{status:409});
    queue.update({...edit,revision:1,offerNumber:'B-13'},companies,user,[]);
    assert.equal(numbers.forCompany('b').next,2);
    assert.equal(numbers.assign('prep:'+id,'b','DV',Date.now()),'B-13');
    queue.update({...edit,revision:2,offerNumber:''},companies,user,[]);
    assert.equal(numbers.forCompany('b').next,3);
    assert.notEqual(queue.get(id).offerNumber,'B-13');
  }finally{db.close();}
});
