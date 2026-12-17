// Welke route een afzender gebruikt en wat er dan precies de deur uit gaat.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSenderStore} from '../steel/senders.mjs';
import {createMailer} from '../steel/mail.mjs';

const KEY=Buffer.alloc(32,7).toString('base64url');
function opslag(){
  const db=new DatabaseSync(':memory:');
  return createSenderStore({db,transaction:fn=>fn(),encryptionKey:KEY,fail:(code,message)=>{throw Object.assign(Error(message),{status:code});}});
}
const antwoord=(ok,status=200,body={})=>({ok,status,json:async()=>body});

test('een SMTP-afzender gaat via de mailserver van het bedrijf', async()=>{
  const senders=opslag();
  const sender=senders.save({name:'Flamestop',email:'offertes@flamestop.nl',route:'smtp',host:'smtp.flamestop.nl',port:587,
    security:'starttls',username:'offertes@flamestop.nl',password:'geheim'},{companyIds:['c1']});
  let opdracht=null;
  const mailer=createMailer({senders,env:{},smtp:async a=>{opdracht=a;},graph:{ready:()=>false,send:async()=>{throw Error('niet deze route');}}});
  await mailer.send({sender:sender.id,to:'klant@example.nl',subject:'Offerte',text:'Hallo',pdf:Buffer.from('%PDF').toString('base64')});
  assert.equal(opdracht.host,'smtp.flamestop.nl');
  assert.equal(opdracht.port,587);
  assert.equal(opdracht.username,'offertes@flamestop.nl');
  assert.equal(opdracht.password,'geheim');
  assert.equal(opdracht.from,'offertes@flamestop.nl');
  assert.match(opdracht.message,/^From: "Flamestop" <offertes@flamestop\.nl>/m);
  assert.match(opdracht.message,/filename="Offerte\.pdf"/);
});

test('een afzender via de verzenddienst gaat naar Resend, met naam en antwoordadres', async()=>{
  const senders=opslag();
  const sender=senders.save({name:'Flameguard Offertes',email:'offertes@flameguard.nl',replyTo:'erwin@flameguard.nl',route:'service'},{companyIds:['c1']});
  let url='',opties=null;
  const mailer=createMailer({senders,env:{RESEND_API_KEY:'re_test'},request:async(u,o)=>{url=u;opties=o;return antwoord(true);},
    graph:{ready:()=>false,send:async()=>{throw Error('niet deze route');}}});
  await mailer.send({sender:sender.id,to:'klant@example.nl',subject:'Offerte',text:'Hallo',pdf:'JVBERg=='});
  assert.equal(url,'https://api.resend.com/emails');
  const body=JSON.parse(opties.body);
  assert.equal(body.from,'"Flameguard Offertes" <offertes@flameguard.nl>');
  assert.deepEqual(body.to,['klant@example.nl']);
  assert.equal(body.reply_to,'erwin@flameguard.nl');
  assert.deepEqual(body.attachments,[{filename:'Offerte.pdf',content:'JVBERg=='}]);
  assert.match(opties.headers.authorization,/^Bearer re_test$/);
});

test('een niet-geverifieerd domein bij de verzenddienst geeft een begrijpelijke melding', async()=>{
  const senders=opslag();
  const sender=senders.save({name:'Nieuw',email:'offertes@nieuwbedrijf.nl',route:'service'},{companyIds:['c1']});
  const mailer=createMailer({senders,env:{RESEND_API_KEY:'re_test'},
    request:async()=>antwoord(false,403,{message:'The domain is not verified'}),graph:{ready:()=>false,send:async()=>{}}});
  const fout=await mailer.send({sender:sender.id,to:'k@example.nl',subject:'x',text:'y'}).catch(e=>e);
  assert.match(fout.message,/weigert offertes@nieuwbedrijf\.nl/);
  assert.match(fout.message,/not verified/);
  assert.notEqual(fout.uncertain,true);
});

test('een storing bij de verzenddienst is onzeker, niet zomaar opnieuw sturen', async()=>{
  const senders=opslag();
  const sender=senders.save({name:'X',email:'o@x.nl',route:'service'},{companyIds:['c1']});
  const mailer=createMailer({senders,env:{RESEND_API_KEY:'re_test'},request:async()=>antwoord(false,502,{}),graph:{ready:()=>false,send:async()=>{}}});
  const fout=await mailer.send({sender:sender.id,to:'k@example.nl',subject:'x',text:'y'}).catch(e=>e);
  assert.equal(fout.uncertain,true);
});

