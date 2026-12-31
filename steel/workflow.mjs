import {projectControl,controlActions,accountingActions,projectAccess,riskVisible} from './project-control.mjs';
import {hoursMembers} from '../uren/accounts.mjs';
import {can,scopeFor} from '../public/permissions.mjs';
import {steelRolesAccess,taskAllowed,restrictDetail,restrictJob,filterEvents} from './role-access.mjs';
import {createOfferHistory} from './offer-history.mjs';
import {offerContactGroup,offerRow} from '../public/offers-overview.mjs';
import {preparationAttention} from './preparation-attention.mjs';
import {createPurchaseOrders} from './purchase-orders.mjs';
import {geocode} from '../uren/db/clock.mjs';
import {mailImages} from './mail-images.mjs';
import {offerNumbering} from './offer-numbers.mjs';
import {preparationQueue} from './preparations.mjs';
import {deadlineAt} from './notification-time.mjs';
import {pendingPreparation} from './notification-rules.mjs';
import {defaultDesign,reminderKinds,reminderRuleKey,offerMailHtml,mailText} from '../public/offer-mail.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {steelIdentity} from './identity.mjs';
import {createMailer} from './mail.mjs';
import {createEmailSettings,emailTrajectories} from './email-settings.mjs';
import {sentOfferImport} from './sent-offers.mjs';
import {hasCompanyScope,withinCompanyScope,isNavigationAdmin,hasRouteAccess,visibleCompanyIds} from '../public/model.mjs';

