import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createCallList} from '../call-list.mjs';
import {steelWorkflow} from '../steel/workflow.mjs';
import {mailFields,mailText,offerMailHtml,reminderKinds} from '../public/offer-mail.mjs';

test('Sjabloonvelden gebruiken de verzonden versie en de juiste ontvanger',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  createCallList({db});
  const transaction=fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
  const user={id:'u-admin',role:'hoofdbeheerder',name:'Beheer',companyId:'a',status:'actief'};
  const org={companies:[{id:'a',name:'Firestop'}],users:[user],leads:[],callLog:[],workspaces:{}};
  const sent=[];
  const flow=steelWorkflow({db,transaction,readState:()=>org,fail:(code,msg)=>{throw Error(msg);},customerStore:{linkedName:()=>null},
    mail:{ready:()=>true,graphReady:()=>true,send:async m=>sent.push(m)}});
  db.prepare('INSERT INTO steel_settings VALUES(?,NULL,?)').run('a',JSON.stringify({sender:'sales@example.test'}));
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII=';
  const upload=await flow.act({user},{action:'stageMailImage',company:'a',data:png});
  await flow.act({user},{action:'offerSettings.save',companies:[{id:'a',images:{before:{},value:{logo:upload.hash,handtekening:upload.hash}}}]});
  const fields=Object.keys(mailFields).map(k=>'{'+k+'}').join('|');
  await flow.act({user},{action:'saveReminderProfile',company:'a',rules:Object.fromEntries(reminderKinds.map(k=>[k,1])),
    subject:'{offertenummer}',message:fields,reminderSubject:'Herinnering {offertenummer}',reminder:fields,
    design:{layout:'plain',color:'#164c73',heading:'{contactpersoon}{logo}',footer:'{handtekening} {email_afzender}'}});
  db.exec("INSERT INTO steel_jobs(id,company,name,created,version) VALUES('j','a','School',0,1); UPDATE steel_offer_details SET official_number='DV-125',kind='DV',request_type='opdracht'; INSERT INTO steel_versions VALUES('j',1,0,'Beheer',23,12550,60,X'00'); INSERT INTO steel_offer_followup(job,contactName,email) VALUES('j','Piet & Co','piet@example.test')");
  for(const email of ['piet@example.test','ander@example.test']){
    db.prepare('INSERT INTO steel_contacts(job,email) VALUES(?,?)').run('j',email);
    db.prepare("INSERT INTO steel_mail(id,job,v,email,kind,status,created,actor,sender,subject,message) VALUES(?,'j',1,?,'offerte','aangeboden',0,'Beheer','sales@example.test','Offerte','Tekst')").run(email,email);
  }
  await flow.tick();
  assert.equal(sent.length,2);
  for(const m of sent){
    const person=m.to==='piet@example.test'?'Piet & Co':'relatie';
    assert.equal(m.inlineImages.length,2);
    for(const asset of m.inlineImages){assert(m.html.includes('src="cid:'+asset.cid+'"'));assert.equal(asset.content,png.split(',')[1]);}
    assert(!m.text.includes('{logo}'));assert(!m.html.includes('data:image'));
    assert.equal(m.subject,'Herinnering DV-125');
    const [bedrijf,project,nr,bedrag,soort,type,contact,to,from,date]=m.text.split('|');
    assert.deepEqual([bedrijf,project,nr,soort,type,contact,to,from],['Firestop','School','DV-125','DV','Opdracht',person,m.to,'sales@example.test']);
    assert.match(bedrag,/125,50/);assert.match(date,/\d{4}/);assert(m.html.includes(m.to==='piet@example.test'?'Piet &amp; Co':'relatie'));assert(m.html.includes('sales@example.test'));
  }
  assert.equal(mailText('{project} {onbekend}','{bedrijf}','Test'),'{bedrijf} {onbekend}');
  assert(!offerMailHtml({layout:'banner',color:'#112233',heading:'{contactpersoon}',footer:''},'','School','A',{contactpersoon:'<naam>'}).includes('<naam>'));
});

test('Inline afbeeldingen gaan met de PDF mee via SMTP, Microsoft 365 en de verzenddienst',async()=>{
  const {createMailer}=await import('../steel/mail.mjs');
  const inlineImages=[{filename:'logo.png',cid:'logo-test@msgroup',type:'image/png',content:'AQID'}];
  for(const route of ['smtp','graph','service']){
    let payload;
    const sender={id:'s',name:'Test',route,email:'sender@example.test'};
    const mailer=createMailer({env:{RESEND_API_KEY:'dummy',STEEL_GRAPH_TENANT:'t',STEEL_GRAPH_CLIENT:'c',STEEL_GRAPH_SECRET:'s'},senders:{credentials:()=>sender},
      request:async(url,req)=>{if(url.includes('login.microsoftonline'))return {ok:true,json:async()=>({access_token:'test'})};payload=JSON.parse(req.body);return {status:202,ok:true};},
      smtp:async req=>{payload=req.message;}});
    await mailer.send({sender:'s',to:'test@example.test',from:sender.email,subject:'Test',html:'<img src="cid:logo-test@msgroup">',text:'Test',pdf:'JVBERg==',inlineImages});
    if(route==='smtp'){assert.match(payload,/Content-ID: <logo-test@msgroup>/);assert.match(payload,/multipart\/related/);assert.match(payload,/Offerte\.pdf/);}
    else if(route==='graph'){assert.equal(payload.message.attachments.length,2);assert.equal(payload.message.attachments[1].contentId,inlineImages[0].cid);assert.equal(payload.message.attachments[1].isInline,true);}
    else{assert.equal(payload.attachments.length,2);assert.equal(payload.attachments[1].content_id,inlineImages[0].cid);}
  }
});