test('zonder afzenderprofiel blijft Microsoft 365 het oude gedrag houden', async()=>{
  const senders=opslag();
  let opdracht=null;
  const mailer=createMailer({senders,env:{},graph:{ready:()=>true,send:async a=>{opdracht=a;}}});
  await mailer.send({from:'offertes@msgroup.nl',to:'k@example.nl',subject:'Offerte',text:'Hallo',pdf:'JVBERg=='});
  // Alleen deze velden horen erbij; wat Microsoft 365 verder meekrijgt (zoals html) staat los.
  assert.deepEqual({from:opdracht.from,to:opdracht.to,subject:opdracht.subject,text:opdracht.text,pdf:opdracht.pdf},
    {from:'offertes@msgroup.nl',to:'k@example.nl',subject:'Offerte',text:'Hallo',pdf:'JVBERg=='});
});

test('een afzender op de route Microsoft 365 gebruikt zijn eigen adres', async()=>{
  const senders=opslag();
  const sender=senders.save({name:'MS Group',email:'offertes@msgroup.nl',route:'graph'},{companyIds:['c1']});
  let opdracht=null;
  const mailer=createMailer({senders,env:{},graph:{ready:()=>true,send:async a=>{opdracht=a;}}});
  await mailer.send({sender:sender.id,from:'iets-anders@x.nl',to:'k@example.nl',subject:'Offerte',text:'Hallo'});
  assert.equal(opdracht.from,'offertes@msgroup.nl');
});

test('een verwijderde afzender geeft een melding in plaats van een stille fout', async()=>{
  const senders=opslag();
  const sender=senders.save({name:'Weg',email:'weg@x.nl',route:'service'},{companyIds:['c1']});
  senders.remove(sender.id);
  const mailer=createMailer({senders,env:{RESEND_API_KEY:'re_test'},request:async()=>antwoord(true),graph:{ready:()=>false,send:async()=>{}}});
  const fout=await mailer.send({sender:sender.id,to:'k@example.nl',subject:'x',text:'y'}).catch(e=>e);
  assert.match(fout.message,/bestaat niet meer/);
});

test('een testbericht gaat via dezelfde route als een offerte', async()=>{
  const senders=opslag();
  const sender=senders.save({name:'Test',email:'o@x.nl',route:'service'},{companyIds:['c1']});
  let body=null;
  const mailer=createMailer({senders,env:{RESEND_API_KEY:'re_test'},request:async(u,o)=>{body=JSON.parse(o.body);return antwoord(true);},graph:{ready:()=>false,send:async()=>{}}});
  await mailer.test({sender:sender.id,to:'erwin@msgroup.nl'});
  assert.deepEqual(body.to,['erwin@msgroup.nl']);
  assert.match(body.subject,/Testbericht/);
  assert.equal(body.attachments,undefined);
});

test('een testmail via Microsoft 365 kan een PDF en antwoordadres meesturen',async()=>{
  const senders=opslag();
  const sender=senders.save({email:'offertes@example.test',route:'graph',replyTo:'reacties@example.test'},{companyIds:['c1']});
  let outgoing;
  const mailer=createMailer({senders,env:{STEEL_GRAPH_TENANT:'t',STEEL_GRAPH_CLIENT:'c',STEEL_GRAPH_SECRET:'s'},
    request:async(url,options)=>{
      if(url.includes('login.microsoftonline.com'))return antwoord(true,200,{access_token:'token'});
      outgoing=JSON.parse(options.body);
      return antwoord(true,202);
    }});
  await mailer.test({sender:sender.id,to:'beheer@example.test',withPdf:true});
  assert.deepEqual(outgoing.message.replyTo,[{emailAddress:{address:'reacties@example.test'}}]);
  const [file]=outgoing.message.attachments;
  assert.equal(file.name,'Testofferte.pdf');
  const bytes=Buffer.from(file.contentBytes,'base64').toString('ascii');
  assert.match(bytes,/^%PDF-1\.4/);
  const xref=Number(/startxref\n(\d+)/.exec(bytes)[1]);
  assert.equal(bytes.slice(xref,xref+4),'xref');
});
