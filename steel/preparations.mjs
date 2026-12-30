import {randomUUID} from 'node:crypto';
import {deadlineAt} from './notification-time.mjs';

export function preparationQueue(db, customerStore, fail, numbers) {
  db.exec(`CREATE TABLE IF NOT EXISTS calculation_preparations (
    id TEXT PRIMARY KEY, company TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
    customerId TEXT NOT NULL, applicant TEXT NOT NULL, received TEXT NOT NULL, deadline TEXT NOT NULL,
    createdAt INTEGER NOT NULL, openedAt INTEGER
  );
  CREATE INDEX IF NOT EXISTS preparation_company_deadline ON calculation_preparations(company, deadline);`);
  if(!db.prepare('PRAGMA table_info(calculation_preparations)').all().some(column=>column.name==='offerId'))
    db.exec('ALTER TABLE calculation_preparations ADD COLUMN offerId TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS preparation_offer ON calculation_preparations(offerId) WHERE offerId IS NOT NULL');
  if(!db.prepare('PRAGMA table_info(calculation_preparations)').all().some(column=>column.name==='projectType'))
    db.exec("ALTER TABLE calculation_preparations ADD COLUMN projectType TEXT CHECK(projectType IN ('aanbesteding','opdracht'))");
  if(!db.prepare('PRAGMA table_info(calculation_preparations)').all().some(c=>c.name==='offerNumber'))
    db.exec('ALTER TABLE calculation_preparations ADD COLUMN offerNumber TEXT');
  for(const [name,type] of [['deletedAt','INTEGER'],['leadId','TEXT'],['status',"TEXT NOT NULL DEFAULT 'te_calculeren'"],['serverUrl',"TEXT NOT NULL DEFAULT ''"],['revision','INTEGER NOT NULL DEFAULT 0']]){
    if(!db.prepare('PRAGMA table_info(calculation_preparations)').all().some(c=>c.name===name))
      db.exec('ALTER TABLE calculation_preparations ADD COLUMN '+name+' '+type);
  }
  const columns=db.prepare('PRAGMA table_info(calculation_preparations)').all();
  if(!columns.some(c=>c.name==='deadlineTime'))
    db.exec("ALTER TABLE calculation_preparations ADD COLUMN deadlineTime TEXT NOT NULL DEFAULT ''");
  if(!columns.some(c=>c.name==='contactId'))
    db.exec('ALTER TABLE calculation_preparations ADD COLUMN contactId TEXT');
  if(!columns.some(c=>c.name==='calculatorId'))
    db.exec("ALTER TABLE calculation_preparations ADD COLUMN calculatorId TEXT NOT NULL DEFAULT ''");
  if(!columns.some(c=>c.name==='followUp')){
    db.exec("UPDATE calculation_preparations SET status='in_behandeling' WHERE openedAt IS NOT NULL AND status!='wachten_op_stukken'");
    db.exec("ALTER TABLE calculation_preparations ADD COLUMN followUp TEXT NOT NULL DEFAULT ''");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS preparation_events (
    eventId INTEGER PRIMARY KEY, preparation TEXT NOT NULL, created INTEGER NOT NULL,
    actor TEXT NOT NULL, author TEXT NOT NULL, note TEXT NOT NULL, changes TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS preparation_history ON preparation_events(preparation,eventId);`);
  const log=db.prepare('INSERT INTO preparation_events(preparation,created,actor,author,note,changes) VALUES(?,?,?,?,?,?)');
  function record(id,user,changes,note=''){
    log.run(id,Date.now(),user?.id||'',user?.name||'Systeem',note,JSON.stringify(changes));
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS preparation_lead ON calculation_preparations(company,leadId) WHERE leadId IS NOT NULL');
  const get = db.prepare('SELECT * FROM calculation_preparations WHERE id=?');
  const active = db.prepare('SELECT * FROM calculation_preparations WHERE id=? AND deletedAt IS NULL');
  const pending = db.prepare('SELECT * FROM calculation_preparations WHERE deletedAt IS NULL AND offerId IS NULL AND company IN (SELECT value FROM json_each(?)) ORDER BY deadline, createdAt, id');
  const oldMatch = db.prepare(`SELECT * FROM calculation_preparations
    WHERE deletedAt IS NULL AND company=? AND kind=? AND customerId=? AND name=? AND received=? AND deadline=? LIMIT 2`);
  const validDay = value => {
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=new Date(value+'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
  };
  function deadlineDetails(p,deadline,row){
    const time=p.deadlineTime===undefined?row?.deadlineTime||'':p.deadlineTime;
    if((!deadline&&time!=='')||(deadline&&!Number.isFinite(deadlineAt(deadline,time))))
      fail(400,'Kies een geldig indieningstijdstip in Nederland.');
    if(!row?.deadline)return {time,reason:''};
    const previous=deadlineAt(row.deadline,row.deadlineTime);
    if(!deadline)fail(400,'Een vastgelegde indieningstermijn kan niet worden gewist.');
    if(deadlineAt(deadline,time)<=previous)return {time,reason:''};
    const reason=p.deadlineReason??p.note;
    if(typeof reason!=='string'||!reason.trim()||reason.length>2000)fail(400,'Geef de reden voor het uitstel.');
    return {time,reason:'Uitstel'+(previous<=Date.now()?' na overschrijding':'')+' · '+reason.trim()};
  }
  function contacts(customerId){
    if(typeof customerId!=='string'||!customerStore.linkedName(customerId))fail(400,'Kies een actieve aanvrager.');
    return customerStore.details(customerId).contacts.map(({id,values})=>({
      id,name:[values.firstName,values.lastName].filter(Boolean).join(' ').trim(),email:values.email||''
    })).filter(person=>person.name).sort((a,b)=>a.name.localeCompare(b.name,'nl'));
  }
  function validateServerUrl(value){
    if(value===undefined||value==='')return '';
    if(typeof value!=='string')fail(400,'Vul een geldige link naar de stukken in.');
    const raw=value.trim();
    if(!raw)return '';
    const url=URL.canParse(raw)?new URL(raw):null;
    if(!url||!['http:','https:'].includes(url.protocol)||url.username||url.password||url.href.length>2048)
      fail(400,'Vul een geldige http- of https-link naar de stukken in.');
    return url.href;
  }
  function validateNumber(manual=''){
      if(typeof manual!=='string'||manual.trim().length>80||/[\u0000-\u001f\u007f]/.test(manual))
        fail(400,'Vul een geldig offertenummer van maximaal 80 tekens in.');
      return manual.trim();
  }
  function validateStatus(status,followUp){
    if(!['wachten_op_stukken','wachten_klant','klaar_voor_calculatie','in_behandeling','on_hold'].includes(status))
      fail(400,'Kies een geldige status.');
    if(typeof followUp!=='string'||(followUp&&!validDay(followUp))||(status==='wachten_klant'&&!followUp))
      fail(400,'Vul een geldige opvolgdatum in.');
  }
  function accessible(id,companies){
    const row=typeof id==='string'&&active.get(id);
    if(!row||!companies.some(c=>c.id===row.company))fail(404,'Traject niet gevonden.');
    if(row.offerId)fail(409,'Voor dit traject is al een offerte aangemaakt.');
    return row;
  }
  return {
    contacts,
    detail(id,companies){
      const row=accessible(id,companies);
      const events=db.prepare('SELECT created,author,note,changes FROM preparation_events WHERE preparation=? ORDER BY eventId DESC').all(id);
      return {row,events:events.map(event=>({...event,changes:JSON.parse(event.changes)}))};
    },
    update(p,companies,user,calculators,oldMembers=calculators){
      const row=accessible(p.id,companies);
      if(row.revision!==p.revision)fail(409,'Dit traject is gewijzigd. Open het opnieuw om de laatste gegevens te zien.');
      const {status,calculatorId,followUp}=p;
      validateStatus(status,followUp);
      if(typeof p.note!=='string'||p.note.length>4000)fail(400,'Een notitie mag maximaal 4000 tekens bevatten.');
      const company=p.targetCompany??row.company;
      const companyName=id=>companies.find(c=>c.id===id)?.name||id;
      if(!companies.some(c=>c.id===company))fail(403,'Kies een bedrijf waarvoor je mag calculeren.');
      const moving=company!==row.company;
      if(moving&&row.leadId&&db.prepare('SELECT 1 FROM calculation_preparations WHERE company=? AND leadId=?').get(company,row.leadId))
        fail(409,'Deze lead bestaat al bij het gekozen bedrijf.');
      const {kind=row.kind,received=row.received,deadline=row.deadline,customerId=row.customerId}=p;
      const name=p.name===undefined?row.name:typeof p.name==='string'?p.name.trim():'';
      const projectType=p.projectType===undefined?row.projectType:p.projectType||null;
      if(!['ST','DV'].includes(kind)||(name!==row.name&&(name.length<2||name.length>254))||
        !validDay(received)||((deadline||row.deadline)&&(!validDay(deadline)||deadline<received))||typeof deadline!=='string')
        fail(400,'Controleer de soort, projectnaam en datums.');
      if(projectType!==row.projectType&&!['aanbesteding','opdracht'].includes(projectType))
        fail(400,'Kies Aanbesteding of Opdracht.');
      const {time:deadlineTime,reason}=deadlineDetails(p,deadline,row);
      const serverUrl=validateServerUrl(p.serverUrl===undefined?row.serverUrl:p.serverUrl);
      const manual=validateNumber(p.offerNumber===undefined?row.offerNumber||'':p.offerNumber);
      const contactId=p.contactId===undefined?row.contactId:p.contactId||null;
      let applicant=row.applicant;
      const changes={};
      if(customerId!==row.customerId||contactId!==row.contactId){
        applicant=typeof customerId==='string'&&customerStore.linkedName(customerId);
        if(!applicant)fail(400,'Kies een actieve aanvrager.');
        const person=contacts(customerId).find(c=>c.id===contactId);
        if(!person)fail(400,'Kies een contactpersoon van de geselecteerde aanvrager.');
        if(customerId!==row.customerId)changes.applicant=[row.applicant,applicant];
        const old=row.contactId&&customerStore.linkedName(row.customerId)?contacts(row.customerId).find(c=>c.id===row.contactId):null;
        changes.contact=[old?.name||'',person.name];
      }
      const assignee=calculators.find(c=>c.id===calculatorId);
      if(typeof calculatorId!=='string'||(calculatorId&&(moving||calculatorId!==row.calculatorId)&&!assignee))
        fail(400,'Kies een beschikbare calculator voor dit bedrijf.');
      const previous=row.status==='te_calculeren'?'klaar_voor_calculatie':row.status;
      if(['klaar_voor_calculatie','in_behandeling'].includes(status)&&
        (!customerId||!deadline||((row.leadId||previous==='wachten_op_stukken')&&!serverUrl)))
        fail(409,'Vul eerst de aanvrager, indieningsdatum en benodigde serverlink in.');
      if(moving)changes.company=[companyName(row.company),companyName(company)];
      const offerNumber=(manual!==(row.offerNumber||'')||(moving&&row.offerNumber))
        ?numbers.revise('prep:'+row.id,company,kind,manual):row.offerNumber;
      const values={company,kind,name,customerId,contactId,applicant,received,deadline,deadlineTime,projectType,serverUrl,offerNumber,status,followUp,calculatorId};
      for(const key of ['kind','name','received','deadline','deadlineTime','projectType','serverUrl','offerNumber'])
        if(row[key]!==values[key])changes[key]=[row[key],values[key]];
      if(previous!==status)changes.status=[previous,status];
      if(row.followUp!==followUp)changes.followUp=[row.followUp,followUp];
      if(row.calculatorId!==calculatorId)changes.calculator=[oldMembers.find(c=>c.id===row.calculatorId)?.name||'',assignee?.name||''];
      const note=[reason,reason&&!p.deadlineReason?'':p.note.trim()].filter(Boolean).join('\n');
      if(!note&&!Object.keys(changes).length)return {id:row.id};
      db.prepare(`UPDATE calculation_preparations SET ${Object.keys(values).map(k=>k+'=?').join(',')},revision=revision+1 WHERE id=?`)
        .run(...Object.values(values),row.id);
      record(row.id,user,changes,note);
      return {id:row.id};
    },
    get:id=>active.get(id),
    requestLead(lead,company,today,user,selection=null){
      const existing=db.prepare('SELECT id FROM calculation_preparations WHERE company=? AND leadId=?').get(company,lead.id);
      if(existing){
        if(selection)db.prepare("UPDATE calculation_preparations SET customerId=?,contactId=?,applicant=?,revision=revision+1 WHERE id=? AND status='wachten_op_stukken' AND offerId IS NULL").run(selection.customerId,selection.contactId,customerStore.linkedName(selection.customerId),existing.id);
        return {id:existing.id};
      }
      const applicant=String(lead.organization||'').trim();
      const matches=customerStore.list().customers.filter(c=>c.values.name.trim().toLocaleLowerCase('nl')===applicant.toLocaleLowerCase('nl'));
      const id=randomUUID(),at=Date.now();
      db.prepare(`INSERT INTO calculation_preparations(id,company,kind,name,customerId,applicant,received,deadline,createdAt,leadId,status)
        VALUES(?,?,'ST',?,?,?,?,?,?,?,'wachten_op_stukken')`).run(id,company,lead.title||lead.name,matches.length===1?matches[0].id:'',applicant,today,'',at,lead.id);
      const offerNumber=numbers.assign('prep:'+id,company,'ST',at);
      db.prepare('UPDATE calculation_preparations SET offerNumber=? WHERE id=?').run(offerNumber,id);
      if(selection)db.prepare('UPDATE calculation_preparations SET customerId=?,contactId=?,applicant=? WHERE id=?').run(selection.customerId,selection.contactId,customerStore.linkedName(selection.customerId),id);
      record(id,user,{status:['','wachten_op_stukken']});
      return {id};
    },
    remove(p,companies){
      const row=typeof p.id==='string'&&get.get(p.id);
      if(!row||!companies.some(c=>c.id===row.company))fail(404,'Traject niet gevonden.');
      if(row.deletedAt!=null)return {id:row.id};
      if(row.offerId)fail(409,'Voor dit traject is al een offerte aangemaakt.');
      if(p.revision!==row.revision||p.openedAt!==row.openedAt)
        fail(409,'Dit traject is gewijzigd. Vernieuw het overzicht.');
      // Release the lead for a new request. Keep the number for an existing calculator intake.
      db.prepare('UPDATE calculation_preparations SET deletedAt=?,leadId=NULL,revision=revision+1 WHERE id=?').run(Date.now(),row.id);
      return {id:row.id};
    },
    documents(p,companies,user){
      const row=typeof p.id==='string'&&active.get(p.id);
      if(!row||!companies.some(c=>c.id===row.company))fail(404,'Traject niet gevonden.');
      if(row.offerId)fail(409,'Voor dit traject is al een offerte aangemaakt.');
      if(!Number.isSafeInteger(p.revision)||p.revision!==row.revision)fail(409,'Dit traject is gewijzigd. Vernieuw het overzicht.');
      const serverUrl=validateServerUrl(p.serverUrl);
      const customerId=p.customerId===undefined?row.customerId:p.customerId;
      if(typeof customerId!=='string')fail(400,'Kies een geldige aanvrager.');
      const applicant=customerStore.linkedName(customerId);
      if(customerId&&!applicant)fail(400,'Kies een actief bedrijf uit het klantenbestand.');
      const deadline=p.deadline===undefined?row.deadline:p.deadline;
      if(typeof deadline!=='string')fail(400,'Controleer de indieningsdatum.');
      if(deadline&&(!validDay(deadline)||deadline<row.received))fail(400,'Controleer de indieningsdatum.');
      const {time:deadlineTime,reason}=deadlineDetails(p,deadline,row);
      const ready=p.ready===true;
      if(ready&&(!serverUrl||!applicant||!deadline))fail(400,'Vul de serverlink, aanvrager en indieningsdatum in voordat je het traject klaarzet.');
      const missing=(!serverUrl&&(row.leadId||row.serverUrl))||!applicant||!deadline;
      const needsDocuments=['klaar_voor_calculatie','in_behandeling'].includes(row.status)&&missing;
      const status=ready?'klaar_voor_calculatie':needsDocuments?'wachten_op_stukken':row.status;
      db.prepare('UPDATE calculation_preparations SET serverUrl=?,customerId=?,applicant=?,deadline=?,deadlineTime=?,status=?,followUp=?,revision=revision+1 WHERE id=? AND revision=?')
        .run(serverUrl,customerId,applicant||row.applicant,deadline,deadlineTime,status,ready?'':row.followUp,row.id,p.revision);
      const changes={};
      if(deadline!==row.deadline)changes.deadline=[row.deadline,deadline];
      if(deadlineTime!==row.deadlineTime)changes.deadlineTime=[row.deadlineTime,deadlineTime];
      if(status!==row.status)changes.status=[row.status,status];
      if(ready&&row.followUp)changes.followUp=[row.followUp,''];
      if(Object.keys(changes).length)record(row.id,user,changes,reason);
      return {id:row.id,status};
    },
    forCalculator(company, name, customerId, intake){
      if(!intake||!customerId)return null;
      if(intake.preparationId){
        if(typeof intake.preparationId!=='string')return null;
        const row=get.get(intake.preparationId);
        return row?.company===company&&row.customerId===customerId&&row.kind===intake.kind?row:null;
      }
      if(!['ST','DV'].includes(intake.kind)||!validDay(intake.received)||!validDay(intake.deadline))return null;
      const matches=oldMatch.all(company,intake.kind,customerId,name,intake.received,intake.deadline);
      return matches.length===1?matches[0]:null;
    },
    link(id,offerId){
      const linked=db.prepare('UPDATE calculation_preparations SET offerId=? WHERE id=? AND offerId IS NULL AND NOT EXISTS (SELECT 1 FROM calculation_preparations WHERE offerId=?)').run(offerId,id,offerId);
      if(linked.changes&&get.get(id).offerNumber)numbers.transfer(id,offerId);
    },
    list(companies){
      const ids=companies.map(c=>c.id);
      const rows=pending.all(JSON.stringify(ids));
      return {companies:companies.map(({id,name})=>({id,name})),rows};
    },
    save(p,companies,user){
      if(!companies.some(c=>c.id===p.company))fail(403,'Kies een bedrijf waarvoor je mag calculeren.');
      const name=typeof p.name==='string'?p.name.trim():'';
      if(!['ST','DV'].includes(p.kind)||name.length<2||name.length>254||!validDay(p.received)||!validDay(p.deadline)||p.deadline<p.received)fail(400,'Controleer de soort, projectnaam en datums.');
      if(typeof p.id!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(p.id))fail(400,'Ongeldig trajectnummer.');
      const applicant=typeof p.customerId==='string'&&customerStore.linkedName(p.customerId);
      if(!applicant)fail(400,'Kies een actief bedrijf uit het klantenbestand.');
      if(!p.contactId||!contacts(p.customerId).some(person=>person.id===p.contactId))
        fail(400,'Kies een contactpersoon van de geselecteerde aanvrager.');
      const projectType=p.projectType===undefined?'aanbesteding':p.projectType;
      if(!['aanbesteding','opdracht'].includes(projectType))fail(400,'Kies Aanbesteding of Opdracht.');
      const {status='klaar_voor_calculatie',followUp=''}=p;
      validateStatus(status,followUp);
      const serverUrl=validateServerUrl(p.serverUrl);
      const requestedNumber=validateNumber(p.offerNumber);
      const {time:deadlineTime}=deadlineDetails(p,p.deadline);
      const row={id:p.id,company:p.company,kind:p.kind,name,customerId:p.customerId,contactId:p.contactId,received:p.received,deadline:p.deadline,deadlineTime,projectType,status,followUp,serverUrl};
      const inserted=db.prepare('INSERT INTO calculation_preparations(id,company,kind,name,customerId,contactId,received,deadline,deadlineTime,projectType,status,followUp,serverUrl,applicant,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').run(...Object.values(row),applicant,Date.now());
      if(inserted.changes){
        const changes={status:['',status]};
        if(followUp)changes.followUp=['',followUp];
        record(p.id,user,changes);
      }
      const saved=active.get(p.id);
      if(!saved)fail(409,'Dit traject is verwijderd. Open het overzicht opnieuw.');
      if(Object.entries(row).some(([key,value])=>saved[key]!==value))fail(409,'Dit trajectnummer is al in gebruik. Open het overzicht opnieuw.');
      if(requestedNumber&&saved.offerNumber&&requestedNumber!==saved.offerNumber)
        fail(409,'Dit traject heeft al een ander offertenummer. Open het overzicht opnieuw.');
      const offerNumber=saved.offerNumber||numbers.assign('prep:'+saved.id,saved.company,saved.kind,saved.createdAt,null,requestedNumber);
      if(!saved.offerNumber)db.prepare('UPDATE calculation_preparations SET offerNumber=? WHERE id=?').run(offerNumber,saved.id);
      return {id:saved.id,offerNumber};
    },
    async open(id,companies,resolveCompany,user,transaction=fn=>fn()){
      const row=typeof id==='string'&&active.get(id);
      if(!row||!companies.some(c=>c.id===row.company))fail(404,'Traject niet gevonden.');
      if(row.offerId)fail(409,'Voor dit traject is al een offerte aangemaakt.');
      if(row.status==='wachten_op_stukken'||(row.leadId&&(!row.serverUrl||!row.customerId||!row.deadline)))fail(409,'De stukken zijn nog niet binnen. Kies eerst Klaar voor calculatie.');
      if(!customerStore.linkedName(row.customerId))fail(409,'De aanvrager staat niet meer in het klantenbestand.');
      const nativeCompanyId=await resolveCompany(row.company);
      if(!Number.isSafeInteger(nativeCompanyId)||nativeCompanyId<=0)fail(409,'Koppel dit bedrijf eerst aan een calculatorbedrijf in Beheer.');
      const latest=active.get(id);
      if(latest?.offerId)fail(409,'Voor dit traject is al een offerte aangemaakt.');
      if(latest?.revision!==row.revision||latest?.status==='wachten_op_stukken')fail(409,'Dit traject is gewijzigd. Vernieuw het overzicht.');
      transaction(()=>{
        const starting=['te_calculeren','klaar_voor_calculatie'].includes(row.status);
        db.prepare('UPDATE calculation_preparations SET openedAt=coalesce(openedAt,?),status=?,revision=revision+? WHERE id=?')
          .run(Date.now(),starting?'in_behandeling':row.status,starting?1:0,id);
        if(starting)record(id,user,{status:['klaar_voor_calculatie','in_behandeling']});
      });
      const {kind,name,customerId,received,deadline}=row;
      const contactId=row.contactId&&contacts(customerId).find(person=>person.id===row.contactId)?.id;
      return {kind,name,customerId,received,deadline,...(contactId?{contactId}:{}),...(row.offerNumber?{offerNumber:row.offerNumber}:{}),...(row.projectType?{projectType:row.projectType}:{}),nativeCompanyId,preparationId:id};
    }
  };
}

