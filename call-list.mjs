import {can,scopeFor} from './public/permissions.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {hasRouteAccess,isNavigationAdmin,indexLeadVisibility,isLeadVisibleToCompany,effectiveLeadContact,hasCompanyScope,withinCompanyScope,getWorkspace,latestLeadContact} from './public/model.mjs';
import {callCategories,defaultCallOrder,callListConfig,callCategoryEnabled,callbackForUser,callbackParticipants,callDay} from './public/call-list-rules.mjs';

const iso=value=>new Date(value).toISOString();
const revision=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function createCallList({db,readState,writeState,transaction,fail,requestOffer,requestCommitment,archiveLead,now=()=>Date.now()}) {
  db.exec(`CREATE TABLE IF NOT EXISTS call_list_preferences(user TEXT PRIMARY KEY,json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS call_list_history(id TEXT PRIMARY KEY,company TEXT NOT NULL,item TEXT NOT NULL,lead TEXT,user TEXT NOT NULL,at INTEGER NOT NULL,outcome TEXT NOT NULL,note TEXT NOT NULL,due TEXT);
    CREATE TABLE IF NOT EXISTS call_list_lead_events(id TEXT PRIMARY KEY,company TEXT NOT NULL,lead TEXT NOT NULL,at INTEGER NOT NULL,user TEXT NOT NULL,name TEXT NOT NULL,text TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS call_list_lead_events_scope ON call_list_lead_events(company,lead,at);
    CREATE INDEX IF NOT EXISTS call_list_history_item ON call_list_history(company,item,at);
    CREATE TABLE IF NOT EXISTS call_list_offer_due(job TEXT PRIMARY KEY,due INTEGER NOT NULL,contact_date TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS call_list_offer_contact(job TEXT PRIMARY KEY,company_name TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS call_list_closed(company TEXT NOT NULL,item TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(company,item));`);
  const all=(sql,...args)=>db.prepare(sql).all(...args),one=(sql,...args)=>db.prepare(sql).get(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
  const presence=new Map();
  const canCompany=(user,id)=>user.rbac?can(user,'menu.calls',id):hasCompanyScope(user)?withinCompanyScope(user,id):user.role==='hoofdbeheerder'||user.companyId===id;
  const companies=(s,user)=>s.companies.filter(c=>canCompany(user,c.id)&&c.modules?.sales!==false);
  const preferences=user=>JSON.parse(one('SELECT json FROM call_list_preferences WHERE user=?',user.id)?.json||'{}');
  const requireCalls=user=>{if(!hasRouteAccess(user,'calls'))fail(403,'Je hebt geen toegang tot Mijn bellijst.');};
  const requireAdmin=user=>{if(!isNavigationAdmin(user)||!hasRouteAccess(user,'settings'))fail(403,'Alleen hoofdbeheer kan de bellijst instellen.');};
  function collect(s,user,prefs=preferences(user),instant=now(),upcoming=false,limit=Infinity,page=0) {
    const companyOverview=upcoming&&['hoofdbeheerder','bedrijfsbeheerder'].includes(user.role);
    const visible=indexLeadVisibility(s);
    const counts={total:0,scheduled:0,new:0,overdue:0};
    const config=callListConfig(s.settings.callList),today=callDay(instant),rows=[],leadIndex=new Map(s.leads.map(l=>[l.id,l]));
    for(const company of companies(s,user)) {
      const cid=company.id,blocked=new Set(all('SELECT item FROM call_list_closed WHERE company=?',cid).map(x=>x.item));
      const offerAccess=()=>user.rbac?can(user,'menu.offers',cid):hasRouteAccess(user,'offers');
      const add=row=>{
       if(user.rbac&&(scopeFor(user,'leads',cid)==='own'||row.kind==='offer'&&scopeFor(user,'offers',cid)==='own')){
        const w=s.workspaces?.[cid]?.[row.leadId];
        if(w?.ownerId!==user.id&&!w?.callbacks?.some(cb=>cb.assigneeId===user.id))return;
       }
       if(blocked.has(row.key)||!callCategoryEnabled(config,prefs,cid,row.category))return;
       const overdue=!!row.dueAt&&(row.dateOnly?row.dueAt<today:callDay(row.dueAt)<today);
       if(row.category==='new')counts.new++;
       else{counts.scheduled++;if(overdue)counts.overdue++;}
       if(limit)rows.push({...row,companyId:cid,companyName:company.name,overdue,canOffer:offerAccess()&&(!user.rbac||can(user,'offers.request',cid)),source:row});
      };
      const jobs=all(`SELECT j.id,j.lead,j.name,j.won,o.kind,o.official_number,o.contact_date,o.customer,cc.company_name AS contactCompany,site.city,site.street,site.number,site.zip,
        f.contactName,f.phone,f.email,f.note,f.lossReason,
        EXISTS(SELECT 1 FROM steel_dv_upsells u WHERE u.offer=j.id) AS upsell,
        EXISTS(SELECT 1 FROM steel_mail m WHERE m.job=j.id AND m.kind='offerte' AND m.status='aangeboden') OR
          EXISTS(SELECT 1 FROM steel_sent_offers x WHERE x.job=j.id) AS issued,
        (SELECT min(due) FROM steel_contacts c WHERE c.job=j.id AND c.closed=0) AS recipientDue,
        EXISTS(SELECT 1 FROM steel_contacts c WHERE c.job=j.id) AND NOT EXISTS(SELECT 1 FROM steel_contacts c WHERE c.job=j.id AND c.closed=0) AS closed
        FROM steel_jobs j JOIN steel_offer_details o ON o.job=j.id LEFT JOIN steel_offer_followup f ON f.job=j.id LEFT JOIN call_list_offer_contact cc ON cc.job=j.id LEFT JOIN steel_project_sites site ON site.job=j.id WHERE j.company=?`,cid);
      // Match the open-offer overview: a sending/import record is not required.
      const activeOfferLeads=new Set(jobs.filter(j=>!j.won&&!j.lossReason&&!j.closed).map(j=>j.lead).filter(Boolean));
      if(offerAccess())for(const job of jobs) {
        if(job.won||job.lossReason||job.closed||s.workspaces?.[cid]?.[job.lead]?.doNotCall)continue;
        const override=one('SELECT due,contact_date FROM call_list_offer_due WHERE job=?',job.id);
        const exact=override&&override.contact_date===job.contact_date?override.due:null;
        const due=exact?iso(exact):job.contact_date||(job.recipientDue?iso(job.recipientDue):null),dateOnly=!exact&&!!job.contact_date;
        if(!due||!Number.isFinite(Date.parse(due)))continue;
        const future=dateOnly?due>today:Date.parse(due)>instant;
        if(future!==upcoming)continue;
        // An existing company offer remains actionable independently of the
        // central scraper cooldown. Only visible source contacts may be used as fallback.
        const sourceLead=leadIndex.get(job.lead),lead=sourceLead&&visible(job.lead,cid,user.id,instant)?sourceLead:null,w=s.workspaces?.[cid]?.[job.lead]||{},contact=lead?effectiveLeadContact(lead,w):{};
        const custom=job.contactCompany!==null;
        add({key:'offer:'+job.id,kind:'offer',jobId:job.id,leadId:sourceLead?job.lead:null,category:job.upsell&&!job.issued?'upsell':'offers',title:job.name,organization:job.customer||lead?.organization||'',contactCompany:job.contactCompany??(contact.name||job.customer||lead?.organization||''),contactName:custom?(job.contactName||''):job.contactName||w.contactName||contact.contact||'',phone:custom?(job.phone||''):job.phone||w.contactPhone||contact.phone||'',email:custom?(job.email||''):job.email||w.contactEmail||contact.email||'',note:job.note||'',offerNumber:job.official_number||'',offerType:job.kind,city:job.city||lead?.city||'',address:[job.street,job.number,job.zip].filter(Boolean).join(' ')||lead?.projectDetails?.address||'',dueAt:due,dateOnly});
      }
      const newStatus=company.columns.find(c=>c.id==='nieuw'||c.name.toLowerCase()==='nieuw')?.id||company.columns[0]?.id;
      for(const lead of s.leads) {
        const w=s.workspaces?.[cid]?.[lead.id];
        if(w?.doNotCall||!companyOverview&&!visible(lead.id,cid,user.id,instant))continue;
        const callbacks=(w?.callbacks||[]).filter(cb=>!cb.done);
        if(!callbacks.length){
          if(upcoming||activeOfferLeads.has(lead.id)||w?.callListDisposition||(w?.status||company.columns[0]?.id)!==newStatus)continue;
          if(!limit){add({kind:'lead',leadId:lead.id,key:'new:'+lead.id,category:'new'});continue;}
        }
        const contact=effectiveLeadContact(lead,w||{}),base={kind:'lead',leadId:lead.id,title:lead.title,organization:lead.organization||'',contactCompany:w?.selectedContact?contact.name:contact.name||lead.organization||'',contactName:w?.contactName||contact.contact||'',phone:w?.contactPhone||contact.phone||'',email:w?.contactEmail||contact.email||'',note:w?.notes?.at(-1)?.text||'',city:lead.city||'',address:lead.projectDetails?.address||'',projectNumber:lead.projectDetails?.projectNumber||'',description:lead.description||''};
        for(const cb of callbacks) {
          if(upcoming&&!(Date.parse(cb.dueAt)>instant))continue;
          const category=companyOverview?(callbackParticipants(cb).includes(user.id)?'own':'team'):callbackForUser(cb,user.id,s.settings,upcoming?Date.parse(cb.dueAt):instant);if(!category)continue;
          const originAssigneeId=cb.originAssigneeId||cb.assigneeId||null,originAssigneeName=s.users.find(u=>u.id===originAssigneeId)?.name||cb.originAssigneeName||cb.assigneeName||'';
          add({...base,key:'callback:'+cb.id,callbackId:cb.id,category,dueAt:cb.dueAt,dateOnly:false,subject:cb.description||'',assigneeId:cb.assigneeId||null,originAssigneeId,originAssigneeName,participants:callbackParticipants(cb),shared:!companyOverview&&category==='team'||callbackParticipants(cb).length>1,...(companyOverview?{assigneeName:s.users.find(u=>u.id===cb.assigneeId)?.name||cb.assigneeName||'Niet toegewezen'}:{})});
        }
        if(!callbacks.length)
          add({...base,key:'new:'+lead.id,category:'new',dueAt:null,dateOnly:false,createdAt:lead.createdAt});
      }
    }
    counts.total=counts.scheduled||counts.new;
    if(!limit)return {counts};
    const items=rows.filter(row=>counts.scheduled?row.category!=='new':row.category==='new');
    items.sort((a,b)=>(upcoming?
      (a.dateOnly?a.dueAt:callDay(a.dueAt)).localeCompare(b.dateOnly?b.dueAt:callDay(b.dueAt))||Number(b.dateOnly)-Number(a.dateOnly)||Date.parse(a.dueAt)-Date.parse(b.dueAt):
      config.order.indexOf(a.category)-config.order.indexOf(b.category)||(a.dueAt||a.createdAt||'').localeCompare(b.dueAt||b.createdAt||''))||a.title.localeCompare(b.title,'nl')||a.key.localeCompare(b.key));
    const related=new Map();for(const row of items){const key=row.companyId+':'+(row.leadId||row.jobId);related.set(key,(related.get(key)||0)+1);}
    const number=Number.isSafeInteger(page)&&page>0?Math.max(0,Math.min(page,Math.ceil(items.length/limit)-1)):0;
    const start=number?number*limit:0;
    return {items:items.slice(start,start+limit).map(({source,...row})=>({...row,revision:revision(source),
      relatedCount:related.get(row.companyId+':'+(row.leadId||row.jobId))})),counts,config,
      ...(items.length>limit?{partial:true,page:number}:{})};
  }
  function list(user,s=readState(),limit=Infinity,page=0) {
    requireCalls(user);const prefs=preferences(user);
    return {...collect(s,user,prefs,now(),false,limit,page),preferences:prefs,companies:companies(s,user).map(({id,name})=>({id,name})),categories:callCategories};
  }
  function summary(user,s=readState()) {if(!hasRouteAccess(user,'calls'))return null;return collect(s,user,preferences(user),now(),false,0).counts;}
  function upcoming(user,s=readState()) {
    requireCalls(user);if(!hasRouteAccess(user,'upcoming-calls'))fail(403,'Je hebt geen toegang tot Aankomende acties.');
    const prefs=preferences(user);
    return {...collect(s,user,prefs,now(),true),companyOverview:['hoofdbeheerder','bedrijfsbeheerder'].includes(user.role),preferences:prefs,companies:companies(s,user).map(({id,name})=>({id,name})),categories:callCategories};
  }
  function validateMatrix(value,ids) {
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!ids.includes(k)))fail(400,'Kies geldige bedrijven voor de bellijst.');
    const clean={};for(const [cid,flags]of Object.entries(value)) {
      if(!flags||typeof flags!=='object'||Array.isArray(flags)||Object.keys(flags).some(k=>!defaultCallOrder.includes(k)||typeof flags[k]!=='boolean'))fail(400,'Kies geldige soorten belacties.');
      clean[cid]=Object.fromEntries(defaultCallOrder.filter(k=>Object.hasOwn(flags,k)).map(k=>[k,flags[k]]));
    }return clean;
  }
  function savePreferences(user,input) {
    requireCalls(user);const s=readState(),clean=validateMatrix(input.companies,companies(s,user).map(c=>c.id));
    run('INSERT INTO call_list_preferences VALUES(?,?) ON CONFLICT(user) DO UPDATE SET json=excluded.json',user.id,JSON.stringify({companies:clean}));return list(user);
  }
  function admin(user,s=readState()) {
    requireAdmin(user);return {config:callListConfig(s.settings.callList),companies:s.companies.map(({id,name})=>({id,name})),categories:callCategories,
      users:s.users.filter(u=>u.status==='actief'&&hasRouteAccess(u,'calls')).map(u=>({id:u.id,name:u.name,...summary(u,s)}))};
  }
  function saveConfig(user,input) {
    requireAdmin(user);return transaction(()=>{const s=readState();
      if(!Number.isInteger(input.waitDays)||input.waitDays<0||input.waitDays>260||!Array.isArray(input.order)||input.order.length!==defaultCallOrder.length||new Set(input.order).size!==defaultCallOrder.length||input.order.some(k=>!defaultCallOrder.includes(k)))fail(400,'Kies alle categorieën en 0 tot 260 werkdagen wachttijd.');
      if(!input.enabled||defaultCallOrder.some(k=>typeof input.enabled[k]!=='boolean'))fail(400,'Stel iedere categorie in.');
      const config={order:input.order,waitDays:input.waitDays,enabled:Object.fromEntries(defaultCallOrder.map(k=>[k,input.enabled[k]])),companies:validateMatrix(input.companies||{},s.companies.map(c=>c.id))};
      if(input.before&&revision(callListConfig(s.settings.callList))!==revision(input.before))fail(409,'Een andere beheerder heeft de instellingen gewijzigd. Vernieuw eerst.');
      s.settings.callList=config;writeState(s);return {ok:true,config};
    });
  }
  function find(user,input) {
    requireCalls(user);const s=readState();if(!companies(s,user).some(c=>c.id===input.companyId))fail(403,'Dit bedrijf is niet toegewezen.');
    const row=collect(s,user).items.find(row=>row.companyId===input.companyId&&row.key===input.key);
    if(!row)fail(409,'Deze belactie is gewijzigd, afgehandeld of niet meer beschikbaar. Vernieuw je bellijst.');
    return {s,row};
  }
  function tabValue(input){if(typeof input.tab!=='string'||!/^[a-zA-Z0-9-]{8,100}$/.test(input.tab))fail(400,'Open de belactie opnieuw.');return input.tab;}
  function prunePresence(){for(const [key,value]of presence)if(value.until<=now())presence.delete(key);}
  const logDate=value=>new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}).format(new Date(value));
  function log(s,company,lead,user,text,at=now(),id=randomUUID()){
    run('INSERT OR IGNORE INTO call_list_lead_events VALUES(?,?,?,?,?,?,?)',id,company,lead,Number(at),user?.id||'',user?.name||'Systeem',text);
  }
  function observe(s,company,leadId,before,user){
    const w=s.workspaces?.[company]?.[leadId]||{},old=before||{};
    if(w.ownerId&&w.ownerId!==old.ownerId)log(s,company,leadId,user,'Toegewezen aan '+(s.users.find(u=>u.id===w.ownerId)?.name||'Voormalige gebruiker'));
    if(!old.commitment&&w.commitment)log(s,company,leadId,user,'Toezegging voor offerte vastgelegd');
    if(JSON.stringify([old.contactName,old.contactPhone,old.contactEmail,old.selectedContact])!==JSON.stringify([w.contactName,w.contactPhone,w.contactEmail,w.selectedContact]))log(s,company,leadId,user,'Contactgegevens gewijzigd');
    for(const cb of w.callbacks||[])if(!cb.done&&!old.callbacks?.some(c=>c.id===cb.id)&&Number.isFinite(Date.parse(cb.dueAt)))log(s,company,leadId,user,'Volgende belafspraak gepland op '+logDate(cb.dueAt));
  }
  function leadView(s,user,row){
    const history=all('SELECT id,at,outcome,note,due,user FROM call_list_history WHERE company=? AND (item=? OR lead=?) ORDER BY at DESC',row.companyId,row.key,row.leadId||null).map(({user,...h})=>({...h,name:s.users.find(u=>u.id===user)?.name||'Voormalige gebruiker'}));
    const lead=s.leads.find(l=>l.id===row.leadId),company=s.companies.find(c=>c.id===row.companyId);
    let leadDetails=null;
    if(lead&&isLeadVisibleToCompany(s,lead.id,row.companyId,user.id,now())){
      const workspace=s.workspaces?.[row.companyId]?.[lead.id]||{},userName=id=>s.users.find(u=>u.id===id)?.name||'Voormalige gebruiker';
      const sourceNames=s.sources?.filter(source=>[lead.source,...(lead.sourceIds||[])].includes(source.id)).map(source=>source.name)||[];
      const created=Date.parse(lead.createdAt);
      if(Number.isFinite(created))log(s,row.companyId,lead.id,null,'Lead binnengekomen via bron '+(sourceNames.join(', ')||lead.source||'onbekend'),created,'created:'+row.companyId+':'+lead.id);
      const fullCalls=(workspace.calls||[]).map(call=>({...s.callLog.find(c=>c.id===call.id),...call,userName:call.userName||userName(call.userId)}));
      
      const existing=(s.feed||[]).filter(f=>f.companyId===row.companyId&&f.leadId===lead.id&&!['note','call'].includes(f.type)).map(f=>({id:'feed:'+f.id,at:Date.parse(f.at),author:f.authorName||'Systeem',text:f.text})).filter(f=>Number.isFinite(f.at));
      for(const event of existing)log(s,row.companyId,lead.id,{name:event.author},event.text,event.at,event.id);
      const events=all('SELECT id,at,name AS author,text FROM call_list_lead_events WHERE company=? AND lead=? ORDER BY at DESC,id DESC',row.companyId,lead.id);
      leadDetails={lead,companyName:company.name,companyColor:company.color,sourceNames,statusName:workspace.commitment?'Toezegging voor offerte':company.columns.find(c=>c.id===(workspace.status||company.columns[0]?.id))?.name||workspace.status||'',ownerName:workspace.ownerId?userName(workspace.ownerId):workspace.formerOwner?.name||'Niet toegewezen',contact:effectiveLeadContact(lead,workspace),
        events,workspace:{priority:workspace.priority||'medium',commitment:!!workspace.commitment,calculation:!!workspace.calculation,contactName:workspace.contactName||'',contactPhone:workspace.contactPhone||'',contactEmail:workspace.contactEmail||'',notes:workspace.notes||[],calls:fullCalls,callbacks:(workspace.callbacks||[]).map(cb=>({...cb,assigneeName:cb.assigneeId?userName(cb.assigneeId):'Niet toegewezen'}))}};
    }
    return {history,leadDetails};
  }
  function open(user,input) {return transaction(()=>{
    const tab=tabValue(input),{s,row}=find(user,input);prunePresence();
    if(row.category==='new'&&input.heartbeat!==true&&(!user.rbac||can(user,'leads.edit',row.companyId))){
      const instant=now(),latest=latestLeadContact(s,row.leadId),hours=Math.max(0,Number(s.settings.cooldownHours)||0);
      if(!latest||latest.companyId!==row.companyId||hours>0&&Date.parse(latest.at)+hours*3600000<=instant){
        s.leadPickups=(s.leadPickups||[]).filter(p=>p.leadId!==row.leadId);
        s.leadPickups.push({id:randomUUID(),leadId:row.leadId,companyId:row.companyId,userId:user.id,at:iso(instant)});
        const old=structuredClone(s.workspaces?.[row.companyId]?.[row.leadId]||{});
        getWorkspace(s,row.companyId,row.leadId).ownerId=user.id;observe(s,row.companyId,row.leadId,old,user);
        writeState(s);
      }
    }
    const people=s.users.filter(u=>u.status==='actief'&&hasRouteAccess(u,'calls'));
    const peers=[...new Set([...presence.values()].filter(p=>p.companyId===row.companyId&&p.key===row.key&&p.user!==user.id&&people.some(u=>u.id===p.user&&canCompany(u,row.companyId))).map(p=>people.find(u=>u.id===p.user).name))];
    presence.set(user.id+':'+tab,{user:user.id,tab,companyId:row.companyId,key:row.key,until:now()+75000});
    const {history,leadDetails}=leadView(s,user,row);
    return {item:row,peers,history,leadDetails};
  });}
  function close(user,input){const tab=tabValue(input);presence.delete(user.id+':'+tab);return {ok:true};}
  function normalizeContact(value){
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['companyName','name','email','phone'].includes(k)))fail(400,'Geef geldige contactgegevens op.');
    const result={};for(const [key,label,max,min]of [['companyName','Bedrijfsnaam',120,0],['name','Naam',120,0],['email','E-mailadres',254,0],['phone','Telefoonnummer',60,0]]){
      if(typeof value[key]!=='string'||value[key].trim().length<min||value[key].trim().length>max||/[\u0000-\u001f\u007f-\u009f]/.test(value[key]))fail(400,`${label}: vul een geldige waarde in (maximaal ${max} tekens).`);
      result[key]=value[key].trim();
    }
    if(result.email&&!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(result.email))fail(400,'Vul een geldig e-mailadres in.');
    result.email=result.email.toLowerCase();
    if(result.phone&&(!/^\+?[\d ()\-./]+$/.test(result.phone)||!/^\d{6,15}$/.test(result.phone.replace(/\D/g,''))))fail(400,'Vul een geldig telefoonnummer in (6 tot 15 cijfers).');
    return result;
  }
  function applyContact(s,user,row,contact){
    if(row.kind==='lead'){
      const lead=s.leads.find(l=>l.id===row.leadId),w=getWorkspace(s,row.companyId,row.leadId),previous=effectiveLeadContact(lead,w);
      w.selectedContact={role:previous.name===contact.companyName?previous.role:'',name:contact.companyName,contact:contact.name,phone:contact.phone,email:contact.email,website:previous.name===contact.companyName?previous.website:'',selectedAt:iso(now()),selectedById:user.id,selectedByName:user.name};
      Object.assign(w,{contactName:contact.name,contactPhone:contact.phone,contactEmail:contact.email});
    }else{
      run('INSERT INTO call_list_offer_contact VALUES(?,?) ON CONFLICT(job) DO UPDATE SET company_name=excluded.company_name',row.jobId,contact.companyName);
      run('INSERT INTO steel_offer_followup(job,contactName,phone,email) VALUES(?,?,?,?) ON CONFLICT(job) DO UPDATE SET contactName=excluded.contactName,phone=excluded.phone,email=excluded.email',row.jobId,contact.name,contact.phone,contact.email);
      run('INSERT INTO steel_events(job,at,actor,event) VALUES(?,?,?,?)',row.jobId,now(),user.name,'Contactgegevens aangepast via bellijst');
    }
  }
  function saveContact(user,input){return transaction(()=>{
    const {s,row}=find(user,input);
    if(input.revision!==row.revision)fail(409,'Een collega heeft deze belactie gewijzigd. Vernieuw de bellijst voordat je de contactgegevens opslaat.');
    const before=row.leadId?structuredClone(s.workspaces?.[row.companyId]?.[row.leadId]||{}):null;
    if(user.rbac&&!can(user,row.kind==='offer'?'offers.edit':'leads.edit',row.companyId))fail(403,'Je mag deze contactgegevens niet aanpassen.');
    const contact=normalizeContact(input.contact);applyContact(s,user,row,contact);if(row.kind==='lead')observe(s,row.companyId,row.leadId,before,user);writeState(s);
    const item=collect(s,user).items.find(i=>i.key===row.key&&i.companyId===row.companyId);
    return {ok:true,item,contact,...(row.kind==='lead'?{leadView:leadView(s,user,item)}:{}),leadContact:row.kind==='lead'?effectiveLeadContact(s.leads.find(l=>l.id===row.leadId),s.workspaces[row.companyId][row.leadId]):null};
  });}
  function process(user,input) {
    return transaction(()=>{
      const {s,row}=find(user,input);
      if(input.revision!==row.revision)fail(409,'Een collega heeft deze belactie gewijzigd. Sluit de actie en vernieuw de bellijst. Je notitie is nog niet opgeslagen.');
      if(user.rbac){
       const prefix=row.kind==='offer'?'offers.':'leads.',cid=row.companyId;
       if(!can(user,prefix+'note',cid)||input.contact&&!can(user,prefix+'edit',cid)||
          (input.dueAt||row.callbackId)&&!can(user,prefix+'callback',cid)||
          ['offer','commitment'].includes(input.outcome)&&!can(user,'offers.request',cid))fail(403,'Je rol staat deze belactie niet toe.');
      }
      const outcomes=['unanswered','reached','offer','commitment','no-interest','do-not-call'];
      if(!outcomes.includes(input.outcome))fail(400,'Kies een geldige gespreksuitkomst.');
      if(typeof input.note!=='string'||!input.note.trim()||input.note.trim().length>4000)fail(400,'Vul een notitie in (maximaal 4000 tekens).');
      const note=input.note.trim(),instant=now(),at=iso(instant),followUpOutcome=['unanswered','reached'].includes(input.outcome),reschedule=followUpOutcome&&!!input.dueAt,due=reschedule?Date.parse(input.dueAt):null;
      const before=row.leadId?structuredClone(s.workspaces?.[row.companyId]?.[row.leadId]||{}):null;
      if(row.kind==='offer'&&followUpOutcome&&!reschedule)fail(400,'Kies een volgende beldatum in de toekomst.');
      if(reschedule&&(!Number.isFinite(due)||due<=instant||due>instant+3650*86400000))fail(400,'Kies een volgende beldatum in de toekomst.');
      if(['offer','commitment'].includes(input.outcome)&&!hasRouteAccess(user,'offers'))fail(403,'Je hebt geen toegang tot offertes.');
      if(['offer','commitment'].includes(input.outcome)&&row.kind==='offer')fail(400,'Deze actie hoort al bij een offerte. Open de bestaande offerte.');
      if(input.contact!==undefined)applyContact(s,user,row,normalizeContact(input.contact));
      let offerId=null,preparationId=null;
      const call={id:randomUUID(),leadId:row.leadId||null,...(row.leadId?{noteId:randomUUID()}:{}),...(row.jobId?{jobId:row.jobId}:{}),companyId:row.companyId,userId:user.id,userName:user.name,at,outcome:input.outcome==='unanswered'?'unanswered':'reached',recordedOutcome:input.outcome,detail:note};
      s.callLog.push(call);
      if(row.kind==='lead') {
        const w=getWorkspace(s,row.companyId,row.leadId),cb=row.callbackId?w.callbacks.find(c=>c.id===row.callbackId):null;
        w.notes.push({id:call.noteId,callId:call.id,text:note,authorId:user.id,authorName:user.name,createdAt:at});
        w.calls.push({...call});w.ownerId??=user.id;
        // Only this action is completed; other appointments remain independently actionable.
        if(cb){cb.done=true;cb.completedAt=at;cb.completedById=user.id;}
        if(followUpOutcome)for(const appointment of w.callbacks){appointment.done=true;appointment.completedAt=at;appointment.completedById=user.id;}
        if(followUpOutcome&&!reschedule)w.callListDisposition='handled';
        const participants=[...new Set([...(cb?callbackParticipants(cb):[]),user.id])];
        if(reschedule)w.callbacks.push({id:randomUUID(),dueAt:iso(due),assigneeId:cb?.assigneeId||user.id,originAssigneeId:row.originAssigneeId||user.id,originAssigneeName:row.originAssigneeName||user.name,sharedUserIds:participants,description:cb?.description||'Opvolging telefoongesprek',creatorId:user.id,creatorName:user.name,done:false,notified:false});
        if(input.outcome==='offer') {
          offerId=requestOffer(user,row.companyId,row.leadId);w.calculation=true;w.calculationAt=at;
          w.status=s.companies.find(c=>c.id===row.companyId).columns.find(c=>c.id==='offerte'||c.name.toLowerCase()==='offerte')?.id||w.status;
        }
        if(input.outcome==='commitment'){
          preparationId=requestCommitment(user,row.companyId,row.leadId,{customerId:input.customerId,contactId:input.contactId});
          w.commitment=true;w.commitmentAt=at;w.calculation=false;w.callListDisposition='commitment';
          w.status=s.companies.find(c=>c.id===row.companyId).columns.find(c=>c.id==='offerte'||c.name.toLowerCase()==='offerte')?.id||w.status;
          for(const callback of w.callbacks){callback.done=true;callback.completedAt=at;callback.completedById=user.id;}
        }
        if(['no-interest','do-not-call'].includes(input.outcome)) {
          w.callListDisposition=input.outcome;
          for(const c of w.callbacks)c.done=true;
          if(input.outcome==='do-not-call')w.doNotCall=true;
        }
        s.feed.unshift({id:randomUUID(),companyId:row.companyId,leadId:row.leadId,type:'note',text:note,authorId:user.id,authorName:user.name,at});
        observe(s,row.companyId,row.leadId,before,user);writeState(s);
      }else {
        run('INSERT INTO steel_events(job,at,actor,event) VALUES(?,?,?,?)',row.jobId,instant,user.name,'Bellijst — '+input.outcome+': '+note);
        run('INSERT INTO steel_offer_followup(job,note) VALUES(?,?) ON CONFLICT(job) DO UPDATE SET note=excluded.note',row.jobId,note);
        if(reschedule){run('UPDATE steel_offer_details SET contact_date=? WHERE job=?',callDay(due),row.jobId);run('UPDATE steel_contacts SET due=? WHERE job=? AND closed=0',due,row.jobId);run('INSERT INTO call_list_offer_due VALUES(?,?,?) ON CONFLICT(job) DO UPDATE SET due=excluded.due,contact_date=excluded.contact_date',row.jobId,due,callDay(due));}
        else {
          run('INSERT INTO call_list_closed VALUES(?,?,?) ON CONFLICT(company,item) DO UPDATE SET reason=excluded.reason',row.companyId,row.key,input.outcome);
          run('UPDATE steel_contacts SET closed=1,due=NULL WHERE job=?',row.jobId);
          run('UPDATE steel_offer_followup SET lossReason=?,lossDetail=? WHERE job=?',input.outcome==='do-not-call'?'Niet meer bellen':'Geen interesse',note,row.jobId);
          if(input.outcome==='do-not-call'&&row.leadId){const w=getWorkspace(s,row.companyId,row.leadId);w.doNotCall=true;for(const cb of w.callbacks)cb.done=true;}
        }
        if(row.leadId){const w=getWorkspace(s,row.companyId,row.leadId);w.calls.push({...call});w.notes.push({id:call.noteId,callId:call.id,text:note,authorId:user.id,authorName:user.name,createdAt:at});}
        writeState(s);
      }
      run('INSERT INTO call_list_history VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),row.companyId,row.key,row.leadId||null,user.id,instant,input.outcome,note,reschedule?iso(due):null);
      if(input.tab)close(user,input);
      return {ok:true,offerId,...(preparationId?{preparationId}:{}),...(row.kind==='lead'?{leadView:leadView(s,user,row)}:{})};
    });
  }
  function remove(user,input){return transaction(()=>{
    const {s,row}=find(user,input);
    if(row.category!=='new'||row.kind!=='lead')fail(403,'Alleen een nieuwe lead kan vanuit de bellijst voor alle bedrijven worden verwijderd.');
    if(input.revision!==row.revision)fail(409,'Deze lead is gewijzigd. Sluit de actie en vernieuw de bellijst.');
    if(input.confirmed!==true)fail(400,'Bevestig de verwijdering voor alle bedrijven.');
    if(typeof input.reason!=='string'||!input.reason.trim()||input.reason.trim().length>1000)fail(400,'Geef een reden op (maximaal 1000 tekens).');
    const reason=input.reason.trim(),result=archiveLead(s,user,row.leadId,reason);
    writeState(s);
    run('INSERT INTO call_list_history VALUES(?,?,?,?,?,?,?,?,?)',randomUUID(),row.companyId,row.key,row.leadId,user.id,now(),'deleted',reason,null);
    if(input.tab)close(user,input);
    return {ok:true,...result};
  });}
  return {observe,list,upcoming,summary,admin,saveConfig,savePreferences,open,close,process,remove,saveContact};
}

