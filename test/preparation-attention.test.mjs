import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {preparationAttention} from '../steel/preparation-attention.mjs';
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE calculation_preparations(id TEXT PRIMARY KEY,company TEXT,name TEXT,applicant TEXT,offerNumber TEXT,calculatorId TEXT DEFAULT '',createdAt INTEGER,deletedAt INTEGER,offerId TEXT,status TEXT,revision INTEGER DEFAULT 0);
 CREATE TABLE preparation_events(preparation TEXT,created INTEGER,actor TEXT,author TEXT,note TEXT,changes TEXT);`);
 const owner={id:'u-admin',role:'hoofdbeheerder',name:'Beheer',status:'actief',companies:['a','b']};
 const member=(id,companies)=>({id,name:id,role:'verkoper',status:'actief',companies,menuAccess:{calculator:true,nieuw:true}});
 const a=member('Calculator A',['a']),b=member('Calculator B',['b']),replacement=member('Vervanger',['a']);
 const state={companies:[{id:'a',name:'Firma A'},{id:'b',name:'Firma B'}],users:[owner,a,b,replacement]};
 let clock=Date.parse('2026-12-07T10:00:00Z');
 const options={db,readState:()=>state,canCalculate:(u,c)=>u.companies.includes(c),fail:(status,message)=>{throw Object.assign(Error(message),{status});},now:()=>clock};
 const api=preparationAttention(options);
 const add=(id,company='a')=>db.prepare("INSERT INTO calculation_preparations(id,company,name,applicant,offerNumber,createdAt,status) VALUES(?,?,?,?,?,?,'wachten_op_stukken')").run(id,company,'Project '+id,'Aannemer',id,clock);
 return {db,api,options,owner,a,b,replacement,add,setClock:value=>clock=Date.parse(value)};
}
test('vaste calculator krijgt nieuwe en bestaande aanvragen en vijf werkdagen tellen over het weekend',t=>{
 const f=fixture(t);f.add('oud');assert.equal(f.api.list(f.a).count,0);
 f.api.settings(f.owner,{company:'a',userId:f.a.id});f.add('nieuw');
 assert.equal(f.api.list(f.a).count,2);assert.equal(f.db.prepare('SELECT calculatorId FROM calculation_preparations WHERE id=?').get('nieuw').calculatorId,f.a.id);
 f.setClock('2026-12-11T20:00:00Z');assert.equal(f.api.list(f.a).rows[0].unseenReminder,false);
 f.setClock('2026-12-14T09:00:00Z');assert.equal(f.api.list(f.a).rows[0].unseenReminder,true);
 f.api.acknowledge(f.a,{id:'oud',action:'seen'});assert.deepEqual(f.api.list(f.a).rows.map(r=>r.id),['nieuw']);
 const history=f.db.prepare('SELECT count(*) AS n FROM preparation_events').get().n;
 f.api.acknowledge(f.a,{id:'oud',action:'seen'});assert.equal(f.db.prepare('SELECT count(*) AS n FROM preparation_events').get().n,history);
 const reopened=preparationAttention(f.options);assert.deepEqual(reopened.list(f.a).rows.map(r=>r.id),['nieuw']);
});
test('wekelijkse stukkencontrole herhaalt na bevestiging en stopt wanneer de stukken binnen zijn',t=>{
 const f=fixture(t);f.api.settings(f.owner,{company:'a',userId:f.a.id});f.add('aanvraag');
 f.api.acknowledge(f.a,{id:'aanvraag',action:'seen'});assert.equal(f.api.list(f.a).count,0);
 f.setClock('2026-12-13T23:00:00Z');assert.equal(f.api.list(f.a).rows[0].reviewDue,true);
 f.api.acknowledge(f.a,{id:'aanvraag',action:'reviewed'});assert.equal(f.api.list(f.a).count,0);
 f.setClock('2026-12-21T09:00:00Z');assert.equal(f.api.list(f.a).rows[0].reviewDue,true);
 f.db.prepare("UPDATE calculation_preparations SET status='klaar_voor_calculatie' WHERE id=?").run('aanvraag');assert.equal(f.api.list(f.a).count,0);
});
test('toegang, bedrijfsrechten, herverdeling en afgeschermde bevestigingen blijven correct',t=>{
 const f=fixture(t);f.add('noord');f.add('zuid','b');
 f.api.settings(f.owner,{company:'a',userId:f.a.id});f.api.settings(f.owner,{company:'b',userId:f.b.id});
 assert.deepEqual(f.api.list(f.a).rows.map(r=>r.id),['noord']);assert.deepEqual(f.api.list(f.b).rows.map(r=>r.id),['zuid']);
 assert.throws(()=>f.api.acknowledge(f.a,{id:'zuid',action:'seen'}),{status:404});
 assert.throws(()=>f.api.settings(f.a,{company:'a',userId:f.a.id}),{status:403});
 assert.throws(()=>f.api.settings(f.owner,{company:'a',userId:f.b.id}),{status:400});
 f.api.acknowledge(f.a,{id:'noord',action:'seen'});
 f.api.settings(f.owner,{company:'a',userId:f.replacement.id});
 assert.equal(f.api.list(f.a).count,0);assert.equal(f.api.list(f.replacement).rows[0].unseen,true);
 f.replacement.status='inactief';assert.equal(f.api.list(f.replacement).count,0);
 assert.throws(()=>f.api.acknowledge(f.replacement,{id:'noord',action:'seen'}),{status:404});
});