export const steelRoles=['verkoper','calculator','projectleider','bedrijfsbeheerder','administratie','zzp','inspecteur'];
export const tasks=['aanvragen','calculeren','verzenden','gunnen','plannen','melding'];
const standard={verkoper:['aanvragen','gunnen'],calculator:['calculeren','verzenden'],projectleider:['plannen','melding'],bedrijfsbeheerder:tasks,administratie:[],zzp:[],inspecteur:[]};
const defaultSettings={lossReasons:["Prijs te hoog","Gegund aan een andere partij","Project gaat niet door","Planning niet haalbaar"],nativeId:null,sender:'',threshold:80,hoursPerDay:8,planningPercent:150,reminderWeeks:10,autoReminder:false,subject:'Offerte staalbekleding – {project}',message:'Geachte relatie,\n\nBijgaand ontvangt u onze offerte voor {project}.\n\nMet vriendelijke groet,\n{bedrijf}',reminder:'Geachte relatie,\n\nHeeft u nog vragen over onze offerte voor {project}? Wij horen graag van u.\n\nMet vriendelijke groet,\n{bedrijf}',roles:standard};
const calculator='https://firestop-calculatie-production.up.railway.app';
const email=v=>typeof v==='string'&&v.length<=254&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(v);
const chief=u=>u?.role==='hoofdbeheerder';
const ts=()=>Date.now();
export function steelWorkflow({db,readState,transaction,fail,requireVisibleLead,hours,mail,senders=null,transport,writeState,customerStore,projectHours}){
  mail=mail||createMailer({senders});
  const emailSettings=createEmailSettings({db,senders,mail,fail});
  // Shared with the call list, even when the reminder worker starts first.
  db.exec(`CREATE TABLE IF NOT EXISTS call_list_closed(company TEXT NOT NULL,item TEXT NOT NULL,reason TEXT NOT NULL,PRIMARY KEY(company,item));
  CREATE TABLE IF NOT EXISTS steel_settings(company TEXT PRIMARY KEY,native_id INTEGER UNIQUE,json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_profile_recovery(profile TEXT PRIMARY KEY,company TEXT);
  CREATE TABLE IF NOT EXISTS steel_access(user TEXT PRIMARY KEY,json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_jobs(id TEXT PRIMARY KEY,company TEXT NOT NULL,lead TEXT,name TEXT NOT NULL,created INTEGER NOT NULL,won INTEGER,winner TEXT,planned INTEGER,version INTEGER NOT NULL DEFAULT 0,UNIQUE(company,lead));
  CREATE TABLE IF NOT EXISTS steel_project_sites(job TEXT PRIMARY KEY,street TEXT NOT NULL,number TEXT NOT NULL,zip TEXT NOT NULL,city TEXT NOT NULL,lat REAL NOT NULL,lng REAL NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_project_extras(id TEXT PRIMARY KEY,job TEXT NOT NULL,kind TEXT NOT NULL,description TEXT NOT NULL,cost INTEGER NOT NULL,sale INTEGER NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,revision INTEGER NOT NULL DEFAULT 1,voided INTEGER);
  CREATE TABLE IF NOT EXISTS steel_project_files(id TEXT PRIMARY KEY,job TEXT NOT NULL,name TEXT NOT NULL,pdf BLOB NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_project_invoices(id TEXT PRIMARY KEY,job TEXT NOT NULL,number TEXT NOT NULL,day TEXT NOT NULL,cents INTEGER NOT NULL,note TEXT NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,revision INTEGER NOT NULL DEFAULT 1,voided INTEGER);
  CREATE UNIQUE INDEX IF NOT EXISTS steel_project_invoice_number ON steel_project_invoices(job,lower(number));
  CREATE TABLE IF NOT EXISTS steel_project_info(job TEXT PRIMARY KEY,name TEXT NOT NULL,number TEXT NOT NULL,description TEXT NOT NULL,customer TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_project_notes(id TEXT PRIMARY KEY,job TEXT NOT NULL,actor TEXT NOT NULL,body TEXT NOT NULL,at INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_project_status(job TEXT PRIMARY KEY,status TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_project_dates(job TEXT PRIMARY KEY,start_date TEXT NOT NULL,end_date TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_versions(job TEXT NOT NULL,v INTEGER NOT NULL,created INTEGER NOT NULL,actor TEXT NOT NULL,calc INTEGER NOT NULL,cents INTEGER NOT NULL,minutes INTEGER NOT NULL,pdf BLOB NOT NULL, PRIMARY KEY(job,v));
  CREATE TABLE IF NOT EXISTS steel_contacts(job TEXT NOT NULL,email TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',closed INTEGER NOT NULL DEFAULT 0,due INTEGER,PRIMARY KEY(job,email));
  CREATE TABLE IF NOT EXISTS steel_mail(id TEXT PRIMARY KEY,job TEXT NOT NULL,v INTEGER NOT NULL,email TEXT NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL,actor TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',sender TEXT NOT NULL,subject TEXT NOT NULL,message TEXT NOT NULL, UNIQUE(job,v,email,kind));
  CREATE TABLE IF NOT EXISTS steel_events(id INTEGER PRIMARY KEY,job TEXT NOT NULL,at INTEGER NOT NULL,actor TEXT NOT NULL,event TEXT NOT NULL,email TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS steel_alerts(job TEXT PRIMARY KEY,handled INTEGER,actor TEXT,note TEXT NOT NULL DEFAULT '');
  UPDATE steel_mail SET status='onzeker',error='Verzending onderbroken. Controleer Verzonden items.' WHERE status='bezig';`);
  const query=(sql,...args)=>db.prepare(sql).all(...args),one=(sql,...args)=>db.prepare(sql).get(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
  // Het gekozen afzenderprofiel hoort bij het bericht; leeg betekent Microsoft 365 met het adres uit de bedrijfsinstellingen.
  if(!query('PRAGMA table_info(steel_mail)').some(c=>c.name==='sender_id'))db.exec("ALTER TABLE steel_mail ADD COLUMN sender_id TEXT NOT NULL DEFAULT ''");
  if(query('PRAGMA table_info(steel_jobs)').find(c=>c.name==='lead').notnull)transaction(()=>{
    db.exec(`ALTER TABLE steel_jobs RENAME TO steel_jobs_with_lead;
      CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,company TEXT NOT NULL,lead TEXT,name TEXT NOT NULL,created INTEGER NOT NULL,won INTEGER,winner TEXT,planned INTEGER,version INTEGER NOT NULL DEFAULT 0,UNIQUE(company,lead));
      INSERT INTO steel_jobs(id,company,lead,name,created,won,winner,planned,version) SELECT id,company,lead,name,created,won,winner,planned,version FROM steel_jobs_with_lead;
      DROP TABLE steel_jobs_with_lead`);
  });
  db.exec(`CREATE TABLE IF NOT EXISTS steel_offer_details(
    sequence INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL DEFAULT 'ST' CHECK(kind IN ('ST','DV')),
    official_number TEXT, customer TEXT, customer_ref TEXT, contact_date TEXT, execution_week TEXT, priority TEXT, request_type TEXT, manual_cents INTEGER);
    CREATE TRIGGER IF NOT EXISTS steel_new_offer_details AFTER INSERT ON steel_jobs BEGIN
      INSERT INTO steel_offer_details(job) VALUES (NEW.id);
    END;
    INSERT INTO steel_offer_details(job)
      SELECT id FROM steel_jobs AS jobs WHERE NOT EXISTS (SELECT 1 FROM steel_offer_details WHERE job=jobs.id)
      ORDER BY created,id;`);
  if(!query('PRAGMA table_info(steel_offer_details)').some(column=>column.name==='customer_ref'))db.exec('ALTER TABLE steel_offer_details ADD COLUMN customer_ref TEXT');
  db.exec('CREATE TABLE IF NOT EXISTS steel_offer_followup(job TEXT PRIMARY KEY,contactName TEXT,phone TEXT,email TEXT,note TEXT,lossReason TEXT,lossDetail TEXT,contactRole TEXT)');
  if(!query('PRAGMA table_info(steel_offer_followup)').some(column=>column.name==='contactRole'))db.exec('ALTER TABLE steel_offer_followup ADD COLUMN contactRole TEXT');
  if(!query('PRAGMA table_info(steel_offer_followup)').some(column=>column.name==='restored'))
    db.exec('ALTER TABLE steel_offer_followup ADD COLUMN restored INTEGER NOT NULL DEFAULT 0');
  db.exec('CREATE TABLE IF NOT EXISTS steel_sent_drawings(company TEXT NOT NULL,calc INTEGER NOT NULL,pdf BLOB NOT NULL,PRIMARY KEY(company,calc))');
  db.exec('CREATE TABLE IF NOT EXISTS steel_uploaded_offers(job TEXT PRIMARY KEY,name TEXT NOT NULL,pdf BLOB NOT NULL)');
  const history=createOfferHistory(db,transaction,fail);
  const images=mailImages(db,fail);
  const settings=cid=>{const saved=JSON.parse(one('SELECT json FROM steel_settings WHERE company=?',cid)?.json||'{}');return {...defaultSettings,...saved,roles:{...standard,...saved.roles}};};
  db.exec('CREATE TABLE IF NOT EXISTS company_module_flags(company TEXT PRIMARY KEY,json TEXT NOT NULL)');
  const moduleEnabled=(cid,key)=>JSON.parse(one('SELECT json FROM company_module_flags WHERE company=?',cid)?.json||'{}')[key]!==false;
  const requireKind=(cid,kind)=>{if(['ST','DV'].includes(kind)&&!moduleEnabled(cid,kind))fail(409,'Dit traject is niet ingeschakeld voor dit bedrijf.');};
  db.exec('CREATE TABLE IF NOT EXISTS steel_trajectory_templates(company TEXT PRIMARY KEY,json TEXT NOT NULL)');
  const trajectoryTemplates=company=>JSON.parse(one('SELECT json FROM steel_trajectory_templates WHERE company=?',company)?.json||'{}');
  const templateProfile=(company,kind)=>{const base=profile(company),specific=trajectoryTemplates(company)[kind];return specific?{...base,...specific,configured:true}:base;};
  db.exec('CREATE TABLE IF NOT EXISTS steel_reminder_profiles(company TEXT PRIMARY KEY,json TEXT NOT NULL)');
  for(const [name,type] of [['html','TEXT'],['automatic','INTEGER NOT NULL DEFAULT 0'],['sent_at','INTEGER']]){
    if(!query('PRAGMA table_info(steel_mail)').some(c=>c.name===name))db.exec('ALTER TABLE steel_mail ADD COLUMN '+name+' '+type);
  }
  if(!query('PRAGMA table_info(steel_mail)').some(c=>c.name==='reminder_step'))transaction(()=>{
    db.exec(`CREATE TABLE steel_mail_staged(id TEXT PRIMARY KEY,job TEXT NOT NULL,v INTEGER NOT NULL,email TEXT NOT NULL,kind TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL,actor TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',sender TEXT NOT NULL,subject TEXT NOT NULL,message TEXT NOT NULL,sender_id TEXT NOT NULL DEFAULT '',html TEXT,automatic INTEGER NOT NULL DEFAULT 0,sent_at INTEGER,reminder_step INTEGER NOT NULL DEFAULT 1,UNIQUE(job,v,email,kind,reminder_step));
      INSERT INTO steel_mail_staged(id,job,v,email,kind,status,created,actor,error,sender,subject,message,sender_id,html,automatic,sent_at)
      SELECT id,job,v,email,kind,status,created,actor,error,sender,subject,message,sender_id,html,automatic,sent_at FROM steel_mail;
      DROP TABLE steel_mail;
      ALTER TABLE steel_mail_staged RENAME TO steel_mail;`);
  });
  function profile(company){
    const cfg=settings(company),row=one('SELECT json FROM steel_reminder_profiles WHERE company=?',company);
    if(row){const saved=JSON.parse(row.json);return {...saved,manualSubject:saved.manualSubject??saved.reminderSubject,manualReminder:saved.manualReminder??saved.reminder,configured:true};}
    return {configured:false,rules:Object.fromEntries(reminderKinds.map(key=>[key,cfg.autoReminder?cfg.reminderWeeks*7:null])),
      design:defaultDesign,subject:cfg.subject,message:cfg.message,reminder:cfg.reminder,reminderSubject:'Herinnering – '+cfg.subject,manualSubject:'Herinnering – '+cfg.subject,manualReminder:cfg.reminder};
  }
  // Capture the existing workspace once. New or renamed companies must be linked by a chief.
  const profileKey=name=>String(name||'').trim().toLowerCase().replace(/\s+b\.?v\.?$/,'');
  for(const key of ['flameguard','flamestop','flameseal','firestop','in2fire','hestia brandpreventie']){
    if(one('SELECT 1 FROM steel_profile_recovery WHERE profile=?',key))continue;
    const s=readState(),active=s.companies.filter(c=>profileKey(c.name)===key);
    const unique=active.length===1&&!(s.archivedCompanies||[]).some(c=>profileKey(c.name)===key);
    run('INSERT OR IGNORE INTO steel_profile_recovery(profile,company) VALUES(?,?)',key,unique?active[0].id:null);
  }
  const grants=u=>JSON.parse(one('SELECT json FROM steel_access WHERE user=?',u.id)?.json||'{}');
  /**
   * De bedrijven waarvoor deze gebruiker mag calculeren. Staat er bij Gebruikers
   * een keuze vastgelegd (calc), dan telt alleen die lijst. Zonder keuze blijft
   * het oude gedrag gelden: het eigen bedrijf plus de extra bedrijven.
   */
  function calcCompanies(u,s){
    if(!u)return [];
    if(u.rbac)return Object.keys(u.rbac.byCompany).filter(cid=>can(u,'menu.calculator',cid));
    const companies=visibleCompanyIds(u,(s??readState()).companies);
    if(chief(u))return companies;
    const grant=grants(u);
    const ids=Array.isArray(grant.calc)?grant.calc:[...(grant.companies||[]),u.companyId];
    return [...new Set(ids.filter(id=>companies.includes(id)))];
  }
  /** Mag deze gebruiker dit bedrijf zien? Niet toegewezen betekent: geen offertes en calculaties. */
  const assigned=(u,cid,s)=>!!u&&!!cid&&(u.rbac?can(u,'menu.offers',cid)||can(u,'menu.calculator',cid):calcCompanies(u,s).includes(cid));
  const projectAssigned=(u,cid,s)=>!!u&&!!cid&&(hasCompanyScope(u)?withinCompanyScope(u,cid):assigned(u,cid,s));
  function allowed(u,cid,task,s){
    if(!u||!cid||!withinCompanyScope(u,cid))return false;
    const route={aanvragen:'offers',calculeren:'calculator',verzenden:'offers',gunnen:'offers',plannen:'projects',melding:'dashboard'}[task];
    if(['aanvragen','calculeren'].includes(task)&&!moduleEnabled(cid,'ST')&&!moduleEnabled(cid,'DV'))return false;
    if(task==='plannen'&&!moduleEnabled(cid,'planning'))return false;
    if(u.rbac)return taskAllowed(u,cid,task);
    if(!hasRouteAccess(u,route))return false;
    if(chief(u))return true;
    if(!(task==='plannen'||task==='melding'?projectAssigned(u,cid,s):assigned(u,cid,s)))return false;
    const grant=grants(u);
    const roles=grant.roles||[u.role];
    // Is er bij Gebruikers een keuze vastgelegd, dan beslist die over calculeren;
    // anders blijft de oude regel gelden: werkrollen in het eigen bedrijf, en de extra bedrijven.
    if(task==='calculeren')return calcCompanies(u,s).includes(cid)&&(Array.isArray(grant.calc)||u.companyId!==cid||roles.some(role=>settings(cid).roles[role]?.includes('calculeren')));
    if(u.companyId!==cid)return false;
    return roles.some(role=>settings(cid).roles[role]?.includes(task));
  }
  /** Vastleggen voor welke bedrijven iemand mag calculeren (pagina Gebruikers). */
  function setCalcCompanies(user,ids){
    const known=visibleCompanyIds(user,readState().companies);
    const calc=[...new Set(ids.filter(id=>known.includes(id)))];
    const grant=grants(user);
    run('INSERT INTO steel_access VALUES(?,?) ON CONFLICT(user) DO UPDATE SET json=excluded.json',user.id,JSON.stringify({...grant,calc}));
    return calc;
  }
  function pruneCalcCompanies(user,visible){
    const grant=grants(user);
    if(Array.isArray(grant.calc))grant.calc=grant.calc.filter(cid=>visible.includes(cid));
    if(Array.isArray(grant.companies))grant.companies=grant.companies.filter(cid=>visible.includes(cid));
    if(Object.keys(grant).length)run('INSERT INTO steel_access VALUES(?,?) ON CONFLICT(user) DO UPDATE SET json=excluded.json',user.id,JSON.stringify(grant));
  }
  db.exec('CREATE TABLE IF NOT EXISTS steel_loss_choices(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT NOT NULL)');
  function lossChoices(s){
    const row=one('SELECT json FROM steel_loss_choices WHERE id=1');
    if(row)return JSON.parse(row.json);
    const lists=(s??readState()).companies.map(c=>settings(c.id).lossReasons);
    return [...new Set((lists.length?lists:[defaultSettings.lossReasons]).flat().filter(x=>x!=='Andere reden'))];
  }
  const canCalculate=(u,cid,s)=>allowed(u,cid,'calculeren',s);
  const identity=steelIdentity({db,readState,canCalculate,settings,fail});
  db.exec('CREATE TABLE IF NOT EXISTS steel_first_followup(id INTEGER PRIMARY KEY CHECK(id=1),aanbesteding INTEGER,opdracht INTEGER)');
  const firstFollowup=()=>one('SELECT aanbesteding,opdracht FROM steel_first_followup WHERE id=1')||{aanbesteding:null,opdracht:null};
  db.exec(`CREATE TABLE IF NOT EXISTS steel_upsell_settings(id INTEGER PRIMARY KEY CHECK(id=1),days INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS steel_dv_upsells(project TEXT PRIMARY KEY,offer TEXT NOT NULL UNIQUE)`);
  const upsellDays=()=>one('SELECT days FROM steel_upsell_settings WHERE id=1')?.days??14;
  const projectDay=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Europe/Amsterdam'});
  const numbers=offerNumbering({db,settings,fail});
  const preparations=preparationQueue(db,customerStore,fail,numbers);
  const access=steelRolesAccess({db,fail,projectHours});
  const attention=preparationAttention({db,readState,canCalculate,fail,now:ts});
  function preparationFollowUps(user,s,companies=s.companies){
    const names=new Map(s.users.map(member=>[member.id,member.name]));
    const rows=preparations.list(companies.filter(company=>canCalculate(user,company.id,s))).rows.filter(row=>row.followUp&&access.prepVisible(user,row))
      .map(({id,name,company,followUp,calculatorId,offerNumber})=>({id,name,company,followUp,calculator:names.get(calculatorId)||'',offerNumber}))
      .sort((a,b)=>a.followUp.localeCompare(b.followUp));
    return {today:projectDay.format(ts()),rows};
  }
  function offerMonitor(user, appState,{includeOffers=true}={}){
    if(!hasRouteAccess(user,'dashboard'))return undefined;
    const showOffers=includeOffers&&hasRouteAccess(user,'offers');
    const showPreparations=hasRouteAccess(user,'nieuw')&&hasRouteAccess(user,'calculator');
    if(!showOffers&&!showPreparations)return undefined;
    const companies=appState.companies.filter(c=>withinCompanyScope(user,c.id));
    const today=projectDay.format(ts());
    const amounts=()=>({count:0,cents:0,unpriced:0});
    const offerSummary=()=>({...amounts(),applicants:[],contactGroups:Object.fromEntries(
      ['overdue','today','week','later','undated'].map(key=>[key,{count:0,cents:0}]))});
    const backlog=()=>({count:0,overdue:[]});
    const byOfferType=make=>({ST:make(),DV:make()});
    const result={companies:companies.map(({id})=>({id,
      ...(showOffers?{offers:{...offerSummary(),byType:byOfferType(offerSummary)}}:{}),
      ...(showPreparations?{preparations:{...backlog(),byType:byOfferType(backlog)}}:{})
    }))};
    const byCompany=new Map(result.companies.map(row=>[row.id,row]));
    if(showOffers){
      const groups=new Map(companies.map(({id})=>[id,new Map()]));
      const leadNames=new Map(appState.leads.map(lead=>[lead.id,lead.organization]));
      const currentNames=new Map();
      const applicantNameKey=name=>name.normalize('NFKC').trim().toLocaleLowerCase('nl-NL').replace(/\s+/g,' ');
      const sortApplicants=(a,b)=>b.cents-a.cents||b.count-a.count||a.name.localeCompare(b.name,'nl');
      for(const row of query(`SELECT j.id,j.company,j.lead,o.kind,o.contact_date AS contactDate,coalesce(o.customer_ref,sc.customer_ref) AS customerRef,
        coalesce(nullif(o.customer,''),nullif(x.customer,'')) AS applicant,
        coalesce((SELECT ver.cents FROM steel_versions ver WHERE ver.job=j.id AND EXISTS
          (SELECT 1 FROM steel_mail m WHERE m.job=ver.job AND m.v=ver.v AND m.kind='offerte' AND m.status='aangeboden')
          ORDER BY ver.v DESC LIMIT 1),v.cents,o.manual_cents) AS cents
        FROM steel_jobs j LEFT JOIN steel_offer_details o ON o.job=j.id
        LEFT JOIN steel_versions v ON v.job=j.id AND v.v=j.version
        LEFT JOIN steel_sent_offers x ON x.job=j.id LEFT JOIN steel_sent_customer sc ON sc.calc=x.calc
        WHERE j.company IN (SELECT value FROM json_each(?)) AND j.won IS NULL
          AND NOT EXISTS (SELECT 1 FROM steel_offer_followup f WHERE f.job=j.id AND nullif(f.lossReason,'') IS NOT NULL)
          AND (EXISTS (SELECT 1 FROM steel_offer_followup f WHERE f.job=j.id AND f.restored=1)
            OR NOT EXISTS (SELECT 1 FROM steel_contacts c WHERE c.job=j.id)
            OR EXISTS (SELECT 1 FROM steel_contacts c WHERE c.job=j.id AND c.closed=0))`,JSON.stringify(companies.filter(c=>canWorkOffer(user,c.id,appState)).map(c=>c.id)))){
        if(user.rbac){
          if(!can(user,'menu.dashboard',row.company)||!access.visible(user,row,appState,'offers')||
            !can(access.financialUser(user,row,appState),'finance.sale',row.company))continue;
        }
        if(row.customerRef&&!currentNames.has(row.customerRef))currentNames.set(row.customerRef,customerStore.linkedName(row.customerRef));
        const name=currentNames.get(row.customerRef)||row.applicant||leadNames.get(row.lead)||'';
        const key=row.customerRef?'id:'+row.customerRef:'name:'+applicantNameKey(name);
        const applicants=groups.get(row.company);
        if(!applicants.has(key))applicants.set(key,{name:name||'Aanvrager onbekend',...amounts(),byType:byOfferType(amounts)});
        const applicant=applicants.get(key),offers=byCompany.get(row.company).offers;
        const group=offerContactGroup(row.contactDate,today);
        for(const target of [offers,offers.byType[row.kind]].filter(Boolean)){
          target.contactGroups[group].count++;
          target.contactGroups[group].cents+=row.cents??0;
        }
        for(const target of [offers,applicant,offers.byType[row.kind],applicant.byType[row.kind]].filter(Boolean)){
          target.count++;
          if(row.cents==null)target.unpriced++;
          else target.cents+=row.cents;
        }
      }
      for(const {id,offers} of result.companies){
        const applicants=groups.get(id),linkedByName=new Map();
        for(const [key,applicant] of applicants){
          if(!key.startsWith('id:'))continue;
          const label=applicantNameKey(applicant.name);
          linkedByName.set(label,linkedByName.has(label)?null:applicant);
        }
        for(const [label,linked] of linkedByName){
          const key='name:'+label, manual=applicants.get(key);
          if(!linked||!manual)continue;
          for(const field of ['count','cents','unpriced']){
            linked[field]+=manual[field];
            for(const kind of Object.keys(offers.byType))linked.byType[kind][field]+=manual.byType[kind][field];
          }
          applicants.delete(key);
        }
        const entries=[...applicants.values()];
        offers.applicants=entries.map(({name,count,cents,unpriced})=>({name,count,cents,unpriced})).sort(sortApplicants);
        for(const [kind,summary] of Object.entries(offers.byType)){
          summary.applicants=entries.filter(item=>item.byType[kind].count)
            .map(({name,byType})=>({name,...byType[kind]})).sort(sortApplicants);
        }
      }
    }
    if(showPreparations){
      const pending=pendingPreparation(db),at=ts();
      for(const prep of preparations.list(companies.filter(c=>chief(user)||canCalculate(user,c.id,appState))).rows){
        if(!access.prepVisible(user,prep)||!pending(prep))continue;
        const {id,company,kind,name,applicant,deadline,deadlineTime}=prep;
        const summary=byCompany.get(company).preparations;
        for(const group of [summary,summary.byType[kind]]){
          group.count++;
          if(deadline&&at>=deadlineAt(deadline,deadlineTime))group.overdue.push({id,kind,name,applicant,deadline,...(deadlineTime?{deadlineTime}:{})});
        }
      }
    }
    return result;
  }
  function controlekamerOfferNotes(user, companies, now, snapshot=readState()){
    const visible=companies.filter(company=>canWorkOffer(user,company.id,snapshot));
    const companyNames=new Map(visible.map(({id,name})=>[id,name]));
    const offers=query(`SELECT j.id,j.lead,j.name,j.company,j.created,o.kind AS offerType,o.sequence AS offerSequence,
        o.official_number AS offerNumber,coalesce(x.registered,j.created) AS registered
      FROM steel_jobs j LEFT JOIN steel_offer_details o ON o.job=j.id
      LEFT JOIN steel_sent_offers x ON x.job=j.id LEFT JOIN steel_offer_followup f ON f.job=j.id
      WHERE j.company IN (SELECT value FROM json_each(?)) AND j.won IS NULL
        AND ((nullif(f.lossReason,'') IS NOT NULL AND ?)
          OR (nullif(f.lossReason,'') IS NULL AND (f.restored=1
            OR NOT EXISTS (SELECT 1 FROM steel_contacts c WHERE c.job=j.id)
            OR EXISTS (SELECT 1 FROM steel_contacts c WHERE c.job=j.id AND c.closed=0))))`,
      JSON.stringify([...companyNames.keys()]),Number(hasRouteAccess(user,'archive')));
    const state=user.rbac?snapshot:null;
    const allowedOffers=offers.filter(job=>!user.rbac||can(user,'menu.dashboard',job.company)&&access.visible(user,job,state,'offers'));
    return history.recent(allowedOffers.map(job=>({...job,ownCompany:companyNames.get(job.company),number:offerRow(job).number})),now);
  }
  function createDvUpsell(project,at,recipient=''){
    const source=one(`SELECT j.name,j.company,j.lead,o.customer_ref,o.customer,x.customer AS imported,
      sc.customer_ref AS crmCustomer,sc.contact_ref AS crmContact,sc.contact_name AS crmName,
      f.contactName,f.phone,f.email FROM steel_jobs j JOIN steel_offer_details o ON o.job=j.id
      LEFT JOIN steel_sent_offers x ON x.job=j.id LEFT JOIN steel_sent_customer sc ON sc.calc=x.calc
      LEFT JOIN steel_offer_followup f ON f.job=j.id WHERE j.id=? AND o.kind='ST'`,project);
    if(!source||!moduleEnabled(source.company,'DV'))return;
    const offer=randomUUID();
    if(!run('INSERT OR IGNORE INTO steel_dv_upsells(project,offer) VALUES(?,?)',project,offer).changes)return;
    const date=new Date(Date.parse(projectDay.format(at))+upsellDays()*86400000).toISOString().slice(0,10);
    const name=source.customer||source.imported||readState().leads.find(l=>l.id===source.lead)?.organization||'';
    let ref=source.customer_ref||source.crmCustomer;
    if(!ref&&name){
      const matches=customerStore.list().customers.filter(c=>c.values.name.trim().toLowerCase()===name.trim().toLowerCase());
      if(matches.length===1)ref=matches[0].id;
    }
    const companyName=customerStore.linkedName(ref);
    let contact={name:source.contactName||'',phone:source.phone||'',email:source.email||''};
    const sameSource=!source.customer_ref||source.customer_ref===source.crmCustomer;
    if(recipient&&contact.email.toLowerCase()!==recipient.toLowerCase())contact={name:'',phone:'',email:recipient};
    if(!contact.name||!contact.phone||!contact.email){
      const people=companyName?customerStore.details(ref).contacts:[];
      const wantedName=contact.name||(sameSource?source.crmName:'');
      const matches=contact.email?people.filter(p=>p.values.email?.toLowerCase()===contact.email.toLowerCase()):
        wantedName?people.filter(p=>[p.values.firstName,p.values.lastName].filter(Boolean).join(' ').toLowerCase()===wantedName.toLowerCase()):people;
      const byId=!contact.name&&!contact.email&&sameSource&&people.find(p=>p.id===source.crmContact);
      const person=(byId||(matches.length===1?matches[0]:null))?.values;
      contact.name||=person?[person.firstName,person.lastName].filter(Boolean).join(' '):(!recipient&&wantedName)||'';
      contact.phone||=person?.phone||'';contact.email||=person?.email||'';
    }
    run('INSERT INTO steel_jobs(id,company,lead,name,created) VALUES(?,?,NULL,?,?)',offer,source.company,source.name,at);
    numbers.assign(offer,source.company,'DV',at);
    run("UPDATE steel_offer_details SET kind='DV',manual_cents=0,customer=?,customer_ref=?,contact_date=?,request_type='opdracht' WHERE job=?",
      companyName||name,companyName?ref:null,date,offer);
    run('INSERT INTO steel_offer_followup(job,contactName,phone,email,note) VALUES(?,?,?,?,?)',offer,contact.name,contact.phone,contact.email,'Bel de contactpersoon van het ST-project om doorvoeringen aan te bieden.');
    run('INSERT INTO steel_events(job,at,actor,event) VALUES(?,?,?,?)',offer,at,'Dashboard','DV-upsell aangemaakt bij acceptatie van het ST-project');
  }
  db.exec(`CREATE TABLE IF NOT EXISTS steel_calculator_mail_pending(
    id INTEGER PRIMARY KEY,company TEXT NOT NULL,calc INTEGER NOT NULL,recipient TEXT NOT NULL,sender TEXT NOT NULL,
    actor TEXT NOT NULL,at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS steel_calculator_mail_pending_lookup ON steel_calculator_mail_pending(company,calc);`);
  function attachCalculatorMail(company,calc,job){
    run(`INSERT INTO steel_events(job,at,actor,event,email)
      SELECT ?,at,actor,'Offerte per e-mail verstuurd vanaf '||sender,recipient
      FROM steel_calculator_mail_pending WHERE company=? AND calc=? ORDER BY id`,job,company,calc);
    run('DELETE FROM steel_calculator_mail_pending WHERE company=? AND calc=?',company,calc);
  }
  const sentOffers=sentOfferImport({db,transaction,settings,readState,transport,fail,firstFollowup,createDvUpsell,preparations,numbers,attachCalculatorMail});
  const need=(u,cid,task)=>{if(!allowed(u,cid,task))fail(403,'Deze handeling is voor dit bedrijf niet toegestaan.');};
  db.exec("CREATE INDEX IF NOT EXISTS steel_loss_event_dates ON steel_events(job,at) WHERE event GLOB 'Niet gekregen · *'");
  function event(job,u,action,to=''){run('INSERT INTO steel_events(job,at,actor,event,email) VALUES(?,?,?,?,?)',job,ts(),u.name,action,to);}
  function context(u,cid,route){
    if(u.rbac)return access.need(u,cid,'menu.'+route);
    if(!chief(u)&&cid!==u.companyId||!hasRouteAccess(u,route)||route==='offers'&&!assigned(u,cid))fail(403,'Geen toegang tot dit bedrijfsdossier.');
  }
  const number=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
  function text(v,n){if(typeof v!=='string'||!v.trim()||v.trim().length>n)fail(400,'Controleer de ingevulde tekst.');return v.trim();}
  function projectInfoVersion(job){
    return createHash('sha256').update(JSON.stringify([
      one('SELECT * FROM steel_project_info WHERE job=?',job)||null,
      one('SELECT * FROM steel_project_sites WHERE job=?',job)||null,
      one('SELECT * FROM steel_project_status WHERE job=?',job)||null
    ])).digest('hex');
  }
  async function projectSite(p){
    const address=['street','number','zip','city'].map(key=>text(p[key],180));
    let lat=p.lat,lng=p.lng;
    if(!Number.isFinite(lat)||!Number.isFinite(lng)){
      const lookup=await geocode({role:'admin'},{query:address.join(' ')});
      const normalized=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]/g,'');
      const matches=lookup.results.filter(row=>normalized(row.zip)===normalized(address[2])&&normalized(row.number)===normalized(address[1]));
      if(matches.length!==1)fail(400,'Het werkadres kon niet eenduidig worden gevonden. Controleer het adres of vul de coördinaten in.');
      ({lat,lng}=matches[0]);
    }
    if(Math.abs(lat)>90||Math.abs(lng)>180)fail(400,'Vul geldige coördinaten in.');
    return [...address,lat,lng];
  }
  function offerAmount(value){
    const rawAmount=value==null?'':String(value).trim();
    const amount=/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(rawAmount)
      ?rawAmount.replaceAll('.','').replace(',','.')
      :rawAmount.replace(',','.');
    if(amount&&!/^\d{1,9}(?:\.\d{1,2})?$/.test(amount))fail(400,'Vul een geldig offertebedrag in.');
    return amount?Math.round(Number(amount)*100):null;
  }
  const offerMoney=cents=>cents==null?'geen bedrag':(cents/100).toLocaleString('nl-NL',{style:'currency',currency:'EUR'});
  function updateManualAmount(job,u,cents,original){
    const current=one('SELECT manual_cents FROM steel_offer_details WHERE job=?',job).manual_cents;
    if(String(current??'')!==original)fail(409,'Het offertebedrag is intussen gewijzigd. Open de offerte opnieuw.');
    if(current===cents)return null;
    const entry={at:ts(),actor:u.name,event:'Offertebedrag gewijzigd naar '+offerMoney(cents)+' · was '+offerMoney(current)};
    run('UPDATE steel_offer_details SET manual_cents=? WHERE job=?',cents,job);
    run('INSERT INTO steel_events(job,at,actor,event) VALUES(?,?,?,?)',job,entry.at,entry.actor,entry.event);
    return entry;
  }
  function offerDetails(p){
    const contactDate=p.contactDate||null, executionWeek=p.executionWeek||null;
    const priority=p.priority||null, requestType=p.requestType||null;
    if(contactDate!==null&&(!/^\d{4}-\d{2}-\d{2}$/.test(contactDate)||!Number.isFinite(Date.parse(contactDate))||
      new Date(contactDate).toISOString().slice(0,10)!==contactDate))fail(400,'Vul een geldige contactdatum in.');
    if(executionWeek!==null){
      const week=/^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/.exec(executionWeek);
      if(!week)fail(400,'Vul een geldige uitvoerweek in.');
      const january1=new Date(week[1]+'-01-01').getUTCDay(),december31=new Date(week[1]+'-12-31').getUTCDay();
      if(week[2]==='53'&&january1!==4&&december31!==4)fail(400,'Dit jaar heeft geen week 53.');
    }
    if(![null,'laag','gemiddeld','hoog'].includes(priority))fail(400,'Kies een geldige kans.');
    if(![null,'aanbesteding','opdracht'].includes(requestType))fail(400,'Kies Aanbesteding of Opdracht.');
    return {
      officialNumber:p.offerNumber?text(p.offerNumber,80):null,
      customer:p.customer?text(p.customer,180):null,contactDate,executionWeek,priority,requestType,
      manualCents:offerAmount(p.manualAmount)
    };
  }
  function useOfferCustomer(u,p,details,previous=null){
    let ref=previous;
    if(Object.hasOwn(p,'customerId')){
      access.need(u,p.company,'menu.customers');
      if(!hasRouteAccess(u,'customers'))fail(403,'Je hebt geen toegang tot het klantenbestand.');
      ref=p.customerId||null;
      if(ref!==null&&typeof ref!=='string')fail(400,'Kies een geldige klant.');
    }
    if(ref){
      const currentName=customerStore.linkedName(ref);
      if(!currentName && ref!==previous)fail(400,'Deze klant staat niet meer in het klantenbestand.');
      if(currentName)details.customer=currentName;
    }
    return ref;
  }
  function saveOfferDetails(job,kind,details,hasVersion=false,customerRef=null){
    run(`UPDATE steel_offer_details SET kind=?,official_number=?,customer=?,customer_ref=?,contact_date=?,execution_week=?,priority=?,request_type=?,
      manual_cents=CASE WHEN ? THEN manual_cents ELSE ? END WHERE job=?`,
      kind,details.officialNumber,details.customer,customerRef,details.contactDate,details.executionWeek,details.priority,details.requestType,
      hasVersion?1:0,details.manualCents,job);
  }
  async function remote(session,cid,purpose,project=0,job=null){
    const code=identity.issue(session,cid,purpose,project,job);
    if(transport)return transport({code,purpose,exchange:identity.exchange});
    const response=await fetch(calculator+'/api/dashboard/data',{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({code,purpose}),signal:AbortSignal.timeout(60000)});
    if(!response.ok){const e=await response.json().catch(()=>({}));fail(response.status>=500?503:response.status,e.error||'De Calculator kon dit verzoek niet verwerken.');}
    return response.json();
  }
  async function ensureCalculatorCompany(session,cid){
    if(settings(cid).nativeId)return;
    const key=one('SELECT profile FROM steel_profile_recovery WHERE company=?',cid)?.profile;
    const pending=()=>key&&one('SELECT 1 FROM steel_profile_recovery WHERE profile=? AND company=?',key,cid);
    const matches=()=>{
      const s=readState(),candidates=s.companies.filter(c=>profileKey(c.name)===key);
      return candidates.length===1&&candidates[0].id===cid&&!(s.archivedCompanies||[]).some(c=>profileKey(c.name)===key);
    };
    const manual=()=>fail(409,'De hoofdbeheerder kan onder Beheer → Instellingen → Staaltraject het Calculator-bedrijf kiezen.');
    if(!pending()||!matches())manual();
    const profile=await remote(session,cid,key==='flameguard'?'resolve-flameguard':'resolve-profile');
    transaction(()=>{
      const cfg=settings(cid);
      if(cfg.nativeId)return;
      if(!pending()||!matches()||!Number.isSafeInteger(profile?.id)||profile.id<=0||one('SELECT 1 FROM steel_settings WHERE native_id=? AND company<>?',profile.id,cid))manual();
      if(!one('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?',session.token_hash,ts()))fail(401,'De dashboardaanmelding is verlopen.');
      need(readState().users.find(u=>u.id===session.user.id&&u.status==='actief'),cid,'calculeren');
      cfg.nativeId=profile.id;
      run('INSERT INTO steel_settings(company,native_id,json) VALUES(?,?,?) ON CONFLICT(company) DO UPDATE SET native_id=excluded.native_id,json=excluded.json',cid,profile.id,JSON.stringify(cfg));
      run('UPDATE steel_profile_recovery SET company=NULL WHERE company=?',cid);
    });
  }
  function minutes(cid,jid){return hours(cid).used(jid);}
  // Wie een offertedossier mag zien, mag de gewone dossieracties ook uitvoeren.
  // Menutoegang én de bestaande bedrijfsselectie blijven verplicht.
  const canWorkOffer=(u,cid,s)=>u.rbac?can(u,'menu.offers',cid):hasRouteAccess(u,'offers')&&assigned(u,cid,s)&&(chief(u)||u.companyId===cid||hasCompanyScope(u));
  const needOfferAccess=(u,cid)=>{if(!canWorkOffer(u,cid))fail(403,'Geen toegang tot deze offerte.');};
  const managesOffer=(u,cid,s)=>canWorkOffer(u,cid,s)&&(u.rbac?can(u,'offers.edit',cid)&&(can(u,'admin.offers',cid)||can(u,'finance.sale',cid)):chief(u)||u.role==='bedrijfsbeheerder');
  function manualOffer(j){
    return !j.version&&!one(`SELECT 1 FROM steel_sent_offers WHERE job=?
      UNION ALL SELECT 1 FROM steel_versions WHERE job=?
      UNION ALL SELECT 1 FROM steel_dv_upsells WHERE offer=? LIMIT 1`,j.id,j.id,j.id);
  }
  function offerClosed(j){
    const followup=one('SELECT lossReason,restored FROM steel_offer_followup WHERE job=?',j.id);
    return !!(j.won||followup?.lossReason||!followup?.restored&&one(`SELECT 1 FROM steel_contacts WHERE job=?
      AND NOT EXISTS(SELECT 1 FROM steel_contacts WHERE job=? AND closed=0) LIMIT 1`,j.id,j.id));
  }
  function movableOffer(j){
    return !j.won&&!j.lead&&!j.version&&!one(`SELECT 1 FROM steel_sent_offers WHERE job=?
      UNION ALL SELECT 1 FROM calculation_preparations WHERE offerId=?
      UNION ALL SELECT 1 FROM steel_dv_upsells WHERE offer=? OR project=?
      UNION ALL SELECT 1 FROM steel_mail WHERE job=? LIMIT 1`,j.id,j.id,j.id,j.id,j.id);
  }
  function steelReports(u,s,companies=s.companies){
    const reports=[];
    if(hasRouteAccess(u,'dashboard')&&hasRouteAccess(u,'reports')){
      for(const company of companies.filter(c=>assigned(u,c.id,s)&&(chief(u)||c.id===u.companyId||hasCompanyScope(u)))){
        if(u.rbac&&(!can(u,'menu.reports',company.id)||!can(u,'menu.dashboard',company.id)||!can(u,'menu.offers',company.id)||scopeFor(u,'offers',company.id)==='own'||scopeFor(u,'leads',company.id)==='own'))continue;
        const rows=query(`SELECT j.lead,j.won,x.calc AS sentCalc,
          (SELECT v.cents FROM steel_versions v WHERE v.job=j.id AND (v.v=x.version OR EXISTS
            (SELECT 1 FROM steel_mail m WHERE m.job=v.job AND m.v=v.v AND m.kind='offerte' AND m.status='aangeboden'))
            ORDER BY v.v DESC LIMIT 1) AS issuedCents,
          (EXISTS (SELECT 1 FROM steel_offer_followup f WHERE f.job=j.id AND f.restored=1)
           OR EXISTS (SELECT 1 FROM steel_contacts c WHERE c.job=j.id AND c.closed=0)
           OR (x.calc IS NOT NULL AND NOT EXISTS (SELECT 1 FROM steel_contacts c WHERE c.job=j.id))) AND NOT EXISTS (SELECT 1 FROM steel_offer_followup f WHERE f.job=j.id AND f.lossReason IS NOT NULL) AS hasOpenBid
          FROM steel_jobs j LEFT JOIN steel_sent_offers x ON x.job=j.id WHERE j.company=?`,company.id);
        const processed=new Set(rows.map(j=>j.lead).filter(Boolean));
        for(const call of s.callLog)if(call.companyId===company.id)processed.add(call.leadId);
        for(const [lead,w] of Object.entries(s.workspaces[company.id]||{})){
          if(w.ownerId||w.calls?.length||w.notes?.length||w.callbacks?.length||w.commitment||w.calculation||w.status&&w.status!==company.columns[0]?.id)processed.add(lead);
        }
        const sent=rows.filter(j=>j.issuedCents!=null||j.sentCalc),open=sent.filter(j=>!j.won&&j.hasOpenBid);
        const won=sent.filter(j=>j.won).length;
        reports.push({company:company.id,processed:processed.size,sent:sent.length,open:open.length,
          ...(sent.some(j=>!j.lead)?{sentFromLeads:sent.filter(j=>j.lead).length}:{}),
          openCents:u.rbac&&(!can(u,'finance.sale',company.id)||scopeFor(u,'finance',company.id)==='own')?null:open.reduce((n,j)=>n+(j.issuedCents||0),0),won,decided:sent.length-open.length});
      }
    }
    return reports;
  }
  // De lijst heeft geen offertedossiers, mailhistorie of rapportages nodig.
  // Eén selectie voor alle toegestane bedrijven, met dezelfde rechten als het detail.
  function projectList(u,s,counts=null){
    if(!hasRouteAccess(u,'projects'))fail(403,'Geen toegang tot projecten.');
    const companies=s.companies.filter(c=>control.canOpen(u,c.id,s)).map(({id,name})=>({
      id,name,allowed:allowed(u,id,'plannen',s)?['plannen']:[]
    }));
    const ids=companies.map(c=>c.id);
    if(!ids.length)return {companies,jobs:[]};
    const now=Date.now();
    if(counts&&hasRouteAccess(u,'waiting-orders')){
      const waiting=query(`SELECT j.id,j.lead,j.company,j.won FROM steel_jobs j JOIN steel_project_status ps ON ps.job=j.id
        WHERE j.won IS NOT NULL AND ps.status='Wachten op order' AND j.company IN (SELECT value FROM json_each(?))`,JSON.stringify(ids));
      counts.waiting=waiting.filter(j=>(!u.rbac||can(u,'menu.waiting-orders',j.company))&&access.visible(u,j,s,'projects')).length;
    }
    const sales=new Set(ids.filter(id=>canWorkOffer(u,id,s)));
    const jobs=[],planned=new Map();
    let leads;
    const rows=query(`SELECT j.id,j.company,j.lead,j.won,j.winner,j.planned,
        coalesce(i.name,j.name) AS name,i.customer AS projectCustomer,i.number AS projectNumber,
        ps.status AS projectStatus,a.cents AS acceptedCents,
        coalesce(json_extract(pc.data,'$.baseline.minutes'),v.minutes) AS minutes,
        site.street,site.number,site.zip,site.city,site.lat,site.lng,
        o.customer_ref AS customerRef,o.customer AS offerCustomer,x.customer AS sentCustomer
      FROM steel_jobs j
      LEFT JOIN steel_project_info i ON i.job=j.id
      LEFT JOIN steel_project_status ps ON ps.job=j.id
      LEFT JOIN steel_accepted_offers a ON a.job=j.id
      LEFT JOIN steel_project_control pc ON pc.job=j.id
      LEFT JOIN steel_versions v ON v.job=j.id AND v.v=j.version
      LEFT JOIN steel_project_sites site ON site.job=j.id
      LEFT JOIN steel_offer_details o ON o.job=j.id
      LEFT JOIN steel_sent_offers x ON x.job=j.id
      WHERE j.won IS NOT NULL AND j.won<>0 AND ps.status IS NOT 'Wachten op order'
        AND j.company IN (SELECT value FROM json_each(?))
      ORDER BY j.created DESC`,JSON.stringify(ids));
    for(const row of rows){
      if(!access.visible(u,row,s,'projects'))continue;
      const {lead,projectCustomer,customerRef,offerCustomer,sentCustomer,...job}=row;
      if(projectCustomer!=null)job.customer=projectCustomer;
      else if(sales.has(job.company)&&access.visible(u,row,s,'offers')){
        job.customer=customerStore.linkedName(customerRef)||offerCustomer||sentCustomer||
          (lead&&(leads??=new Map(s.leads.map(l=>[l.id,l.organization]))).get(lead))||'';
      }
      job.used=0;
      const viewer=access.financialUser(u,row,s);
      restrictJob(viewer,job);
      job.summary=control.summary(row,s,viewer,now);
      if(job.planned&&Object.hasOwn(job,'used')){
        if(!planned.has(job.company))planned.set(job.company,[]);
        planned.get(job.company).push(job);
      }
      jobs.push(job);
    }
    for(const [cid,list] of planned){
      const store=hours(cid),totals=store.usedByProject?.(list.map(j=>j.id));
      for(const job of list)job.used=totals?(totals.get(job.id)??0):store.used(job.id);
    }
    return {companies,jobs};
  }

  function state(u,view='',s=readState(),panel=''){
    // Reuse only this request's state. Only the admin panels can skip all job data.
    const setup=panel==='settings'||panel==='offer-settings';
    const orders=panel==='waiting-orders';
    const offers=panel==='offers'||panel==='archive';
    const reasons=lossChoices(s);
    const admin=!u.rbac&&isNavigationAdmin(u)&&hasRouteAccess(u,'settings');
    // Alleen bedrijven waarvoor deze gebruiker mag calculeren; de rest blijft verborgen.
    const configs=s.companies.filter(c=>u.rbac?
      view==='offers'||view==='archive'?can(u,'menu.offers',c.id):assigned(u,c.id,s)||can(u,'menu.projects',c.id)||can(u,'menu.offer-settings',c.id):
      assigned(u,c.id,s)||view!=='offers'&&hasRouteAccess(u,'projects')&&(projectAssigned(u,c.id,s)||u.role==='bedrijfsbeheerder'&&u.companyId===c.id)).map(c=>{
      const cfg=settings(c.id),own=chief(u)||u.companyId===c.id||hasCompanyScope(u)&&withinCompanyScope(u,c.id);
      return {id:c.id,name:c.name,lossReasons:reasons,...(u.rbac?{
        canCreateOffer:can(u,'menu.offers',c.id)&&can(u,'offers.create',c.id),
        canPrice:can(u,'finance.sale',c.id),canCallback:can(u,'offers.callback',c.id),canChance:can(u,'offers.chance',c.id)
      }:{}),allowed:tasks.filter(t=>allowed(u,c.id,t,s)),mapped:!!cfg.nativeId,...(own?{threshold:cfg.threshold,sender:cfg.sender}:{}),...(admin?{config:cfg}:{})};
    });
    const jobs=[], sourceJobs=new Map(), leads=setup?null:new Map(s.leads.map(lead=>[lead.id,lead]));
    const userNames=new Map(s.users.map(user=>[user.id,user.name]));
    for(const c of setup?[]:configs){
      const own=!!u.rbac||chief(u)||u.companyId===c.id||hasCompanyScope(u)&&withinCompanyScope(u,c.id);
      const companySales=own&&canWorkOffer(u,c.id,s),companyProject=own&&hasRouteAccess(u,'projects'),companyAlert=allowed(u,c.id,'melding',s);
      const companyCalc=canCalculate(u,c.id,s),manage=managesOffer(u,c.id,s);
      if(!companySales&&(offers||!companyProject&&!companyAlert&&!companyCalc))continue;
      for(const row of query(`SELECT j.*,(SELECT status FROM steel_project_status WHERE job=j.id) AS projectStatus,site.street,site.number,site.zip,site.city,site.lat,site.lng,pd.start_date AS projectStart,pd.end_date AS projectEnd,(SELECT project FROM steel_dv_upsells WHERE offer=j.id) AS upsellProject,(SELECT a.cents FROM steel_accepted_offers a WHERE a.job=j.id) AS acceptedCents,v.created AS offerCreated,v.cents,
        coalesce((SELECT json_extract(pc.data,'$.baseline.minutes') FROM steel_project_control pc WHERE pc.job=j.id),v.minutes) AS minutes,coalesce(v.calc,x.calc) AS calc,
        (SELECT p.calculatorId FROM calculation_preparations p WHERE p.offerId=j.id AND p.company=j.company) AS assignedCalculator,
        x.calculator_name AS sentCalculator,x.calc AS sentCalc,x.moved AS movedAt,x.registered AS registeredAt,x.customer,x.version AS sentVersion,(SELECT cents FROM steel_versions WHERE job=j.id AND v=x.version) AS sentAmountCents,
        sc.customer_ref AS sourceCustomerRef,sc.contact_ref AS sourceContactRef,sc.contact_name AS sourceContactName,
        o.sequence AS offerSequence,o.kind AS offerType,o.official_number AS offerNumber,o.customer AS offerCustomer,o.customer_ref AS customerRef,o.contact_date AS contactDate,
        o.execution_week AS executionWeek,o.priority AS offerPriority,o.request_type AS requestType,o.manual_cents AS manualAmountCents
        FROM steel_jobs j LEFT JOIN steel_project_sites site ON site.job=j.id LEFT JOIN steel_project_dates pd ON pd.job=j.id LEFT JOIN steel_versions v ON v.job=j.id AND v.v=j.version LEFT JOIN steel_sent_offers x ON x.job=j.id
        LEFT JOIN steel_sent_customer sc ON sc.calc=x.calc LEFT JOIN steel_offer_details o ON o.job=j.id WHERE j.company=? ORDER BY j.created DESC`,c.id)){
        if(orders&&(!row.won||row.projectStatus!=='Wachten op order'))continue;
        const sales=companySales&&access.visible(u,row,s,'offers');
        if(offers&&!sales)continue;
        const project=companyProject&&access.visible(u,row,s,'projects');
        const showAlert=companyAlert&&(!u.rbac||project);
        const calculate=(!u.rbac||!!row.calc)&&companyCalc&&access.visible(u,row,s,'calculator');
        if(!sales&&!calculate&&(!row.won||!project&&!showAlert))continue;
        if(u.rbac)sourceJobs.set(row.id,row);
        if(!own){if(row.lead)jobs.push({id:row.id,name:row.name,company:c.id,version:row.version,calc:row.calc});continue;}
        const used=row.planned?minutes(c.id,row.id):0;
        const over=!!(row.planned&&row.minutes>0&&used*100>=row.minutes*c.threshold);
        if(!over)run('DELETE FROM steel_alerts WHERE job=?',row.id);
        const handled=over?one('SELECT handled,note FROM steel_alerts WHERE job=?',row.id):null;
        if(!sales&&!calculate){
          if(row.won&&(project||showAlert&&over))jobs.push({...(project?{acceptedCents:row.acceptedCents,winner:row.winner,offerType:row.offerType,executionWeek:row.executionWeek,projectStart:row.projectStart,projectEnd:row.projectEnd,projectStatus:row.projectStatus,street:row.street,number:row.number,zip:row.zip,city:row.city,lat:row.lat,lng:row.lng}:{}),id:row.id,name:row.name,company:c.id,won:row.won,planned:row.planned,minutes:row.minutes,used,alert:showAlert&&over,handled:handled?.handled||null});
          continue;
        }
        if(!sales){
          jobs.push({id:row.id,name:row.name,company:c.id,version:row.version,calc:row.calc,cents:row.cents,minutes:row.minutes,won:row.won,...(project?{acceptedCents:row.acceptedCents,winner:row.winner,offerType:row.offerType,executionWeek:row.executionWeek,projectStart:row.projectStart,projectEnd:row.projectEnd,projectStatus:row.projectStatus,street:row.street,number:row.number,zip:row.zip,city:row.city,lat:row.lat,lng:row.lng}:{}),...(project||showAlert?{used,planned:row.planned,alert:showAlert&&over,handled:handled?.handled||null}:{})});
          continue;
        }
        const contacts=query('SELECT * FROM steel_contacts WHERE job=? ORDER BY email',row.id);
        const deliveries=query('SELECT id,v,email,kind,status,created,error FROM steel_mail WHERE job=? ORDER BY created DESC',row.id);
        const issued=!!one("SELECT 1 FROM steel_mail WHERE job=? AND kind='offerte' AND status='aangeboden' LIMIT 1",row.id);
        const issuedVersion=one("SELECT v.cents,v.v FROM steel_versions v WHERE v.job=? AND EXISTS (SELECT 1 FROM steel_mail m WHERE m.job=v.job AND m.v=v.v AND m.kind='offerte' AND m.status='aangeboden') ORDER BY v.v DESC LIMIT 1",row.id);
        const customer=customerStore.linkedName(row.customerRef)||row.offerCustomer||row.customer||leads.get(row.lead)?.organization||'';
        const followup=one(`SELECT contactName,phone,email,note,lossReason,lossDetail,contactRole,restored,
          (SELECT MAX(at) FROM steel_events WHERE job=f.job AND (event GLOB 'Niet gekregen · *' OR event GLOB 'Bellijst — do-not-call:*' OR event GLOB 'Bellijst — no-interest:*')) AS lostAt
          FROM steel_offer_followup f WHERE job=?`,row.id)||{};
        const manual=manualOffer(row);
        const {assignedCalculator,sentCalculator,...offer}=row;
        const offerMail=offerMailSender(c.id,row.offerType,u.id);
        const calculatorName=userNames.get(assignedCalculator)||sentCalculator||null;
        jobs.push({...offer,...followup,calculatorName,...(offerMail?{mailFrom:offerMail.sender?.email||'',mailBlocked:offerMail.error||''}:{}),canAcceptManual:manual&&['ST','DV'].includes(row.offerType),uploadedOffer:one('SELECT name FROM steel_uploaded_offers WHERE job=?',row.id)?.name,canWorkOffer:sales,canFollowOffer:sales,canManageOffer:manage,canEditAmount:sales&&manual,canMoveOffer:manage&&(!u.rbac||can(u,'admin.offers',c.id))&&movableOffer(row),ownCompany:c.name,sourceCustomerRef:hasRouteAccess(u,'customers')?row.sourceCustomerRef:null,sourceContactRef:hasRouteAccess(u,'customers')?row.sourceContactRef:null,customerRef:hasRouteAccess(u,'customers')?row.customerRef:null,customer,used,alert:showAlert&&over,handled:handled?.handled||null,contacts,deliveries,issued:issued||!!row.sentCalc,issuedCents:issuedVersion?.cents??(row.sentVersion===row.version?row.cents:null),closed:!!followup.lossReason||!followup.restored&&contacts.length>0&&contacts.every(x=>x.closed),events:query('SELECT at,actor,event,email FROM steel_events WHERE job=? ORDER BY id DESC LIMIT 60',row.id)});
      }
    }
    for(const job of jobs){
      const source=sourceJobs.get(job.id)||job;
      restrictJob(access.financialUser(u,source,s),job);
      if(!job.won)continue;
      if(u.rbac&&!access.visible(u,source,s,'projects')){
        for(const field of ['projectStatus','street','number','zip','city','lat','lng','projectStart','projectEnd','planned','used','acceptedCents','minutes','alert','handled','winner'])delete job[field];
        job.canViewProject=false;
        continue;
      }
      const info=one('SELECT * FROM steel_project_info WHERE job=?',job.id);
      if(info)Object.assign(job,{name:info.name,customer:info.customer,projectNumber:info.number,projectDescription:info.description});
    }
    // The order screen shows the project count, without loading every project's details.
    const counts={};
    if(orders&&hasRouteAccess(u,'projects')){
      const ids=s.companies.filter(c=>control.canOpen(u,c.id,s)).map(c=>c.id);
      counts.projects=query(`SELECT j.id,j.lead,j.company,j.won FROM steel_jobs j
        LEFT JOIN steel_project_status ps ON ps.job=j.id
        WHERE j.won IS NOT NULL AND j.won<>0 AND ps.status IS NOT 'Wachten op order'
          AND j.company IN (SELECT value FROM json_each(?))`,JSON.stringify(ids))
        .filter(row=>access.visible(u,row,s,'projects')).length;
    }
    const reports=panel?[]:steelReports(u,s);
    const workers=panel?[]:s.companies.filter(c=>allowed(u,c.id,'plannen',s)&&(!u.rbac||can(u,'projects.staff',c.id))).flatMap(c=>
      hoursMembers(s.users,c.id).filter(a=>a.status==='actief'&&a.urenRole==='worker'&&hasRouteAccess(a,'uren')).map(a=>({id:a.id,name:a.name,company:c.id})));
    return {companies:configs,jobs,reports,admin,workers,...(orders?{counts}:{}),...((!panel||panel==='offer-settings')&&hasRouteAccess(u,'offer-settings')?{lossChoices:reasons,firstFollowup:firstFollowup(),upsellDays:upsellDays(),mailCompanies:s.companies.filter(c=>u.rbac?can(u,'menu.offer-settings',c.id):withinCompanyScope(u,c.id)&&(chief(u)||c.id===u.companyId)).map(c=>({id:c.id,name:c.name,imageKeys:images.refs(c.id),series:numbers.forCompany(c.id),fallbackSender:(mail.graphReady?.()??mail.ready())?settings(c.id).sender:'',sender:senderFor(c.id)?.email||'',emailRouting:emailSettings.resolve(c.id,'ST')!==null,profile:profile(c.id)})),
      ...(isNavigationAdmin(u)?{senders:senders?.list()??[]}:{}),mailSetup:{service:mail.serviceReady?.()??false,graph:mail.graphReady?.()??mail.ready(),secrets:senders?.ready()??false}}:{}),mailReady:mail.ready(),...((!panel||offers)&&hasRouteAccess(u,'offers')?{offerSyncDelayed:sentOffers.failed(),...(!u.rbac&&chief(u)&&!hasCompanyScope(u)?{pendingOffers:sentOffers.pending()}:{})}:{}),...(admin&&(!panel||setup)?{users:s.users.filter(x=>x.status==='actief'&&!x.rbac).map(x=>({id:x.id,name:x.name,company:x.companyId,role:x.role,...grants(x)}))}:{})};
  }
  function template(s,job,company){return s.replaceAll('{project}',()=>job.name).replaceAll('{bedrijf}',()=>company.name);}
  /**
   * Welke afzender hoort bij dit bericht? Eerst het afzenderprofiel van de
   * gebruiker of het bedrijf; is dat er niet, dan het oude adres uit de
   * bedrijfsinstellingen via Microsoft 365.
   */
  function senderFor(companyId,userId=''){
    const profiel=senders?.resolve({companyId,userId})||null;
    if(profiel)return {id:profiel.id,email:profiel.email};
    const cfg=settings(companyId);
    return cfg.sender&&(mail.graphReady?.()??mail.ready())?{id:'',email:cfg.sender}:null;
  }
  function offerMailSender(company,kind,userId=''){
    const selected=emailSettings.resolve(company,kind);
    if(selected)return selected;
    const sender=senderFor(company,userId);
    return sender?{sender}:{error:'Stel een afzender in bij Beheer → Instellingen → E-mail.'};
  }
  function emailAdministration(actor,input,s){
    if((!actor.rbac&&!isNavigationAdmin(actor))||!hasRouteAccess(actor,'settings'))fail(403,'Alleen hoofdbeheer kan e-mail instellen.');
    const companies=(s??readState()).companies.filter(company=>actor.rbac?can(actor,'admin.email',company.id)&&can(actor,'menu.settings',company.id):withinCompanyScope(actor,company.id));
    const view=company=>{
      const config=emailSettings.view(company);
      return {...config,legacy:config.legacy||!config.version&&!!senderFor(company)};
    };
    if(!input)return {
      types:emailTrajectories,providers:emailSettings.providers(),testTo:actor.email,
      companies:companies.map(({id,name})=>({id,name,...view(id)}))
    };
    const co=companies.find(company=>company.id===input.company);
    if(!co)fail(404,'Dit bedrijf is niet beschikbaar.');
    if(input.action==='test')return emailSettings.test(co.id,input.sender,input.to).then(result=>({...result,view:view(co.id)}));
    if(input.action==='sender'){
      const existing=input.sender&&senders?.get(input.sender);
      if(input.sender&&(!existing?.companies.includes(co.id)||actor.rbac&&existing.companies.some(cid=>!can(actor,'admin.email',cid))))fail(404,'Deze afzender hoort niet bij dit bedrijf.');
      const current=view(co.id);
      if(input.version!==current.version)fail(409,'De e-mailinstellingen zijn gewijzigd. Laad de instellingen opnieuw.');
      const sender=transaction(()=>{
        const saved=senders.save({...input,id:input.sender,defaultFor:existing?.defaultFor??[]},{
          companyIds:existing?.companies??[co.id],userIds:existing?.users??[]
        });
        if(!current.version&&!current.legacy)emailSettings.update(co.id,{action:'deactivate',version:0},false);
        return saved;
      });
      return {id:sender.id,view:view(co.id)};
    }
    return {view:emailSettings.update(co.id,input,!!senderFor(co.id))};
  }
  async function sendMaintenanceEmail(company,{from,to,subject,text}){
    const selected=offerMailSender(company,'maintenance');
    if(!selected.sender)fail(409,selected.error);
    if(from!==selected.sender.email)fail(409,'De afzender is gewijzigd. Open de mail opnieuw.');
    const pf=templateProfile(company,'maintenance'),co=readState().companies.find(c=>c.id===company);
    const media=images.forMessage(company,[pf.design.heading,pf.design.footer].join('\n'));
    await mail.send({sender:selected.sender.id,from,to,subject,text,...(pf.configured?{html:offerMailHtml(pf.design,text,'',co?.name||'',{},media.sources),inlineImages:media.attachments}: {})});
  }
  if(!query('PRAGMA table_info(steel_mail)').some(c=>c.name==='inline_images'))db.exec('ALTER TABLE steel_mail ADD COLUMN inline_images TEXT');
  function enqueue(j,email,kind,actor,userId='',automatic=false,step=1){
    const co=readState().companies.find(c=>c.id===j.company);
    const reminder=kind==='herinnering';
    const offer=one(`SELECT o.official_number,o.sequence,o.kind,o.request_type,v.cents,
      f.contactName,f.email AS contactEmail,sc.contact_ref AS sourceContact,sc.customer_ref AS sourceCustomer
      FROM steel_offer_details o LEFT JOIN steel_versions v ON v.job=o.job AND v.v=?
      LEFT JOIN steel_offer_followup f ON f.job=o.job LEFT JOIN steel_sent_offers x ON x.job=o.job
      LEFT JOIN steel_sent_customer sc ON sc.calc=x.calc WHERE o.job=?`,j.version,j.id)||{};
    const pf=templateProfile(j.company,offer.kind);
    const selected=offerMailSender(j.company,offer.kind,userId);
    if(!selected.sender)fail(409,selected.error);
    const afzender=selected.sender;
    const recipient=email.trim().toLowerCase();
    let contactName=offer.contactEmail?.trim().toLowerCase()===recipient?offer.contactName:'';
    if(!contactName&&offer.sourceContact&&offer.sourceCustomer&&customerStore?.linkedName(offer.sourceCustomer)){
      const person=customerStore.details(offer.sourceCustomer).contacts.find(c=>c.id===offer.sourceContact&&c.values.email?.trim().toLowerCase()===recipient);
      if(person)contactName=[person.values.firstName,person.values.lastName].filter(Boolean).join(' ');
    }
    const details={
      offertenummer:offer.official_number||(offer.sequence?offer.kind+'-'+projectDay.format(j.created).slice(0,4)+'-'+String(offer.sequence).padStart(4,'0'):''),
      offertebedrag:offer.cents==null?'':new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format(offer.cents/100),
      offertesoort:offer.kind,projecttype:({aanbesteding:'Aanbesteding',opdracht:'Opdracht'})[offer.request_type],
      contactpersoon:contactName?.trim()||'relatie',email_ontvanger:email,email_afzender:afzender.email,
      datum:new Intl.DateTimeFormat('nl-NL',{dateStyle:'long',timeZone:'Europe/Amsterdam'}).format(ts())
    };
    const manual=kind==='handmatige herinnering';
    const subject=mailText(manual?pf.manualSubject:reminder?pf.reminderSubject:pf.subject,j.name,co.name,details);
    const bodyTemplate=manual?pf.manualReminder:reminder?pf.reminder:pf.message;
    const message=mailText(bodyTemplate,j.name,co.name,details);
    const media=images.forMessage(j.company,[pf.design.heading,bodyTemplate,pf.design.footer].join('\n'));
    const html=pf.configured?offerMailHtml(pf.design,message,j.name,co.name,details,media.sources,bodyTemplate):null;
    const id=randomUUID();
    run("INSERT OR IGNORE INTO steel_mail(id,job,v,email,kind,status,created,actor,sender,sender_id,subject,message,html,automatic,reminder_step,inline_images) VALUES(?,?,?,?,?,'wacht',?,?,?,?,?,?,?,?,?,?)",
      id,j.id,j.version,email,kind,ts(),actor,afzender.email,afzender.id,subject,message,html,Number(automatic),step,media.attachments.length?JSON.stringify(media.attachments):null);
    return id;
  }
  let processing=false;
  async function drain(){
    if(processing||!mail.ready())return;
    processing=true;
    try{
      for(const d of query("SELECT * FROM steel_mail WHERE status='wacht' ORDER BY created LIMIT 20")){
        const j=one('SELECT * FROM steel_jobs WHERE id=?',d.job),contact=one('SELECT * FROM steel_contacts WHERE job=? AND email=?',d.job,d.email);
        if(!j||j.won||j.version!==d.v||contact?.closed||one('SELECT 1 FROM steel_offer_followup WHERE job=? AND lossReason IS NOT NULL',d.job)){run("UPDATE steel_mail SET status='vervallen' WHERE id=? AND status='wacht'",d.id);continue;}
        const selection=emailSettings.resolve(j.company,one('SELECT kind FROM steel_offer_details WHERE job=?',j.id)?.kind);
        if(selection&&(!selection.sender||selection.sender.id!==d.sender_id||selection.sender.email!==d.sender)){
          run("UPDATE steel_mail SET status='fout',error=? WHERE id=? AND status='wacht'",
            selection.error||'Afzender gewijzigd. Plan de verzending opnieuw in.',d.id);continue;
        }
        if(!run("UPDATE steel_mail SET status='bezig' WHERE id=? AND status='wacht'",d.id).changes)continue;
        try{
          const version=one('SELECT pdf FROM steel_versions WHERE job=? AND v=?',d.job,d.v);
          await mail.send({sender:d.sender_id||'',from:d.sender,to:d.email,subject:d.subject,text:d.message,html:d.html,...(d.inline_images?{inlineImages:JSON.parse(d.inline_images)}:{}),pdf:Buffer.from(version.pdf).toString('base64')});
          transaction(()=>{
            const firstSend=d.kind==='offerte'&&!one("SELECT 1 FROM steel_mail WHERE job=? AND kind='offerte' AND status='aangeboden' LIMIT 1",d.job);
            run("UPDATE steel_mail SET status='aangeboden',error='',sent_at=? WHERE id=?",ts(),d.id);
            if(firstSend)event(d.job,{name:d.actor},'Status gewijzigd naar Offerte verzonden · opvolgen',d.email);
            if(d.kind==='offerte')event(d.job,{name:d.actor},'Offerte per e-mail verstuurd vanaf '+d.sender,d.email);
            if(d.kind==='herinnering'&&!d.automatic)event(d.job,{name:d.actor},'Offerteherinnering verstuurd vanaf '+d.sender,d.email);
            if(d.automatic)event(d.job,{name:'Systeem'},'Automatische offerteherinnering verzonden aan '+d.email+' · herinnering '+d.reminder_step+' · versie '+d.v+' · afzender '+d.sender,d.email);
            if(d.kind==='offerte')run('UPDATE steel_contacts SET due=? WHERE job=? AND email=?',ts()+settings(j.company).reminderWeeks*7*86400000,j.id,d.email);
            else if(d.kind==='handmatige herinnering'){
              event(d.job,{name:d.actor},'Handmatige offerteherinnering verzonden aan '+d.email+' · afzender '+d.sender,d.email);
              run('UPDATE steel_contacts SET due=? WHERE job=? AND email=? AND due IS NOT NULL',ts()+settings(j.company).reminderWeeks*7*86400000,d.job,d.email);
            }else run('UPDATE steel_contacts SET due=NULL WHERE job=? AND email=?',d.job,d.email);
          });
        }catch(e){run('UPDATE steel_mail SET status=?,error=? WHERE id=?',e.uncertain?'onzeker':'fout',String(e.message).slice(0,200),d.id);}
      }
    }finally{processing=false;}
  }
  function importedRecipient(job){
    const linked=one(`SELECT f.email,sc.customer_ref,sc.contact_ref,o.customer_ref AS selected FROM steel_sent_offers x
      LEFT JOIN steel_sent_customer sc ON sc.calc=x.calc JOIN steel_offer_details o ON o.job=x.job
      LEFT JOIN steel_offer_followup f ON f.job=x.job WHERE x.job=?`,job);
    if(linked?.email)return linked.email;
    if(linked?.contact_ref&&(!linked.selected||linked.selected===linked.customer_ref)&&customerStore.linkedName(linked.customer_ref))
      return customerStore.details(linked.customer_ref).contacts.find(c=>c.id===linked.contact_ref)?.values.email;
  }
  async function tick(){
    await sentOffers.drainArchives();
    if(!mail.ready())return;
    const candidates=query(`SELECT j.*,o.kind,o.request_type,m.email,coalesce(m.sent_at,m.created) AS sent,c.due,0 AS imported
      FROM steel_jobs j JOIN steel_offer_details o ON o.job=j.id JOIN steel_mail m ON m.job=j.id AND m.v=j.version
      JOIN steel_contacts c ON c.job=j.id AND c.email=m.email
      WHERE j.won IS NULL AND c.closed=0 AND m.kind='offerte' AND m.status='aangeboden'
      UNION ALL SELECT j.*,o.kind,o.request_type,f.email,coalesce(x.moved,x.registered),NULL,1
      FROM steel_jobs j JOIN steel_sent_offers x ON x.job=j.id AND x.version=j.version JOIN steel_offer_details o ON o.job=j.id
      LEFT JOIN steel_offer_followup f ON f.job=j.id
      WHERE j.won IS NULL AND j.version>0 AND NOT EXISTS(SELECT 1 FROM steel_mail m WHERE m.job=j.id AND m.v=j.version AND m.kind='offerte')
      AND EXISTS(SELECT 1 FROM steel_reminder_profiles p WHERE p.company=j.company)`);
    const companies=new Set(readState().companies.map(c=>c.id)),profiles=new Map();
    for(const j of candidates){
      if(!companies.has(j.company)||!offerMailSender(j.company,j.kind).sender||one('SELECT 1 FROM steel_offer_followup WHERE job=? AND lossReason IS NOT NULL',j.id))continue;
      if(one("SELECT 1 FROM call_list_closed WHERE company=? AND item=?",j.company,'offer:'+j.id))continue;
      if(!profiles.has(j.company))profiles.set(j.company,profile(j.company));
      const pf=profiles.get(j.company),days=pf.rules[reminderRuleKey(j.kind,j.request_type)];
      const follow=pf.followups?.[reminderRuleKey(j.kind,j.request_type)]||{};
      const fixed=[days,follow.second,follow.third].filter(value=>value!=null);
      if(pf.configured&&!fixed.length&&!follow.weeks)continue;
      let recipient=j.email;
      if(j.imported&&!recipient)recipient=importedRecipient(j.id);
      recipient=String(recipient||'').trim().toLowerCase();
      if(!email(recipient)||one('SELECT 1 FROM steel_contacts WHERE job=? AND email=? AND closed=1',j.id,recipient))continue;
      const previous=one(`SELECT reminder_step,status,email,coalesce(sent_at,created) AS at FROM steel_mail
        WHERE job=? AND v=? AND kind='herinnering' AND (?=1 OR email=?) ORDER BY reminder_step DESC LIMIT 1`,j.id,j.version,j.imported,recipient);
      if(previous&&(previous.status!=='aangeboden'||previous.email!==recipient))continue;
      if(one("SELECT 1 FROM steel_mail WHERE job=? AND v=? AND email=? AND kind='handmatige herinnering' AND status IN ('wacht','bezig','onzeker')",j.id,j.version,recipient))continue;
      const manual=one("SELECT max(sent_at) AS at FROM steel_mail WHERE job=? AND v=? AND email=? AND kind='handmatige herinnering' AND status='aangeboden'",j.id,j.version,recipient);
      const step=(previous?.reminder_step||0)+1;
      let due=j.due;
      if(pf.configured){
        const interval=fixed[step-1]??(follow.weeks?follow.weeks*7:null);
        due=interval==null?null:Math.max(previous?.at??j.sent,manual?.at??0)+interval*86400000;
      }else if(previous||!settings(j.company).autoReminder)continue;
      if(due!=null&&due<=ts())enqueue(j,recipient,'herinnering','Planning','',true,step);
    }
    await drain();
  }
  /**
   * Versturen vanuit de Calculator. De gebruiker is daar aangemeld via het
   * dashboard; met zijn lease bepalen we welke afzenders hij mag gebruiken en
   * versturen we het bericht met de meegestuurde pdf's.
   */
  async function calculatorMail(input){
    const {actor,company}=identity.calculatorWorkspace(input.lease,input.nativeId);
    if(!allowed(actor,company.id,'verzenden'))fail(403,'Je mag vanuit dit bedrijf geen offertes versturen.');
    if(input.kind!=null&&!['ST','DV'].includes(input.kind))fail(400,'Kies een geldige trajectsoort.');
    const linked=Number.isSafeInteger(input.projectId)?one(`SELECT o.kind,j.id FROM steel_offer_details o JOIN steel_jobs j ON j.id=o.job
      WHERE j.company=? AND (o.job=? OR EXISTS(SELECT 1 FROM steel_versions v WHERE v.job=j.id AND v.calc=?))`,
      company.id,String(input.jobId??''),input.projectId):null;
    const kind=input.kind||linked?.kind;
    const selected=emailSettings.resolve(company.id,kind);
    const available=selected?(selected.sender?[selected.sender]:[]):senders?.available({companyId:company.id,userId:actor.id})??[];
    const keuzes=available.map(s=>({id:s.id,name:s.name,email:s.email,replyTo:s.replyTo,preferred:s.preferred===true}));
    const standaard=selected?selected.sender:senders?.resolve({companyId:company.id,userId:actor.id})||null;
    const oud=selected?'':settings(company.id).sender;
    if(input.action==='list')return {senders:keuzes,defaultSender:standaard?.id||'',fallback:keuzes.length?'':oud||'',
      canSend:!!keuzes.length||!!(oud&&(mail.graphReady?.()??false)),...(selected?.error?{reason:selected.error}:{})};
    if(input.action!=='send')fail(400,'Onbekende opdracht.');
    if(selected?.error)fail(409,selected.error);
    const to=[...new Set((Array.isArray(input.to)?input.to:[input.to]).map(x=>String(x||'').trim().toLowerCase()).filter(Boolean))];
    if(!to.length||to.length>10||!to.every(email))fail(400,'Vul geldige ontvangers in (maximaal 10).');
    const kort=(v,n)=>String(v??'').replace(/[\r\n]+/g,' ').trim().slice(0,n);
    const subject=kort(input.subject,180);
    if(!subject)fail(400,'Vul een onderwerp in.');
    const bericht=String(input.text??'').slice(0,20000);
    const bijlagen=(Array.isArray(input.attachments)?input.attachments:[]).slice(0,10).map(a=>({
      filename:kort(a?.filename,120)||'Offerte.pdf',content:String(a?.content||'')}));
    if(bijlagen.some(a=>!/^[A-Za-z0-9+/=\s]+$/.test(a.content)))fail(400,'De bijlagen zijn onleesbaar.');
    if(selected?.sender&&input.sender&&input.sender!==selected.sender.id)fail(409,'De afzender is gewijzigd. Open de mail opnieuw.');
    const gekozen=input.sender?keuzes.find(s=>s.id===input.sender):standaard?keuzes.find(s=>s.id===standaard.id):null;
    if(input.sender&&!gekozen)fail(403,'Deze afzender hoort niet bij jouw bedrijf.');
    if(!gekozen&&!(oud&&(mail.graphReady?.()??false)))fail(409,'Stel eerst een afzender in bij Beheer → Offertes → Afzenders voor e-mail.');
    const afzender=gekozen?.id||'';
    const projectId=input.projectId;
    const drawing=Number.isSafeInteger(projectId)&&projectId>0&&bijlagen.find(file=>/^werkplan_.*\.pdf$/i.test(file.filename));
    const pdf=drawing?Buffer.from(drawing.content,'base64'):null;
    try{
      for(const ontvanger of to){
        const current=emailSettings.resolve(company.id,kind);
        if(current&&(!current.sender||current.sender.id!==afzender||current.sender.email!==gekozen?.email))
          throw Error(current.error||'De afzender is gewijzigd. Open de mail opnieuw.');
        const pf=templateProfile(company.id,kind),branded=!!company.installation&&pf.configured;
        const media=branded?images.forMessage(company.id,[pf.design.heading,pf.design.footer].join('\n')):{sources:{},attachments:[]};
        await mail.send({sender:afzender,from:gekozen?.email||oud,to:ontvanger,subject,text:bericht,
          attachments:bijlagen,pdf:bijlagen[0]?.content,filename:bijlagen[0]?.filename,...(branded?{html:offerMailHtml(pf.design,bericht,'',company.name,{},media.sources),inlineImages:media.attachments}:{})});
        if(Number.isSafeInteger(projectId)&&projectId>0)try{
          transaction(()=>{
            run(`INSERT INTO steel_calculator_mail_pending(company,calc,recipient,sender,actor,at) VALUES(?,?,?,?,?,?)`,
              company.id,projectId,ontvanger,gekozen?.email||oud,actor.name,ts());
            const offer=one('SELECT x.job FROM steel_sent_offers x JOIN steel_jobs j ON j.id=x.job WHERE x.calc=? AND j.company=?',
              projectId,company.id);
            if(offer?.job||linked?.id)attachCalculatorMail(company.id,projectId,offer?.job||linked.id);
          });
          if(pdf?.subarray(0,5).toString('ascii')==='%PDF-'){
            run('INSERT INTO steel_sent_drawings VALUES(?,?,?) ON CONFLICT(company,calc) DO UPDATE SET pdf=excluded.pdf',company.id,projectId,pdf);
          }else run('DELETE FROM steel_sent_drawings WHERE company=? AND calc=?',company.id,projectId);
        }catch(error){console.error('Verzendgegevens van de Calculator konden niet worden opgeslagen:',error.message);}
      }
    }catch(error){
      if(afzender)senders?.markTested(afzender,error.message);
      fail(error.uncertain?202:502,error.message);
    }
    if(afzender)senders?.markTested(afzender);
    return {ok:true,sent:to,from:gekozen?.email||oud};
  }
  function writeSender(s,p){
      const bedrijven=Array.isArray(p.companies)?p.companies.map(String):[];
      const gebruikers=Array.isArray(p.users)?p.users.map(String):[];
      if(bedrijven.some(id=>!s.companies.some(c=>c.id===id)))fail(400,'Kies geldige bedrijven.');
      if(gebruikers.some(id=>!s.users.some(x=>x.id===id&&x.status==='actief')))fail(400,'Kies geldige gebruikers.');
      if(!bedrijven.length&&!gebruikers.length)fail(400,'Koppel de afzender aan minstens één bedrijf of gebruiker.');
      return senders.save({id:p.sender||'',name:p.name,email:p.email,replyTo:p.replyTo,route:p.route,host:p.host,
        port:p.port,security:p.security,username:p.username,password:p.password,defaultFor:p.defaultFor},
        {companyIds:bedrijven,userIds:gebruikers});
  }
  function writeProfile(cid,p){
      const rules={};
      for(const key of reminderKinds){
        const days=p.rules?.[key];
        if(days!==null&&(!Number.isInteger(days)||days<1||days>3650))fail(400,'Kies per soort een termijn van 1 tot 3650 dagen of schakel de herinnering uit.');
        rules[key]=days;
      }
      const followups={};
      for(const key of reminderKinds){
        const rule=p.followups?.[key]??profile(cid).followups?.[key]??{};
        const {second=null,third=null,weeks=null}=rule;
        for(const [value,max] of [[second,3650],[third,3650],[weeks,520]]){
          if(value!==null&&(!Number.isInteger(value)||value<1||value>max))fail(400,'Vul een geldig aantal dagen of weken in.');
        }
        followups[key]={second,third,weeks};
      }
      const d=p.design;
      if(!d||!['plain','line','banner'].includes(d.layout)||!/^#[a-f0-9]{6}$/i.test(d.color))fail(400,'Kies een geldige opmaak en huisstijlkleur.');
      const design={layout:d.layout,color:d.color,heading:text(d.heading,150),footer:d.footer?text(d.footer,1000):''};
      const next={rules,followups,design,subject:text(p.subject,180),message:text(p.message,4000),reminderSubject:text(p.reminderSubject,180),reminder:text(p.reminder,4000),manualSubject:text(p.manualSubject??profile(cid).manualSubject,180),manualReminder:text(p.manualReminder??profile(cid).manualReminder,4000)};
        run('INSERT INTO steel_reminder_profiles VALUES(?,?) ON CONFLICT(company) DO UPDATE SET json=excluded.json',cid,JSON.stringify(next));
        run("DELETE FROM steel_mail WHERE automatic=1 AND status='wacht' AND job IN (SELECT id FROM steel_jobs WHERE company=?)",cid);
  }
  function writeFollowup(p){
      const days=key=>{
        const value=p[key];
        if(value===''||value===null)return null;
        if(!/^\d{1,4}$/.test(String(value))||Number(value)>3650)fail(400,'Vul een geheel aantal dagen tussen 0 en 3650 in.');
        return Number(value);
      };
        run('INSERT INTO steel_first_followup VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET aanbesteding=excluded.aanbesteding,opdracht=excluded.opdracht',days('aanbesteding'),days('opdracht'));
        if(Object.hasOwn(p,'upsellDays')){
          const n=days('upsellDays');if(n===null)fail(400,'Vul de beltermijn voor DV-upsell in.');
          run('INSERT INTO steel_upsell_settings VALUES(1,?) ON CONFLICT(id) DO UPDATE SET days=excluded.days',n);
        }
  }
  const purchaseOrders=createPurchaseOrders({db,transaction,fail,state,allowed,context,event,visible:(u,j)=>access.visible(u,j,readState(),'projects'),financial:(u,j)=>access.financialUser(u,j,readState())});
  const accepting=new Set();
  const control=projectControl({db,transaction,fail,settings,projectHours,allowed,projectAssigned,visible:access.visible,financial:access.financialUser,event});
  function canNotify(user,s,row,area,key){
    const cid=row?.company;
    if(!cid||user?.status!=='actief'||!withinCompanyScope(user,cid))return false;
    const own=chief(user)||user.companyId===cid||hasCompanyScope(user);
    if(area==='assign'||area==='calculator'){
      if(!canCalculate(user,cid,s)||!hasRouteAccess(user,'nieuw'))return false;
      if(user.rbac&&!can(user,'menu.nieuw',cid))return false;
      return area==='assign'?(!user.rbac||can(user,'calculator.editOwn',cid)):access.prepVisible(user,row);
    }
    if(!own||!['offers','projects'].includes(area))return false;
    const companyAccess=area==='offers'?canWorkOffer(user,cid,s):hasRouteAccess(user,'projects')&&(user.rbac||projectAssigned(user,cid,s)||user.role==='bedrijfsbeheerder');
    if(!companyAccess||!access.visible(user,row,s,area))return false;
    return !key||area!=='projects'||riskVisible(key,projectAccess(access.financialUser(user,row,s),cid));
  }
  function fileType(bytes){
    if(bytes.subarray(0,5).toString('ascii')==='%PDF-')return 'application/pdf';
    if(bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'image/png';
    if(bytes.subarray(0,3).toString('hex')==='ffd8ff')return 'image/jpeg';
    return null;
  }
  async function act(session,p){
    let u=session.user;
    const s=readState(),cid=p.company,co=s.companies.find(c=>c.id===cid);
    if(cid&&!withinCompanyScope(u,cid))fail(403,'Dit bedrijf is niet toegewezen.');
    if(u.rbac){
      if(['access','settings','catalog','companyTerms','dvOfferTexts','preparationAttentionSettings'].includes(p.action))fail(403,'Alleen beschikbaar voor hoofdbeheer.');
      if(['stageMailImage','readMailImage','saveReminderProfile','saveOfferSeries'].includes(p.action))access.need(u,cid,'menu.offer-settings','admin.offers');
      if(['sender.save','sender.delete','sender.test'].includes(p.action)||p.senderChanges?.length)
        for(const c of s.companies)access.need(u,c.id,'admin.email','menu.offer-settings');
      if(p.action==='firstFollowup'||p.action==='offerSettings.save'&&(p.terms||p.reasons))
        for(const c of s.companies)access.need(u,c.id,'admin.offers','menu.offer-settings');
    }
    if(p.action==='preparationAttentionSettings')return transaction(()=>attention.settings(u,p.save?{company:p.company,userId:p.userId}:null,s));
    if(p.action==='preparationAcknowledge')return transaction(()=>attention.acknowledge(u,{id:p.id,action:p.actionType}));
    attention.sync(s);
    if(['preparationList','preparationSave','preparationOpen','preparationDocuments','preparationDelete','preparationDetail','preparationUpdate','preparationFollowUps'].includes(p.action)){
      const companies=s.companies.filter(c=>canCalculate(u,c.id,s)&&(!u.rbac||can(u,'menu.nieuw',c.id)));
      if(p.action==='preparationSave')access.need(u,cid,'menu.nieuw','menu.calculator','calculator.create');
      else if(!['preparationList','preparationFollowUps'].includes(p.action))access.checkPreparation(u,p,typeof p.id==='string'&&preparations.get(p.id));
      const list=()=>{
        const result=preparations.list(companies);
        result.rows=result.rows.filter(row=>access.prepVisible(u,row)).map(row=>access.preparationRights(u,row));
        if(u.rbac)for(const company of result.companies){
          company.canCreate=can(u,'calculator.create',company.id);
          company.canStart=company.canCreate&&can(u,'calculator.editOwn',company.id);
          company.canTransfer=can(u,'calculator.transfer',company.id);
          company.canAddCustomer=can(u,'admin.customers',company.id)&&can(u,'menu.customers',company.id);
        }
        return result;
      };
      if(!hasRouteAccess(u,'nieuw')||!companies.length)fail(403,'Je hebt geen calculatierechten.');
      const calculators=company=>s.users.filter(member=>member.status==='actief'&&canCalculate(member,company,s)&&(member.rbac?can(member,'menu.nieuw',company)&&can(member,'calculator.editOwn',company):hasRouteAccess(member,'nieuw')))
        .map(({id,name})=>({id,name}));
      if(p.action==='preparationDetail'||p.action==='preparationUpdate'){
        const row=typeof p.id==='string'&&preparations.get(p.id);
        if(!row||!companies.some(c=>c.id===row.company))fail(404,'Traject niet gevonden.');
        const members=calculators(row.company);
        if(p.action==='preparationDetail')return {...preparations.detail(p.id,companies),row:access.preparationRights(u,row),members,fixedCalculators:attention.defaults(companies),attention:attention.list(u).rows.find(row=>row.id===p.id)||null};
        const target=p.targetCompany??row.company;
        if(target!==row.company||p.kind&&p.kind!==row.kind)requireKind(target,p.kind||row.kind);
        if(!companies.some(c=>c.id===target))fail(403,'Kies een bedrijf waarvoor je mag calculeren.');
        if(target!==row.company&&row.leadId&&one('SELECT id FROM steel_jobs WHERE company=? AND lead=?',target,row.leadId))
          fail(409,'Voor deze lead bestaat bij dit bedrijf al een offerte.');
        const fixed=attention.defaults(companies)[target];
        const calculatorId=p.status==='wachten_op_stukken'&&fixed?fixed:p.calculatorId??row.calculatorId;
        return transaction(()=>preparations.update({...p,calculatorId},companies,u,calculators(target),members));
      }
      if(p.action==='preparationFollowUps')return preparationFollowUps(u,s,companies);
      if(p.action==='preparationList')return {...list(),today:projectDay.format(ts()),
        calculators:Object.fromEntries(companies.map(c=>[c.id,calculators(c.id)])),
        previews:Object.fromEntries(companies.map(c=>[c.id,{ST:numbers.preview(c.id,'ST'),DV:numbers.preview(c.id,'DV')}])),
        offerCompanies:companies.filter(c=>u.rbac?can(u,'offers.create',c.id)&&can(u,'menu.offers',c.id):allowed(u,c.id,'aanvragen')).map(c=>c.id)};
      if(p.action==='preparationSave'){requireKind(p.company,p.kind||p.offerType);return transaction(()=>preparations.save(p,companies,u));}
      if(p.action==='preparationDelete')return transaction(()=>preparations.remove(p,companies));
      if(p.action==='preparationDocuments')return transaction(()=>preparations.documents(p,companies,u));
      return preparations.open(p.id,companies,async companyId=>{
        await ensureCalculatorCompany(session,companyId);
        return settings(companyId).nativeId;
      },u,transaction);
    }
    if(p.action==='calculationApplicants'||p.action==='preparationContacts'){
      if(!hasRouteAccess(u,'nieuw')||!s.companies.some(c=>canCalculate(u,c.id)))fail(403,'Je hebt geen calculatierechten.');
      if(u.rbac&&!s.companies.some(c=>can(u,'menu.nieuw',c.id)&&canCalculate(u,c.id)&&
        ['calculator.create','calculator.editOwn','calculator.editOthers'].some(key=>can(u,key,c.id))))fail(403,'Je mag deze trajecten alleen bekijken.');
      if(p.action==='preparationContacts')return preparations.contacts(p.customerId);
      return customerStore.list().customers.map(({id,values})=>({id,name:values.name,city:values.city}));
    }
    if(p.action==='openWorkspace'){
      const eligible=s.companies.filter(c=>canCalculate(u,c.id,s));
      if(!eligible.length)fail(403,'Je hebt geen calculatierechten. Vraag je hoofdbeheerder om toegang.');
      for(const c of eligible){
        if(!settings(c.id).nativeId&&one('SELECT 1 FROM steel_profile_recovery WHERE company=?',c.id)){
          try{await ensureCalculatorCompany(session,c.id);}catch(error){if(error.status!==409)throw error;}
        }
      }
      return {url:calculator+'/api/dashboard/embedded-open',code:identity.issue(session,'','open')};
    }
    if(p.action==='stageMailImage'||p.action==='readMailImage'){
      if(!co||!hasRouteAccess(u,'offer-settings')||(!u.rbac&&!chief(u)&&u.companyId!==cid))fail(403,'Geen toegang tot dit bedrijf.');
      if(p.action==='stageMailImage')return images.stage(cid,p.data);
      if(!Object.values(images.refs(cid)).includes(p.hash))fail(404,'Afbeelding niet gevonden.');
      return {data:images.read(cid,p.hash)};
    }
    if(['offerSettings.save','saveReminderProfile','saveOfferSeries','firstFollowup'].includes(p.action)){
      if(!hasRouteAccess(u,'offer-settings'))fail(403,'Geen toegang tot offertebeheer.');
      const authorize=id=>{access.need(u,id,'admin.offers','menu.offer-settings');if(!withinCompanyScope(u,id)||!s.companies.some(c=>c.id===id)||(!u.rbac&&!chief(u)&&u.companyId!==id))fail(403,'Geen toegang tot dit bedrijf.');};
      const check=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))fail(409,'De instellingen zijn intussen gewijzigd. Vernieuw de pagina om de laatste stand op te halen.');};
      transaction(()=>{
        if(p.action==='firstFollowup')return writeFollowup(p);
        if(p.action==='saveReminderProfile'){authorize(cid);return writeProfile(cid,p);}
        if(p.action==='saveOfferSeries'){authorize(cid);return numbers.save(cid,p);}
        if(p.terms){check(p.terms.before,{...firstFollowup(),upsellDays:upsellDays()});writeFollowup(p.terms.value);}
        if(p.reasons){
          check(p.reasons.before,lossChoices());
          const list=p.reasons.value;
          if(!Array.isArray(list)||list.join('\n').length>4000)fail(400,'Controleer de lijst met redenen.');
          const unique=Array.from(new Set(list.map(x=>text(x,120)).filter(x=>x!=='Andere reden')));
          run('INSERT INTO steel_loss_choices VALUES(1,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json',JSON.stringify(unique));
        }
        if(p.senderChanges?.length){
          if(!isNavigationAdmin(u)||!senders)fail(403,'Alleen beschikbaar voor hoofdbeheer.');
          check(p.beforeSenders,senders.list());
          for(const change of p.senderChanges){
            if(change.remove)senders.remove(change.sender);
            else writeSender(s,change);
          }
        }
        for(const item of p.companies||[]){
          authorize(item.id);
          if(item.profile){check(item.profile.before,profile(item.id));writeProfile(item.id,item.profile.value);}
          if(item.images){check(item.images.before,images.refs(item.id));images.save(item.id,item.images.value);}
          if(item.series)numbers.save(item.id,item.series);
        }
      });
      return {ok:true};
    }
    if(p.action==='sender.save'||p.action==='sender.delete'||p.action==='sender.test'){
      if(!senders)fail(503,'Afzenders zijn hier niet beschikbaar.');
      if(!isNavigationAdmin(u)||!hasRouteAccess(u,'offer-settings'))fail(403,'Alleen beschikbaar voor hoofdbeheer.');
      if(p.action==='sender.delete'){senders.remove(String(p.sender||''));return {ok:true};}
      if(p.action==='sender.test'){
        const doel=String(p.to||u.email||'').trim().toLowerCase();
        if(!email(doel))fail(400,'Vul een geldig adres in om de testmail naartoe te sturen.');
        const gekozen=senders.get(String(p.sender||''));
        if(!gekozen)fail(404,'Deze afzender bestaat niet meer.');
        try{
          await mail.test({sender:gekozen.id,to:doel});
          senders.markTested(gekozen.id);
          return {ok:true,to:doel};
        }catch(error){
          senders.markTested(gekozen.id,error.message);
          fail(error.uncertain?202:400,error.message);
        }
      }
      return {ok:true,sender:writeSender(s,p)};
    }
    if(!co)fail(404,'Bedrijf niet gevonden.');
    const admin=isNavigationAdmin(u)&&hasRouteAccess(u,'settings');
    if(p.action==='companyTerms'){
      if(!admin || hasCompanyScope(u) || !chief(u))fail(403,'Alleen beschikbaar voor hoofdbeheer.');
      if(!Number.isSafeInteger(p.profileId)||p.profileId<1)fail(400,'Kies een calculatorbedrijf.');
      const job={profileId:p.profileId};
      if(p.save===true){
        if(typeof p.standard!=='string'||typeof p.dv!=='string'||p.standard.length>1000000||p.dv.length>1000000||!(/^[a-f0-9]{64}$/).test(p.version||''))fail(400,'Controleer de voorwaarden.');
        Object.assign(job,{save:true,standard:p.standard,dv:p.dv,version:p.version});
      }
      return remote(session,cid,'company-terms',0,job);
    }
    if(p.action==='catalog'){if(!admin)fail(403,'Alleen beschikbaar voor hoofdbeheer.');return remote(session,cid,'catalog');}
    if(p.action==='dvOfferTexts'){
      if(!admin||!hasRouteAccess(u,'dv-offer-texts'))fail(403,'Alleen beschikbaar voor hoofdbeheer.');
      if(!Number.isSafeInteger(p.profileId)||p.profileId<1||p.profileId>2147483647)fail(400,'Kies een Calculator-bedrijf.');
      const input={profileId:p.profileId};
      if(p.texts!==undefined){
        if(!Array.isArray(p.texts)||p.texts.length>40||p.texts.some(item=>typeof item!=='string'||!item.trim()||item.length>2000)
          ||!(/^[a-f0-9]{64}$/).test(p.version||''))fail(400,'Controleer de standaardteksten.');
        Object.assign(input,{texts:p.texts,version:p.version});
      }
      return remote(session,cid,'dv-offer-texts',0,input);
    }
    if(p.action==='settings'){
      if(!admin)fail(403,'Alleen beschikbaar voor hoofdbeheer.');
      const previous=settings(cid);
      p={planningPercent:previous.planningPercent,subject:previous.subject,message:previous.message,reminder:previous.reminder,reminderWeeks:previous.reminderWeeks,autoReminder:previous.autoReminder,...p};
      if(!Number.isSafeInteger(p.planningPercent)||p.planningPercent<1)fail(400,'Vul een positief geheel planningspercentage in.');
      if(p.sender&&!email(p.sender)||!number(p.threshold,1,100)||!number(p.hoursPerDay,0.1,100)||!Number.isInteger(p.reminderWeeks)||!number(p.reminderWeeks,1,104)||p.nativeId!=null&&(!Number.isSafeInteger(p.nativeId)||p.nativeId<1))fail(400,'Controleer afzender, Calculator-bedrijf en grenzen.');
      const roles={};for(const r of steelRoles){const perms=p.roles?.[r]??(['administratie','zzp','inspecteur'].includes(r)?previous.roles[r]:undefined);if(!Array.isArray(perms)||perms.some(t=>!tasks.includes(t)))fail(400,'Ongeldige rolrechten.');roles[r]=[...new Set(perms)];}
      if(p.nativeId&&one('SELECT 1 FROM steel_settings WHERE native_id=? AND company<>?',p.nativeId,cid))fail(409,'Dit Calculator-bedrijf is al gekoppeld.');
      const rawReasons=Array.isArray(p.lossReasons)?p.lossReasons.map(reason=>text(reason,120)).join('\n'):p.lossReasons;
      if(rawReasons!==undefined&&(typeof rawReasons!=='string'||rawReasons.length>4000))fail(400,'Controleer de lijst met redenen.');
      const lossReasons=rawReasons===undefined?settings(cid).lossReasons:[...new Set(rawReasons.split('\n').map(x=>x.trim()).filter(x=>x&&x!=='Andere reden').map(x=>text(x,120)))];
      const cfg={lossReasons,sender:String(p.sender||'').trim().toLowerCase(),nativeId:p.nativeId,threshold:p.threshold,hoursPerDay:p.hoursPerDay,planningPercent:p.planningPercent,reminderWeeks:p.reminderWeeks,autoReminder:p.autoReminder===true,subject:text(p.subject,180),message:text(p.message,4000),reminder:text(p.reminder,4000),roles};
      const selectedOrRemoved=cfg.nativeId||settings(cid).nativeId;
      run('INSERT INTO steel_settings VALUES(?,?,?) ON CONFLICT(company) DO UPDATE SET native_id=excluded.native_id,json=excluded.json',cid,cfg.nativeId,JSON.stringify(cfg));
      if(selectedOrRemoved)run('UPDATE steel_profile_recovery SET company=NULL WHERE company=?',cid);
      return {ok:true};
    }
    if(p.action==='access'){
      if(!admin)fail(403,'Alleen beschikbaar voor hoofdbeheer.');
      const target=s.users.find(v=>v.id===p.user&&v.status==='actief');
      if(target?.rbac)fail(409,'Wijzig de rechten van deze gebruiker bij Gebruikersrollen.');
      const extra=p.companies===undefined?null:p.companies;
      if(!target||chief(target)||!Array.isArray(p.roles)||extra&&!Array.isArray(extra)||p.roles.some(x=>!steelRoles.includes(x))||extra?.some(id=>!s.companies.some(c=>c.id===id)))fail(400,'Controleer de gekozen gebruiker en rechten.');
      if(extra?.some(id=>!visibleCompanyIds(target,s.companies).includes(id)))fail(400,'Maak een bedrijf eerst zichtbaar voordat je calculatierechten toewijst.');
      // De calculatiebedrijven staan bij Gebruikers; dit formulier laat ze ongemoeid.
      const grant=grants(target);
      transaction(()=>{run('INSERT INTO steel_access VALUES(?,?) ON CONFLICT(user) DO UPDATE SET json=excluded.json',target.id,JSON.stringify({...grant,roles:[...new Set(p.roles)],companies:[...new Set(extra??grant.companies??[])]}));
        if(target.menuAccess?.calculator===undefined&&((extra??grant.companies??[]).length||p.roles.some(r=>settings(target.companyId).roles[r]?.includes('calculeren')))){
          target.menuAccess={...target.menuAccess,calculator:true};writeState(s);
        }});return {ok:true};
    }
    if(p.action==='open'||p.action==='list'){
      need(u,cid,'calculeren');await ensureCalculatorCompany(session,cid);
      if(p.action==='list')return remote(session,cid,'list');
      return {url:calculator+'/api/dashboard/open',code:identity.issue(session,cid,'open',Number.isSafeInteger(p.calc)&&p.calc>0?p.calc:0)};
    }
    if(p.action==='request'){
      requireKind(cid,'ST');
      need(u,cid,'aanvragen');if(!hasRouteAccess(u,'leads')&&!hasRouteAccess(u,'kanban'))fail(403,'Geen toegang tot leads.');
      const lead=requireVisibleLead(s,p.lead,u,cid);
      return transaction(()=>{
        const existing=one('SELECT id FROM steel_jobs WHERE company=? AND lead=?',cid,lead.id);
        if(existing)return {id:existing.id,existingOffer:true};
        const result=preparations.requestLead(lead,cid,projectDay.format(ts()),u);attention.sync();return result;
      });
    }
    if(p.action==='createOffer'){
      if(!u.rbac)need(u,cid,'aanvragen');
      else{
        access.need(u,cid,'menu.offers','offers.create');
        if(p.manualAmount)access.need(u,cid,'finance.sale');
        if(p.priority)access.need(u,cid,'offers.chance');
        if(p.contactDate)access.need(u,cid,'offers.callback');
      }
      const preparation=typeof p.preparationId==='string'&&p.preparationId?preparations.get(p.preparationId):null;
      if(p.preparationId&&(!hasRouteAccess(u,'nieuw')||!canCalculate(u,cid)||preparation?.company!==cid||!access.prepVisible(u,preparation)))fail(404,'Traject niet gevonden.');
      if(preparation?.status==='wachten_op_stukken'||(preparation?.leadId&&(!preparation.serverUrl||!preparation.customerId||!preparation.deadline)))fail(409,'De stukken zijn nog niet binnen. Kies eerst Klaar voor calculatie.');
      const kind=preparation?.kind??p.offerType;
      if(!['ST','DV'].includes(kind))fail(400,'Kies offertesoort ST of DV.');
      requireKind(cid,kind);
      if(!p.requestType)fail(400,'Kies Aanbesteding of Opdracht.');
      const name=preparation?.name??text(p.name,180),details=offerDetails(preparation?{...p,customer:null}:p);
      const customerRef=preparation?.customerId??useOfferCustomer(u,p,details);
      if(preparation)details.customer=customerStore.linkedName(preparation.customerId)||preparation.applicant;
      if(!details.customer)fail(400,'Vul de klant in.');
      const person=p.customerContactId&&customerRef&&hasRouteAccess(u,'customers')&&(!u.rbac||can(u,'menu.customers',cid))?
        customerStore.details(customerRef).contacts.find(item=>item.id===p.customerContactId):null;
      if(p.customerContactId&&!person)fail(400,'Kies een contactpersoon van de geselecteerde klant.');
      return transaction(()=>{
        const previous=preparation&&preparations.get(preparation.id).offerId;
        if(previous)return {id:previous};
        const existing=preparation?.leadId&&one('SELECT id FROM steel_jobs WHERE company=? AND lead=?',cid,preparation.leadId);
        if(existing){preparations.link(preparation.id,existing.id);return {id:existing.id};}
        const id=randomUUID();
        run('INSERT INTO steel_jobs(id,company,lead,name,created) VALUES(?,?,?,?,?)',id,cid,preparation?.leadId||null,name,ts());
        access.setOwner(id,u);
        saveOfferDetails(id,kind,details,false,customerRef);
        if(person){
          const {firstName,lastName,phone,email,role}=person.values;
          run('INSERT INTO steel_offer_followup(job,contactName,phone,email,contactRole) VALUES(?,?,?,?,?)',id,[firstName,lastName].filter(Boolean).join(' '),phone||'',email||'',role||'');
        }
        if(preparation)preparations.link(preparation.id,id);
        if(!preparation?.offerNumber)numbers.assign(id,cid,kind,ts(),null,details.officialNumber);
        event(id,u,'Offertedossier aangemaakt');
        return {id};
      });
    }
    const j=one('SELECT * FROM steel_jobs WHERE id=? AND company=?',String(p.job||''),cid);
    if(!j)fail(404,'Dossier niet gevonden.');
    access.check(u,p,j,s);
    u=access.financialUser(u,j,s);
    if(accepting.has(j.id))fail(409,'De acceptatie van deze offerte wordt verwerkt.');
    if(['purchaseOrderDetail','purchaseOrderUpload','purchaseOrderReady'].includes(p.action))return purchaseOrders.action(u,j,p);
    if(one('SELECT status FROM steel_project_status WHERE job=?',j.id)?.status==='Wachten op order'&&
      [...controlActions,...accountingActions,'projectDetail','projectStatus','projectNote','projectInfoSave','projectFileSave','plan','prepareProject','scheduleProject'].includes(p.action))
      fail(409,'Voeg eerst de inkooporder toe en kies Klaar voor planning in Wachten op order.');
    if(['projectInfoSave','projectStatus','projectFileSave','plan','prepareProject','scheduleProject'].includes(p.action))
      control.ensureOpen(j.id,p.controlRevision);
    if([...controlActions,...accountingActions,'projectDetail','projectStatus','projectNote','projectInfoSave','projectFileSave'].includes(p.action)){
      if(p.action==='projectDetail'&&hasCompanyScope(u)){if(!hasRouteAccess(u,'projects')||!withinCompanyScope(u,cid))fail(403,'Geen toegang tot dit project.');}
      else context(u,cid,'projects');
      if(!j.won)fail(404,'Project niet gevonden.');

      if(controlActions.includes(p.action)||accountingActions.includes(p.action)){
        if(!u.rbac&&accountingActions.includes(p.action))need(u,cid,'plannen');
        control.change(j,s,u,p);
      }
      if(p.action==='projectFileSave'){
        if(!u.rbac)need(u,cid,'plannen');
        if(typeof p.fileId!=='string'||!/^[-a-f0-9]{36}$/i.test(p.fileId))fail(400,'Open de upload opnieuw.');
        const name=text(p.name,180);
        if(typeof p.pdf!=='string'||p.pdf.length>3500000||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.pdf))fail(400,'Kies een PDF of foto van maximaal 2,6 MB.');
        const pdf=Buffer.from(p.pdf,'base64');
        if(pdf.length>2600000||!fileType(pdf))fail(400,'Kies een geldige PDF, PNG of JPG van maximaal 2,6 MB.');
        transaction(()=>{
          const previous=one('SELECT * FROM steel_project_files WHERE id=?',p.fileId);
          if(previous){
            if(previous.job!==j.id)fail(404,'Bijlage niet gevonden.');
            if(previous.name!==name||!Buffer.from(previous.pdf).equals(pdf))fail(409,'Deze bijlage bestaat al. Open de upload opnieuw.');
          }else{
            run('INSERT INTO steel_project_files VALUES(?,?,?,?,?,?)',p.fileId,j.id,name,pdf,u.name,ts());
            event(j.id,u,'Meerwerkbijlage toegevoegd · '+name);
          }
        });
      }
      if(p.action==='projectInfoSave'){
        if(!u.rbac)need(u,cid,'plannen');
        if(p.version!==projectInfoVersion(j.id))fail(409,'De projectgegevens zijn ondertussen gewijzigd. Open Projectinfo opnieuw.');
        const optional=(value,max)=>value==null||value===''?'':text(value,max);
        const info={name:text(p.name,180),number:optional(p.number,80),description:optional(p.description,5000),customer:optional(p.customer,180)};
        const currentStatus=one('SELECT status FROM steel_project_status WHERE job=?',j.id)?.status||(j.planned?'Ingepland':'Aan te maken');
        if(p.status!==currentStatus&&!['Ingepland','In uitvoering','Afgerond'].includes(p.status))fail(400,'Kies een geldige projectstatus.');
        let site=null;
        const oldSite=one('SELECT * FROM steel_project_sites WHERE job=?',j.id);
        const hasAddress=['street','houseNumber','zip','city'].some(key=>typeof p[key]==='string'&&p[key].trim());
        if(hasAddress){
          const input={...p,number:p.houseNumber};
          if(oldSite&&['street','zip','city'].every(key=>p[key]===oldSite[key])&&p.houseNumber===oldSite.number&&p.lat==null&&p.lng==null){
            input.lat=oldSite.lat;input.lng=oldSite.lng;
          }
          site=await projectSite(input);
        }else if(oldSite)fail(400,'Vul het volledige werkadres in.');
        transaction(()=>{
          control.ensureOpen(j.id,p.controlRevision);
          if(p.version!==projectInfoVersion(j.id))fail(409,'De projectgegevens zijn ondertussen gewijzigd. Open Projectinfo opnieuw.');
          const old=one('SELECT * FROM steel_project_info WHERE job=?',j.id);
          const labels={name:'Projectnaam',number:'Projectnummer',description:'Omschrijving',customer:'Opdrachtgever'};
          run('INSERT INTO steel_project_info VALUES(?,?,?,?,?) ON CONFLICT(job) DO UPDATE SET name=excluded.name,number=excluded.number,description=excluded.description,customer=excluded.customer',j.id,info.name,info.number,info.description,info.customer);
          for(const [key,label] of Object.entries(labels)){
            if(old?.[key]!==info[key])event(j.id,u,label+' vastgelegd: '+(info[key]||'—'));
          }
          if(site&&JSON.stringify(site)!==JSON.stringify(oldSite?['street','number','zip','city','lat','lng'].map(key=>oldSite[key]):null)){
            run('INSERT INTO steel_project_sites VALUES(?,?,?,?,?,?,?) ON CONFLICT(job) DO UPDATE SET street=excluded.street,number=excluded.number,zip=excluded.zip,city=excluded.city,lat=excluded.lat,lng=excluded.lng',j.id,...site);
            event(j.id,u,'Werkadres gewijzigd naar '+site.slice(0,4).join(' '));
          }
          if(p.status!==currentStatus){
            control.setStatus(j,u,p.status);
          }
        });
      }
      if(p.action==='projectNote'){
        const note=text(p.note,5000);
        transaction(()=>{
          run('INSERT INTO steel_project_notes VALUES(?,?,?,?,?)',randomUUID(),j.id,u.name,note,ts());
          event(j.id,u,'Interne projectnotitie toegevoegd');
        });
      }
      if(p.action==='projectStatus'){
        if(!u.rbac)need(u,cid,'plannen');
        if(!['Ingepland','In uitvoering','Afgerond'].includes(p.status))fail(400,'Kies een geldige projectstatus.');
        transaction(()=>{
          control.setStatus(j,u,p.status);
        });
      }
      const job=state(u).jobs.find(row=>row.id===j.id);
      if(!job)fail(404,'Project niet gevonden.');
      const source=sentOffers.drawingSource(j.id,cid);
      let calculation=null,calculationError=null;
      if(source){try{calculation=await sentOffers.summary(source);}catch(error){calculationError=error.status?error.message:'De Calculator is tijdelijk niet bereikbaar. Probeer opnieuw te laden.';console.warn('Projectcalculatie niet geladen',{job:j.id,calc:source.calc,status:error.status||502});}}
      const financial=control.detail(j,s);
      return restrictDetail(access.financialUser(u,j,s),{...financial,job,purchaseOrders:purchaseOrders.files(j.id),
        projectFiles:query('SELECT id,name,actor,created FROM steel_project_files WHERE job=? ORDER BY created DESC,id',j.id),
        infoVersion:projectInfoVersion(j.id),calculation,calculationError,canCalculator:!!source&&hasRouteAccess(u,'calculator')&&canWorkOffer(u,cid,s)&&allowed(u,cid,'calculeren',s),notes:query('SELECT id,actor,body,at FROM steel_project_notes WHERE job=? ORDER BY at DESC,id DESC',j.id),offerNotes:[...query("SELECT note AS body,'Offertetraject · '||actor AS label FROM steel_offer_contact_history WHERE job=? AND trim(note)<>'' ORDER BY saved DESC",j.id),...query("SELECT note AS body,'Offertetraject · '||email AS label FROM steel_contacts WHERE job=? AND trim(note)<>''",j.id)],logbook:query('SELECT id,at,actor,event FROM steel_events WHERE job=? ORDER BY at DESC,id DESC',j.id),canPlan:allowed(u,cid,'plannen'),canHours:hasRouteAccess(u,'uren')},financial.job.acceptedCents);
    }
    const offerHistory=(company=co)=>{const logged=history.read(j.id,u.id,
      one('SELECT registered FROM steel_sent_offers WHERE job=?',j.id)?.registered??j.created,company.name);logged.entries=filterEvents(access.financialUser(u,j,s),cid,logged.entries);return logged;};
    if(p.action==='offerHistory'){
      needOfferAccess(u,cid);
      return offerHistory();
    }
    if(p.action==='saveOfferContact'){
      needOfferAccess(u,cid);
      const contact=transaction(()=>history.record(j.id,u,p.contact));
      return {contact,history:offerHistory()};
    }
    if(p.action==='acceptManualOffer'||p.action==='changeOfferAmount'){
      const acceptingOffer=p.action==='acceptManualOffer';
      needOfferAccess(u,cid);
      return transaction(()=>{
        const details=one('SELECT kind,manual_cents,customer,customer_ref FROM steel_offer_details WHERE job=?',j.id);
        if(!details||!manualOffer(j)||acceptingOffer&&!['ST','DV'].includes(details.kind))
          fail(409,'Deze actie is alleen beschikbaar voor handmatige offertes.');
        if(offerClosed(j))fail(409,'Deze offerte is al afgehandeld.');
        if(!acceptingOffer){
          const cents=offerAmount(p.manualAmount);
          if(cents==null)fail(400,'Vul een geldig offertebedrag in.');
          return {cents,entry:updateManualAmount(j.id,u,cents,p.originalAmountCents)};
        }
        if(String(details.manual_cents??'')!==p.originalAmountCents)
          fail(409,'Het offertebedrag is intussen gewijzigd. Open de offerte opnieuw.');
        if(!Number.isSafeInteger(p.cents)||p.cents<=0)fail(400,'Vul een geldig opdrachtbedrag in.');
        const winner=customerStore.linkedName(details.customer_ref)||details.customer||s.leads.find(lead=>lead.id===j.lead)?.organization||'';
        if(!sentOffers.recordAcceptance({job:j.id,winner,cents:p.cents,at:ts(),actor:u.name}))
          fail(409,'Deze offerte is al afgehandeld.');
        return {cents:p.cents};
      });
    }
    if(p.action==='acceptSentOffer'){
      needOfferAccess(u,cid);
      const row=one('SELECT calc,native_id,version FROM steel_sent_offers WHERE job=?',j.id);
      if(!row||row.native_id!==settings(cid).nativeId||!row.version||p.version!==row.version||row.calc!==p.calc)fail(409,'De verzonden offerte is nog niet beschikbaar of is gewijzigd.');
      if(j.won||one('SELECT lossReason FROM steel_offer_followup WHERE job=?',j.id)?.lossReason)fail(409,'Deze offerte is al afgehandeld.');
      if(!Number.isSafeInteger(p.cents)||p.cents<=0)fail(400,'Vul een geldig opdrachtbedrag in.');
      accepting.add(j.id);
      try{return await sentOffers.accept(row.calc,row.native_id,p.cents,u.name);}
      finally{accepting.delete(j.id);}
    }
    if(p.action==='checkDrawing'){
      if(!hasRouteAccess(u,'offers')||!assigned(u,cid))fail(404,'Tekening niet gevonden.');
      if(sentDrawing(j.id,cid,false))return {available:true};
      const source=currentOfferDrawing(j.id,cid);
      if(!source)return {available:false};
      const result=await sentOffers.checkDrawing(source.calc,source.native_id);
      return result?.available===true?{available:true,current:true}:{available:false};
    }
    if(p.action==='openOfferCalculation'){
      needOfferAccess(u,cid);
      const project=one('SELECT coalesce(v.calc,x.calc) AS calc FROM steel_jobs j LEFT JOIN steel_versions v ON v.job=j.id AND v.v=j.version LEFT JOIN steel_sent_offers x ON x.job=j.id WHERE j.id=?',j.id);
      need(u,cid,'calculeren');
      if(!Number.isSafeInteger(project?.calc)||project.calc<1)fail(404,'Er is geen calculatie aan deze offerte gekoppeld.');
      await ensureCalculatorCompany(session,cid);
      return {url:calculator+'/api/dashboard/embedded-open',code:identity.issue(session,'','open',project.calc)};
    }
    const changeAmount=Object.hasOwn(p,'manualAmount');
    if(changeAmount&&(p.action==='updateOffer'||p.action==='saveOfferDetails')){
      if(p.action==='updateOffer')needOfferAccess(u,cid);
      else if(!managesOffer(u,cid))fail(403,'Alleen beheerders kunnen het offertebedrag wijzigen.');
      if(!manualOffer(j))fail(409,'Het bedrag van deze offerte wordt door de calculatie bepaald.');
      if(offerClosed(j))fail(409,'Deze offerte is al afgehandeld.');
    }
    if(p.action==='updateOffer'){
      const manage=managesOffer(u,cid),move=p.targetCompany&&p.targetCompany!==cid;
      needOfferAccess(u,cid);
      if(move&&u.rbac){access.need(u,cid,'admin.offers');access.need(u,p.targetCompany,'admin.offers','offers.edit','menu.offers');}
      if((move||p.offerPdf!==undefined)&&!manage)fail(403,'Alleen beheerders kunnen het bedrijf of de offerte-pdf wijzigen.');
      if(move&&(!s.companies.some(company=>company.id===p.targetCompany)||!managesOffer(u,p.targetCompany)))fail(403,'Geen toegang tot het gekozen bedrijf.');
      let pdf,fileName;
      if(p.offerPdf!==undefined){
        if(typeof p.offerPdf!=='string'||p.offerPdf.length>3500000||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.offerPdf))fail(400,'Kies een geldige PDF van maximaal 2,6 MB.');
        pdf=Buffer.from(p.offerPdf,'base64');
        if(pdf.length>2600000||pdf.subarray(0,5).toString('ascii')!=='%PDF-')fail(400,'Kies een geldige PDF van maximaal 2,6 MB.');
        fileName=text(p.offerPdfName,180);
      }
      const details=offerDetails(p),previous=one('SELECT * FROM steel_offer_details WHERE job=?',j.id);
      if(u.rbac&&!can(u,'offers.edit',cid)){
        // A follow-up-only role never rewrites customer, amount or assignment fields.
        if(!['offers.callback','offers.chance','offers.note'].some(key=>can(u,key,cid)))fail(403,'Je mag deze offerte alleen bekijken.');
        if(move||p.offerPdf||changeAmount||p.note)fail(403,'Je mag de offertegegevens niet wijzigen.');
        return transaction(()=>{
          if(previous.contact_date!==details.contactDate)event(j.id,u,history.contactDateChange(previous.contact_date,details.contactDate));
          if(previous.priority!==details.priority)event(j.id,u,details.priority?'Kans gewijzigd naar '+details.priority:'Kans verwijderd');
          run('UPDATE steel_offer_details SET contact_date=?,priority=? WHERE job=?',details.contactDate,details.priority,j.id);
          const contact=history.record(j.id,u,p.contact);
          return {ok:true,contact,history:offerHistory(),offer:{company:cid,contactDate:details.contactDate,offerPriority:details.priority}};
        });
      }
      const ref=useOfferCustomer(u,p,details,previous.customer_ref);
      const clean=(value,max)=>value?text(value,max):'';
      const name=clean(p.contactName,180),phone=clean(p.phone,80),address=clean(p.email,254),note=clean(p.note,2000);
      if(address&&!email(address))fail(400,'Vul een geldig e-mailadres in.');
      const changes=[];
      const contact=transaction(()=>{
        const add=(changed, message)=>{if(changed)changes.push(message);};
        if(changeAmount){
          const entry=updateManualAmount(j.id,u,details.manualCents,p.originalAmountCents);
          if(entry)changes.push(null);
        }
        const targetCompany=s.companies.find(company=>company.id===(move?p.targetCompany:cid));
        if(move){
          if(!movableOffer(j))fail(409,'Deze offerte is al gekoppeld aan een traject, calculatie of project.');
          const target=p.targetCompany;
          const number=one('SELECT official_number FROM steel_offer_details WHERE job=?',j.id)?.official_number;
          if(number&&(one('SELECT 1 FROM offer_issued WHERE company=? AND number=?',target,number)||
            one('SELECT 1 FROM steel_offer_details o JOIN steel_jobs j ON j.id=o.job WHERE j.company=? AND o.official_number=?',target,number)))
            fail(409,'Het offertenummer is al in gebruik bij het gekozen bedrijf.');
          run('UPDATE steel_jobs SET company=? WHERE id=?',target,j.id);
          run('UPDATE offer_issued SET company=? WHERE job=?',target,j.id);
          changes.push('Eigen bedrijf gewijzigd naar '+targetCompany.name);
        }
        if(pdf){
          run('INSERT INTO steel_uploaded_offers VALUES(?,?,?) ON CONFLICT(job) DO UPDATE SET name=excluded.name,pdf=excluded.pdf',j.id,fileName,pdf);
          changes.push('Offerte-pdf toegevoegd · '+fileName);
        }
        run('UPDATE steel_offer_details SET customer=?,customer_ref=?,contact_date=?,execution_week=?,priority=?,request_type=? WHERE job=?',
          details.customer,ref,details.contactDate,details.executionWeek,details.priority,details.requestType,j.id);
        const person=one('SELECT * FROM steel_offer_followup WHERE job=?',j.id)||{};
        const role=Object.hasOwn(p,'contactRole')?clean(p.contactRole,120):person.contactRole||'';
        if(role&&role!==person.contactRole&&!customerStore.schema().contact.find(field=>field.key==='role')?.options.some(([value,,hidden])=>value===role&&!hidden))
          fail(400,'Kies een geldige functie.');
        run('INSERT INTO steel_offer_followup(job,contactName,phone,email,note,contactRole) VALUES(?,?,?,?,?,?) ON CONFLICT(job) DO UPDATE SET contactName=excluded.contactName,phone=excluded.phone,email=excluded.email,note=excluded.note,contactRole=excluded.contactRole',j.id,name,phone,address,Object.hasOwn(p,'note')?note:person.note??null,role);
        if(ref&&name&&hasRouteAccess(u,'customers')&&(u.rbac?can(u,'admin.customers',cid):manage||allowed(u,cid,'aanvragen'))&&customerStore.linkedName(ref))
          customerStore.rememberOfferContact(ref,{name,phone,email:address,role,updateRole:role!==person.contactRole});
        const label=value=>value[0].toUpperCase()+value.slice(1);
        const change=(title,value)=>title+(value?' gewijzigd naar '+value:' verwijderd');
        if(previous.contact_date!==details.contactDate)changes.push(history.contactDateChange(previous.contact_date,details.contactDate));
        add(previous.request_type!==details.requestType,change('Aanbesteding / opdracht',details.requestType&&label(details.requestType)));
        add(previous.priority!==details.priority,change('Kans',details.priority&&label(details.priority)));
        const week=details.executionWeek?.split('-W');
        add(previous.execution_week!==details.executionWeek,change('Verwachte uitvoerweek',week&&'week '+Number(week[1])+' · '+week[0]));
        const currentCustomer=previous.customer||one('SELECT customer FROM steel_sent_offers WHERE job=?',j.id)?.customer||
          s.leads.find(lead=>lead.id===j.lead)?.organization||'';
        add((previous.customer_ref??null)!==ref||currentCustomer!==(details.customer||''),change('Klant',details.customer));
        add((person.contactName||'')!==name,change('Contactpersoon',name));
        add((person.phone||'')!==phone,change('Telefoon contactpersoon',phone));
        add((person.email||'')!==address,change('E-mail contactpersoon',address));
        if((person.contactRole||'')!==role){
          const roles=customerStore.schema().contact.find(field=>field.key==='role')?.options;
          changes.push(change('Functie contactpersoon',roles?.find(([key])=>key===role)?.[1]||role));
        }
        for(const entry of changes)if(entry)event(j.id,u,entry);
        if(note&&person.note!==note)history.recordNote(j.id,u,note);
        return history.record(j.id,u,p.contact);
      });
      return {ok:true,logged:changes.length,contact,history:offerHistory(s.companies.find(company=>company.id===(move?p.targetCompany:cid))),
        offer:{company:move?p.targetCompany:cid,customer:details.customer,customerRef:ref,contactDate:details.contactDate,
          executionWeek:details.executionWeek,offerPriority:details.priority,requestType:details.requestType,
          contactName:name,contactRole:one('SELECT contactRole FROM steel_offer_followup WHERE job=?',j.id)?.contactRole,phone,email:address,
          manualAmountCents:u.rbac&&!can(u,'finance.sale',cid)?null:one('SELECT manual_cents FROM steel_offer_details WHERE job=?',j.id)?.manual_cents,
          ...(pdf?{uploadedOffer:fileName}:{})}};
    }
    if(p.action==='restoreOffer'){
      if(!hasRouteAccess(u,'archive'))fail(403,'Geen toegang tot het archief.');
      needOfferAccess(u,cid);
      return transaction(()=>{
        const loss=one('SELECT lossReason FROM steel_offer_followup WHERE job=?',j.id);
        if(j.won||!loss?.lossReason)fail(409,'Deze offerte staat niet meer in het archief.');
        run('DELETE FROM steel_archive_queue WHERE job=?',j.id);
        run("UPDATE steel_mail SET status='vervallen' WHERE job=? AND status='wacht'",j.id);
        // Keep individual rejections and opt-outs from the call list intact.
        const blocked=one('SELECT 1 FROM call_list_closed WHERE company=? AND item=?',cid,'offer:'+j.id);
        if(!blocked)run(`UPDATE steel_contacts SET closed=0 WHERE job=? AND NOT EXISTS
          (SELECT 1 FROM steel_events e WHERE e.job=steel_contacts.job AND e.email=steel_contacts.email AND e.event='Afgewezen')`,j.id);
        run('UPDATE steel_offer_followup SET lossReason=NULL,lossDetail=NULL,restored=1 WHERE job=?',j.id);
        event(j.id,u,'Teruggezet naar Offertes · eerdere reden: '+loss.lossReason);
        return {ok:true};
      });
    }
    if(p.action==='reportOfferLost'){
      needOfferAccess(u,cid);
      const reason=text(p.reason,120),detail=p.detail?text(p.detail,2000):'';
      if(reason==='Andere reden'?!detail:!lossChoices().includes(reason))fail(400,'Controleer de reden en de toelichting.');
      transaction(()=>{
        if(j.won||one('SELECT lossReason FROM steel_offer_followup WHERE job=?',j.id)?.lossReason)fail(409,'Deze offerte is al afgehandeld.');
        run('INSERT INTO steel_offer_followup(job,lossReason,lossDetail) VALUES(?,?,?) ON CONFLICT(job) DO UPDATE SET lossReason=excluded.lossReason,lossDetail=excluded.lossDetail',j.id,reason,detail);
        run('UPDATE steel_contacts SET closed=1,due=NULL WHERE job=?',j.id);
        event(j.id,u,'Niet gekregen · '+reason+(detail?' · '+detail:''));
        sentOffers.queueArchive(j.id);
      });
      void sentOffers.drainArchives().catch(error=>console.warn('Archiveren wordt opnieuw geprobeerd:',error.message));
      return {ok:true,history:offerHistory()};
    }
    if(p.action==='saveOfferDetails'){
      if(!u.rbac)need(u,cid,'aanvragen');
      const existing=one('SELECT kind,customer_ref FROM steel_offer_details WHERE job=?',j.id);
      const details=offerDetails(p),customerRef=useOfferCustomer(u,p,details,existing.customer_ref);
      const issued=one('SELECT number FROM offer_issued WHERE job=?',j.id);
      if(issued)details.officialNumber=issued.number;
      else if(details.officialNumber&&one('SELECT 1 FROM offer_issued WHERE company=? AND number=?',cid,details.officialNumber))fail(409,'Dit offertenummer is al in gebruik.');
      saveOfferDetails(j.id,existing.kind,details,!changeAmount,customerRef);
      return {ok:true};
    }
    if(p.action==='manualReminder')needOfferAccess(u,cid);
    if(['send','remind','manualReminder','retry','award','followRecipient'].includes(p.action)&&one('SELECT lossReason FROM steel_offer_followup WHERE job=?',j.id)?.lossReason)fail(409,'Deze offerte is gemeld als niet gekregen.');
    const marked=one('SELECT version FROM steel_sent_offers WHERE job=?',j.id);
    if(p.action==='followNote'||p.action==='followRecipient'){
      if(!u.rbac)need(u,cid,'aanvragen');if(!marked||j.won)fail(409,'Dit dossier is niet open voor opvolging.');
      if(p.action==='followNote')transaction(()=>history.recordNote(j.id,u,text(p.note,2000)));
      else{
        const recipient=String(p.to||'').trim().toLowerCase();
        if(!email(recipient))fail(400,'Vul een geldig e-mailadres in.');
        transaction(()=>{if(run('INSERT OR IGNORE INTO steel_contacts(job,email) VALUES(?,?)',j.id,recipient).changes)event(j.id,u,'Inschrijver toegevoegd voor opvolging',recipient);});
      }
      return {ok:true};
    }
    if(p.action==='createCalc'){
      need(u,cid,'calculeren');if(j.won)fail(409,'Dit traject is gegund.');await ensureCalculatorCompany(session,cid);
      const {id}=await remote(session,cid,'create',0,{id:j.id,name:j.name});
      if(!Number.isSafeInteger(id)||id<1)fail(503,'De Calculator gaf geen berekening terug.');
      if(p.embedded===true)return {url:calculator+'/api/dashboard/embedded-open',code:identity.issue(session,'','open',id)};
      return {url:calculator+'/api/dashboard/open',code:identity.issue(session,cid,'open',id)};
    }
    if(p.action==='snapshot'){
      need(u,cid,'calculeren');if(j.won||!Number.isSafeInteger(p.calc)||p.calc<1)fail(409,'Kies een open calculatie.');
      await ensureCalculatorCompany(session,cid);
      const snap=await remote(session,cid,'snapshot',p.calc);
      const pdf=Buffer.from(snap.pdf||'','base64'),mins=Math.round(snap.days*settings(cid).hoursPerDay*60);
      if(snap.projectId!==p.calc||!Number.isSafeInteger(snap.cents)||snap.cents<=0||!Number.isSafeInteger(mins)||mins<=0||pdf.length>2600000||!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))fail(422,'Deze offerte heeft geen geldig bedrag, urenbudget of PDF.');
      transaction(()=>{const active=readState().users.find(x=>x.id===u.id&&x.status==='actief');if(!one('SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?',session.token_hash,ts()))fail(401,'De dashboardaanmelding is verlopen.');need(active,cid,'calculeren');
        if(!run('UPDATE steel_jobs SET version=version+1 WHERE id=? AND won IS NULL AND version=?',j.id,j.version).changes)fail(409,'Het dossier is gewijzigd. Open het opnieuw.');
        run('INSERT INTO steel_versions VALUES(?,?,?,?,?,?,?,?)',j.id,j.version+1,ts(),u.name,p.calc,snap.cents,mins,pdf);sentOffers.rememberVariant(j.id,j.version+1,snap);event(j.id,u,'Offerteversie '+(j.version+1)+' vastgelegd');
        run('UPDATE steel_contacts SET due=NULL WHERE job=?',j.id);});return {ok:true};
    }
    if(['send','remind','manualReminder'].includes(p.action)&&p.from){
      const kind=one('SELECT kind FROM steel_offer_details WHERE job=?',j.id)?.kind;
      const selection=offerMailSender(cid,kind,u.id);
      if(selection.sender?.email!==p.from)fail(409,selection.error||'De afzender is gewijzigd. Open de mail opnieuw.');
    }
    if(p.action==='manualReminder'){
      if(!mail.ready()||j.won||!j.version||p.version!==j.version)fail(409,'Controleer de mailverbinding en de actuele offerteversie.');
      const recipients=query(`SELECT m.email FROM steel_mail m JOIN steel_contacts c ON c.job=m.job AND c.email=m.email
        WHERE m.job=? AND m.v=? AND m.kind='offerte' AND m.status='aangeboden' AND c.closed=0`,j.id,j.version).map(r=>r.email);
      const imported=marked?.version===j.version&&recipients.length===0;
      const recipient=String(imported?importedRecipient(j.id):recipients.length===1?recipients[0]:'').trim().toLowerCase();
      if(!email(recipient)||one('SELECT 1 FROM steel_contacts WHERE job=? AND email=? AND closed=1',j.id,recipient))
        fail(409,'Er is geen unieke ontvanger voor deze offerte. Controleer het opgeslagen e-mailadres van de contactpersoon en de verzendstatus.');
      const id=transaction(()=>{
        if(one("SELECT 1 FROM steel_mail WHERE job=? AND v=? AND email=? AND ((kind='handmatige herinnering' AND status IN ('wacht','bezig','onzeker')) OR (kind='herinnering' AND status IN ('bezig','onzeker')))",j.id,j.version,recipient))
          fail(409,'Er staat al een herinnering in de verzendrij of de verzending moet eerst worden gecontroleerd.');
        const step=one("SELECT coalesce(max(reminder_step),0)+1 AS next FROM steel_mail WHERE job=? AND v=? AND email=? AND kind='handmatige herinnering'",j.id,j.version,recipient).next;
        const id=enqueue(j,recipient,'handmatige herinnering',u.name,u.id,false,step);
        run("DELETE FROM steel_mail WHERE job=? AND v=? AND email=? AND kind='herinnering' AND automatic=1 AND status='wacht'",j.id,j.version,recipient);
        return id;
      });
      await drain();
      const sent=one('SELECT status FROM steel_mail WHERE id=?',id)?.status;
      if(sent==='fout'||sent==='onzeker')fail(502,sent==='onzeker'?'De verzending is onzeker. Controleer eerst de verzonden e-mail.':'De herinnering kon niet worden verstuurd.');
      return {sent:sent==='aangeboden'};
    }
    if(p.action==='send'||p.action==='remind'){
      need(u,cid,'verzenden');if(j.won||!j.version||p.version!==j.version)fail(409,'Controleer de actuele offerteversie.');
      const to=[...new Set((Array.isArray(p.to)?p.to:[]).map(x=>String(x).trim().toLowerCase()))];
      if(!to.length||to.length>25||!to.every(email))fail(400,'Vul geldige ontvangers in (maximaal 25).');
      transaction(()=>{for(const recipient of to){const existing=one('SELECT * FROM steel_contacts WHERE job=? AND email=?',j.id,recipient);
        if(existing?.closed||p.action==='remind'&&!one("SELECT 1 FROM steel_mail WHERE job=? AND email=? AND v=? AND status='aangeboden' AND kind='offerte'",j.id,recipient,j.version))fail(409,'Deze ontvanger heeft geen openstaande verzonden offerte.');
        run('INSERT OR IGNORE INTO steel_contacts(job,email) VALUES(?,?)',j.id,recipient);enqueue(j,recipient,p.action==='send'?'offerte':'herinnering',u.name,u.id);}});
      await drain();return {ok:true};
    }
    if(p.action==='retry'){
      need(u,cid,'verzenden');
      const delivery=one('SELECT * FROM steel_mail WHERE job=? AND id=?',j.id,p.delivery);
      if(!delivery||j.won||delivery.v!==j.version||!['fout','onzeker'].includes(delivery.status)||delivery.status==='onzeker'&&p.checked!==true)fail(409,'Controleer eerst de verzending.');
      const kind=one('SELECT kind FROM steel_offer_details WHERE job=?',j.id)?.kind;
      const selected=offerMailSender(cid,kind,u.id);
      if(!selected.sender)fail(409,selected.error);
      if(emailSettings.resolve(cid,kind)&&(selected.sender.id!==(delivery.sender_id||'')||selected.sender.email!==delivery.sender)){
        transaction(()=>{
          run('DELETE FROM steel_mail WHERE id=?',delivery.id);
          enqueue(j,delivery.email,delivery.kind,u.name,u.id,Boolean(delivery.automatic),delivery.reminder_step);
        });
      }else run("UPDATE steel_mail SET status='wacht' WHERE id=?",delivery.id);
      event(j.id,u,'Verzending opnieuw ingepland',delivery.email);await drain();return {ok:true};
    }
    if(['note','lost','award'].includes(p.action)){
      if(!u.rbac)need(u,cid,p.action==='award'?'gunnen':'aanvragen');const recipient=String(p.to||'');
      if(!one('SELECT 1 FROM steel_contacts WHERE job=? AND email=? AND closed=0',j.id,recipient)||j.won)fail(409,'Dit traject is afgesloten.');
      transaction(()=>{if(p.action==='award'){
        if(!(marked?.version===j.version&&j.version>0)&&!one("SELECT 1 FROM steel_mail WHERE job=? AND email=? AND v=? AND kind='offerte' AND status='aangeboden'",j.id,recipient,j.version))fail(409,'De actuele offerteversie is nog niet verzonden aan deze inschrijver.');
        const at=ts();run('UPDATE steel_jobs SET won=?,winner=? WHERE id=?',at,recipient,j.id);run('INSERT INTO steel_project_status VALUES(?,?) ON CONFLICT(job) DO UPDATE SET status=excluded.status',j.id,'Wachten op order');createDvUpsell(j.id,at,recipient);run('UPDATE steel_contacts SET due=NULL WHERE job=?',j.id);
      }else {
        run('UPDATE steel_contacts SET closed=?,due=NULL WHERE job=? AND email=?',Number(p.action==='lost'),j.id,recipient);
        run("UPDATE steel_mail SET status='vervallen' WHERE job=? AND email=? AND kind='herinnering' AND status='wacht'",j.id,recipient);
      }
      if(p.action==='lost')run('UPDATE steel_offer_followup SET restored=0 WHERE job=?',j.id);
      if(p.action==='note')history.recordNote(j.id,u,text(p.note,2000),recipient);
      else event(j.id,u,p.action==='award'?'Opdracht gegund':'Afgewezen',recipient);});return {ok:true};
    }
    if(p.action==='scheduleProject'||p.action==='prepareProject'){
      need(u,cid,'plannen');
      if(!j.won)fail(409,'Leg eerst een akkoord vast.');
      if(p.action==='scheduleProject'){
      for(const date of [p.startDate,p.endDate]){
        if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||
          new Date(date).toISOString().slice(0,10)!==date)fail(400,'Vul twee geldige datums in.');
      }
      if(p.endDate<p.startDate)fail(400,'De verwachte einddatum moet op of na de startdatum liggen.');
      }
      let site=null;
      if(p.action==='prepareProject'){
        site=await projectSite(p);
      }
      transaction(()=>{
        control.ensureOpen(j.id,p.controlRevision);
        if(site){
          run('INSERT INTO steel_project_sites VALUES(?,?,?,?,?,?,?) ON CONFLICT(job) DO UPDATE SET street=excluded.street,number=excluded.number,zip=excluded.zip,city=excluded.city,lat=excluded.lat,lng=excluded.lng',j.id,...site);
          event(j.id,u,'Werkadres vastgelegd voor Uren');
        }
        if(p.action==='scheduleProject'){
        const changed=run(`INSERT INTO steel_project_dates(job,start_date,end_date) VALUES(?,?,?)
          ON CONFLICT(job) DO UPDATE SET start_date=excluded.start_date,end_date=excluded.end_date
          WHERE start_date<>excluded.start_date OR end_date<>excluded.end_date`,j.id,p.startDate,p.endDate);
        run('UPDATE steel_jobs SET planned=coalesce(planned,?) WHERE id=?',ts(),j.id);
        if(changed.changes)event(j.id,u,'Project ingepland van '+p.startDate+' t/m '+p.endDate);
        }
      });
      return {ok:true};
    }
    if(p.action==='plan'){
      need(u,cid,'plannen');if(!j.won)fail(409,'Leg eerst een akkoord vast.');
      const member=hoursMembers(s.users,cid).find(x=>x.id===p.worker&&x.status==='actief'&&x.urenRole==='worker'&&hasRouteAccess(x,'uren'));
      if(!member)fail(400,'Kies een actieve monteur van dit bedrijf met toegang tot Uren.');
      hours(cid).plan(j,p,member,hoursMembers(s.users,cid),fail);
      run('UPDATE steel_jobs SET planned=coalesce(planned,?) WHERE id=?',ts(),j.id);event(j.id,u,'Ingepland op '+p.day+' voor '+member.name);return {ok:true};
    }
    if(p.action==='handle'){
      need(u,cid,'melding');
      const budget=control.projectPlanning(j.id)?.budgetMinutes??one('SELECT minutes FROM steel_versions WHERE job=? AND v=?',j.id,j.version)?.minutes;
      if(!j.planned||!budget||minutes(cid,j.id)*100<budget*settings(cid).threshold)fail(409,'De grens is niet bereikt.');
      run('INSERT OR REPLACE INTO steel_alerts VALUES(?,?,?,?)',j.id,ts(),u.id,text(p.note,500));event(j.id,u,'Urenmelding afgehandeld');return {ok:true};
    }
    fail(400,'Onbekende actie.');
  }
  function sentDrawing(job,company,read){
    return one(`SELECT ${read?'d.pdf':'1 AS available'} FROM steel_jobs j
      LEFT JOIN steel_sent_offers x ON x.job=j.id
      LEFT JOIN steel_versions v ON v.job=j.id AND v.v=j.version
      JOIN steel_sent_drawings d ON d.company=j.company AND d.calc=coalesce(x.calc,v.calc)
      WHERE j.id=? AND j.company=?`,job,company);
  }
  function currentOfferDrawing(job,company){
    return one(`SELECT coalesce(x.calc,v.calc) AS calc,s.native_id,ref.variant,1 AS recorded
      FROM steel_jobs j JOIN steel_settings s ON s.company=j.company
      LEFT JOIN steel_sent_offers x ON x.job=j.id
      LEFT JOIN steel_versions v ON v.job=j.id AND v.v=coalesce(x.version,j.version)
      LEFT JOIN steel_version_variants ref ON ref.job=j.id AND ref.v=v.v
      WHERE j.id=? AND j.company=? AND s.native_id IS NOT NULL AND coalesce(x.calc,v.calc)>0`,job,company);
  }
  async function drawingAttachment(u,id,current=false){
    const job=one('SELECT * FROM steel_jobs WHERE id=?',id);
    if(u.rbac){if(!access.visible(u,job,readState(),'offers'))fail(404,'Tekening niet gevonden.');access.need(u,job.company,'offers.download');}
    if(!job||!hasRouteAccess(u,'offers')||!assigned(u,job.company))fail(404,'Tekening niet gevonden.');
    if(current){
      const source=currentOfferDrawing(id,job.company);
      if(!source)fail(404,'Er is geen Calculator-tekening beschikbaar.');
      return Buffer.from(await sentOffers.workDrawing(source));
    }
    const drawing=sentDrawing(id,job.company,true);
    if(!drawing)fail(404,'Er is geen verzonden tekening opgeslagen.');
    return Buffer.from(drawing.pdf);
  }
  function attachment(u,id,v,uploaded=false){
    const j=one('SELECT * FROM steel_jobs WHERE id=?',id);
    if(!j||!assigned(u,j.company)||!canCalculate(u,j.company)&&!hasRouteAccess(u,'offers'))fail(404,'Offerte niet gevonden.');
    if(u.rbac){if(!access.visible(u,j,readState(),'offers'))fail(404,'Offerte niet gevonden.');access.need(access.financialUser(u,j,readState()),j.company,'offers.download','finance.sale');}
    const doc=uploaded?one('SELECT pdf FROM steel_uploaded_offers WHERE job=?',id):one('SELECT pdf FROM steel_versions WHERE job=? AND v=?',id,v);
    if(!doc)fail(404,'Offerte niet gevonden.');return Buffer.from(doc.pdf);
  }
  function projectFile(u,job,id){
    const j=one('SELECT * FROM steel_jobs WHERE id=?',job);
    if(!j||!j.won||!access.visible(u,j,readState(),'projects'))fail(404,'Bijlage niet gevonden.');
    if(hasCompanyScope(u)){if(!hasRouteAccess(u,'projects')||!withinCompanyScope(u,j.company))fail(404,'Bijlage niet gevonden.');}
    else context(u,j.company,'projects');
    const doc=one('SELECT pdf FROM steel_project_files WHERE job=? AND id=?',job,id);
    if(!doc)fail(404,'Bijlage niet gevonden.');
    const bytes=Buffer.from(doc.pdf);bytes.type=fileType(bytes)||'application/pdf';return bytes;
  }
  function requestCallOffer(user,companyId,leadId){
    requireKind(companyId,'ST');
    if(!hasRouteAccess(user,'offers'))fail(403,'Geen toegang tot offertes.');
    need(user,companyId,'aanvragen');
    const lead=requireVisibleLead(readState(),leadId,user,companyId),job=randomUUID(),at=ts();
    if(run('INSERT OR IGNORE INTO steel_jobs(id,company,lead,name,created) VALUES(?,?,?,?,?)',job,companyId,lead.id,lead.title||lead.name,at).changes){numbers.assign(job,companyId,'ST',at);access.setOwner(job,user);}
    return one('SELECT id FROM steel_jobs WHERE company=? AND lead=?',companyId,lead.id).id;
  }
  function requestCallCommitment(user,companyId,leadId,selection){
    requireKind(companyId,'ST');
    if(!hasRouteAccess(user,'offers')||!hasRouteAccess(user,'customers'))fail(403,'Geen toegang tot offertes of het klantenbestand.');
    need(user,companyId,'aanvragen');
    const lead=requireVisibleLead(readState(),leadId,user,companyId);
    if(one('SELECT id FROM steel_jobs WHERE company=? AND lead=?',companyId,leadId))fail(409,'Voor deze lead bestaat al een offertetraject.');
    if(!selection?.customerId||!selection?.contactId||!preparations.contacts(selection.customerId).some(person=>person.id===selection.contactId))fail(400,'Kies een klant en een contactpersoon uit het klantenbestand.');
    const result=preparations.requestLead(lead,companyId,projectDay.format(ts()),user,selection);attention.sync();return result.id;
  }
  // Preview is a read-only projection of local rows. Never synchronize external
  // offers, refresh attention flags, clear alerts or issue a calculator lease.
  function previewRecords(u,s){
    const records=[];
    for(const c of s.companies){
      const own=chief(u)||u.companyId===c.id||hasCompanyScope(u)&&withinCompanyScope(u,c.id);
      if(!own)continue;
      const offers=canWorkOffer(u,c.id),projects=hasRouteAccess(u,'projects')&&projectAssigned(u,c.id);
      const calculator=canCalculate(u,c.id);
      if(!offers&&!projects&&!calculator)continue;
      for(const row of query(`SELECT j.id,j.name,j.company,j.lead,j.won,ps.status,pi.name AS projectName,
          f.lossReason,coalesce(v.calc,x.calc) AS calc FROM steel_jobs j
          LEFT JOIN steel_offer_followup f ON f.job=j.id LEFT JOIN steel_project_status ps ON ps.job=j.id
          LEFT JOIN steel_project_info pi ON pi.job=j.id LEFT JOIN steel_sent_offers x ON x.job=j.id
          LEFT JOIN steel_versions v ON v.job=j.id AND v.v=j.version WHERE j.company=? ORDER BY j.created DESC`,c.id)){
        const record={id:row.id,name:row.name,company:c.id};
        if(row.won&&projects&&(row.status!=='Wachten op order'||hasRouteAccess(u,'waiting-orders'))&&access.visible(u,row,s,'projects'))
          records.push({...record,name:row.projectName||row.name,kind:'projects'});
        if(!row.won&&offers&&(!row.lossReason||hasRouteAccess(u,'archive'))&&access.visible(u,row,s,'offers'))
          records.push({...record,kind:'offers'});
        if(calculator&&row.calc&&access.visible(u,row,s,'calculator'))records.push({...record,id:String(row.calc),kind:'calculator'});
      }
      if(calculator&&hasRouteAccess(u,'nieuw')){
        for(const row of preparations.list([c]).rows)if(access.prepVisible(u,row))records.push({id:row.id,name:row.name,company:c.id,kind:'calculator'});
      }
    }
    return records;
  }
  const installation={
    read:cid=>({config:settings(cid),profile:profile(cid),series:numbers.view(cid),templates:trajectoryTemplates(cid),email:emailSettings.view(cid),images:images.refs(cid)}),
    remote:(session,input)=>remote(session,readState().companies[0]?.id||'','company-install',0,input),
    save(cid,input,nativeId){
      const current=settings(cid),cfg={...current,nativeId:nativeId??current.nativeId};
      if(input.planning){const {threshold,hoursPerDay,planningPercent}=input.planning;
        if(!number(threshold,1,100)||!number(hoursPerDay,0.1,100)||!Number.isSafeInteger(planningPercent)||planningPercent<1||planningPercent>10000)fail(400,'Controleer de planningsinstellingen.');
        Object.assign(cfg,{threshold,hoursPerDay,planningPercent});}
      if(cfg.nativeId&&one('SELECT 1 FROM steel_settings WHERE native_id=? AND company<>?',cfg.nativeId,cid))fail(409,'Het Calculator-bedrijf is al gekoppeld.');
      run('INSERT INTO steel_settings VALUES(?,?,?) ON CONFLICT(company) DO UPDATE SET native_id=excluded.native_id,json=excluded.json',cid,cfg.nativeId,JSON.stringify(cfg));
      if(cfg.nativeId)run('UPDATE steel_profile_recovery SET company=NULL WHERE company=?',cid);
      if(input.series)numbers.configure(cid,input.series);
      if(input.profile)writeProfile(cid,input.profile);
      if(input.templates){
        const out={};for(const kind of ['ST','DV','maintenance']){
          const item=input.templates[kind];if(!item)continue;const d=item.design;
          if(!d||!['plain','line','banner'].includes(d.layout)||!/^#[a-f0-9]{6}$/i.test(d.color))fail(400,'Controleer de e-mailopmaak.');
          out[kind]={design:{layout:d.layout,color:d.color,heading:text(d.heading,150),footer:d.footer?text(d.footer,1000):''}};
          for(const key of ['subject','message','reminderSubject','reminder','manualSubject','manualReminder'])if(item[key])out[kind][key]=text(item[key],key.toLowerCase().includes('subject')?180:4000);
        }
        run('INSERT INTO steel_trajectory_templates VALUES(?,?) ON CONFLICT(company) DO UPDATE SET json=excluded.json',cid,JSON.stringify(out));
      }
      if(input.mailImages){const refs=images.refs(cid);for(const slot of ['logo','handtekening'])if(input.mailImages[slot])refs[slot]=images.stage(cid,input.mailImages[slot]).hash;images.save(cid,refs);}
      if(input.emailMode&&input.emailMode!=='keep'){
        let current=emailSettings.view(cid);
        // Never enable an untested sender; existing activation is preserved unless explicitly changed.
        if(current.enabled||current.legacy)current=emailSettings.update(cid,{action:'deactivate',version:current.version},false);
        current=emailSettings.update(cid,{action:'save',version:current.version,routes:input.emailRoutes||{}},false);
        if(input.emailMode==='on')emailSettings.update(cid,{action:'activate',version:current.version},false);
        else emailSettings.update(cid,{action:'deactivate',version:current.version},false);
      }
    }
  };
  return {state,act,canNotify,projectList,projectOverview:control.projectOverview,projectSignals:control.projectSignals,projectPlanning:control.projectPlanning,captureProjectWeek:control.captureProjectWeek,previewRecords,identity,attachment,drawingAttachment,purchaseOrderFile:purchaseOrders.attachment,projectFile,tick,settings,allowed,sentOffers,calcCompanies,setCalcCompanies,pruneCalcCompanies,calculatorMail,offerMonitor,controlekamerOfferNotes,steelReports,preparationFollowUps,installation,requestCallOffer,requestCallCommitment,preparationAttention:attention.list,emailAdministration,emailSettings,sendMaintenanceEmail};
}

