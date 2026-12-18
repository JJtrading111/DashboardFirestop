import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {steelWorkflow} from '../steel/workflow.mjs';
import {createCallList} from '../call-list.mjs';

test('een handmatige herinnering gebruikt het eigen sjabloon en stelt dezelfde automatische stap uit',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  createCallList({db}); // De dashboardserver initialiseert deze tabellen normaal ook.
  const company={id:'a',name:'Testbedrijf'};
  const user={id:'u-admin',role:'hoofdbeheerder',name:'Beheerder'};
  const colleague={id:'colleague',name:'Administratie',role:'administratie',companyId:'a'};
  const mail=[];
  const now=t.mock.method(Date,'now',()=>Date.parse('2026-12-08T10:00:00Z'));
  const day=86400000;
  const workflow=steelWorkflow({
    db,readState:()=>({companies:[company],users:[user,colleague]}),
    transaction:fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}},
    fail:(status,message)=>{throw Object.assign(Error(message),{status});},
    mail:{ready:()=>true,send:async message=>mail.push(message)}
  });
  const start=Date.now();
  db.prepare('INSERT INTO steel_settings(company,json) VALUES(?,?)').run('a',JSON.stringify({sender:'team@example.test'}));
  db.prepare('INSERT INTO steel_reminder_profiles VALUES(?,?)').run('a',JSON.stringify({
    rules:{'ST-opdracht':3},followups:{'ST-opdracht':{second:5}},
    subject:'Offerte',message:'Hierbij de offerte',reminderSubject:'Automatisch',reminder:'Automatische tekst',
    manualSubject:'Handmatig',manualReminder:'Handmatige tekst',design:{layout:'plain',color:'#123456',heading:'Test',footer:''}
  }));
  db.prepare('INSERT INTO steel_jobs(id,company,name,created,version) VALUES(?,?,?,?,?)').run('j','a','Project',start,1);
  db.prepare("UPDATE steel_offer_details SET request_type='opdracht' WHERE job='j'").run();
  db.prepare('INSERT INTO steel_versions VALUES(?,?,?,?,?,?,?,?)').run('j',1,start,'Beheerder',1,10000,60,Buffer.from('%PDF-test'));
  db.prepare("INSERT INTO steel_contacts(job,email) VALUES('j','klant@example.test')").run();
  db.prepare(`INSERT INTO steel_mail(id,job,v,email,kind,status,created,actor,sender,subject,message,sent_at)
    VALUES('offer','j',1,'klant@example.test','offerte','aangeboden',?,'Beheerder','team@example.test','Offerte','Offerte',?)`).run(start,start);
  now.mock.mockImplementation(()=>start+2*day);
  const reminder={action:'manualReminder',company:'a',job:'j',version:1};
  assert.equal(workflow.allowed(colleague,'a','verzenden'),false);
  await assert.rejects(workflow.act({user:{...colleague,menuAccess:{offers:false}}},reminder),{status:403});
  assert.deepEqual(await workflow.act({user:colleague},reminder),{sent:true});
  assert.equal(mail[0].subject,'Handmatig');
  assert.equal(mail[0].text,'Handmatige tekst');
  now.mock.mockImplementation(()=>start+4*day);
  await workflow.tick();
  assert.equal(mail.length,1);
  now.mock.mockImplementation(()=>start+5*day);
  await workflow.tick();
  assert.equal(mail[1].subject,'Automatisch');
  assert.equal(db.prepare("SELECT reminder_step FROM steel_mail WHERE kind='herinnering'").get().reminder_step,1);
  assert.match(db.prepare("SELECT event FROM steel_events WHERE event LIKE 'Handmatige%'").get().event,/klant@example.test/);
});
