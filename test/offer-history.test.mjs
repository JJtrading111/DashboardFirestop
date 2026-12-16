import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {createOfferHistory} from '../steel/offer-history.mjs';

const day='2026-12-16';
const start=Date.parse(day+'T08:45:00Z');
const owner={id:'seller-1',name:'Verkoper'};
const other={id:'seller-2',name:'Collega'};

function fixture(t) {
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`CREATE TABLE steel_events(id INTEGER PRIMARY KEY,job TEXT,at INTEGER,actor TEXT,event TEXT,email TEXT DEFAULT '');
    CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,created INTEGER);
    CREATE TABLE steel_offer_followup(job TEXT PRIMARY KEY,note TEXT);`);
  const transaction=fn=>{
    db.exec('BEGIN');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
  return {db,open:()=>createOfferHistory(db,transaction,fail)};
}

test('migratie bewaart vrije notities zonder duplicaten en laat bekende logregels staan',t=>{
  const {db,open}=fixture(t);
  const event=db.prepare('INSERT INTO steel_events(job,at,actor,event) VALUES(?,?,?,?)');
  event.run('job',start,'Verkoper','Offertedossier aangemaakt');
  event.run('job',start+1,'Verkoper','Eerste notitie');
  event.run('job',start+2,'Verkoper','Laatste notitie');
  db.prepare('INSERT INTO steel_jobs VALUES(?,?)').run('job',start);
  db.prepare('INSERT INTO steel_jobs VALUES(?,?)').run('other',start);
  db.prepare('INSERT INTO steel_offer_followup VALUES(?,?)').run('job','Laatste notitie');
  db.prepare('INSERT INTO steel_offer_followup VALUES(?,?)').run('other','Nog zonder eigen geschiedenisregel');
  open();
  const history=open();
  const rows=history.read('job',owner.id,start,'Bedrijf',start+5).entries;
  assert.deepEqual(rows.filter(row=>row.kind).map(row=>row.note).sort(),['Eerste notitie','Laatste notitie']);
  assert.ok(rows.some(row=>row.event==='Offertedossier aangemaakt'));
  assert.ok(rows.some(row=>row.event==='Geregistreerd'));
  assert.equal(history.read('other',owner.id,start,'Bedrijf',start+5).entries.find(row=>row.kind).day,day);
});

test('alleen de eigenaar kan binnen tien minuten een bestaand contactmoment openen',t=>{
  const history=fixture(t).open();
  const id=randomUUID();
  const added=history.record('job',owner,{id,day,kind:'no-answer',note:''},start);
  assert.equal(added.status,'added');
  const read=(user,now)=>history.read('job',user.id,start,'Bedrijf',now);
  assert.equal(read(other,start+1).edit,null);
  assert.equal(read(owner,start+600000).edit,null);
  const ticket=read(owner,start+599999).edit;
  assert.equal(ticket.id,id);
  assert.throws(()=>history.record('job',other,{id,day,token:ticket.token,kind:'note',note:'Ander'},start+2),{status:409});
  const updated=history.record('job',owner,{id,day,token:ticket.token,kind:'spoken',note:'Gesproken'},start+650000);
  assert.equal(updated.status,'updated');
  assert.equal(read(owner,start+650001).edit.saved,start+650000);
  const rows=read(owner,start+650001).entries.filter(row=>row.kind);
  assert.equal(rows.length,1);
  assert.equal(rows[0].note,'Gesproken');
  assert.throws(()=>history.record('job',owner,{id,day,token:ticket.token,kind:'spoken',note:'Verouderd'},start+650002),{status:409});
});

test('nieuw contactmoment kan binnen de termijn en alleen tekst wordt een notitie',t=>{
  const history=fixture(t).open();
  history.record('job',owner,{id:randomUUID(),day,kind:'email',note:''},start);
  const draft={id:randomUUID(),day,note:'Aanvullende informatie'};
  const added=history.record('job',owner,draft,start+1);
  assert.equal(added.status,'added');
  assert.equal(history.record('job',owner,draft,start+2).status,null);
  const rows=history.read('job',owner.id,start,'Bedrijf',start+3).entries.filter(row=>row.kind);
  assert.equal(rows.length,2);
  assert.equal(rows.find(row=>row.id===draft.id).kind,'note');
  assert.equal(history.record('job',owner,{id:randomUUID(),day,kind:'',note:''}).status,null);
  assert.throws(()=>history.record('job',owner,{id:randomUUID(),day:'2026-02-31',kind:'email',note:''}),{status:400});
});
