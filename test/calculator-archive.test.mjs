import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {sentOfferImport} from '../steel/sent-offers.mjs';

test('verloren calculatorofferte blijft in de wachtrij na een fout en wordt één keer afgehandeld',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec(`CREATE TABLE steel_settings(company,native_id); CREATE TABLE steel_jobs(id,company,version);
    CREATE TABLE steel_versions(job,v,calc); CREATE TABLE steel_events(job,at,actor,event);
    INSERT INTO steel_settings VALUES('bedrijf',8); INSERT INTO steel_jobs VALUES('gekoppeld','bedrijf',1),('handmatig','bedrijf',0);
    INSERT INTO steel_versions VALUES('gekoppeld',1,72)`);
  let calls=0;
  const setup=()=>sentOfferImport({db,transaction:f=>f(),transport:async({purpose,code,exchange})=>{
    assert.equal(purpose,'archive-lost');assert.deepEqual(exchange(code,purpose),{projectId:72,nativeId:8});
    if(!calls++)throw Error('tijdelijk offline');
    return {status:'archived'};
  }});
  const importer=setup();importer.queueArchive('handmatig');importer.queueArchive('gekoppeld');
  await importer.drainArchives();
  assert.equal(db.prepare('SELECT count(*) n FROM steel_archive_queue').get().n,1);
  db.exec('UPDATE steel_archive_queue SET retry=0');
  const restarted=setup();await Promise.all([restarted.drainArchives(),restarted.drainArchives()]);
  assert.equal(calls,2);assert.equal(db.prepare('SELECT count(*) n FROM steel_archive_queue').get().n,0);
  assert.equal(db.prepare('SELECT event FROM steel_events').get().event,'Verplaatst naar Archief in Calculator');
});
