import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {buildControlekamer} from '../public/controlekamer-model.mjs';
import {createCallList} from '../call-list.mjs';
import {addWorkdays,callbackForUser,callListConfig,callDay} from '../public/call-list-rules.mjs';
import {isLeadVisibleToCompany,callEligibility,buildCallReport,buildLeadActivity} from '../public/model.mjs';
const NOW=Date.parse('2026-12-09T10:00:00Z');
const user=(id,companyId='a',extra={})=>({id,name:'Verkoper '+id,companyId,role:'verkoper',status:'actief',...extra});
const workspace=extra=>({status:'nieuw',notes:[],calls:[],callbacks:[],...extra});
const lead=(id)=>({id,title:'Project '+id,organization:'Klant',contact:'Contact',phone:'0612345678',email:'contact@example.test',createdAt:'2026-12-01T10:00:00Z'});
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 db.exec(`CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT,lead TEXT,name TEXT,won INTEGER);
 CREATE TABLE steel_offer_details(job TEXT PRIMARY KEY,kind TEXT,official_number TEXT,contact_date TEXT,customer TEXT);
 CREATE TABLE steel_offer_followup(job TEXT PRIMARY KEY,contactName TEXT,phone TEXT,email TEXT,note TEXT,lossReason TEXT,lossDetail TEXT);
 CREATE TABLE steel_dv_upsells(project TEXT,offer TEXT);CREATE TABLE steel_mail(job TEXT,kind TEXT,status TEXT);
 CREATE TABLE steel_sent_offers(job TEXT);CREATE TABLE steel_contacts(job TEXT,closed INTEGER,due INTEGER);
 CREATE TABLE steel_events(job TEXT,at INTEGER,actor TEXT,event TEXT);
 CREATE TABLE steel_project_sites(job TEXT PRIMARY KEY,street TEXT,number TEXT,zip TEXT,city TEXT);`);
 let state={companies:['a','b'].map(id=>({id,name:'Bedrijf '+id,columns:[{id:'nieuw',name:'Nieuw'},{id:'offerte',name:'Offerte'}]})),users:[user('A'),user('B'),user('C','b'),user('u-admin',null,{role:'hoofdbeheerder'})],settings:{cooldownHours:0},leads:[lead('follow'),lead('fresh')],workspaces:{a:{follow:workspace({callbacks:[{id:'cb',assigneeId:'A',dueAt:'2026-12-04T10:00:00Z',done:false}]})}},callLog:[],feed:[]};
 let clock=NOW;
 const api=createCallList({db,readState:()=>structuredClone(state),writeState:s=>{state=structuredClone(s);},transaction:fn=>{db.exec('BEGIN');const before=structuredClone(state);try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');state=before;throw e;}},fail:(status,message)=>{throw Object.assign(Error(message),{status});},requestOffer:()=> 'created-offer',requestCommitment:(actor,company,lead,selection)=>{if(!selection.customerId||!selection.contactId)throw Object.assign(Error('Kies klant en contactpersoon'),{status:400});return 'created-preparation';},archiveLead:(s,actor,leadId,reason)=>{const lead=s.leads.find(l=>l.id===leadId);(s.archivedLeads??=[]).push({...lead,deletedById:actor.id,deletionReason:reason});s.leads=s.leads.filter(l=>l.id!==leadId);return {deleted:true,leadId};},now:()=>clock});
 function offer(id,{company='a',upsell=false,issued=true,day='2026-12-08',won=null,closed=0}={}){
  db.prepare('INSERT INTO steel_jobs VALUES(?,?,?,?,?)').run(id,company,null,'Offerte '+id,won);
  db.prepare('INSERT INTO steel_offer_details VALUES(?,?,?,?,?)').run(id,upsell?'DV':'ST',id,day,'Klant');
  if(upsell)db.prepare('INSERT INTO steel_dv_upsells VALUES(?,?)').run('project-'+id,id);
  if(issued)db.prepare('INSERT INTO steel_sent_offers VALUES(?)').run(id);
  db.prepare('INSERT INTO steel_contacts VALUES(?,?,?)').run(id,closed,NOW-86400000);
 }
 return {api,db,offer,get state(){return state;},set state(s){state=s;},get a(){return state.users[0];},get b(){return state.users[1];},get foreign(){return state.users[2];},get owner(){return state.users[3];},setClock:t=>{clock=t;}};
}
test('werkdagen slaan weekends over en blijven correct rond de Nederlandse zomertijd',()=>{
 assert.equal(addWorkdays('2026-12-04',2),'2026-12-08');assert.equal(addWorkdays('2026-12-05',1),'2026-12-07');assert.equal(addWorkdays('2026-03-27',2),'2026-03-31');
 assert.equal(callDay('2026-12-08T23:30:00Z'),'2026-12-09');
 const cb={dueAt:'2026-12-04T10:00:00Z',assigneeId:'A'};
 assert.equal(callbackForUser(cb,'B',{callList:{waitDays:2}},Date.parse('2026-12-07T10:00:00Z')),null);
 assert.equal(callbackForUser(cb,'B',{callList:{waitDays:2}},Date.parse('2026-12-08T10:00:00Z')),'team');
 assert.equal(callbackForUser({...cb,dueAt:'2026-12-10T10:00:00Z'},'A',{},NOW),null);
});
test('persoonlijke prioriteit bundelt vervallen offertes, DV-upsell en opvolging; nieuwe leads wachten',t=>{
 const f=fixture(t);f.offer('quote');f.offer('dv',{upsell:true,issued:false});f.offer('future',{day:'2026-12-11'});f.offer('won',{won:NOW});f.offer('closed',{closed:1});f.offer('foreign',{company:'b'});
 assert.deepEqual(f.api.list(f.a).items.map(x=>x.category),['offers','upsell','own']);
 assert.deepEqual(f.api.list(f.b).items.map(x=>x.category),['offers','upsell','team']);
 assert.equal(f.api.list(f.b).counts.new,1);assert.equal(f.api.list(f.b).counts.overdue,3);
 assert.equal(f.api.list(f.foreign).items.some(x=>x.companyId==='a'),false);
 const settings=f.api.admin(f.owner).config;
 f.api.saveConfig(f.owner,{...settings,order:['team','own','upsell','offers','new']});
 assert.deepEqual(f.api.list(f.b).items.map(x=>x.category),['team','upsell','offers']);
 assert.equal(f.api.list(f.b).items.some(x=>x.category==='new'),false,'Nieuwe leads blijven laatste fase, ook bij aangepaste prioriteit');
});
test('alle open offertes met bereikte contactdatum verschijnen voor bevoegde bedrijfscollega’s, ook zonder verzendregistratie',t=>{
 const f=fixture(t);
 f.offer('manual-overdue',{issued:false});
 f.offer('manual-today',{issued:false,day:'2026-12-09'});
 f.offer('manual-future',{issued:false,day:'2026-12-10'});
 f.offer('manual-won',{issued:false,won:NOW});
 f.offer('manual-closed',{issued:false,closed:1});
 f.offer('manual-lost',{issued:false});
 f.db.prepare('INSERT INTO steel_offer_followup(job,lossReason) VALUES(?,?)').run('manual-lost','Prijs te hoog');
 f.offer('manual-other-company',{issued:false,company:'b'});
 f.db.prepare('INSERT INTO steel_project_sites VALUES(?,?,?,?,?)').run('manual-overdue','Kerkstraat','12','1234AB','Dokkum');
 // Manual offers may have a contact date without any recipient records.
 f.db.prepare('DELETE FROM steel_contacts WHERE job LIKE ?').run('manual-%');
 f.db.prepare('INSERT INTO steel_contacts VALUES(?,?,?)').run('manual-closed',1,NOW-86400000);
 const quotes=u=>f.api.list(u).items.filter(x=>x.category==='offers').map(x=>x.jobId);
 for(const seller of [f.a,f.b])assert.deepEqual(quotes(seller),['manual-overdue','manual-today']);
 assert.deepEqual(quotes(f.foreign),['manual-other-company']);
 assert.equal(f.api.summary(f.a).scheduled,3);
 assert.equal(f.api.list(f.a).items.some(x=>x.category==='new'),false);
 const item=f.api.list(f.b).items.find(x=>x.jobId==='manual-overdue');
 assert.equal(item.city,'Dokkum');assert.equal(item.address,'Kerkstraat 12 1234AB');
 assert.equal(f.api.open(f.b,{...item,tab:'manual-quote'}).item.jobId,item.jobId);
 f.api.process(f.b,{...item,outcome:'unanswered',note:'Morgen nogmaals bellen.',dueAt:'2026-12-10T10:00:00Z'});
 assert.deepEqual(quotes(f.a),['manual-today']);
 f.a.visibleCompanyIds=['a','b'];
 assert.deepEqual(quotes(f.a),['manual-other-company','manual-today']);
 f.api.savePreferences(f.a,{companies:{b:{offers:false}}});
 assert.deepEqual(quotes(f.a),['manual-today']);
});

test('een open offerte zonder verzendregistratie voorkomt een dubbele nieuwe lead',t=>{
 const f=fixture(t);f.offer('manual-future',{issued:false,day:'2026-12-10'});
 f.db.prepare('UPDATE steel_jobs SET lead=? WHERE id=?').run('fresh','manual-future');
 f.state.workspaces.a.follow.callbacks=[];
 assert.equal(f.api.list(f.a).items.some(x=>x.leadId==='fresh'),false);
});

test('aankomende acties tonen alleen toekomstige bedrijfsacties op datum en tijd, onafhankelijk van categorievolgorde',t=>{
 const f=fixture(t);
 f.offer('late-quote',{issued:false,day:'2026-12-11'});
 f.offer('next-day',{day:'2026-12-10'});
 f.offer('dv',{upsell:true,issued:false,day:'2026-12-12'});
 f.offer('past');f.offer('closed',{closed:1,day:'2026-12-10'});
 f.offer('foreign',{company:'b',day:'2026-12-10'});
 const cb=(id,dueAt,assigneeId='A',extra={})=>({id,dueAt,assigneeId,done:false,...extra});
 f.state.workspaces.a.follow.callbacks.push(
  cb('later-today','2026-12-09T15:00:00Z'),cb('soon','2026-12-09T11:00:00Z'),
  cb('early-next-day','2026-12-09T23:30:00Z'),cb('shared','2026-12-10T09:00:00Z','B',{sharedUserIds:['A','B']}),
  cb('colleague','2026-12-10T08:00:00Z','B'),cb('done','2026-12-10T08:00:00Z','A',{done:true}));
 const before=f.api.summary(f.a),keys=u=>f.api.upcoming(u).items.map(x=>x.key);
 const expected=['callback:soon','callback:later-today','offer:next-day','callback:early-next-day','callback:shared','offer:late-quote','offer:dv'];
 assert.deepEqual(keys(f.a),expected);assert.deepEqual(f.api.summary(f.a),before,'Toekomstige acties veranderen de teller niet');
 assert.equal(f.api.upcoming(f.a).items.some(x=>x.category==='new'||x.overdue),false);
 assert.equal(f.api.upcoming(f.a).items.find(x=>x.key==='callback:shared').shared,true);
 assert.equal(f.api.upcoming(f.a).items.find(x=>x.key==='callback:shared').originAssigneeName,'Verkoper B');
 assert.deepEqual(keys(f.foreign),['offer:foreign']);
 const config=f.api.admin(f.owner).config;
 f.api.saveConfig(f.owner,{...config,order:['upsell','team','own','offers','new']});assert.deepEqual(keys(f.a),expected);
 f.api.savePreferences(f.a,{companies:{a:{offers:false}}});
 assert.deepEqual(keys(f.a),expected.filter(k=>!['offer:next-day','offer:late-quote'].includes(k)));
 f.api.savePreferences(f.a,{companies:{}});
 assert.throws(()=>f.api.open(f.a,{key:'callback:soon',companyId:'a',tab:'too-early'}),{status:409});
 f.setClock(Date.parse('2026-12-09T11:00:00Z'));
 assert.equal(keys(f.a).includes('callback:soon'),false);assert.equal(f.api.list(f.a).items.some(x=>x.key==='callback:soon'),true);
 f.setClock(Date.parse('2026-12-09T23:00:00Z'));
 assert.equal(keys(f.a).includes('offer:next-day'),false);assert.equal(f.api.list(f.a).items.some(x=>x.jobId==='next-day'),true);
 f.a.menuAccess={'upcoming-calls':false};assert.throws(()=>f.api.upcoming(f.a),{status:403});assert.ok(f.api.list(f.a));
 f.a.menuAccess={calls:false};assert.throws(()=>f.api.upcoming(f.a),{status:403});
});

test('beheerders zien toekomstige verkopersacties van geselecteerde bevoegde bedrijven zonder de overnamewachttijd',t=>{
 const f=fixture(t),future='2026-12-10T09:00:00Z';
 f.state.settings.callList={waitDays:20};
 f.state.workspaces.a.follow.callbacks=[{id:'seller-a',assigneeId:'A',dueAt:future,done:false}];
 f.state.workspaces.b={follow:workspace({callbacks:[{id:'seller-b',assigneeId:'C',dueAt:'2026-12-10T10:00:00Z',done:false}]})};
 const manager=user('manager','a',{role:'bedrijfsbeheerder'});f.state.users.push(manager);
 const keys=u=>f.api.upcoming(u).items.map(x=>x.key);
 assert.deepEqual(keys(f.owner),['callback:seller-a','callback:seller-b']);
 assert.deepEqual(keys(manager),['callback:seller-a']);assert.deepEqual(keys(f.b),[]);
 const row=f.api.upcoming(manager).items[0];assert.equal(row.assigneeName,'Verkoper A');assert.equal(row.shared,false);assert.equal(f.api.upcoming(manager).companyOverview,true);
 const before=f.api.summary(manager);f.api.upcoming(manager);assert.deepEqual(f.api.summary(manager),before);
 // A manager can monitor an existing company appointment during the source cooldown.
 f.state.settings.cooldownHours=48;f.state.callLog.push({id:'recent',leadId:'follow',companyId:'b',at:new Date(NOW-3600000).toISOString()});
 assert.deepEqual(keys(manager),['callback:seller-a']);
 f.api.savePreferences(f.owner,{companies:{a:{offers:false,upsell:false,own:false,team:false,new:false}}});
 assert.deepEqual(keys(f.owner),['callback:seller-b']);
 manager.visibleCompanyIds=['b'];assert.deepEqual(keys(manager),['callback:seller-b']);
 manager.visibleCompanyIds=[];assert.deepEqual(keys(manager),[]);
});

test('bedrijfsselectie en categorieën zijn persoonlijk, blijvend en kunnen geen bedrijfsrechten uitbreiden',t=>{
 const f=fixture(t);f.offer('quote');
 assert.throws(()=>f.api.savePreferences(f.a,{companies:{b:{offers:true}}}),{status:400});
 f.a.visibleCompanyIds=['a','b'];
 f.api.savePreferences(f.a,{companies:{a:{offers:false,own:false,new:false},b:{new:false}}});
 assert.equal(f.api.list(f.a).counts.total,0);assert.equal(f.api.list(f.b).counts.scheduled,2);
 const cfg=f.api.admin(f.owner).config;cfg.companies={a:{offers:false}};f.api.saveConfig(f.owner,cfg);
 assert.equal(f.api.list(f.b).items.some(r=>r.category==='offers'),false);
 const snapshot=structuredClone(f.state);f.api.list(f.a);assert.deepEqual(f.state,snapshot,'Alleen lezen maakt geen workspaces aan');
 assert.throws(()=>f.api.saveConfig(f.b,cfg),{status:403});
 f.a.visibleCompanyIds=[];assert.equal(f.api.list(f.a).counts.total,0);
});
test('collega-opvolging blijft gedeeld op de nieuwe datum; een oude open actie kan niet overschrijven',t=>{
 const f=fixture(t);f.state.workspaces.a.follow.ownerId='A';const item=f.api.list(f.b).items[0],input={key:item.key,companyId:'a',revision:item.revision,outcome:'reached',note:'Contact gesproken. Samen blijven opvolgen.',dueAt:'2026-12-10T10:00:00Z'};
 assert.throws(()=>f.api.process(f.b,{...input,note:'  '}),{status:400});assert.equal(f.state.callLog.length,0);
 f.api.process(f.b,input);
 assert.equal(f.state.workspaces.a.follow.ownerId,'A');
 const next=f.state.workspaces.a.follow.callbacks.find(cb=>!cb.done);
 assert.equal(next.assigneeId,'A');assert.deepEqual(next.sharedUserIds,['A','B']);
 assert.equal(next.originAssigneeId,'A');assert.equal(next.originAssigneeName,'Verkoper A');
 assert.equal(f.api.list(f.a).items.some(x=>x.leadId==='follow'),false);
 assert.equal(f.api.list(f.b).items.some(x=>x.leadId==='follow'),false);
 assert.throws(()=>f.api.process(f.a,{...input,note:'Oude wijziging'}),{status:409});
 f.setClock(Date.parse('2026-12-10T10:00:00Z'));
 for(const seller of [f.a,f.b])assert.equal(f.api.list(seller).items.find(x=>x.callbackId===next.id)?.shared,true);
 assert.equal(f.api.list(f.b).items.find(x=>x.callbackId===next.id).originAssigneeName,'Verkoper A');
 assert.equal(f.state.callLog.length,1);assert.equal(f.state.workspaces.a.follow.notes.length,1);
 assert.equal(f.state.workspaces.a.follow.calls[0].noteId,f.state.workspaces.a.follow.notes[0].id);assert.equal(f.state.workspaces.a.follow.notes[0].callId,f.state.workspaces.a.follow.calls[0].id);
 assert.equal(buildLeadActivity(f.state.workspaces.a.follow).length,1);
 assert.equal(f.api.open(f.a,{key:'callback:'+next.id,companyId:'a',tab:'tab-history'}).history.length,1);
});
test('gelijktijdig openen waarschuwt zonder blokkade; sluiten en verlopen sessies ruimen aanwezigheid op',t=>{
 const f=fixture(t),item=f.api.list(f.a).items[0],input={key:item.key,companyId:'a'};
 assert.deepEqual(f.api.open(f.a,{...input,tab:'tab-user-A'}).peers,[]);
 assert.deepEqual(f.api.open(f.b,{...input,tab:'tab-user-B'}).peers,['Verkoper A']);
 f.api.close(f.a,{tab:'tab-user-A'});assert.deepEqual(f.api.open(f.b,{...input,tab:'tab-user-B'}).peers,[]);
 f.api.open(f.a,{...input,tab:'tab-user-A'});f.setClock(NOW+76000);assert.deepEqual(f.api.open(f.b,{...input,tab:'tab-user-B'}).peers,[]);
 assert.throws(()=>f.api.open(f.foreign,{...input,tab:'tab-foreign'}),{status:403});
 f.a.menuAccess={calls:false};assert.throws(()=>f.api.list(f.a),{status:403});
});
test('niet meer bellen sluit opvolging af, nieuwe scraperleads verschijnen vanzelf en offerteroute is atomair',t=>{
 const f=fixture(t),item=f.api.list(f.a).items[0];
 f.api.process(f.a,{...item,outcome:'do-not-call',note:'Klant wil geen telefonisch contact.'});
 assert.equal(f.state.workspaces.a.follow.doNotCall,true);
 assert.deepEqual(f.api.list(f.b).items.map(x=>x.leadId),['fresh']);
 f.state.leads.push(lead('scraped'));assert.equal(f.api.list(f.b).items.length,2);
 const fresh=f.api.list(f.b).items.find(x=>x.leadId==='fresh');
 const result=f.api.process(f.b,{...fresh,outcome:'offer',note:'Een offerte aangevraagd.'});assert.equal(result.offerId,'created-offer');assert.equal(f.state.workspaces.a.fresh.status,'offerte');
 assert.equal(f.api.list(f.b).items.some(x=>x.leadId==='fresh'),false);
});
test('een toezegging registreert één gesprek en verplaatst de lead naar de offerte-pijplijn via de stukkenwachtrij',t=>{
 const f=fixture(t),item=f.api.list(f.a).items[0],input={...item,outcome:'commitment',note:'Klant heeft stukken toegezegd.'},before=structuredClone(f.state);
 const quoteCount=state=>buildControlekamer(state,{companyId:'a',now:NOW}).pipeline.columns.find(c=>c.name==='Offerte').count;
 assert.throws(()=>f.api.process(f.a,input),{status:400});assert.deepEqual(f.state,before);
 const result=f.api.process(f.a,{...input,customerId:'customer',contactId:'contact'});
 assert.equal(result.preparationId,'created-preparation');assert.equal(result.offerId,null);
 const w=f.state.workspaces.a.follow;assert.equal(w.status,'offerte');assert.equal(w.commitment,true);assert.equal(w.calculation,false);assert.equal(w.callbacks.some(cb=>!cb.done),false);
 assert.equal(w.calls.length,1);assert.equal(w.notes.length,1);assert.equal(f.api.list(f.a).items.some(i=>i.leadId==='follow'),false);
 assert.equal(quoteCount(f.state),quoteCount(before)+1);
 assert.throws(()=>f.api.process(f.a,{...input,customerId:'customer',contactId:'contact'}),{status:409});
});

test('offertedatum en ontvangers worden samen verzet; een toekomstig tijdstip verschijnt vandaag niet te vroeg',t=>{
 const f=fixture(t);f.offer('quote');
 const item=f.api.list(f.a).items.find(x=>x.jobId==='quote');
 f.api.process(f.a,{...item,outcome:'unanswered',note:'Geen gehoor, later opnieuw.',dueAt:'2026-12-09T15:00:00Z'});
 assert.equal(f.api.upcoming(f.a).items.find(x=>x.jobId==='quote').dueAt,'2026-12-09T15:00:00.000Z');
 assert.equal(f.state.callLog.length,1);assert.equal(f.state.callLog[0].jobId,'quote');
 assert.equal(f.api.list(f.a).items.some(x=>x.jobId==='quote'),false);
 assert.equal(f.db.prepare('SELECT due FROM steel_contacts WHERE job=?').get('quote').due,Date.parse('2026-12-09T15:00:00Z'));
 f.setClock(Date.parse('2026-12-09T15:00:00Z'));assert.equal(f.api.list(f.b).items.some(x=>x.jobId==='quote'),true);
 assert.equal(f.api.upcoming(f.b).items.some(x=>x.jobId==='quote'),false);
 assert.throws(()=>f.api.process(f.b,{...item,outcome:'reached',note:'Verouderd',dueAt:'2026-12-10T10:00:00Z'}),{status:409});
});
test('gedeelde vervallen opvolging geeft beide deelnemers toegang tijdens de bestaande bedrijfswachttijd',t=>{
 const f=fixture(t);f.state.settings.cooldownHours=48;f.state.callLog.push({id:'recent',leadId:'follow',companyId:'b',at:new Date(NOW-3600000).toISOString()});
 const cb=f.state.workspaces.a.follow.callbacks[0];cb.dueAt=new Date(NOW).toISOString();cb.sharedUserIds=['A','B'];
 assert.equal(isLeadVisibleToCompany(f.state,'follow','a','A',NOW),true);assert.equal(isLeadVisibleToCompany(f.state,'follow','a','B',NOW),true);
 assert.equal(isLeadVisibleToCompany(f.state,'follow','a','C',NOW),false);
});
test('eigen offerteopvolging blijft beschikbaar bij een bronwachttijd of verwijderde bronlead',t=>{
 const f=fixture(t);f.offer('linked');f.db.prepare('UPDATE steel_jobs SET lead=? WHERE id=?').run('fresh','linked');
 f.state.settings.cooldownHours=48;f.state.callLog.push({id:'recent',leadId:'fresh',companyId:'b',at:new Date(NOW-3600000).toISOString()});
 const item=f.api.list(f.a).items.find(x=>x.jobId==='linked');assert.ok(item);assert.equal(item.phone,'','Geen verborgen broncontact lekken');
 assert.equal(f.api.open(f.a,{...item,tab:'tab-hidden-source'}).leadDetails,null);
 f.state.leads=f.state.leads.filter(l=>l.id!=='fresh');const detached=f.api.list(f.a).items.find(x=>x.jobId==='linked');assert.equal(detached.leadId,null);
 f.api.process(f.a,{...detached,outcome:'unanswered',note:'Contact via het offertedossier.',dueAt:'2026-12-10T10:00:00Z'});
 assert.equal(f.state.callLog.at(-1).jobId,'linked');
});
test('belvenster bevat de volledige zichtbare lead en alle eigen bedrijfsnotities, met herkomst van de opvolging',t=>{
 const f=fixture(t),lead=f.state.leads.find(l=>l.id==='follow');
 Object.assign(lead,{description:'Volledige omschrijving',phase:'Gegund',projectDetails:{plan:'Plan Noord',address:'Bouwstraat 10',scope:'20 woningen',scheduleStart:'2027-01-10',parties:[{name:'Architect Voorbeeld',role:'Architect',phone:'0611111111'}]}});
 f.state.sources=[{id:'bouw',name:'Bouwberichten'}];lead.source='bouw';
 f.state.workspaces.a.follow.notes=[{text:'Oudere afspraak',authorName:'Verkoper A',createdAt:'2026-12-01T10:00:00Z'},{text:'Recente afspraak',authorName:'Verkoper B',createdAt:'2026-12-02T10:00:00Z'}];
 f.state.workspaces.b={follow:workspace({notes:[{text:'Geheime notitie van ander bedrijf',authorName:'Verkoper C'}]})};
 const item=f.api.list(f.b).items[0],result=f.api.open(f.b,{...item,tab:'tab-full-lead'});
 assert.equal(result.item.originAssigneeName,'Verkoper A');assert.equal(result.leadDetails.lead.description,'Volledige omschrijving');
 assert.equal(result.leadDetails.lead.projectDetails.address,'Bouwstraat 10');assert.equal(result.leadDetails.lead.projectDetails.parties[0].name,'Architect Voorbeeld');
 assert.deepEqual(result.leadDetails.sourceNames,['Bouwberichten']);assert.equal(result.leadDetails.workspace.notes.length,2);
 assert.equal(JSON.stringify(result).includes('Geheime notitie'),false);
 assert.throws(()=>f.api.open(f.foreign,{...item,tab:'tab-foreign-lead'}),{status:403});
});
test('openen van een nieuwe lead start de bedrijfswachttijd zonder belregistratie en zonder verlengen door heartbeat',t=>{
 const f=fixture(t);f.state.workspaces.a.follow.callbacks[0].done=true;f.state.workspaces.a.follow.callListDisposition='no-interest';f.state.settings.cooldownHours=24;
 const item=f.api.list(f.a).items.find(x=>x.leadId==='fresh'),opened=f.api.open(f.a,{...item,tab:'tab-pickup-A'});
 assert.equal(opened.leadDetails.ownerName,'Verkoper A');assert.equal(f.state.callLog.length,0);assert.equal(buildCallReport(f.state,{now:NOW}).totals.calls,0);
 assert.equal(f.api.list(f.foreign).items.some(x=>x.leadId==='fresh'),false);assert.equal(callEligibility(f.state,'fresh','b','C',NOW).allowed,false);
 const pickedAt=f.state.leadPickups[0].at;f.setClock(NOW+3600000);
 f.api.open(f.a,{...item,tab:'tab-pickup-A',heartbeat:true});f.api.open(f.b,{...item,tab:'tab-pickup-B'});
 assert.equal(f.state.leadPickups[0].at,pickedAt);assert.equal(f.state.workspaces.a.fresh.ownerId,'A');
 assert.equal(isLeadVisibleToCompany(f.state,'fresh','b','C',NOW+24*3600000-1),false);
 f.setClock(NOW+24*3600000);assert.equal(isLeadVisibleToCompany(f.state,'fresh','b','C',NOW+24*3600000),true);
 const other=f.api.list(f.foreign).items.find(x=>x.leadId==='fresh');f.api.open(f.foreign,{...other,tab:'tab-pickup-C'});
 assert.equal(f.api.list(f.a).items.some(x=>x.leadId==='fresh'),false);
 assert.throws(()=>f.api.process(f.a,{...item,outcome:'unanswered',note:'Verouderd venster',dueAt:'2026-12-11T10:00:00Z'}),{status:409});
 assert.equal(f.state.callLog.length,0);
});
test('verwijderen vanuit de bellijst vereist een reden en bevestiging en is beperkt tot nieuwe toegestane leads',t=>{
 const f=fixture(t),callback=f.api.list(f.a).items[0];assert.throws(()=>f.api.remove(f.a,{...callback,confirmed:true,reason:'Ongeschikt'}),{status:403});
 f.state.workspaces.a.follow.callbacks[0].done=true;f.state.workspaces.a.follow.callListDisposition='no-interest';
 const item=f.api.list(f.a).items[0];
 assert.throws(()=>f.api.remove(f.a,{...item,reason:'Ongeschikt'}),{status:400});assert.throws(()=>f.api.remove(f.a,{...item,confirmed:true,reason:'  '}),{status:400});
 assert.throws(()=>f.api.remove(f.foreign,{...item,confirmed:true,reason:'Ongeschikt'}),{status:403});
 const before=f.state.callLog.length;f.api.remove(f.a,{...item,confirmed:true,reason:'  Geen passende werkzaamheden  '});
 assert.equal(f.state.leads.some(l=>l.id===item.leadId),false);assert.equal(f.state.archivedLeads[0].deletionReason,'Geen passende werkzaamheden');assert.equal(f.state.archivedLeads[0].deletedById,'A');
 assert.equal(f.state.callLog.length,before);assert.equal(f.api.list(f.foreign).items.some(x=>x.leadId===item.leadId),false);
});
test('contactgegevens worden voor de bedrijfslead opgeslagen zonder belactie af te ronden of brongegevens te wijzigen',t=>{
 const f=fixture(t),item=f.api.list(f.a).items[0],source=structuredClone(f.state.leads),callbacks=structuredClone(f.state.workspaces.a.follow.callbacks);
 assert.equal(item.contactCompany,'Klant');
 const contact={companyName:'Schutte Bouw',name:'Karlos Huls',email:' KHuls@Schuttebouw.nl ',phone:'038-4274767'};
 const result=f.api.saveContact(f.a,{...item,contact});
 assert.equal(result.item.contactCompany,'Schutte Bouw');assert.equal(result.item.contactName,'Karlos Huls');assert.equal(result.item.email,'khuls@schuttebouw.nl');assert.equal(result.item.phone,'038-4274767');
 assert.notEqual(result.item.revision,item.revision);assert.deepEqual(f.state.leads,source);assert.deepEqual(f.state.workspaces.a.follow.callbacks,callbacks);
 assert.equal(f.state.callLog.length,0);assert.equal(f.state.workspaces.a.follow.notes.length,0);assert.equal(f.state.workspaces.a.follow.selectedContact.name,'Schutte Bouw');
 assert.equal(f.api.list(f.b).items[0].contactName,'Karlos Huls');assert.equal(f.api.list(f.foreign).items.find(x=>x.leadId==='follow').contactCompany,'Klant');
 assert.throws(()=>f.api.saveContact(f.a,{...item,contact:{...contact,name:'Verouderde wijziging'}}),{status:409});
 assert.throws(()=>f.api.saveContact(f.foreign,{...result.item,contact}),{status:403});
 const colleagueItem=f.api.list(f.b).items.find(i=>i.key===item.key);
 const cleared=f.api.saveContact(f.b,{...colleagueItem,contact:{companyName:'',name:'',email:'',phone:''}}).item;
 assert.equal(cleared.contactCompany,'');
 assert.equal(cleared.phone,'');assert.equal(cleared.email,'');assert.equal(cleared.contactName,'');assert.equal(f.state.leads[0].phone,'0612345678');
});
test('ongeldige contactgegevens schrijven niets en contactaanpassingen worden atomair met de beluitkomst bewaard',t=>{
 const f=fixture(t),item=f.api.list(f.a).items[0],contact={companyName:'Aannemer',name:'Contact',email:'contact@example.test',phone:'+31 38 427 4767'},before=structuredClone(f.state);
 for(const change of [{email:'fout'},{phone:'bel mij'},{companyName:42},{name:'x'.repeat(121)},{email:'x@example.test\r\nBcc: other@example.test'},{companyName:'x'.repeat(121)}])assert.throws(()=>f.api.saveContact(f.a,{...item,contact:{...contact,...change}}),{status:400});
 assert.deepEqual(f.state,before);
 assert.throws(()=>f.api.process(f.a,{...item,outcome:'reached',note:'Gesproken',dueAt:'2026-12-10T10:00:00Z',contact:{...contact,email:'geen-mail'}}),{status:400});assert.deepEqual(f.state,before);
 f.api.process(f.a,{...item,outcome:'reached',note:'Gesproken met nieuwe contactpersoon',dueAt:'2026-12-10T10:00:00Z',contact});
 assert.equal(f.state.workspaces.a.follow.selectedContact.contact,'Contact');assert.equal(f.state.workspaces.a.follow.contactPhone,contact.phone);assert.equal(f.state.callLog.length,1);assert.equal(f.state.workspaces.a.follow.notes.length,1);
});
test('offertecontact is aanpasbaar zonder de offerteklant of opvolgdatum te veranderen; leegmaken herstelt geen oude broncontacten',t=>{
 const f=fixture(t);f.offer('quote');const item=f.api.list(f.a).items.find(x=>x.jobId==='quote'),before=f.db.prepare('SELECT * FROM steel_offer_details WHERE job=?').get('quote');
 const result=f.api.saveContact(f.a,{...item,contact:{companyName:'Contactbedrijf',name:'Contact offerte',email:'offerte@example.test',phone:'030-1234567'}});
 assert.equal(result.item.contactCompany,'Contactbedrijf');assert.equal(result.item.contactName,'Contact offerte');assert.equal(f.state.callLog.length,0);
 assert.deepEqual(f.db.prepare('SELECT * FROM steel_offer_details WHERE job=?').get('quote'),before);
 const cleared=f.api.saveContact(f.b,{...result.item,contact:{companyName:'Contactbedrijf',name:'',email:'',phone:''}}).item;assert.equal(cleared.phone,'');assert.equal(cleared.email,'');
});

test('een belactie zonder vervolgdatum ruimt de opgeslagen afspraak op en gebeurtenissen blijven volledig en bedrijfsgebonden',t=>{
 const f=fixture(t),item=f.api.list(f.a).items[0];const before=f.api.open(f.a,{...item,tab:'optional-date'});assert.ok(before.leadDetails.events.some(e=>e.text.includes('Lead binnengekomen')));
 const result=f.api.process(f.a,{...item,outcome:'unanswered',note:'Niet opgenomen; geen nieuwe afspraak.',dueAt:null});
 assert.equal(f.state.workspaces.a.follow.callbacks.some(c=>!c.done),false);assert.equal(f.api.list(f.a).items.some(i=>i.leadId==='follow'),false);
 assert.equal(result.leadView.leadDetails.workspace.calls.at(-1).recordedOutcome,'unanswered');assert.equal(result.leadView.history.length,1);
});

test('De eerste pagina en tellers respecteren de volledige selectie, volgorde en revisies',t=>{
 const f=fixture(t);
 f.state.leads=Array.from({length:47},(_,i)=>lead('r'+i));
 f.state.workspaces={a:{},b:{}};
 const full=f.api.list(f.a),first=f.api.list(f.a,f.state,20);
 assert.equal(first.partial,true);
 assert.equal(full.items.length,47);
 assert.deepEqual(first.items,full.items.slice(0,20));
 const next=f.api.list(f.a,f.state,20,1),last=f.api.list(f.a,f.state,20,500);
 assert.deepEqual(next.items,full.items.slice(20,40));
 assert.equal(last.page,2);
 assert.deepEqual(last.items,full.items.slice(40));
 assert.deepEqual(first.counts,full.counts);
 assert.deepEqual(f.api.summary(f.a),full.counts);
 f.offer('nieuw');
 const due=f.api.list(f.a,f.state,20);
 assert.equal(due.items.length,1);
 assert.equal(due.counts.new,47);
 assert.deepEqual(due,f.api.list(f.a));
 assert.deepEqual(f.api.summary(f.a),due.counts);
});
