import {offerNumbering} from '../steel/offer-numbers.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {preparationQueue} from '../steel/preparations.mjs';

test('Opgeslagen traject is overdraagbaar binnen het bedrijf en blijft uniek bij herhalen',async()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const customers={linkedName:id=>id==='klant'?'Bouw BV':null};
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    db.exec('CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT,created INTEGER); CREATE TABLE steel_offer_details(job TEXT PRIMARY KEY,official_number TEXT,kind TEXT,sequence INTEGER);');
    const numbers=offerNumbering({db,settings:()=>({nativeId:null}),fail});
    const cfg=numbers.forCompany('a');
    numbers.save('a',{seriesKey:cfg.key,originalFormats:JSON.stringify(cfg.formats),formats:['A/{type}/{000}'],originalNext:1,next:42});
    const queue=preparationQueue(db,customers,fail,numbers);
    const companies=[{id:'a',name:'Bedrijf A'}],other=[{id:'b',name:'Bedrijf B'}];
    const entry={id:'06345120-e447-4659-af32-dd66fb18b4ce',company:'a',name:'Project Noord',kind:'DV',projectType:'opdracht',customerId:'klant',received:'2026-12-06',deadline:'2027-01-11'};
    const alternate={...entry,name:'Ander traject',id:'f2b0aa1e-b63c-46e8-aa65-b7ce65aaa021',projectType:undefined};
    queue.save(alternate,companies);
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
