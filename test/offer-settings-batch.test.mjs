import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createCallList} from '../call-list.mjs';
import {steelWorkflow} from '../steel/workflow.mjs';

test('Offerte-instellingen bewaren alles samen en plannen overgeslagen stappen vanaf verzending',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  createCallList({db});
  const user={id:'u-admin',role:'hoofdbeheerder',status:'actief',name:'Beheer',companyId:'a'};
  const org={companies:[{id:'a',name:'Bedrijf A',columns:[]},{id:'b',name:'Bedrijf B',columns:[]}],users:[user],leads:[],callLog:[],workspaces:{}};
  const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(error){db.exec('ROLLBACK');throw error;}};
  const sent=[];
  const flow=steelWorkflow({db,readState:()=>org,transaction,fail:(s,m)=>{throw Error(m);},customerStore:{linkedName:()=>null},mail:{ready:()=>true,graphReady:()=>true,send:async m=>{sent.push(m);}}});
  for(const [id,reasons] of [['a',['Prijs','Planning']],['b',['Planning','Capaciteit']]]){
    db.prepare('INSERT INTO steel_settings VALUES(?,NULL,?)').run(id,JSON.stringify({sender:'beheer@example.test',lossReasons:reasons}));
  }
  const state=()=>flow.state(user),act=p=>flow.act({user},p);
  const original=state();
  assert.deepEqual(original.lossChoices,['Prijs','Planning','Capaciteit']);
  const before={...original.firstFollowup,upsellDays:original.upsellDays};
  const terms={before,value:{aanbesteding:56,opdracht:49,upsellDays:14}};
  const raw=original.mailCompanies[0].profile;
  const profile={before:raw,value:{...raw,followups:{'ST-opdracht':{second:14,third:21,weeks:null}}}};
  const good={id:'a',profile};
  const wrong={id:'b',profile:{before:original.mailCompanies[1].profile,value:{...raw,subject:''}}};
  await assert.rejects(act({action:'offerSettings.save',terms,companies:[good,wrong]}));
  assert.deepEqual(state().firstFollowup,original.firstFollowup);
  assert.deepEqual(state().mailCompanies[0].profile,raw);
  await act({action:'offerSettings.save',terms,reasons:{before:original.lossChoices,value:['Capaciteit']},companies:[good]});
  assert.deepEqual(state().companies.map(c=>c.lossReasons),[['Capaciteit'],['Capaciteit']]);
  await assert.rejects(act({action:'offerSettings.save',terms}));
  const day=86400000,now=Date.now();
  db.exec("INSERT INTO steel_jobs(id,company,name,created,version) VALUES('job','a','Project',0,1); UPDATE steel_offer_details SET request_type='opdracht' WHERE job='job'; INSERT INTO steel_contacts(job,email) VALUES('job','klant@example.test'); INSERT INTO steel_versions VALUES('job',1,0,'Beheer',1,100,10,X'00');");
  db.prepare("INSERT INTO steel_mail(id,job,v,email,kind,status,created,actor,sender,subject,message) VALUES('mail','job',1,'klant@example.test','offerte','aangeboden',?,'Beheer','beheer@example.test','Offerte','Brief')").run(now-13*day);
  await flow.tick();assert.equal(sent.length,0);
  db.prepare("UPDATE steel_mail SET created=? WHERE id='mail'").run(now-14*day);
  await flow.tick();assert.equal(sent.length,1);
  db.prepare("UPDATE steel_mail SET sent_at=? WHERE kind='herinnering'").run(now-20*day);
  await flow.tick();assert.equal(sent.length,1);
  db.prepare("UPDATE steel_mail SET sent_at=? WHERE kind='herinnering'").run(now-21*day);
  await flow.tick();assert.equal(sent.length,2);
  await flow.tick();assert.equal(sent.length,2);
});
