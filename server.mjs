import {resolveRoles} from './public/role-resolver.mjs';
import {createRoleManagement,managesRoles,assignsRoles} from './role-management.mjs';
import {can,scopeFor,permissionGroups} from './public/permissions.mjs';
import {hoursMembers,hoursCompany,hoursRights} from './uren/accounts.mjs';
import http from 'node:http';
import {createCallList} from './call-list.mjs';
import {createUserDossiers,MAX_DOCUMENT_BYTES} from './user-dossiers.mjs';
import {createBugReports} from './bug-reports.mjs';
import {createNotifications} from './steel/notifications.mjs';
import {steelWorkflow} from './steel/workflow.mjs';
import {createSenderStore} from './steel/senders.mjs';
import {companyOnboarding} from './company-onboarding.mjs';
import {urenHandler} from './uren/dashboard.mjs';
import {steelHourStores} from './steel/hours.mjs';
import {createCustomerStore} from './customer-store.mjs';
import {createDvProducts} from './dv-products.mjs';
import {createMaintenance,MAINTENANCE_STAGES,REJECTION_REASONS} from './maintenance.mjs';
import {DatabaseSync} from 'node:sqlite';
import {randomBytes,randomUUID,createHash,scrypt as scryptCallback,scryptSync,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {mkdirSync,readFileSync,rmSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {callOutcomeNames,createDemoState,getWorkspace,recordCall,transferUser,indexLeadVisibility,isLeadVisibleToCompany,hasCompanyScope,withinCompanyScope,visibleCompanyIds,accessAreas,hasSectionAccess,hasAccessRestrictions,isAccessOwner,navigationSections,orderedNavigation,hasRouteAccess,isNavigationAdmin,dashboardRoles} from './public/model.mjs';
import {normalizeBouwberichtenFilterUrl} from './public/bouwberichten-filters.mjs';
import {createScraperBroker} from './scraper/broker.mjs';
import {effectiveLeadContact,hasLeadContact,contactFingerprint,partyContact} from './public/selected-contact.mjs';
import {buildControlekamer,controlekamerSections,orderedControlekamerSections} from './public/controlekamer-model.mjs';

const scrypt=promisify(scryptCallback), ROOT=path.dirname(fileURLToPath(import.meta.url));
const DAY=86400000,SESSION_AGE=12*60*60*1000,REMEMBERED_SESSION_AGE=30*DAY,INVITE_AGE=7*DAY;
const roles=dashboardRoles;
const digest=value=>createHash('sha256').update(value).digest('hex');
const token=()=>randomBytes(32).toString('base64url');
const id=p=>`${p}-${randomUUID()}`;
const iso=t=>new Date(t).toISOString();
class ApiError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new ApiError(status,message);};
const text=(v,label,max=200,min=1)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail(400,`${label}: vul ${min===1?'een geldige waarde':`minimaal ${min} tekens`} in (maximaal ${max} tekens).`);return v.trim();};
const emailValue=v=>{const email=text(v,'E-mailadres',254).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Vul een geldig e-mailadres in.');return email;};
const tokenValue=v=>{if(typeof v!=='string'||!/^[A-Za-z0-9_-]{32,128}$/.test(v))fail(400,'Deze uitnodigingslink is ongeldig.');return v;};
const publicUser=u=>({id:u.id,name:u.name,email:u.email,companyId:u.companyId,role:u.role,status:u.status});
const accountForViewer=(user,viewer)=>({
 ...publicUser(user),
 ...((user.id===viewer.id||isNavigationAdmin(viewer))&&user.rbac?{rbac:user.rbac,assignedRoles:user.roleBinding.assignments,exceptionsCount:Object.values(user.roleBinding.exceptions).reduce((n,e)=>n+Object.keys(e).length,0)}:{}),
 ...(hasCompanyScope(user)&&(user.id===viewer.id||isNavigationAdmin(viewer))?{visibleCompanyIds:user.visibleCompanyIds}:{}),
 ...((user.id===viewer.id||isNavigationAdmin(viewer))&&user.urenRole?{urenRole:user.urenRole}:{}),
 ...(!hasSectionAccess(viewer,'people')&&user.id!==viewer.id?{email:''}:{}),
 ...(user.sectionAccess&&(user.id===viewer.id||isNavigationAdmin(viewer))?{sectionAccess:user.sectionAccess}:{}),
 ...(user.menuAccess&&(user.id===viewer.id||isNavigationAdmin(viewer))?{menuAccess:user.menuAccess}:{})
});
function scopedAccessState(state,actor){
 const leads=hasSectionAccess(actor,'leads'),sources=hasSectionAccess(actor,'sources'),people=hasSectionAccess(actor,'people'),settings=hasSectionAccess(actor,'settings');
 if(leads&&sources&&people&&settings)return state;
 return {
  ...state,
  ...(!leads?{leads:[],archivedLeads:[],reportLeads:[],archivedCompanies:[],workspaces:{},callLog:[],leadPickups:[]}:{}),
  feed:leads?state.feed.filter(item=>item.leadId||(sources&&people&&settings)):[],
  ...(!sources?{sources:leads?state.sources.map(({id,name,kind,provider,deleted})=>({id,name,kind,provider,deleted})):[]}:{}),
  ...(!people?{invitations:[]}:{}),
  ...(!settings?{settings:{...(leads?{cooldownHours:state.settings.cooldownHours,callList:state.settings.callList}:{}),...(state.settings.navigationOrder?{navigationOrder:state.settings.navigationOrder}:{})}}:{})
 };
}
const isLeadSource=source=>!!source&&!source.deleted&&source.id!=='outlook'&&(!source.kind||source.kind==='lead');
const sourceProvider=source=>['generic','bouwberichten'].includes(source?.provider)?source.provider:source?.id==='bouw'?'bouwberichten':'generic';
const canonicalJson=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const importText=(value,label,max)=>value===undefined||value===null?'':text(value,label,max,0);
const workspaceContactFields=['contactName','contactEmail','contactPhone'];
function normalizeWorkspaceContact(value){
 const fields={contactName:['Naam contactpersoon',120],contactEmail:['E-mailadres contactpersoon',254],contactPhone:['Rechtstreeks telefoonnummer',60]};
 const contact={};
 for(const [field,[label,max]]of Object.entries(fields)){
  const raw=value[field]??'';
  if(typeof raw!=='string'||/[\u0000-\u001f\u007f-\u009f]/.test(raw))fail(400,`${label}: gebruik een geldige waarde zonder regeleinden of besturingstekens.`);
  contact[field]=text(raw,label,max,0);
 }
 if(contact.contactEmail){
  if(!/^[A-Za-z0-9.!#$%&'*+/=^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(contact.contactEmail))fail(400,'Vul een geldig e-mailadres van de contactpersoon in.');
  contact.contactEmail=contact.contactEmail.toLowerCase();
 }
 if(contact.contactPhone&&(!/^\+?[\d ()\-./]+$/.test(contact.contactPhone)||!/^\d{6,15}$/.test(contact.contactPhone.replace(/\D/g,''))))fail(400,'Vul een geldig rechtstreeks telefoonnummer in (6 tot 15 cijfers).');
 if(!contact.contactName&&(contact.contactEmail||contact.contactPhone))fail(400,'Vul ook de naam van de contactpersoon in.');
 return contact;
}
function projectWebsite(value){
 const address=importText(value,'Project- of organisatiesite',2000);if(!address)return'';
 try{const url=new URL(address);if(!['https:','http:'].includes(url.protocol)||url.username||url.password||url.href.length>2000)throw Error();return url.href;}catch{fail(400,'Gebruik een geldige http(s)-website.');}
}
function normalizeProjectDetails(value){
 if(value==null)return null;
 if(typeof value!=='object'||Array.isArray(value))fail(400,'De projectdetails moeten een object zijn.');
 const fields={plan:150,subplan:150,address:256,scope:120,surface:120,layers:40,sustainability:850,primaryRole:100};
 const details=Object.fromEntries(Object.entries(fields).map(([key,max])=>[key,importText(value[key],'Projectdetails',max)]));
 for(const key of ['scheduleStart','scheduleEnd']){
  const date=importText(value[key],'Projectplanning',10);
  if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||iso(Date.parse(date)).slice(0,10)!==date))fail(400,'Gebruik een geldige projectdatum.');
  details[key]=date;
 }
 details.website=projectWebsite(value.website);details.primaryWebsite=projectWebsite(value.primaryWebsite);
 const parties=value.parties??[];
 if(!Array.isArray(parties)||parties.length>16)fail(400,'Gebruik maximaal 16 betrokken organisaties.');
 details.parties=parties.map(party=>{
  if(!party||typeof party!=='object'||Array.isArray(party))fail(400,'De betrokken organisatie is ongeldig.');
  const phone=importText(party.phone,'Telefoonnummer',30),email=importText(party.email,'E-mailadres',254);
  if(phone&&!/^[+\d ()-]{6,30}$/.test(phone))fail(400,'Vul een geldig telefoonnummer in.');
  return{name:text(party.name,'Organisatie',120),role:importText(party.role,'Rol',100),phone,email:email?emailValue(email):'',website:projectWebsite(party.website)};
 });
 return details;
}
function normalizeImportItem(item){
 if(!item||typeof item!=='object'||Array.isArray(item))fail(400,'Iedere importvermelding moet een object zijn.');
 let sourceUrl=importText(item.sourceUrl,'Bronverwijzing',2000);
 if(sourceUrl){try{const parsed=new URL(sourceUrl);if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error();parsed.hash='';sourceUrl=parsed.href;if(sourceUrl.length>2000)throw Error();}catch{fail(400,'Gebruik een geldige http(s)-bronverwijzing zonder inloggegevens.');}}
 let externalId=importText(item.externalId,'Extern project-ID',128);if(!externalId){if(!sourceUrl)fail(400,'Geef een extern project-ID of een bronverwijzing op.');externalId='url:'+digest(sourceUrl);}
 const fields={title:text(item.title,'Projectnaam',150),organization:importText(item.organization,'Organisatie',120),city:importText(item.city,'Plaats',100),contact:importText(item.contact,'Contactpersoon',100),phone:importText(item.phone,'Telefoonnummer',30),email:importText(item.email,'E-mailadres',254),description:importText(item.description,'Projectomschrijving',3000),phase:importText(item.phase,'Projectfase',120),budget:importText(item.budget,'Budget',120),sourceUrl,sourceUpdatedAt:importText(item.sourceUpdatedAt,'Brondatum',100)};
 if(fields.email)fields.email=emailValue(fields.email);
 if(fields.phone&&!/^[+\d ()-]{6,30}$/.test(fields.phone))fail(400,'Vul een geldig telefoonnummer in.');
 if(fields.sourceUpdatedAt){if(!/^\d{4}-\d{2}-\d{2}T/.test(fields.sourceUpdatedAt)||!Number.isFinite(Date.parse(fields.sourceUpdatedAt)))fail(400,'Gebruik een geldige ISO-datum met tijd voor de brondatum.');fields.sourceUpdatedAt=iso(Date.parse(fields.sourceUpdatedAt));}
 if(Object.hasOwn(item,'projectDetails'))fields.projectDetails=normalizeProjectDetails(item.projectDetails);
 const image=item.projectImage?decodeImage(item.projectImage,'projectimpressie'):null;
 return{externalId,fields,image,providedFields:Object.keys(fields).filter(field=>Object.hasOwn(item,field))};
}
const MAX_LOGO_BYTES=256*1024,MAX_LOGO_DIMENSION=2048;
function logoDimensions(bytes,mime){
 if(mime==='image/png'){
  if(bytes.length<45||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(8)!==13||bytes.toString('ascii',12,16)!=='IHDR')return null;
  const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);let offset=8,hasPixels=false,hasEnd=false;
  while(offset+12<=bytes.length){const length=bytes.readUInt32BE(offset),kind=bytes.toString('ascii',offset+4,offset+8);if(length>bytes.length-offset-12||!/^[A-Za-z]{4}$/.test(kind))return null;if(kind==='IDAT'&&length>0)hasPixels=true;offset+=length+12;if(kind==='IEND'){if(length!==0||offset!==bytes.length)return null;hasEnd=true;break;}}
  return hasPixels&&hasEnd?{width,height}:null;
 }
 if(mime==='image/jpeg'){
  if(bytes.length<12||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)return null;
  const frames=new Set([192,193,194,195,197,198,199,201,202,203,205,206,207]);let offset=2,frame=null;
  while(offset<bytes.length-2){if(bytes[offset++]!==255)return null;while(offset<bytes.length&&bytes[offset]===255)offset++;const marker=bytes[offset++];if(marker===217)return null;if(marker===1||marker>=208&&marker<=215)continue;if(offset+2>bytes.length)return null;const length=bytes.readUInt16BE(offset);if(length<2||length>bytes.length-offset)return null;if(marker===218)return frame&&length>=6&&bytes.length-offset-length>2?frame:null;if(frames.has(marker)){if(length<8||frame)return null;frame={width:bytes.readUInt16BE(offset+5),height:bytes.readUInt16BE(offset+3)};}offset+=length;}
  return null;
 }
 if(mime==='image/webp'){
  if(bytes.length<26||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP'||bytes.readUInt32LE(4)+8!==bytes.length)return null;
  let offset=12,canvas=null,frame=null;
  while(offset+8<=bytes.length){const kind=bytes.toString('ascii',offset,offset+4),length=bytes.readUInt32LE(offset+4),start=offset+8;if(length>bytes.length-start)return null;
   if(kind==='VP8X'){if(length!==10)return null;canvas={width:bytes.readUIntLE(start+4,3)+1,height:bytes.readUIntLE(start+7,3)+1};}
   else if(kind==='VP8 '){if(length<10||bytes[start]&1||!bytes.subarray(start+3,start+6).equals(Buffer.from([157,1,42])))return null;frame={width:bytes.readUInt16LE(start+6)&16383,height:bytes.readUInt16LE(start+8)&16383};}
   else if(kind==='VP8L'){if(length<5||bytes[start]!==47)return null;frame={width:1+((bytes[start+1]|bytes[start+2]<<8)&16383),height:1+((bytes[start+2]>>6|bytes[start+3]<<2|bytes[start+4]<<10)&16383)};}
   else if(kind==='ANIM'||kind==='ANMF')return null;
   offset=start+length+(length%2);
  }
  if(offset!==bytes.length||!frame||canvas&&(canvas.width!==frame.width||canvas.height!==frame.height))return null;
  return canvas||frame;
 }
 return null;
}
function decodeImage(value,label='logo'){
 const invalid=`Kies een ${label==='logo'?'geldig':'geldige'} PNG-, JPEG- of WebP-${label}.`;
 const tooBig=`Het bestand is te groot. Gebruik een afbeelding van maximaal 256 kB.`;
 if(typeof value!=='string')fail(400,invalid);
 if(value.length>Math.ceil(MAX_LOGO_BYTES/3)*4+64)fail(413,tooBig);
 const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
 if(!match||match[2].length%4!==0)fail(400,invalid);
 const bytes=Buffer.from(match[2],'base64');if(bytes.length>MAX_LOGO_BYTES)fail(413,tooBig);
 if(bytes.toString('base64')!==match[2])fail(400,'Het bestand bevat ongeldige afbeeldingsgegevens.');
 const dimensions=logoDimensions(bytes,match[1]);
 if(!dimensions||dimensions.width<1||dimensions.height<1||dimensions.width>MAX_LOGO_DIMENSION||dimensions.height>MAX_LOGO_DIMENSION)fail(400,'Gebruik een geldige afbeelding van maximaal 2048 bij 2048 pixels.');
 return{mime:match[1],bytes};
}
async function passwordHash(password){if(typeof password!=='string'||password.length<12||password.length>256)fail(400,'Gebruik een wachtwoord van minimaal 12 en maximaal 256 tekens.');const salt=randomBytes(16).toString('hex');const hash=await scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});return `${salt}:${Buffer.from(hash).toString('hex')}`;}
async function passwordMatches(password,stored){if(typeof password!=='string'||password.length>256)return false;const [salt,expected]=String(stored||'').split(':');const actual=await scrypt(password,salt||'invalid-password-salt',64,{N:32768,r:8,p:1,maxmem:64*1024*1024});const expectedBytes=expected?Buffer.from(expected,'hex'):Buffer.alloc(64);return expectedBytes.length===actual.length&&timingSafeEqual(expectedBytes,actual)&&!!stored;}

export function createApp(options={}){
 const dataDir=options.dataDir??process.env.DATA_DIR??path.join(ROOT,'data');
 const publicOrigin=options.publicOrigin??process.env.APP_URL??'';
 const secureCookies=options.secureCookies??(process.env.NODE_ENV==='production');
 const adminEmail=emailValue(options.adminEmail??process.env.ADMIN_EMAIL??'jjthtrading@gmail.com');
 const adminName=options.adminName??process.env.ADMIN_NAME??'Beheerder';
 const adminPassword=options.adminPassword??process.env.ADMIN_PASSWORD??'';
 const bootstrapToken=options.bootstrapToken??process.env.BOOTSTRAP_TOKEN??'';
 const demoCleanupId=options.demoCleanupId??process.env.DEMO_CLEANUP_ID??'';
 if(typeof demoCleanupId!=='string'||demoCleanupId!==''&&!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(demoCleanupId))throw Error('DEMO_CLEANUP_ID must be empty or a 1–128 character maintenance identifier.');
 if(adminPassword&&(typeof adminPassword!=='string'||adminPassword.length<12||adminPassword.length>256))throw Error('ADMIN_PASSWORD must contain between 12 and 256 characters.');
 if(process.env.NODE_ENV==='production'&&!publicOrigin)throw Error('APP_URL is required in production.');
 if(publicOrigin&&new URL(publicOrigin).origin!==publicOrigin.replace(/\/$/,''))throw Error('APP_URL must contain only the public origin.');
 const canonicalOrigin=publicOrigin?new URL(publicOrigin):null;
 const aliasesValue=options.publicOriginAliases??process.env.APP_URL_ALIASES??'',aliasOrigins=new Map();
 if(typeof aliasesValue!=='string')throw Error('APP_URL_ALIASES must be a comma-separated list of exact http(s) origins.');
 if(aliasesValue.trim()){
  const values=aliasesValue.split(',').map(value=>value.trim());
  if(!canonicalOrigin||values.length>8)throw Error('APP_URL_ALIASES requires APP_URL and at most eight exact origins.');
  for(const value of values){let alias;try{alias=new URL(value);}catch{throw Error('APP_URL_ALIASES must contain only exact http(s) origins.');}
   if(!['http:','https:'].includes(alias.protocol)||alias.origin!==value||value.includes('*')||alias.origin===canonicalOrigin.origin||aliasOrigins.has(alias.origin))throw Error('APP_URL_ALIASES must contain unique exact http(s) origins distinct from APP_URL.');
   aliasOrigins.set(alias.origin,alias.host);
  }
 }
 const aliasHosts=new Set(aliasOrigins.values());
 if(dataDir!==':memory:')mkdirSync(dataDir,{recursive:true});
 const db=new DatabaseSync(dataDir===':memory:'?':memory:':path.join(dataDir,'dashboard.sqlite'));
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS app_state(id INTEGER PRIMARY KEY CHECK(id=1),json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS credentials(user_id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,password_hash TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS temporary_passwords(user_id TEXT PRIMARY KEY,password_hash TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,creator_id TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS role_invitations(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS invitations(id TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,email TEXT NOT NULL,name TEXT NOT NULL,company_id TEXT NOT NULL,role TEXT NOT NULL,user_id TEXT,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,status TEXT NOT NULL,creator_id TEXT);
 CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL,csrf TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS demo_lead_archives(id TEXT PRIMARY KEY,created_at TEXT NOT NULL,actor_id TEXT NOT NULL,json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS app_migrations(id TEXT PRIMARY KEY,applied_at TEXT NOT NULL,result_json TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS company_logos(company_id TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL,version TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS lead_images(lead_id TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL,version TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS source_import_credentials(source_id TEXT PRIMARY KEY,token_hash TEXT UNIQUE NOT NULL,enabled INTEGER NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS source_import_status(source_id TEXT PRIMARY KEY,last_import_at TEXT,counts_json TEXT,last_error TEXT);
 CREATE TABLE IF NOT EXISTS source_items(source_id TEXT NOT NULL,external_id TEXT NOT NULL,lead_id TEXT NOT NULL,imported_json TEXT NOT NULL,PRIMARY KEY(source_id,external_id));
 CREATE TABLE IF NOT EXISTS provider_items(provider TEXT NOT NULL,external_id TEXT NOT NULL,lead_id TEXT NOT NULL,PRIMARY KEY(provider,external_id));
 CREATE TABLE IF NOT EXISTS lead_import_exclusions(provider TEXT NOT NULL,scope_id TEXT NOT NULL,external_id TEXT NOT NULL,lead_id TEXT NOT NULL,deleted_at TEXT NOT NULL,PRIMARY KEY(provider,scope_id,external_id));
 CREATE TABLE IF NOT EXISTS import_runs(source_id TEXT NOT NULL,run_id TEXT NOT NULL,payload_hash TEXT NOT NULL,result_json TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(source_id,run_id));
 CREATE TABLE IF NOT EXISTS import_errors(id TEXT PRIMARY KEY,source_id TEXT NOT NULL,created_at TEXT NOT NULL,status INTEGER NOT NULL,message TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
 CREATE INDEX IF NOT EXISTS invitations_email ON invitations(email);`);
 if(!db.prepare('PRAGMA table_info(invitations)').all().some(c=>c.name==='all_company_ids'))
  db.exec('ALTER TABLE invitations ADD COLUMN all_company_ids TEXT');
 const roleManagement=createRoleManagement({db,fail});
 const readState=()=>{const s=JSON.parse(db.prepare('SELECT json FROM app_state WHERE id=1').get().json);s.settings.cooldownUnit=s.settings.cooldownUnit==='days'?'days':'hours';const credentials=new Map(db.prepare('SELECT source_id,enabled FROM source_import_credentials').all().map(row=>[row.source_id,row])),statuses=new Map(db.prepare('SELECT * FROM source_import_status').all().map(row=>[row.source_id,row]));for(const source of s.sources){const credential=credentials.get(source.id),status=statuses.get(source.id);source.provider=sourceProvider(source);source.filterUrl??='';source.filterParameters??=[];source.filterSummary??='';source.importConfigured=!source.deleted&&!!credential;source.importEnabled=source.importConfigured&&!!credential.enabled;source.lastImportAt=status?.last_import_at??null;source.lastImportCounts=status?.counts_json?JSON.parse(status.counts_json):null;source.lastImportError=status?.last_error??null;source.enabled=source.importEnabled&&!!source.lastImportAt;}return roleManagement.enrich(s);};
 let stateGeneration=randomUUID();
 const writeState=s=>{stateGeneration=randomUUID();const copy={...s,invitations:[],users:s.users.map(({rbac,...rest})=>rest)};db.prepare('INSERT INTO app_state(id,json) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json').run(JSON.stringify(copy));};
 const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}};
 const customerStore=createCustomerStore({db,transaction,fail,text});
 const dvProducts=createDvProducts({db,transaction,fail,text});
 const maintenance=createMaintenance({db,transaction,fail,text});
 function excludeLeadImports(s,lead,deletedAt){
  const insert=db.prepare('INSERT OR IGNORE INTO lead_import_exclusions(provider,scope_id,external_id,lead_id,deleted_at) VALUES(?,?,?,?,?)');
  const exclude=(provider,sourceId,externalId)=>{if(externalId)insert.run(provider,provider==='bouwberichten'?'':sourceId,externalId,lead.id,deletedAt);};
  for(const mapping of db.prepare('SELECT source_id,external_id FROM source_items WHERE lead_id=?').all(lead.id))exclude(sourceProvider(s.sources.find(source=>source.id===mapping.source_id)),mapping.source_id,mapping.external_id);
  for(const mapping of db.prepare('SELECT provider,external_id FROM provider_items WHERE lead_id=?').all(lead.id))exclude(mapping.provider,'',mapping.external_id);
  if(lead.importExternalId&&lead.source)exclude(sourceProvider(s.sources.find(source=>source.id===lead.source)),lead.source,lead.importExternalId);
  return Number(db.prepare('SELECT COUNT(*) AS count FROM lead_import_exclusions WHERE lead_id=?').get(lead.id).count);
 }
 function archiveLead(s,actor,leadId,reason){
  const lead=s.leads.find(item=>item.id===leadId),archived=s.archivedLeads?.find(item=>item.id===leadId);
  if(!lead){if(!archived)fail(404,'Deze lead bestaat niet.');return {deleted:true,alreadyDeleted:true,leadId,exclusions:Number(db.prepare('SELECT COUNT(*) AS count FROM lead_import_exclusions WHERE lead_id=?').get(leadId).count)};}
  const deletedAt=iso(Date.now()),exclusions=excludeLeadImports(s,lead,deletedAt);
  s.archivedLeads??=[];s.archivedLeads.push({...lead,deletedAt,deletedById:actor.id,deletedByName:actor.name,deletionReason:reason});s.leads=s.leads.filter(item=>item.id!==leadId);
  addFeed(s,actor,null,`Centrale lead verwijderd: ${lead.title}. Rapportages blijven bewaard.`);
  return {deleted:true,alreadyDeleted:false,leadId,exclusions};
 }
 function removeDemoLeads(s,actor,cid){
  const demoLeads=s.leads.filter(lead=>lead.demo===true),removedIds=new Set(demoLeads.map(lead=>lead.id));
  if(removedIds.size){
   const archivedWorkspaces={};
   for(const [companyId,entries]of Object.entries(s.workspaces)){
    const archived=Object.fromEntries(Object.entries(entries).filter(([leadId])=>removedIds.has(leadId)));
    if(Object.keys(archived).length)archivedWorkspaces[companyId]=archived;
   }
   const archive={leads:demoLeads,workspaces:archivedWorkspaces,callLog:s.callLog.filter(call=>removedIds.has(call.leadId)),feed:s.feed.filter(item=>removedIds.has(item.leadId))};
   db.prepare('INSERT INTO demo_lead_archives(id,created_at,actor_id,json) VALUES(?,?,?,?)').run(id('demo-archive'),iso(Date.now()),actor.id,JSON.stringify(archive));
   s.leads=s.leads.filter(lead=>lead.demo!==true);
   for(const entries of Object.values(s.workspaces))for(const leadId of Object.keys(entries))if(removedIds.has(leadId))delete entries[leadId];
   s.callLog=s.callLog.filter(call=>!removedIds.has(call.leadId));
   s.feed=s.feed.filter(item=>!removedIds.has(item.leadId));
   addFeed(s,actor,cid,`${removedIds.size} demoleads verwijderd`);
  }
  return{removedCount:removedIds.size,remainingCount:s.leads.length};
 }
 const existingInstallation=!!db.prepare('SELECT id FROM app_state WHERE id=1').get();
 if(!existingInstallation){
  const seed=options.seedDemoData===true?createDemoState():{
   version:1,
   companies:[{id:'c-noord',name:'Mijn bedrijf',initials:'MB',color:'#2563eb',columns:[{id:'nieuw',name:'Nieuw'},{id:'contact',name:'In contact'},{id:'opvolgen',name:'Opvolgen'},{id:'offerte',name:'Offerte'},{id:'afgerond',name:'Afgerond'}]}],
   users:[],leads:[],workspaces:{},callLog:[],feed:[],invitations:[],
   sources:[{id:'bouw',name:'Bouwberichten.nl',url:'https://www.bouwberichten.nl',username:'',enabled:false},{id:'hotels',name:'Hotels',url:'',username:'',enabled:false},{id:'vve',name:'VvE',url:'',username:'',enabled:false},{id:'outlook',name:'Microsoft Outlook',url:'',username:'',enabled:false}],
   settings:{cooldownHours:48,cooldownUnit:'hours'}
  };seed.users=[{id:'u-admin',name:text(adminName,'Naam',100),email:adminEmail,companyId:'c-noord',role:'hoofdbeheerder',status:'uitgenodigd'}];
  const ownerCompany=seed.companies.find(c=>c.id==='c-noord');ownerCompany.name='Mijn bedrijf';ownerCompany.initials='MB';
  seed.workspaces={};for(const c of seed.companies)seed.workspaces[c.id]={};seed.callLog=[];seed.feed=seed.feed.filter(f=>!f.companyId);seed.invitations=[];seed.leads.forEach(l=>l.demo=true);seed.shared=true;
  writeState(seed);
 }
 // An explicitly configured Railway password manages only the existing owner.
 // Reuse the stored salt when checking it, so an unchanged deployment keeps sessions.
 if(adminPassword){
  try{transaction(()=>{
   const s=readState(),owner=s.users.find(u=>u.id==='u-admin');
   if(!owner)throw Error('The configured administrator account is missing.');
   const collision=s.users.some(u=>u.id!==owner.id&&u.email.toLowerCase()===adminEmail)||db.prepare('SELECT user_id FROM credentials WHERE email=? AND user_id<>?').get(adminEmail,owner.id)||db.prepare("SELECT id FROM invitations WHERE email=? AND status='pending' AND (user_id IS NULL OR user_id<>?)").get(adminEmail,owner.id);
   if(collision)throw Error('ADMIN_EMAIL is already assigned to another account or invitation.');
   const existing=db.prepare('SELECT * FROM credentials WHERE user_id=?').get(owner.id);
   let unchanged=false;
   if(existing){const [salt,hex]=existing.password_hash.split(':'),expected=Buffer.from(hex,'hex'),actual=scryptSync(adminPassword,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});unchanged=expected.length===actual.length&&timingSafeEqual(expected,actual);}
   const changed=!unchanged||existing?.email!==adminEmail||owner.email!==adminEmail||owner.status!=='actief'||owner.role!=='hoofdbeheerder';
   if(changed){
    let hash=existing?.password_hash;
    if(!unchanged){const salt=randomBytes(16).toString('hex');hash=salt+':'+scryptSync(adminPassword,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex');}
    Object.assign(owner,{email:adminEmail,status:'actief',role:'hoofdbeheerder'});
    db.prepare('INSERT INTO credentials(user_id,email,password_hash) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,password_hash=excluded.password_hash').run(owner.id,adminEmail,hash);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(owner.id);
    writeState(s);
   }
   db.prepare("UPDATE invitations SET status='revoked' WHERE user_id=? AND status='pending'").run(owner.id);
  });}catch(error){db.close();throw error;}
 }
 if(process.env.NODE_ENV==='production'&&!bootstrapToken&&!db.prepare('SELECT user_id FROM credentials LIMIT 1').get()){db.close();throw Error('ADMIN_PASSWORD or BOOTSTRAP_TOKEN is required until the administrator account has been activated.');}
 // Bootstrap is minted once only, never regenerated after use or on a restart.
 if(bootstrapToken&&!db.prepare('SELECT id FROM invitations WHERE user_id=?').get('u-admin')&&!db.prepare('SELECT user_id FROM credentials WHERE user_id=?').get('u-admin')){
  tokenValue(bootstrapToken);const owner=readState().users.find(u=>u.id==='u-admin');
  if(owner)db.prepare('INSERT INTO invitations(id,token_hash,email,name,company_id,role,user_id,created_at,expires_at,status,creator_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('bootstrap-owner',digest(bootstrapToken),owner.email,owner.name,owner.companyId??'',owner.role,owner.id,Date.now(),Date.now()+INVITE_AGE,'pending',null);
 }
 let maintenanceResult=null;
 // Only an explicit deployment maintenance ID enables this one-time data cleanup.
 // The archive, active-state update and completion marker commit atomically.
 if(demoCleanupId){
  try{
   maintenanceResult=transaction(()=>{
    if(db.prepare('SELECT id FROM app_migrations WHERE id=?').get(demoCleanupId))return null;
    const s=readState(),owner=s.users.find(user=>user.id==='u-admin');
    if(!owner)throw Error('The owner account required for maintenance is missing.');
    const result=removeDemoLeads(s,owner,owner.companyId);
    writeState(s);
    db.prepare('INSERT INTO app_migrations(id,applied_at,result_json) VALUES(?,?,?)').run(demoCleanupId,iso(Date.now()),JSON.stringify(result));
    return result;
   });
  }catch(error){db.close();throw error;}
  if(maintenanceResult)console.log('Demo cleanup complete: '+JSON.stringify(maintenanceResult));
 }
 // Retire the former calculator from existing dashboard volumes.
 const retiredFiles=["calculator-prices.json","calculator-catalog.br","design.br","production-defaults.json","production-plate-rules.json","production-pricing-rules.json","production-primers.json","production-products.json","production-profiles.json","production-sc803-products.json","production-sc803-rules.json","production-topcoatings.json"];
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name IN ('calc_hours','calc_scenarios','calc_projects','calc_catalog','calculator_sessions','calculator_audit','calculator_members') LIMIT 1").get() || (dataDir!==':memory:' && retiredFiles.some(name=>existsSync(path.join(dataDir,name))))){
  db.exec('PRAGMA secure_delete=ON');
  transaction(()=>{
   db.exec('DROP TABLE IF EXISTS calc_hours; DROP TABLE IF EXISTS calc_scenarios; DROP TABLE IF EXISTS calc_projects; DROP TABLE IF EXISTS calc_catalog; DROP TABLE IF EXISTS calculator_sessions; DROP TABLE IF EXISTS calculator_audit; DROP TABLE IF EXISTS calculator_members;');
   if(dataDir!==':memory:'){
    for(const name of retiredFiles)rmSync(path.join(dataDir,name),{force:true});
   }
  });
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
 }
 const limits=new Map();let hashing=0;
 function rate(key,maximum,period=15*60000){const now=Date.now();let hit=limits.get(key);if(!hit||hit.until<now){hit={count:0,until:now+period};limits.set(key,hit);}if(++hit.count>maximum)fail(429,'Te veel pogingen. Probeer het later opnieuw.');if(limits.size>5000)for(const [k,v]of limits)if(v.until<now)limits.delete(k);}
 async function hashWork(fn){if(hashing>=8)fail(429,'Er zijn veel aanmeldpogingen. Probeer het over een moment opnieuw.');hashing++;try{return await fn();}finally{hashing--;}}
 // Bij 'Alle bedrijven' bewaren we de bedrijven van het aanmaakmoment. Het hoofdbedrijf blijft apart bewaard.
 const invitationCompanies=row=>row.all_company_ids?JSON.parse(row.all_company_ids):undefined;
 function invitationPublic(row,s){return{...(row.all_company_ids?{allCompanies:true}:{}),id:row.id,name:row.name,email:row.email,companyId:row.company_id||null,companyName:row.all_company_ids?'Alle bedrijven':row.company_id?[...s.companies,...(s.archivedCompanies||[])].find(c=>c.id===row.company_id)?.name||'Bedrijf':'Alle bedrijven',role:row.role,roleLabel:roleManagement.config().roles.find(r=>r.id===row.role)?.name||row.role,createdAt:iso(row.created_at),expiresAt:iso(row.expires_at),status:row.status==='pending'&&row.expires_at<=Date.now()?'expired':row.status,creatorId:row.creator_id};}
 function invitationByToken(raw){
  const row=db.prepare('SELECT * FROM invitations WHERE token_hash=?').get(digest(tokenValue(raw)));
  if(!row||row.status!=='pending'||row.expires_at<=Date.now())fail(410,'Deze uitnodigingslink is verlopen, ingetrokken of al gebruikt. Vraag de beheerder om een nieuwe link.');
  const s=readState(),creator=s.users.find(user=>user.id===row.creator_id),companies=invitationCompanies(row);
  if(companies?.some(id=>!s.companies.some(c=>c.id===id)))fail(410,'Een bedrijf is verwijderd. Vraag een nieuwe uitnodiging.');
  if(companies||creator?.rbac||db.prepare('SELECT 1 FROM role_invitations WHERE id=?').get(row.id))
   roleManagement.validateInvite(creator,row.role,row.company_id,companies);
  else if(creator&&hasAccessRestrictions(creator))fail(410,'Vraag het beheeraccount om een nieuwe uitnodigingslink.');
  return row;
 }
 function cookieSession(req,load=readState){const raw=req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('bouw_session='))?.slice(13);if(!raw||!/^[A-Za-z0-9_-]{43}$/.test(raw))return null;const session=db.prepare('SELECT * FROM sessions WHERE token_hash=? AND expires_at>?').get(digest(raw),Date.now());if(!session)return null;const user=load().users.find(u=>u.id===session.user_id&&u.status==='actief');return user?{...session,user}:null;}
 function sessionBody(session){return {authenticated:true,user:publicUser(session.user),csrfToken:session.csrf,...(temporaryPassword(session.user.id)?{passwordChangeRequired:true}:{})};}
 function temporaryPassword(userId){return db.prepare('SELECT * FROM temporary_passwords WHERE user_id=?').get(userId);}
 function newSession(user,{rememberMe=false}={}){const raw=token(),csrf=token(),now=Date.now(),duration=rememberMe?REMEMBERED_SESSION_AGE:SESSION_AGE;db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(now);db.prepare('INSERT INTO sessions(token_hash,user_id,csrf,created_at,expires_at) VALUES(?,?,?,?,?)').run(digest(raw),user.id,csrf,now,now+duration);return{raw,csrf,user,cookieMaxAge:rememberMe?duration/1000:null};}
 function setCookie(res,raw,{maxAge=null,remove=false}={}){const persistence=remove?'; Max-Age=0':maxAge===null?'':`; Max-Age=${maxAge}`;res.setHeader('Set-Cookie',`bouw_session=${raw}; Path=/; HttpOnly; SameSite=Lax${persistence}${secureCookies?'; Secure':''}`);}
 function requireSession(session){if(!session)fail(401,'Meld je aan om verder te gaan.');return session;}
 function authorized(req){return requireSession(cookieSession(req));}
 function checkOrigin(req){const origin=req.headers.origin;if(!origin){if(req.headers['sec-fetch-site']==='cross-site')fail(403,'Dit verzoek is niet toegestaan.');return;}const expected=canonicalOrigin?.origin??`${secureCookies?'https':'http'}://${req.headers.host}`,host=req.headers.host?.toLowerCase(),aliasHost=aliasOrigins.get(origin);
  if(origin===expected&&(!aliasOrigins.size||host===canonicalOrigin.host)||aliasHost&&host===aliasHost)return;
  fail(403,'Dit verzoek is niet toegestaan.');
 }
 function csrf(req,session){checkOrigin(req);const value=req.headers['x-csrf-token'],actual=typeof value==='string'?Buffer.from(value):Buffer.alloc(0),expected=Buffer.from(session.csrf);if(actual.length!==expected.length||!timingSafeEqual(actual,expected))fail(403,'Je sessie is gewijzigd. Vernieuw de pagina en probeer opnieuw.');}
 function scoped(s,actor,cid){
  const view=hasCompanyScope(actor)?assignedView(s,actor,cid):scopedCompany(s,actor,cid);
  if(hasRouteAccess(actor,'users')||hasRouteAccess(actor,'roles')||hasRouteAccess(actor,'team'))view.state.roleAdmin=roleManagement.summary(s,actor);
  if(actor.role!=='hoofdbeheerder')view.state.invitations=view.state.invitations.filter(i=>{
   if(!i.allCompanies)return true;
   const role=view.state.roleAdmin?.roles.find(r=>r.id===i.role);
   return i.companyIds.every(id=>role?.inviteCompanies?.includes(id)??(role?.invite&&actor.companyId===id));
  });
  if(actor.rbac) view.state.roleLabels=Object.fromEntries(roleManagement.config().roles.map(r=>[r.id,r.name]));
  view.state.canSteelRequest=steel.allowed(actor,view.companyId,'aanvragen',s);
  const callSummary=callList.summary(actor,s);
  if(callSummary)view.state.myCallList=callSummary;
  view.state.preparationAttention=steel.preparationAttention(actor,s);
  view.state.documentAlerts=userDossiers.alerts(actor,s);
  if(hasRouteAccess(actor,'users'))view.state.documentSummaries=userDossiers.summaries(actor,s);
  if(isNavigationAdmin(actor)&&hasRouteAccess(actor,'settings'))view.state.documentRules=userDossiers.administration(actor);
  if(hasRouteAccess(actor,'users')){
    const tasks=['aanvragen','calculeren','verzenden','gunnen','plannen','melding'];
    for(const user of view.state.users){
      if(user.status!=='actief'||(actor.id!==user.id&&!isNavigationAdmin(actor)))continue;
      const account=s.users.find(candidate=>candidate.id===user.id);
      if(!account)continue;
      user.steelPermissions=view.state.companies.map(company=>({
        company:company.name,tasks:tasks.filter(task=>steel.allowed(account,company.id,task,s))
      })).filter(entry=>entry.tasks.length);
      // Bedrijven waarvoor deze gebruiker mag calculeren; sturen de pagina Gebruikers aan.
      user.calcCompanies=steel.calcCompanies(account,s).filter(id=>view.state.companies.some(c=>c.id===id));
    }
  }
  if(actor.role==='hoofdbeheerder'&&isNavigationAdmin(actor)&&hasRouteAccess(actor,'team'))view.state.companyInstallation=onboarding.list(actor);
  return view;
 }
 const canSetControlekamer=user=>isNavigationAdmin(user)&&hasRouteAccess(user,'settings');
 const hasControlekamer=user=>user?.status==='actief'&&hasRouteAccess(user,'dashboard');
 db.exec('CREATE TABLE IF NOT EXISTS controlekamer_sections(user_id TEXT PRIMARY KEY, sections TEXT NOT NULL)');
 const getControlekamerSections=db.prepare('SELECT sections FROM controlekamer_sections WHERE user_id=?');
 const setControlekamerSections=db.prepare(`INSERT INTO controlekamer_sections(user_id,sections) VALUES(?,?)
   ON CONFLICT(user_id) DO UPDATE SET sections=excluded.sections`);
 const allControlekamerSections=controlekamerSections.map(([id])=>id);
 const controlekamerAccess=id=>orderedControlekamerSections(JSON.parse(getControlekamerSections.get(id)?.sections??'[]'));
 transaction(()=>{
  if(!db.prepare('INSERT OR IGNORE INTO app_migrations VALUES(?,?,?)').run('controlekamer-presentation-v1',iso(Date.now()),'{}').changes)return;
  if(existingInstallation)for(const user of readState().users.filter(hasControlekamer))setControlekamerSections.run(user.id,JSON.stringify(allControlekamerSections));
 });
 function checkControlekamerSections(list){
  const ordered=orderedControlekamerSections(list);
  if(!Array.isArray(list)||ordered.length!==list.length)fail(400,'Kies geldige, unieke secties voor de Controlekamer.');
  return ordered;
 }
 function controlekamerData(actor,params,s=readState()){
  if(!hasControlekamer(actor))fail(403,'Je hebt geen toegang tot de Controlekamer.');
  const admin=canSetControlekamer(actor),preview=params.get('userId')||actor.id;
  if(!admin&&(preview!==actor.id||params.has('sections')))fail(403,'Je mag alleen je eigen Controlekamer bekijken.');
  const user=s.users.find(account=>account.id===preview&&hasControlekamer(account));
  if(!user)fail(404,'Deze gebruiker heeft geen toegang tot de Controlekamer.');
  const saved=controlekamerAccess(user.id);
  const configured=params.has('sections')?checkControlekamerSections(params.get('sections').split(',').filter(Boolean)):saved;
  const now=Date.now();
  const scoped=user.rbac?{...user,visibleCompanyIds:user.visibleCompanyIds.filter(id=>can(user,'menu.dashboard',id))}:user;
  const source=hasCompanyScope(scoped)?assignedView(s,scoped,scoped.companyId).state:
   user.role==='hoofdbeheerder'||s.companies.some(company=>company.id===user.companyId)?scopedCompany(s,user,user.companyId).state:{companies:[]};
  const data=buildControlekamer(source,{now,companyId:params.get('companyId')||'all',limit:Number.MAX_SAFE_INTEGER});
  // Toon in het groepsoverzicht alleen secties die in ieder gekozen bedrijf zijn toegestaan.
  const permitted=key=>!user.rbac||data.selectedCompanies.length>0&&data.selectedCompanies.every(c=>can(user,'dashboard.'+key,c.id));
  const visible=configured.filter(id=>permitted(id==='offers'?'steel':id));
  const result={companyId:data.companyId,companies:data.companies,today:data.today,dateLabel:data.dateLabel,visible,
   viewer:{id:user.id,name:user.name,role:user.role},...(admin?{users:s.users.filter(hasControlekamer).map(({id,name,role})=>({id,name,role,sections:controlekamerAccess(id)}))}:{})};
  const routeAllowed=route=>hasRouteAccess(user,route)&&hasRouteAccess(actor,route)&&
   (!user.rbac||data.selectedCompanies.every(c=>can(user,'menu.'+route,c.id)));
  if(routeAllowed('logbook')&&permitted('health')){
   const alerts=scraperBroker.alerts(s.sources);
   if(alerts.length)result.scraperAlerts=alerts;
  }
  const sections=new Set(visible);
  const selected=new Map(data.selectedCompanies.map(company=>[company.id,company]));
  const offerRows=(sections.has('offers')||sections.has('actions'))?steel.offerMonitor(user,{...source,companies:data.selectedCompanies},{includeOffers:sections.has('offers')}):null;
  if(sections.has('actions')){
   const routes={logbook:'logbook',report:'reports',kanban:'kanban',callbacks:'callbacks',lead:'leads',callback:'callbacks'};
   result.actions=data.actions.filter(item=>!routes[item.kind]||routeAllowed(routes[item.kind]));
   result.health=permitted('health')?data.health.filter(item=>item.key!=='sources'||routeAllowed('logbook')):[];
   const health=result.health.find(item=>item.key==='sources'&&item.visible);
   if(health&&result.scraperAlerts){
    const errors=new Map(health.errors.map(error=>[error.id,error]));
    for(const {sourceId:id,name,message} of result.scraperAlerts)errors.set(id,{id,name,message});
    Object.assign(health,{status:'warn',count:errors.size,value:errors.size+(errors.size===1?' melding':' meldingen'),
     errors:[...errors.values()],text:[...errors.values()].map(item=>item.name).join(', ')});
   }
   for(const row of offerRows?.companies??[]){
    const count=row.preparations?.overdue.length??0;
    if(count)result.actions.unshift({id:'preparations-'+row.id,kind:'preparations',companyId:row.id,
     title:count+(count===1?' offerte te laat':' offertes te laat'),text:selected.get(row.id).name,label:'Open Nieuw'});
   }
   if(routeAllowed('calls')&&permitted('calls'))result.myCallList=callList.summary(scoped,s);
   if(routeAllowed('nieuw')&&routeAllowed('calculator')){
    const rows=steel.preparationAttention(user,s).rows.filter(row=>selected.has(row.company));
    result.preparationAttention={rows,count:rows.length};
    result.preparationFollowUps=steel.preparationFollowUps(user,s,data.selectedCompanies);
   }
  }
  if(sections.has('kpis'))result.kpis=data.kpis;
  if(sections.has('hours'))result.hours=data.hours.map(({hour,count})=>({hour,count}));
  if(sections.has('timeline')){
   result.timeline={items:data.events.map(event=>routeAllowed('leads')?event:{...event,leadId:null}),counts:data.typeCounts};
   result.canHistory=routeAllowed('all-companies');
  }
  if(sections.has('offer-notes')){
   result.offerNotes=steel.controlekamerOfferNotes(user,routeAllowed('offers')?data.selectedCompanies:[],now,s);
  }
  if(sections.has('team')){
   result.team=data.team;result.selectedCompanies=permitted('companies')?data.selectedCompanies:[];
   result.teamSize=data.kpis.teamSize;result.activeCallers=data.kpis.activeCallers;result.canReport=routeAllowed('reports');
  }
  if(sections.has('signals'))result.signals=data.signals;
  if(sections.has('pipeline')){result.pipeline=data.pipeline;result.canKanban=routeAllowed('kanban');}
  if(sections.has('offers')){
   result.offerMonitor=(offerRows?.companies??[]).map(row=>({...selected.get(row.id),...row}));
   result.canOpenOffers=routeAllowed('offers');result.canPrepare=routeAllowed('nieuw')&&routeAllowed('calculator');
   if(params.get('tab')==='steel'){
    result.steelReports=routeAllowed('reports')?steel.steelReports(user,s,source.companies.filter(company=>selected.has(company.id))):[];
   }
  }
  return result;
 }
 function saveControlekamer(actor,changes){
  if(!hasControlekamer(actor)||!canSetControlekamer(actor))fail(403,'Je mag de secties van de Controlekamer niet instellen.');
  return transaction(()=>{
   const users=readState().users.filter(hasControlekamer),ids=new Set(users.map(user=>user.id));
   if(!Array.isArray(changes)||changes.length>users.length||new Set(changes.map(item=>item?.id)).size!==changes.length)fail(400,'Geef de gewijzigde gebruikers één keer op.');
   for(const change of changes){
    if(!ids.has(change?.id))fail(400,'Een gekozen gebruiker heeft geen toegang meer tot de Controlekamer.');
    const expected=checkControlekamerSections(change.expected);
    if(JSON.stringify(expected)!==JSON.stringify(controlekamerAccess(change.id)))fail(409,'De secties zijn intussen aangepast. Vernieuw de instellingen.');
    setControlekamerSections.run(change.id,JSON.stringify(checkControlekamerSections(change.sections)));
   }
   return {saved:true};
  });
 }
 function assignedView(s,actor,requested){
  const companies=s.companies.filter(c=>withinCompanyScope(actor,c.id));
  const cid=companies.find(c=>c.id===requested)?.id||companies.find(c=>c.id===actor.companyId)?.id||companies[0]?.id||null;
  const self=accountForViewer(actor,actor);
  const views=companies.map(c=>scopedCompany(s,{...actor,...(actor.rbac?{rbac:{byCompany:{[c.id]:actor.rbac.byCompany[c.id]}}}:{}),role:actor.role==='hoofdbeheerder'?'bedrijfsbeheerder':actor.role,companyId:c.id},c.id).state);
  const merged=key=>[...new Map(views.flatMap(v=>v[key]||[]).map(x=>[x.id,x])).values()];
  const own=views[companies.findIndex(c=>c.id===cid)]||views[0]||scopedAccessState({settings:s.settings,companies:[],users:[],leads:[],sources:[],callLog:[],feed:[],workspaces:{},invitations:[]},actor);
  return {userId:actor.id,companyId:cid,state:{...own,companies,users:[self,...merged('users').filter(u=>u.id!==self.id&&companies.some(c=>c.id===u.companyId))],
    sources:merged('sources'),leads:merged('leads'),archivedLeads:merged('archivedLeads'),reportLeads:merged('reportLeads'),archivedCompanies:[],
    workspaces:Object.assign({},...views.map(v=>v.workspaces)),callLog:views.flatMap((v,i)=>v.callLog.filter(call=>call.companyId===companies[i].id)),leadPickups:merged('leadPickups'),
    feed:merged('feed').filter(f=>companies.some(c=>c.id===f.companyId)||f.userId===actor.id),invitations:merged('invitations')}};
 }
 function scopedCompany(s,actor,cid){
  const chief=actor.role==='hoofdbeheerder';if(!chief&&cid!==actor.companyId)fail(403,'Je kunt alleen je eigen bedrijf openen.');if(chief&&!cid)cid=actor.companyId||s.companies[0]?.id||null;if(!s.companies.some(c=>c.id===cid)&&!(chief&&!cid&&!s.companies.length))fail(404,'Dit bedrijf bestaat niet.');
  const invitations=hasSectionAccess(actor,'people')?db.prepare('SELECT * FROM invitations ORDER BY created_at DESC').all().filter(i=>chief||i.company_id===actor.companyId)
   .map(i=>({...invitationPublic(i,s),...(i.all_company_ids?{companyIds:invitationCompanies(i)}:{})})):[];
  if(chief)return{state:scopedAccessState({...s,sources:s.sources.map(source=>({...source,...(hasSectionAccess(actor,'sources')&&sourceProvider(source)==='bouwberichten'?{scraper:scraperBroker.sourceSummary(source.id)}:{})})),users:s.users.map(user=>accountForViewer(user,actor)),invitations},actor),userId:actor.id,companyId:cid};
  const selfOnly=actor.rbac&&scopeFor(actor,'admin',cid)==='own';
  const own=s.users.filter(u=>u.companyId===actor.companyId&&(!selfOnly||u.id===actor.id)).map(u=>accountForViewer(u,actor));
  const referenced=new Set();for(const w of Object.values(s.workspaces[actor.companyId]||{})){if(w.ownerId)referenced.add(w.ownerId);}
  // Transferred owners remain as anonymous historical labels; never expose their new company or email.
  for(const historicId of referenced)if(!selfOnly&&!own.some(u=>u.id===historicId)){const original=s.users.find(u=>u.id===historicId);own.push({id:historicId,name:original?.name||'Voormalige medewerker',email:'',companyId:null,role:'verkoper',status:'historisch'});}
  const latest=new Map();for(const call of s.callLog){const old=latest.get(call.leadId);if(!old||Date.parse(call.at)>Date.parse(old.at))latest.set(call.leadId,call);}
  const now=Date.now(),visible=indexLeadVisibility(s),visibleLeads=s.leads.filter(lead=>leadInScope(s,actor,cid,lead.id)&&visible(lead.id,cid,actor.id,now)),visibleIds=new Set(visibleLeads.map(lead=>lead.id)),hiddenIds=new Set(s.leads.filter(lead=>!visibleIds.has(lead.id)).map(lead=>lead.id));
  const ownWorkspace=Object.fromEntries(Object.entries(s.workspaces[actor.companyId]||{}).filter(([id])=>leadInScope(s,actor,cid,id))),metadata=lead=>({id:lead.id,source:lead.source,...(Array.isArray(lead.sourceIds)?{sourceIds:[...lead.sourceIds]}:{}),createdAt:lead.createdAt});
  const callSummary=call=>Object.fromEntries(['id','at','userId','userName','outcome'].filter(key=>Object.hasOwn(call,key)).map(key=>[key,call[key]]));
  const scopedWorkspace=Object.fromEntries(Object.entries(ownWorkspace).map(([leadId,w])=>[leadId,hiddenIds.has(leadId)?{ownerId:w.ownerId||null,...(w.formerOwner?{formerOwner:w.formerOwner}:{}),commitment:!!w.commitment,calculation:!!w.calculation,commitmentAt:w.commitmentAt??null,calculationAt:w.calculationAt??null,calls:(w.calls||[]).map(callSummary),notes:[],callbacks:[]}:w]));
  const ownHistoricIds=new Set(s.callLog.filter(call=>call.companyId===cid&&leadInScope(s,actor,cid,call.leadId)).map(call=>call.leadId));
  const reportLeads=s.leads.filter(lead=>hiddenIds.has(lead.id)&&(ownWorkspace[lead.id]||ownHistoricIds.has(lead.id))).map(metadata);
  const {archivedCompanies,archivedLeads,reportLeads:storedReportLeads,...ownState}=s;
  const archivedIds=new Set((archivedLeads||[]).map(lead=>lead.id));
  const reportArchive=(archivedLeads||[]).filter(lead=>ownWorkspace[lead.id]).map(lead=>hasRouteAccess(actor,'deleted-leads')?{
   ...metadata(lead),title:lead.title,organization:lead.organization,city:lead.city,importExternalId:lead.importExternalId,
   ...(lead.projectDetails?.projectNumber?{projectDetails:{projectNumber:lead.projectDetails.projectNumber}}:{}),
   deletedAt:lead.deletedAt,deletedById:lead.deletedById,deletedByName:lead.deletedByName,deletionReason:lead.deletionReason
  }:metadata(lead));
  const scopedCalls=s.callLog.filter(call=>call.companyId===cid&&leadInScope(s,actor,cid,call.leadId)).map(call=>hiddenIds.has(call.leadId)?{...callSummary(call),companyId:cid,leadId:call.leadId}:call);
  const leadPickups=(s.leadPickups||[]).filter(p=>visibleIds.has(p.leadId)).map(p=>({id:p.id,leadId:p.leadId,companyId:p.companyId,at:p.at,userId:p.companyId===cid?p.userId:null}));
  for(const call of latest.values())if(call.companyId!==cid&&visibleIds.has(call.leadId))scopedCalls.push({id:call.id,leadId:call.leadId,companyId:call.companyId,at:call.at,userId:null});
  // Hidden projects retain only their own company's numerical reporting context.
  // The underlying shared lead and full follow-up remain intact for expiry.
  return{state:scopedAccessState({...ownState,leads:visibleLeads,...(reportArchive.length?{archivedLeads:reportArchive}:{}),...(reportLeads.length?{reportLeads}:{}),companies:s.companies.filter(c=>c.id===actor.companyId),users:own,workspaces:{[actor.companyId]:scopedWorkspace},callLog:scopedCalls,leadPickups,feed:s.feed.filter(f=>(!f.companyId||f.companyId===actor.companyId)&&!hiddenIds.has(f.leadId)&&(!archivedIds.has(f.leadId)||ownWorkspace[f.leadId])),invitations:(actor.rbac?can(actor,'admin.invite',cid):actor.role==='bedrijfsbeheerder')?invitations:[],sources:s.sources.map(src=>can(actor,'menu.sources',cid)&&can(actor,'admin.sources',cid)?{...src,...(sourceProvider(src)==='bouwberichten'?{scraper:scraperBroker.sourceSummary(src.id)}:{})}:{...src,url:'',username:'',filterUrl:'',filterParameters:[]})},actor),userId:actor.id,companyId:cid};
 }
 function requireCompany(s,cid){const c=s.companies.find(c=>c.id===cid);if(!c)fail(404,'Dit bedrijf bestaat niet.');return c;}
 function accountCompany(s,role,value){
  if(role==='hoofdbeheerder'&&(value===null||value===undefined||value===''))return null;
  const companyId=text(value,'Bedrijf',100);requireCompany(s,companyId);return companyId;
 }
 function requireLead(s,lid){const l=s.leads.find(l=>l.id===lid);if(!l)fail(404,'Deze lead bestaat niet.');return l;}
 function leadInScope(s,u,cid,lid){
  if(!u.rbac)return true;
  if(!['leads','calls','callbacks','kanban','feed','reports','seller-overview','deleted-leads','all-companies'].some(route=>can(u,'menu.'+route,cid))&&!Object.values(u.rbac.byCompany[cid]?.permissions??[]).some(k=>k.startsWith('dashboard.')&&k!=='dashboard.steel'))return false;
  const w=s.workspaces?.[cid]?.[lid];
  return scopeFor(u,'leads',cid)!=='own'||w?.ownerId===u.id||w?.callbacks?.some(cb=>cb.assigneeId===u.id);
 }
 function requireVisibleLead(s,lid,actor,cid=actor.companyId){const lead=requireLead(s,lid);if(!leadInScope(s,actor,cid,lid))fail(404,'Deze lead is niet beschikbaar.');if(actor.role!=='hoofdbeheerder'&&!isLeadVisibleToCompany(s,lid,cid,actor.id))fail(404,'Deze lead is momenteel niet beschikbaar.');return lead;}
 function requireMember(s,uid,cid){const u=s.users.find(u=>u.id===uid&&(u.companyId===cid||can(u,'menu.leads',cid))&&u.status==='actief');if(!u)fail(400,'Kies een actieve gebruiker van dit bedrijf.');return u;}
 function requirePasswordAdmin(actor){if(!isNavigationAdmin(actor)||!hasRouteAccess(actor,'users'))fail(403,'Alleen een hoofdbeheerder met volledige toegang tot Gebruikers kan een tijdelijk wachtwoord genereren.');}
 function passwordResetTarget(actor,userId){const target=readState().users.find(u=>u.id===userId);if(!target)fail(404,'Deze gebruiker bestaat niet.');if(target.id===actor.id)fail(400,'Je kunt geen tijdelijk wachtwoord voor jezelf genereren.');if(isAccessOwner(target)&&!isAccessOwner(actor))fail(403,'Dit beheeraccount kan alleen door de eigenaar worden beheerd.');if(target.status!=='actief'||!db.prepare('SELECT user_id FROM credentials WHERE user_id=?').get(target.id))fail(409,'Dit account is nog niet actief. Gebruik een uitnodigingslink.');return target;}
 function requireChief(actor){if(actor.role!=='hoofdbeheerder')fail(403,'Alleen de hoofdbeheerder kan dit wijzigen.');}
 function requireSection(actor,section){if(!hasSectionAccess(actor,section))fail(403,'Je hebt geen toegang tot dit onderdeel.');}
 function requireNavigationAdmin(actor){if(!isNavigationAdmin(actor))fail(403,'Alleen een hoofdbeheerder met volledige toegang kan het menu instellen.');}
 function navigationOrder(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['sections','items'].includes(key)))fail(400,'Kies een geldige menuvolgorde.');
  const validIds=(ids,known)=>Array.isArray(ids)&&ids.every(id=>typeof id==='string'&&known.includes(id))&&new Set(ids).size===ids.length;
  if(value.sections!==undefined&&!validIds(value.sections,navigationSections.map(section=>section.key)))fail(400,'Gebruik elke bekende menusectie maximaal één keer.');
  if(value.items!==undefined){
   if(!value.items||typeof value.items!=='object'||Array.isArray(value.items))fail(400,'Kies geldige menuonderdelen.');
   for(const [key,items]of Object.entries(value.items)){
    const section=navigationSections.find(section=>section.key===key);
    if(!section||!validIds(items,section.items.map(([route])=>route)))fail(400,'Gebruik alleen bekende menuonderdelen binnen hun eigen sectie.');
   }
  }
  const sections=orderedNavigation({navigationOrder:value});
  return{sections:sections.map(section=>section.key),items:Object.fromEntries(sections.map(section=>[section.key,section.items.map(([route])=>route)]))};
 }
 function checkRoleAction(actor,cid,type,p,s){
  const need=(key,company=cid)=>{
   if(!can(actor,key,company))fail(403,'Je rol geeft geen toestemming voor deze handeling bij dit bedrijf.');
  };
  if(type.startsWith('source.')){need('menu.sources');need('admin.sources');return;}
  if(type.startsWith('invitation.')){
   // Bestaande links worden op hun opgeslagen bedrijven gecontroleerd in managedInvitation.
   if(type==='invitation.create')need('admin.invite',p.companyId);
   return;
  }
  if(type==='user.delete'){
   const target=s.users.find(u=>u.id===p.userId);
   if(!target||target.role==='hoofdbeheerder'||target.id===actor.id)fail(403,'Deze gebruiker is beschermd.');
   for(const id of new Set([target.companyId,...visibleCompanyIds(target,s.companies)])){
    need('admin.deleteUsers',id);
    if(scopeFor(actor,'admin',id)==='own'||can(target,'admin.roles',id)||can(target,'admin.users',id)||target.role==='bedrijfsbeheerder')fail(403,'Deze gebruiker is beschermd.');
   }
   return;
  }
  if(type==='settings.update'){need('menu.settings');need('admin.settings');return;}
  if(type==='company.update'||type==='columns.update'){
   const id=type==='company.update'?p.companyId:cid;
   need('admin.companies',id);return;
  }
  if(type==='lead.delete'){
   for(const company of s.companies)need('leads.delete',company.id);
   requireVisibleLead(s,p.leadId,actor,cid);return;
  }
  if(type==='lead.create'){need('leads.create');return;}
  if(type==='note.add'||type==='call.record'){need('leads.note');return;}
  if(type.startsWith('callback.')){need('leads.callback');return;}
  if(type==='workspace.contact.select'){need('leads.edit');return;}
  if(['workspace.save','workspace.update'].includes(type)){
   const current=s.workspaces[cid]?.[p.leadId]||{};
   if(p.note!==undefined)need('leads.note');
   const fields=type==='workspace.save'?p.changes:{[p.field]:p.value};
   for(const [field,value] of Object.entries(fields||{})){
    if(current[field]===value)continue;
    need(field==='ownerId'?'leads.assign':['commitment','calculation'].includes(field)?'offers.request':'leads.edit');
   }
   return;
  }
  fail(403,'Deze actie is voorbehouden aan hoofdbeheer.');
 }
 function requireAccountEditor(actor){if(hasAccessRestrictions(actor))fail(403,'Met aangepaste toegang kun je geen rollen of uitnodigingen beheren.');}
 function requireActionAccess(actor,type){
  if(/^(?:lead\.|workspace\.|note\.|call\.|callback\.|columns\.|demo\.)/.test(type)||type==='company.delete')requireSection(actor,'leads');
  if(type.startsWith('source.'))requireSection(actor,'sources');
  if(/^(?:company\.|user\.|invitation\.)/.test(type))requireSection(actor,'people');
  if(type.startsWith('settings.'))requireSection(actor,'settings');
  if(!actor.rbac&&(type==='user.update'||type==='user.delete'||type.startsWith('invitation.')))requireAccountEditor(actor);
 }
 function requireManager(actor,cid){if(actor.rbac&&(can(actor,'admin.companies',cid)||can(actor,'admin.invite',cid)))return;if(actor.role!=='hoofdbeheerder'&&(actor.role!=='bedrijfsbeheerder'||actor.companyId!==cid))fail(403,'Je hebt geen beheerrechten voor dit bedrijf.');}
 function sourceConnection(p){let url='';if(p.url!==undefined&&p.url!==''){try{const parsed=new URL(text(p.url,'Bron-URL',500));if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password||parsed.search||parsed.hash)throw Error();url=parsed.href;}catch{fail(400,'Gebruik een http(s)-URL zonder inloggegevens, tokens of queryparameters.');}}const username=p.username===undefined?'':text(p.username,'Gebruikersnaam',160,0);return{url,username};}
 function sourceName(s,value,excludedId=null){const name=text(value,'Bronnaam',120);if(s.sources.some(source=>!source.deleted&&source.id!==excludedId&&source.name.toLowerCase()===name.toLowerCase()))fail(409,'Deze bronnaam bestaat al.');return name;}
 function sourceDefinition(p,existing){
  const provider=p.provider===undefined?(existing?sourceProvider(existing):'generic'):p.provider;if(!['generic','bouwberichten'].includes(provider))fail(400,'Kies een geldige bronprovider.');
  if(existing&&provider!==sourceProvider(existing)&&(db.prepare('SELECT 1 FROM source_items WHERE source_id=? LIMIT 1').get(existing.id)||db.prepare('SELECT 1 FROM import_runs WHERE source_id=? LIMIT 1').get(existing.id)))fail(409,'De provider kan niet veranderen nadat deze bron projecten heeft geïmporteerd.');
  const raw=p.filterUrl===undefined?(existing?.filterUrl??''):p.filterUrl;if(typeof raw!=='string')fail(400,'Gebruik een geldige filterlink.');
  if(provider!=='bouwberichten'&&raw.trim())fail(400,'Een Bouwberichten-filterlink hoort bij de provider Bouwberichten.');
  let filter={filterUrl:'',filterParameters:[],filterSummary:''};if(raw.trim()){try{filter=normalizeBouwberichtenFilterUrl(raw);}catch(error){fail(400,error.message);}}
  return{provider,...filter};
 }
 function addFeed(s,actor,cid,message,leadId=null,type='update',metadata={}){
  const entry={id:id('feed'),companyId:cid,leadId,type,text:message,authorName:actor.name,at:metadata.at||iso(Date.now())};
  if(metadata.statusChange){entry.authorId=actor.id;entry.statusChange={...metadata.statusChange};}
  s.feed.unshift(entry);if(s.feed.length>10000)s.feed.length=10000;
 }
 function addStatusFeed(s,actor,cid,company,lead,from,to,at=iso(Date.now())){
  const statusChange={fromId:typeof from==='string'?from:'',fromName:company.columns.find(column=>column.id===from)?.name||'Onbekende status',toId:to,toName:company.columns.find(column=>column.id===to)?.name||'Onbekende status'};
  addFeed(s,actor,cid,`Kanban-status gewijzigd: ${statusChange.fromName} → ${statusChange.toName} · ${lead.title}`,lead.id,'status',{at,statusChange});
 }
 function managedImportSource(s,sourceId){const source=s.sources.find(item=>item.id===sourceId&&!item.deleted);if(!source)fail(404,'Deze bron bestaat niet.');if(!isLeadSource(source))fail(400,'Deze bron ondersteunt geen leadimport.');return source;}
 function authorizedImport(req,sourceId){
  const match=/^Bearer ([A-Za-z0-9_-]{43})$/i.exec(String(req.headers.authorization||'')),source=readState().sources.find(item=>item.id===sourceId),credential=match&&db.prepare('SELECT * FROM source_import_credentials WHERE source_id=? AND token_hash=?').get(sourceId,digest(match[1]));
  if(!isLeadSource(source)||!credential)fail(401,'De importsleutel is ongeldig.');if(!credential.enabled)fail(403,'De import voor deze bron is gepauzeerd.');return{sourceId,tokenHash:credential.token_hash};
 }
 function importFailure(sourceId,error){
  const status=error instanceof ApiError?error.status:500;if(status===401||status===403)return;
  const message=status===413?'De import is te groot. Gebruik maximaal 1 MiB en 100 projecten per batch.':status===409?'De import bevat een conflict. Controleer het run-ID en de bronvermeldingen.':status===400||status===415?'De import is geweigerd. Controleer de JSON en projectvelden.':status===429?'Er zijn te veel importverzoeken. Probeer het later opnieuw.':'De import kon niet worden verwerkt. Probeer het later opnieuw.';
  transaction(()=>{db.prepare('INSERT INTO source_import_status(source_id,last_error) VALUES(?,?) ON CONFLICT(source_id) DO UPDATE SET last_error=excluded.last_error').run(sourceId,message);db.prepare('INSERT INTO import_errors(id,source_id,created_at,status,message) VALUES(?,?,?,?,?)').run(id('import-error'),sourceId,iso(Date.now()),status,message);db.prepare('DELETE FROM import_errors WHERE source_id=? AND id NOT IN (SELECT id FROM import_errors WHERE source_id=? ORDER BY created_at DESC,rowid DESC LIMIT 100)').run(sourceId,sourceId);});
 }
 function importBatch(auth,p){
  const runId=text(p.runId,'Import-run-ID',128);if(!Array.isArray(p.items)||p.items.length<1||p.items.length>100)fail(400,'Importeer tussen 1 en 100 projecten per batch.');
  const items=p.items.map(normalizeImportItem);if(new Set(items.map(item=>item.externalId)).size!==items.length)fail(400,'De batch bevat dezelfde bronvermelding meer dan één keer.');let payloadHash;try{payloadHash=digest(canonicalJson(p));}catch{fail(400,'De import bevat te ingewikkelde gegevens.');}
  return transaction(()=>{
   const s=readState(),source=s.sources.find(item=>item.id===auth.sourceId),credential=db.prepare('SELECT * FROM source_import_credentials WHERE source_id=? AND token_hash=?').get(auth.sourceId,auth.tokenHash);if(!isLeadSource(source)||!credential)fail(401,'De importsleutel is ongeldig.');if(!credential.enabled)fail(403,'De import voor deze bron is gepauzeerd.');
   const previousRun=db.prepare('SELECT * FROM import_runs WHERE source_id=? AND run_id=?').get(source.id,runId);if(previousRun){if(previousRun.payload_hash!==payloadHash)fail(409,'Dit import-run-ID is al gebruikt voor een andere batch.');return JSON.parse(previousRun.result_json);}
   const now=iso(Date.now()),counts={created:0,updated:0,unchanged:0},actor={name:'Import: '+source.name};
   for(const item of items){
    if(db.prepare('SELECT 1 FROM lead_import_exclusions WHERE provider=? AND scope_id=? AND external_id=?').get(source.provider,source.provider==='bouwberichten'?'':source.id,item.externalId)){counts.excluded=(counts.excluded||0)+1;continue;}
    const shared=source.provider==='bouwberichten',own=db.prepare('SELECT * FROM source_items WHERE source_id=? AND external_id=?').get(source.id,item.externalId);let existing=own,identity;
    if(shared){
     identity=db.prepare('SELECT * FROM provider_items WHERE provider=? AND external_id=?').get('bouwberichten',item.externalId);
     if(!identity){
      // Lazily index an existing mapping; never merge two pre-existing leads.
      const historic=db.prepare('SELECT * FROM source_items WHERE external_id=? ORDER BY rowid').all(item.externalId).find(mapping=>sourceProvider(s.sources.find(record=>record.id===mapping.source_id))==='bouwberichten');
      if(historic){db.prepare('INSERT INTO provider_items(provider,external_id,lead_id) VALUES(?,?,?)').run('bouwberichten',item.externalId,historic.lead_id);identity={lead_id:historic.lead_id};}
     }
     if(!existing&&identity){existing=db.prepare('SELECT * FROM source_items WHERE lead_id=? ORDER BY rowid LIMIT 1').get(identity.lead_id);if(!existing)fail(409,'Een gedeelde bronvermelding heeft geen importsnapshot.');}
    }
    let lead;
    const applyImage=()=>{
     if(!item.image)return false;
     const {mime,bytes}=item.image,version=digest(bytes);
     const url='/api/lead-images/'+encodeURIComponent(lead.id)+'?v='+version;
     if(lead.projectImageUrl===url)return false;
     db.prepare('INSERT INTO lead_images(lead_id,mime,bytes,version) VALUES(?,?,?,?) ON CONFLICT(lead_id) DO UPDATE SET mime=excluded.mime,bytes=excluded.bytes,version=excluded.version').run(lead.id,mime,bytes,version);
     lead.projectImageUrl=url;return true;
    };
    if(existing){
     lead=s.leads.find(record=>record.id===existing.lead_id);if(!lead)fail(409,'Een bronvermelding verwijst naar een ontbrekend project.');
     let relinked=false;if(shared){const sourceIds=[...new Set([lead.source,...(Array.isArray(lead.sourceIds)?lead.sourceIds:[])].filter(value=>typeof value==='string'&&value))];relinked=!sourceIds.includes(source.id);if(relinked)sourceIds.push(source.id);lead.sourceIds=sourceIds;}
     const previous=JSON.parse(existing.imported_json),stale=previous.sourceUpdatedAt&&item.fields.sourceUpdatedAt&&Date.parse(item.fields.sourceUpdatedAt)<Date.parse(previous.sourceUpdatedAt),incoming={...previous};let changed=false;
     if(!stale){
      for(const field of item.providedFields)incoming[field]=item.fields[field];
      for(const [field,value]of Object.entries(incoming)){
       const equal=(a,b)=>field==='projectDetails'?canonicalJson(a)===canonicalJson(b):a===b;
       if((equal(lead[field],previous[field])||(previous[field]===undefined&&!lead[field]))&&!equal(lead[field],value)){lead[field]=value;changed=true;}
      }
      changed=applyImage()||changed;
     }
     const snapshot=JSON.stringify(incoming);if(!own)db.prepare('INSERT INTO source_items(source_id,external_id,lead_id,imported_json) VALUES(?,?,?,?)').run(source.id,item.externalId,lead.id,snapshot);
     // Shared snapshots distinguish portal changes from hand-edited lead fields across filters.
     if(!stale){if(shared)db.prepare('UPDATE source_items SET imported_json=? WHERE lead_id=?').run(snapshot,lead.id);else db.prepare('UPDATE source_items SET imported_json=? WHERE source_id=? AND external_id=?').run(snapshot,source.id,item.externalId);}
     if(changed||relinked){lead.updatedAt=now;counts.updated++;addFeed(s,actor,null,`${changed?'Projectgegevens bijgewerkt':'Filterbron gekoppeld'}: ${lead.title}`,lead.id);}else counts.unchanged++;
    }else{
     lead={id:id('lead'),source:source.id,sourceIds:[source.id],...item.fields,createdAt:now,updatedAt:now,tags:['Geïmporteerd'],demo:false,imported:true,importedAt:now,importExternalId:item.externalId};applyImage();s.leads.unshift(lead);counts.created++;
     db.prepare('INSERT INTO source_items(source_id,external_id,lead_id,imported_json) VALUES(?,?,?,?)').run(source.id,item.externalId,lead.id,JSON.stringify(item.fields));addFeed(s,actor,null,`Nieuwe centrale lead: ${lead.title}`,lead.id,'new');
    }
    if(shared&&!identity)db.prepare('INSERT INTO provider_items(provider,external_id,lead_id) VALUES(?,?,?)').run('bouwberichten',item.externalId,lead.id);
   }
   db.prepare('INSERT INTO source_import_status(source_id,last_import_at,counts_json,last_error) VALUES(?,?,?,NULL) ON CONFLICT(source_id) DO UPDATE SET last_import_at=excluded.last_import_at,counts_json=excluded.counts_json,last_error=NULL').run(source.id,now,JSON.stringify(counts));Object.assign(source,{lastImportAt:now,lastImportCounts:counts,lastImportError:null,enabled:true});writeState(s);
   const result={sourceId:source.id,runId,counts,importedAt:now};db.prepare('INSERT INTO import_runs(source_id,run_id,payload_hash,result_json,created_at) VALUES(?,?,?,?,?)').run(source.id,runId,payloadHash,JSON.stringify(result),now);return result;
  });
 }
 const scraperBroker=createScraperBroker({db,readState,importBatch,transaction,fail,encryptionKey:options.scraperEncryptionKey??process.env.SCRAPER_ENCRYPTION_KEY??'',workerToken:options.scraperWorkerToken??process.env.SCRAPER_WORKER_TOKEN??''});
 function managedInvitation(s,actor,invitationId,renew=false){
  const row=db.prepare('SELECT * FROM invitations WHERE id=?').get(text(invitationId,'Uitnodiging',100));
  if(!row)fail(404,'Deze uitnodiging bestaat niet.');
  const companies=invitationCompanies(row);
  requireManager(actor,row.company_id);
  if(actor.role!=='hoofdbeheerder'&&row.role==='hoofdbeheerder')fail(403,'Je mag deze uitnodiging niet beheren.');
  if(renew||actor.rbac||(companies&&actor.role!=='hoofdbeheerder'))
   roleManagement.validateInvite(actor,row.role,row.company_id,companies);
  if(renew)for(const id of companies??[row.company_id])if(id)requireCompany(s,id);
  return row;
 }
 function invite(s,actor,p){
  const {role}=p;
  if(p.allCompanies!==undefined&&typeof p.allCompanies!=='boolean')fail(400,'Ongeldige bedrijfskeuze.');
  const companies=p.allCompanies?s.companies.map(c=>c.id):undefined;
  roleManagement.validateInvite(actor,role,p.companyId,companies);
  const cid=accountCompany(s,role,p.companyId);requireManager(actor,cid);
  const name=text(p.name,'Naam',100),email=emailValue(p.email);
  if(s.users.some(u=>u.email.toLowerCase()===email)||db.prepare("SELECT id FROM invitations WHERE email=? AND status='pending'").get(email))fail(409,'Dit e-mailadres heeft al een account of openstaande uitnodiging. Vernieuw eventueel de bestaande link.');
  const raw=token(),now=Date.now(),iid=id('invite');
  db.prepare('INSERT INTO invitations(id,token_hash,email,name,company_id,role,user_id,created_at,expires_at,status,creator_id,all_company_ids) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
   .run(iid,digest(raw),email,name,cid??'',role,null,now,now+INVITE_AGE,'pending',actor.id,companies?JSON.stringify(companies):null);
  if(companies||p.central===true||actor.rbac)db.prepare('INSERT INTO role_invitations VALUES(?)').run(iid);
  const invitation=invitationPublic(db.prepare('SELECT * FROM invitations WHERE id=?').get(iid),s);
  addFeed(s,actor,cid,'Uitnodiging voorbereid voor '+name+(companies?' · Alle bedrijven':''));
  return{invitation,token:raw};
 }
 function action(actor,type,cid,p,requestOrigin){return transaction(()=>{
  const s=readState(),fresh=s.users.find(u=>u.id===actor.id&&u.status==='actief');if(!fresh)fail(401,'Meld je opnieuw aan.');actor=fresh;
  if(hasCompanyScope(actor)){
    if(!withinCompanyScope(actor,cid))fail(403,'Dit bedrijf is niet toegewezen.');
    if(actor.role==='hoofdbeheerder'&&/^(user\.|invitation\.|company\.|navigation\.)/.test(type))fail(403,'Bedrijfsbreed beheer vereist volledige toegang.');
  }
  if(actor.rbac)checkRoleAction(actor,cid,type,p,s);
  const targetAccount=p.userId&&s.users.find(u=>u.id===p.userId);
  if(targetAccount?.rbac&&type.startsWith('user.')&&type!=='user.delete')fail(409,'Wijzig de rollen en uitzonderingen via Gebruikersrollen.');
  if(type==='user.update'&&actor.role!=='hoofdbeheerder'&&p.role!==targetAccount?.role&&actor.id===p.userId)fail(403,'Je kunt je eigen rol niet wijzigen.');
  requireActionAccess(actor,type);const previousLead=p.leadId?structuredClone(s.workspaces?.[cid]?.[p.leadId]||{}):null;const withoutCompany=actor.role==='hoofdbeheerder'&&!cid&&!s.companies.length&&/^(?:company\.|user\.|source\.|navigation\.|settings\.update$|invitation\.|demo\.remove$|lead\.delete$)/.test(type),company=withoutCompany?null:requireCompany(s,cid);if(!actor.rbac&&actor.role!=='hoofdbeheerder'&&actor.companyId!==cid)fail(403,'Je kunt alleen je eigen bedrijf wijzigen.');let result;
  if(actor.role!=='hoofdbeheerder'&&/^(?:workspace\.|note\.add$|call\.record$|callback\.)/.test(type))requireVisibleLead(s,p.leadId,actor,cid);
  switch(type){
   case'lead.delete':{
    if(!actor.rbac)requireChief(actor);const leadId=text(p.leadId,'Lead',100),reason=p.reason===undefined?'':text(p.reason,'Reden',1000,0);
    if(p.confirmed!==true)fail(400,'Bevestig eerst dat je deze lead voor alle bedrijven wilt verwijderen.');
    result=archiveLead(s,actor,leadId,reason);break;
   }
   case'demo.remove':{
    requireChief(actor);
    result=removeDemoLeads(s,actor,cid);
    break;
   }
   case'workspace.update':{
    const lead=requireLead(s,p.leadId),w=getWorkspace(s,cid,lead.id),field=p.field;
    if(!['status','priority','ownerId','commitment','calculation'].includes(field))fail(400,'Dit veld kan niet worden aangepast.');
    if(field==='status'&&!company.columns.some(c=>c.id===p.value))fail(400,'Kies een geldige Kanban-status.');
    if(field==='priority'&&!['high','medium','low'].includes(p.value))fail(400,'Kies een geldige prioriteit.');
    if(field==='ownerId'&&p.value)requireMember(s,p.value,cid);
    if(['commitment','calculation'].includes(field)&&typeof p.value!=='boolean')fail(400,'Gebruik een geldig vinkje.');
    const previous=w[field],value=field==='ownerId'?(p.value||null):p.value;
    if(field==='status'&&previous===value)break;
    if(field==='ownerId')delete w.formerOwner;
    w[field]=value;if(['commitment','calculation'].includes(field))w[field+'At']=p.value?iso(Date.now()):null;
    if(field==='status')addStatusFeed(s,actor,cid,company,lead,previous,value);else addFeed(s,actor,cid,`Opvolging bijgewerkt: ${lead.title}`,lead.id);
    break;
   }
   case'workspace.contact.select':{
    const lead=requireLead(s,p.leadId),workspace=getWorkspace(s,cid,lead.id);
    if(Object.keys(p).some(key=>!['leadId','partyIndex','partyFingerprint','expectedContact','confirmed'].includes(key))||!Number.isInteger(p.partyIndex)||typeof p.confirmed!=='boolean'||typeof p.partyFingerprint!=='string'||p.partyFingerprint.length>4096||typeof p.expectedContact!=='string'||p.expectedContact.length>4096)fail(400,'Kies een geldige betrokken partij en bevestig de huidige contactgegevens.');
    const selected=partyContact(lead,p.partyIndex);if(!selected)fail(400,'Deze betrokken partij is niet beschikbaar om als contact te selecteren.');
    if(p.partyFingerprint!==contactFingerprint(selected))fail(409,'De gegevens van deze betrokken partij zijn gewijzigd. Open de lead opnieuw en kies het contact nogmaals.');
    const current=effectiveLeadContact(lead,workspace);
    if(p.expectedContact!==contactFingerprint(current))fail(409,'Het contact voor deze lead is inmiddels gewijzigd. Open de lead opnieuw en controleer de huidige gegevens.');
    if(workspace.selectedContact&&contactFingerprint(current)===contactFingerprint(selected)){result={changed:false,selectedContact:workspace.selectedContact};break;}
    if(hasLeadContact(current)&&!p.confirmed)fail(409,'Bevestig eerst dat je het huidige contact voor deze lead wilt vervangen.');
    workspace.selectedContact={...selected,selectedAt:iso(Date.now()),selectedById:actor.id,selectedByName:actor.name};
    addFeed(s,actor,cid,`Contact voor deze lead geselecteerd: ${selected.name}`,lead.id);
    result={changed:true,selectedContact:workspace.selectedContact};break;
   }
   case'workspace.save':{
    const lead=requireLead(s,p.leadId),w=getWorkspace(s,cid,lead.id),changes=p.changes;
    const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
    if(!plain(changes)||Object.keys(changes).some(field=>!['status','priority','ownerId','commitment','calculation',...workspaceContactFields].includes(field)))fail(400,'Geef geldige opvolgvelden op.');
    const values={...changes};
    for(const [field,value]of Object.entries(values)){
     if(field==='status'&&!company.columns.some(c=>c.id===value))fail(400,'Kies een geldige Kanban-status.');
     if(field==='priority'&&!['high','medium','low'].includes(value))fail(400,'Kies een geldige prioriteit.');
     if(field==='ownerId'){
      if(value!==null&&typeof value!=='string')fail(400,'Kies een geldige verantwoordelijke verkoper.');
      values.ownerId=value||null;if(values.ownerId&&values.ownerId!==w.ownerId)requireMember(s,values.ownerId,cid);
     }
     if(['commitment','calculation'].includes(field)&&typeof value!=='boolean')fail(400,'Gebruik een geldig vinkje.');
    }
    if(workspaceContactFields.some(field=>Object.hasOwn(values,field))){
     if(workspaceContactFields.some(field=>Object.hasOwn(values,field)&&typeof values[field]!=='string'))fail(400,'Geef geldige contactgegevens op.');
     Object.assign(values,normalizeWorkspaceContact({...w,...values}));
    }
    let note,noteAdded=false;
    if(p.note!==undefined){
     if(!plain(p.note)||Object.keys(p.note).some(key=>!['id','text'].includes(key))||typeof p.note.id!=='string'||!/^note-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(p.note.id))fail(400,'Geef een geldige gespreksnotitie op.');
     note={id:p.note.id.toLowerCase(),text:text(p.note.text,'Notitie',4000)};
     const existing=w.notes.find(entry=>entry.id===note.id);
     if(existing&&(existing.authorId!==actor.id||existing.text!==note.text))fail(409,'Deze gespreksnotitie is al met andere inhoud opgeslagen.');
     noteAdded=!existing;
    }
    const now=iso(Date.now()),previousStatus=w.status;let changedOther=false;
    for(const [field,value]of Object.entries(values))if(w[field]!==value){w[field]=value;if(field!=='status')changedOther=true;if(['commitment','calculation'].includes(field))w[field+'At']=value?now:null;}
    if(noteAdded){w.notes.push({...note,authorId:actor.id,authorName:actor.name,createdAt:now});if(!Object.hasOwn(values,'ownerId')&&w.ownerId==null&&(actor.companyId===cid||actor.rbac))w.ownerId=actor.id;}
    if(noteAdded||changedOther)addFeed(s,actor,cid,noteAdded?`Gespreksnotitie toegevoegd: ${lead.title}`:`Opvolging bijgewerkt: ${lead.title}`,lead.id,'update',{at:now});
    if(previousStatus!==w.status)addStatusFeed(s,actor,cid,company,lead,previousStatus,w.status,now);
    result={saved:true,noteAdded};break;
   }
   case'note.add':{const lead=requireLead(s,p.leadId),w=getWorkspace(s,cid,lead.id);w.notes.push({id:id('note'),text:text(p.text,'Notitie',4000),authorId:actor.id,authorName:actor.name,createdAt:iso(Date.now())});w.ownerId??=actor.companyId===cid?actor.id:null;addFeed(s,actor,cid,`Gespreksnotitie toegevoegd: ${lead.title}`,lead.id);break;}
   case'call.record':{
    if(company?.modules?.sales===false)fail(409,'Bellijst en verkoop zijn niet ingeschakeld voor dit bedrijf.');
    requireLead(s,p.leadId);const workspace=getWorkspace(s,cid,p.leadId),previousOwner=workspace.ownerId;
    const hasOutcome=p.outcome!==undefined;
    if(hasOutcome&&(typeof p.outcome!=='string'||!Object.hasOwn(callOutcomeNames,p.outcome)))fail(400,'Kies een geldige gespreksuitkomst.');
    if(p.callId!==undefined&&!hasOutcome)fail(400,'Kies een gespreksuitkomst.');
    const person=hasOutcome?importText(p.person,'Gesproken met',100):'',detail=hasOutcome?importText(p.detail,'Toelichting',1000):'';
    let call;
    if(p.callId!==undefined){
     call=workspace.calls.find(entry=>entry.id===p.callId&&entry.userId===actor.id);
     if(!call||call.outcome)fail(409,'Dit belmoment is niet meer beschikbaar voor een gespreksuitkomst.');
    }else{
     try{recordCall(s,p.leadId,cid,actor.id);}catch(error){fail(409,error.message);}
     if(!actor.rbac&&!previousOwner&&actor.companyId!==cid)workspace.ownerId=null;
     call=workspace.calls.at(-1);
    }
    if(hasOutcome){Object.assign(call,{outcome:p.outcome,person,detail});if(p.outcome==='reached'&&person)workspace.lastContactPerson=person;}
    result={callId:call.id};break;
   }
   case'callback.add':case'callback.update':{
    const lead=requireLead(s,p.leadId),assignee=requireMember(s,p.assigneeId,cid),due=Date.parse(p.dueAt);
    if(!Number.isFinite(due)||due<Date.now()-365*DAY||due>Date.now()+3650*DAY)fail(400,'Kies een geldige terugbeldatum.');
    const description=importText(p.description,'Onderwerp',160),callbacks=getWorkspace(s,cid,lead.id).callbacks,update=type==='callback.update';
    const callback=update?callbacks.find(entry=>entry.id===p.callbackId&&!entry.done):{id:id('callback'),creatorId:actor.id,creatorName:actor.name,done:false};
    if(!callback)fail(404,'Deze open terugbelafspraak bestaat niet.');
    Object.assign(callback,{dueAt:iso(due),assigneeId:assignee.id,notified:false,...description&&{description}});
    if(!description)delete callback.description;
    if(!update)callbacks.push(callback);
    addFeed(s,actor,cid,`${update?'Terugbelafspraak gewijzigd':'Terugbelafspraak'} voor ${assignee.name}: ${lead.title}`,lead.id,'followup');result={callback};break;
   }
   case'callback.complete':{const lead=requireLead(s,p.leadId),cb=getWorkspace(s,cid,lead.id).callbacks.find(c=>c.id===p.callbackId);if(!cb)fail(404,'Deze terugbelafspraak bestaat niet.');cb.done=true;addFeed(s,actor,cid,`Terugbelafspraak afgehandeld: ${lead.title}`,lead.id,'followup');break;}
   case'lead.create':{const source=p.source;if(!s.sources.some(item=>item.id===source&&!item.deleted&&item.id!=='outlook'&&(!item.kind||item.kind==='lead')))fail(400,'Kies een geldige broncategorie.');const now=iso(Date.now()),lead={id:id('lead'),title:text(p.title,'Projectnaam',150),organization:text(p.organization,'Organisatie',120),city:text(p.city,'Plaats',100),source,contact:text(p.contact,'Contactpersoon',100),phone:text(p.phone,'Telefoonnummer',30),email:emailValue(p.email),description:text(p.description,'Projectomschrijving',3000),phase:'Oriëntatie',budget:'Nog niet bekend',createdAt:now,updatedAt:now,tags:['Handmatig toegevoegd'],demo:false};if(!/^[+\d ()-]{6,30}$/.test(lead.phone))fail(400,'Vul een geldig telefoonnummer in.');s.leads.unshift(lead);const w=getWorkspace(s,cid,lead.id);w.ownerId=actor.rbac||actor.companyId===cid?actor.id:null;if(p.status){if(!company.columns.some(c=>c.id===p.status))fail(400,'Kies een geldige Kanban-status.');w.status=p.status;}s.feed.unshift({id:id('feed'),companyId:null,leadId:lead.id,type:'new',text:`Nieuwe centrale lead: ${lead.title}`,authorName:'Handmatig toegevoegd',at:now});result={lead,leadId:lead.id};break;}
   case'columns.update':{requireManager(actor,cid);if(!Array.isArray(p.columns)||p.columns.length!==company.columns.length||p.columns.length>30)fail(400,'Behoud de bestaande kolommen.');const next=p.columns.map(c=>({id:c.id,name:text(c.name,'Kolomnaam',35)}));if(next.some(c=>!company.columns.some(old=>old.id===c.id))||new Set(next.map(c=>c.id)).size!==next.length)fail(400,'De kolomindeling is ongeldig.');if(p.newColumn){if(next.length>=30)fail(400,'Gebruik maximaal 30 kolommen.');next.push({id:id('col'),name:text(p.newColumn,'Nieuwe kolom',35)});}if(new Set(next.map(c=>c.name.toLowerCase())).size!==next.length)fail(400,'Gebruik verschillende kolomnamen.');company.columns=next;addFeed(s,actor,cid,'Kanban-kolommen bijgewerkt');break;}
   case'company.create':{requireChief(actor);const name=text(p.name,'Bedrijfsnaam',120);if(s.companies.some(c=>c.name.toLowerCase()===name.toLowerCase()))fail(409,'Dit bedrijf bestaat al.');const c={id:id('company'),name,initials:name.split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase(),color:'#dce8ff',columns:[{id:'nieuw',name:'Nieuw'},{id:'contact',name:'In contact'},{id:'opvolgen',name:'Opvolgen'},{id:'offerte',name:'Offerte'},{id:'afgerond',name:'Afgerond'}]};s.companies.push(c);s.workspaces[c.id]={};result={company:c};break;}
   case'company.delete':{
    requireChief(actor);const targetId=text(p.companyId,'Bedrijf',100),target=requireCompany(s,targetId);
    if(p.confirmed!==true)fail(400,'Bevestig eerst dat je dit bedrijf wilt verwijderen.');
    if(s.users.some(user=>user.companyId===targetId||user.roleBinding?.assignments[targetId]?.length))fail(409,'Dit bedrijf heeft nog gebruikers. Verplaats eerst alle gebruikers naar een ander bedrijf.');
    const removedAt=iso(Date.now());s.archivedCompanies??=[];s.archivedCompanies.push({...target,deletedAt:removedAt,deletedById:actor.id,deletedByName:actor.name});s.companies=s.companies.filter(item=>item.id!==targetId);
    const revokedInvitations=Number(db.prepare("UPDATE invitations SET status='revoked' WHERE status='pending' AND (company_id=? OR ? IN (SELECT value FROM json_each(all_company_ids)))").run(targetId,targetId).changes);
    senderStore.forget('company',targetId);
    steel.emailSettings.forget(targetId);
    addFeed(s,actor,targetId,`Bedrijf verwijderd: ${target.name}. Historische telefoontjes en resultaten zijn bewaard.`);
    result={deleted:true,companyId:targetId,revokedInvitations};break;
   }
   case'company.update':{
    const targetId=text(p.companyId,'Bedrijf',100);requireManager(actor,targetId);const target=requireCompany(s,targetId),name=text(p.name,'Bedrijfsnaam',120);
    if(s.companies.some(c=>c.id!==targetId&&c.name.toLowerCase()===name.toLowerCase()))fail(409,'Dit bedrijf bestaat al.');
    const changesLogo=Object.prototype.hasOwnProperty.call(p,'logoDataUrl');let logo;
    if(changesLogo&&p.logoDataUrl!==null&&p.logoDataUrl!=='')logo=decodeImage(p.logoDataUrl);
    target.name=name;target.initials=name.split(/\s+/).map(word=>Array.from(word)[0]).slice(0,2).join('').toUpperCase();
    if(changesLogo){
     if(logo){const version=randomUUID();db.prepare('INSERT INTO company_logos(company_id,mime,bytes,version) VALUES(?,?,?,?) ON CONFLICT(company_id) DO UPDATE SET mime=excluded.mime,bytes=excluded.bytes,version=excluded.version').run(targetId,logo.mime,logo.bytes,version);target.logoVersion=version;target.logoUrl='/api/company-logos/'+encodeURIComponent(targetId)+'?v='+version;}
     else{db.prepare('DELETE FROM company_logos WHERE company_id=?').run(targetId);target.logoVersion=null;target.logoUrl=null;}
    }
    addFeed(s,actor,targetId,`Bedrijfsgegevens bijgewerkt: ${target.name}`);result={company:target};break;
   }
   case'navigation.update':{
    requireNavigationAdmin(actor);const order=navigationOrder(p.order);
    s.settings.navigationOrder=order;addFeed(s,actor,null,'Menuvolgorde bijgewerkt.');result={navigationOrder:order};break;
   }
   case'user.menu-access':{
    requireNavigationAdmin(actor);
    const target=s.users.find(user=>user.id===p.userId);if(!target)fail(404,'Deze gebruiker bestaat niet.');
    if(isAccessOwner(target))fail(403,'Het oorspronkelijke beheeraccount behoudt toegang.');
    if(!p.permissions||typeof p.permissions!=='object'||Array.isArray(p.permissions))fail(400,'Kies geldige menuonderdelen.');
    const known=navigationSections.flatMap(section=>section.items.map(([route])=>route)),entries=Object.entries(p.permissions);
    if(entries.some(([route,allowed])=>typeof allowed!=='boolean'||!known.includes(route)))fail(400,'Kies geldige menuonderdelen.');
    target.menuAccess={...target.menuAccess,...Object.fromEntries(entries)};
    addFeed(s,actor,target.companyId||null,`Menutoegang bijgewerkt voor ${target.name}.`);result={userId:target.id,permissions:{...target.menuAccess}};break;
   }
   case'user.visible-companies':{
    requireNavigationAdmin(actor);
    const target=s.users.find(u=>u.id===p.userId);
    if(!target||target.role==='hoofdbeheerder')fail(403,'Een beheerder van alle bedrijven ziet altijd alle bedrijven.');
    if(!Array.isArray(p.companies)||p.companies.some(id=>!s.companies.some(c=>c.id===id)))fail(400,'Kies bestaande bedrijven.');
    target.visibleCompanyIds=[...new Set(p.companies)];
    steel.pruneCalcCompanies(target,target.visibleCompanyIds);
    addFeed(s,actor,cid,'Zichtbare bedrijven gewijzigd voor '+target.name+'.');
    result={companies:target.visibleCompanyIds};break;
   }
   case'user.calc-companies':{
    requireNavigationAdmin(actor);
    const target=s.users.find(user=>user.id===p.userId);if(!target)fail(404,'Deze gebruiker bestaat niet.');
    if(target.role==='hoofdbeheerder')fail(403,'Een hoofdbeheerder calculeert voor alle bedrijven.');
    if(!Array.isArray(p.companies)||p.companies.some(id=>!s.companies.some(company=>company.id===id)))fail(400,'Kies geldige bedrijven.');
    if(p.companies.some(id=>!visibleCompanyIds(target,s.companies).includes(id)))fail(400,'Maak een bedrijf eerst zichtbaar voordat je calculatierechten toewijst.');
    const companies=steel.setCalcCompanies(target,p.companies);
    // Zonder eigen keuze stond het Calculator-menu nog op de standaard; met bedrijven hoort het aan te staan.
    if(companies.length&&target.menuAccess?.calculator===undefined)target.menuAccess={...target.menuAccess,calculator:true};
    addFeed(s,actor,target.companyId||null,`Calculatiebedrijven bijgewerkt voor ${target.name}.`);
    result={userId:target.id,companies};break;
   }
   case'user.access':{
    if(!isAccessOwner(actor))fail(403,'Alleen het oorspronkelijke beheeraccount kan toegang aanpassen.');
    const target=s.users.find(user=>user.id===p.userId);if(!target)fail(404,'Deze gebruiker bestaat niet.');
    if(isAccessOwner(target))fail(403,'Het oorspronkelijke beheeraccount behoudt toegang.');
    if(!p.sections||typeof p.sections!=='object'||Array.isArray(p.sections))fail(400,'Kies geldige onderdelen.');
    const entries=Object.entries(p.sections);
    if(entries.some(([key,allowed])=>typeof allowed!=='boolean'||!accessAreas.some(area=>area.key===key)))fail(400,'Kies geldige onderdelen.');
    target.sectionAccess={...target.sectionAccess,...Object.fromEntries(entries)};
    break;
   }
   case'user.delete':{
    if(!actor.rbac)requireChief(actor);
    const target=s.users.find(u=>u.id===p.userId);
    if(!target)fail(404,'Deze gebruiker bestaat niet meer.');
    if(target.id===actor.id||target.id==='u-admin')fail(403,'Dit beheeraccount is beschermd.');
    if(p.confirmed!==true)fail(400,'Bevestig eerst dat je deze gebruiker wilt verwijderen.');
    for(const entries of Object.values(s.workspaces))for(const w of Object.values(entries)){
     if(w.ownerId===target.id){w.formerOwner={id:target.id,name:target.name};w.ownerId=null;}
     for(const cb of w.callbacks||[])if(cb.assigneeId===target.id&&!cb.done){cb.assigneeId=null;cb.notified=false;}
    }
    db.prepare('DELETE FROM steel_identity WHERE session_hash IN (SELECT token_hash FROM sessions WHERE user_id=?)').run(target.id);
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
    db.prepare('DELETE FROM credentials WHERE user_id=?').run(target.id);
    db.prepare('DELETE FROM temporary_passwords WHERE user_id=?').run(target.id);
    db.prepare('DELETE FROM steel_access WHERE user=?').run(target.id);
    senderStore.forget('user',target.id);
    db.prepare("UPDATE invitations SET status='revoked' WHERE status='pending' AND (user_id=? OR email=? COLLATE NOCASE)").run(target.id,target.email);
    userDossiers.removeUser(target.id);
    s.users=s.users.filter(u=>u.id!==target.id);
    addFeed(s,actor,target.companyId||null,`Gebruiker verwijderd: ${target.name}`);
    break;
   }
   case'user.update':{
    const target=s.users.find(u=>u.id===p.userId);
    if(!target)fail(404,'Deze gebruiker bestaat niet.');
    if(target.id==='u-admin'&&(actor.id!=='u-admin'||p.role!=='hoofdbeheerder'))fail(400,'Dit beheeraccount moet hoofdbeheerder blijven.');
    if(!roles.includes(p.role))fail(400,'Kies een geldige rol.');
    const accountCompanyId=accountCompany(s,p.role,p.companyId),roleChanged=target.role!==p.role;
    if(p.allCompanies!==undefined&&typeof p.allCompanies!=='boolean')fail(400,'Ongeldige bedrijfskeuze.');
    if(p.allCompanies&&(!isNavigationAdmin(actor)||actor.id===target.id))fail(403,'Je mag deze gebruiker niet aan alle bedrijven koppelen.');
    let companies;
    if(p.allCompanies){
     if(p.role==='hoofdbeheerder'||!Array.isArray(p.companyIds))fail(400,'Ongeldige bedrijfskeuze.');
     companies=s.companies.map(c=>c.id);
     if(p.companyIds.length!==companies.length||!companies.every(id=>p.companyIds.includes(id)))
      fail(409,'De bedrijvenlijst is gewijzigd. Vernieuw de pagina en controleer de keuze opnieuw.');
    }
    if(roleChanged||companies)roleManagement.validateInvite(actor,p.role,accountCompanyId,companies);
    if(actor.role!=='hoofdbeheerder'){
     requireManager(actor,target.companyId);
     if(accountCompanyId!==actor.companyId||target.role==='hoofdbeheerder'||p.role==='hoofdbeheerder')fail(403,'Je kunt alleen rollen binnen je eigen bedrijf beheren.');
    }
    if(target.role==='hoofdbeheerder'&&p.role!=='hoofdbeheerder'&&s.users.filter(u=>u.role==='hoofdbeheerder'&&u.status==='actief').length===1)fail(400,'Er moet minimaal één actieve hoofdbeheerder blijven.');
    if(target.companyId!==accountCompanyId||roleChanged)db.prepare('DELETE FROM steel_access WHERE user=?').run(target.id);
    if(accountCompanyId===null)target.companyId=null;else transferUser(s,target.id,accountCompanyId);
    if(target.role==='hoofdbeheerder'||p.role==='hoofdbeheerder')delete target.visibleCompanyIds;
    target.role=p.role;
    // Een aangepaste rol schakelt over op rollenbeheer. Leg de bedrijven in dezelfde transactie vast.
    if(companies)target.visibleCompanyIds=companies;
    if(roleChanged){
     roleManagement.activate(target,false,companies);
     delete target.menuAccess;delete target.sectionAccess;
     if(p.role==='zzp'){target.urenRole='worker';delete target.urenAgency;}
    }
    if(roleChanged||p.role!=='hoofdbeheerder')db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
    addFeed(s,actor,cid,`Gebruiker bijgewerkt: ${target.name}`);break;
   }
   case'source.create':{if(!actor.rbac)requireChief(actor);const name=sourceName(s,p.name),connection=sourceConnection(p),definition=sourceDefinition(p),source={id:id('source'),name,kind:'lead',...connection,...definition,enabled:false,importConfigured:false,importEnabled:false,lastImportAt:null,lastImportCounts:null,lastImportError:null};s.sources.push(source);addFeed(s,actor,null,`Bron toegevoegd: ${source.name}`);result={source};break;}
   case'source.update':{if(!actor.rbac)requireChief(actor);const source=s.sources.find(item=>item.id===p.id&&!item.deleted);if(!source)fail(404,'Deze bron bestaat niet.');if(source.id==='outlook')fail(400,'Deze bron kan niet worden aangepast.');const name=p.name===undefined?source.name:sourceName(s,p.name,source.id),connection=sourceConnection(p),definition=sourceDefinition(p,source);if(definition.filterUrl!==source.filterUrl||definition.provider!==source.provider)scraperBroker.invalidate(source.id,{disconnect:definition.provider!=='bouwberichten'});Object.assign(source,{name,...connection,...definition,enabled:source.importEnabled&&!!source.lastImportAt});addFeed(s,actor,null,`Bron bijgewerkt: ${source.name}`);result={source};break;}
   case'source.delete':{if(!actor.rbac)requireChief(actor);const source=s.sources.find(item=>item.id===p.id&&!item.deleted);if(!source)fail(404,'Deze bron bestaat niet.');scraperBroker.invalidate(source.id,{disconnect:true});db.prepare('DELETE FROM source_import_credentials WHERE source_id=?').run(source.id);Object.assign(source,{deleted:true,url:'',username:'',filterUrl:'',filterParameters:[],filterSummary:'',enabled:false,importConfigured:false,importEnabled:false});addFeed(s,actor,null,`Bron verwijderd: ${source.name}`);result={source};break;}
   case'source.import.rotate':{if(!actor.rbac)requireChief(actor);const source=managedImportSource(s,p.id),raw=token();db.prepare('INSERT INTO source_import_credentials(source_id,token_hash,enabled,created_at) VALUES(?,?,1,?) ON CONFLICT(source_id) DO UPDATE SET token_hash=excluded.token_hash,enabled=1,created_at=excluded.created_at').run(source.id,digest(raw),iso(Date.now()));Object.assign(source,{importConfigured:true,importEnabled:true,enabled:!!source.lastImportAt});addFeed(s,actor,null,`Nieuwe importsleutel ingesteld voor ${source.name}`);result={importToken:raw,sourceId:source.id,importUrl:new URL('/api/import/sources/'+encodeURIComponent(source.id)+'/leads',requestOrigin).href};break;}
   case'source.import.toggle':{if(!actor.rbac)requireChief(actor);const source=managedImportSource(s,p.id);if(typeof p.enabled!=='boolean')fail(400,'Geef aan of de import is ingeschakeld.');if(p.enabled&&!db.prepare('SELECT source_id FROM source_import_credentials WHERE source_id=?').get(source.id))fail(409,'Maak eerst een importsleutel voor deze bron.');if(!p.enabled)scraperBroker.invalidate(source.id,{message:'De import is gepauzeerd. Hervat de import en voer opnieuw een proef uit.'});db.prepare('UPDATE source_import_credentials SET enabled=? WHERE source_id=?').run(p.enabled?1:0,source.id);source.importEnabled=p.enabled;source.enabled=p.enabled&&!!source.lastImportAt;addFeed(s,actor,null,`Import ${p.enabled?'hervat':'gepauzeerd'} voor ${source.name}`);break;}
   case'source.import.revoke':{if(!actor.rbac)requireChief(actor);const source=managedImportSource(s,p.id);scraperBroker.invalidate(source.id,{message:'De importtoegang is ingetrokken. Verbind de bron opnieuw.'});db.prepare('DELETE FROM source_import_credentials WHERE source_id=?').run(source.id);Object.assign(source,{importConfigured:false,importEnabled:false,enabled:false});addFeed(s,actor,null,`Importsleutel ingetrokken voor ${source.name}`);break;}
   case'source.scraper.configure':case'source.scraper.test':case'source.scraper.run':case'source.scraper.schedule':case'source.scraper.disconnect':case'source.scraper.retry':{if(!actor.rbac)requireChief(actor);const source=managedImportSource(s,p.id);result=scraperBroker.manage(type,p,source.id);if(type==='source.scraper.configure')Object.assign(source,{importConfigured:true,importEnabled:true,enabled:!!source.lastImportAt});if(type!=='source.scraper.retry'||!result.alreadyQueued)addFeed(s,actor,null,type==='source.scraper.retry'?`Ophaalpoging opnieuw ingepland voor ${source.name}`:`Automatisch ophalen ingesteld voor ${source.name}`);break;}
   case'settings.update':{if(!actor.rbac)requireChief(actor);if(!Number.isInteger(p.cooldownHours)||p.cooldownHours<0||p.cooldownHours>8760)fail(400,'Gebruik een geheel aantal uren tussen 0 en 8760.');if(p.cooldownUnit!==undefined&&!['hours','days'].includes(p.cooldownUnit))fail(400,'Kies uren of dagen voor de belwachttijd.');const unit=p.cooldownUnit??s.settings.cooldownUnit;s.settings.cooldownHours=p.cooldownHours;s.settings.cooldownUnit=unit;addFeed(s,actor,cid,`Globale belwachttijd ingesteld op ${unit==='days'?Number(p.cooldownHours/24)+' dagen':p.cooldownHours+' uur'}`);break;}
   case'invitation.create':{result=invite(s,actor,p);break;}
   case'invitation.rotate':{
    const row=managedInvitation(s,actor,p.invitationId,true);
    if(row.status==='accepted')fail(409,'Deze uitnodiging is al gebruikt.');
    if(s.users.some(u=>u.email.toLowerCase()===row.email&&u.status==='actief'))fail(409,'Dit account is al actief.');
    const raw=token();
    db.prepare("UPDATE invitations SET token_hash=?,status='pending',created_at=?,expires_at=?,creator_id=? WHERE id=?").run(digest(raw),Date.now(),Date.now()+INVITE_AGE,actor.id,row.id);
    result={invitation:invitationPublic(db.prepare('SELECT * FROM invitations WHERE id=?').get(row.id),s),token:raw};
    break;
   }
   case'invitation.revoke':{
    const row=managedInvitation(s,actor,p.invitationId);
    if(row.status==='accepted')fail(409,'Dit account is al geactiveerd.');
    db.prepare("UPDATE invitations SET status='revoked' WHERE id=?").run(row.id);
    break;
   }
   case'invitation.delete':{
    requireManager(actor,cid);
    const row=managedInvitation(s,actor,p.invitationId);
    db.prepare('DELETE FROM invitations WHERE id=?').run(row.id);
    db.prepare('DELETE FROM role_invitations WHERE id=?').run(row.id);
    addFeed(s,actor,row.company_id||null,'Uitnodigingslink verwijderd voor '+row.name);
    break;
   }
   default:fail(400,'Onbekende actie.');
  }
  const observedLeadId=p.leadId||(type==='lead.create'?result?.lead?.id:null);if(observedLeadId&&s.leads.some(l=>l.id===observedLeadId))callList.observe(s,cid,observedLeadId,previousLead,actor);
  writeState(s);const responseActor=s.users.find(u=>u.id===actor.id);let responseCompany=responseActor.role==='hoofdbeheerder'||responseActor.rbac?cid:responseActor.companyId;if(type==='company.delete'&&!s.companies.some(item=>item.id===responseCompany))responseCompany=s.companies.find(item=>item.id===responseActor.companyId)?.id||s.companies[0]?.id||null;return{...scoped(s,responseActor,responseCompany),...(result?{result}:{})};
 });}
 function scheduledProjects(company=null){
  return db.prepare(`SELECT j.id,coalesce(info.name,j.name) AS name,coalesce(d.start_date,date(j.created/1000,'unixepoch')) AS start_date,d.end_date,site.street,site.number,site.zip,site.city,site.lat,site.lng FROM steel_jobs j LEFT JOIN steel_project_info info ON info.job=j.id LEFT JOIN steel_project_dates d ON d.job=j.id LEFT JOIN steel_project_sites site ON site.job=j.id WHERE j.won IS NOT NULL AND NOT EXISTS(SELECT 1 FROM steel_project_status ps WHERE ps.job=j.id AND ps.status='Wachten op order') AND (site.job IS NOT NULL OR d.job IS NOT NULL) AND (? IS NULL OR j.company=?)`).all(company,company);
 }
 function drawingAccess(company=null){return {source:job=>steel.sentOffers.drawingSource(job,company),read:source=>steel.sentOffers.workDrawing(source)};}
 const bugs=createBugReports({db,fail});
 const bugTimer=setInterval(()=>bugs.analyze().catch(()=>console.error('AI-buganalyse mislukt.')),60000);bugTimer.unref();
 function historicalHours(){
  return serveUren??=urenHandler(dataDir,{scheduledProjects,drawings:drawingAccess(),planningBudget:budgetForCompany(null)});
 }
 function projectHours(company,job,options){
  const sources=[historicalHours().metrics(job,options),steelHours.get(company).metrics(job,options)];
  const unique=key=>[...new Map(sources.flatMap(source=>source[key]).map(row=>[row.id,row])).values()];
  const shifts=unique('shifts').sort((a,b)=>a.day.localeCompare(b.day)),records=unique('records');
  return {records,shifts,openRegistrations:sources.reduce((n,r)=>n+(r.openRegistrations||0),0),
    pendingCorrections:sources.reduce((n,r)=>n+(r.pendingCorrections||0),0),appointments:unique('appointments').sort((a,b)=>a.day.localeCompare(b.day)||String(a.starts||'').localeCompare(String(b.starts||''))),logs:unique('logs'),start:shifts[0]?.day??null,end:shifts.at(-1)?.day??null,minutes:records.reduce((n,r)=>n+(r.minutes||0),0),
    laborCents:records.every(r=>r.rate!=null)?Math.round(records.reduce((n,r)=>n+r.minutes*r.rate/60,0)):null};
 }
 function budgetForCompany(company){
  return project=>{
   const job=db.prepare(`SELECT j.name,j.company,v.minutes FROM steel_jobs j LEFT JOIN steel_versions v ON v.job=j.id AND v.v=j.version
     WHERE j.id=? AND NOT EXISTS(SELECT 1 FROM steel_project_status ps WHERE ps.job=j.id AND ps.status='Wachten op order') AND (? IS NULL OR j.company=?)`).get(project,company,company);
   if(!job)return null;
   const cfg=steel.settings(job.company);
   const limit=steel.projectPlanning(project);
   return {name:job.name,budget:limit?.budgetMinutes??job.minutes,hoursPerDay:cfg.hoursPerDay,percent:cfg.planningPercent,
    controlled:!!limit,approvedMinutes:limit?.approvedMinutes,closed:limit?.closed,
    otherMinutes:(kind,dayMinutes)=>(company?historicalHours():steelHours.get(job.company)).plannedMinutes(project,kind,dayMinutes)};
  };
 }
 const steelHours=steelHourStores(dataDir,scheduledProjects,drawingAccess,budgetForCompany);
 const senderStore=createSenderStore({db,transaction,fail,encryptionKey:options.mailEncryptionKey??process.env.MAIL_ENCRYPTION_KEY??''});
 const userDossiers=createUserDossiers({db,readState,fail,getRoles:()=>roleManagement.config().roles});
 const steel=steelWorkflow({db,readState,writeState,transaction,fail,requireVisibleLead,hours:steelHours.get,mail:options.steelMail,senders:senderStore,transport:options.steelCalculator,customerStore,projectHours});
 const onboarding=companyOnboarding({db,readState,writeState,transaction,fail,steel,senders:senderStore,decodeImage,addFeed});
 const callList=createCallList({db,readState,writeState,transaction,fail,requestOffer:steel.requestCallOffer,requestCommitment:steel.requestCallCommitment,archiveLead});
 const steelTimer=setInterval(()=>steel.tick().catch(()=>console.error('Verzendrij kon niet worden verwerkt.')),60000);steelTimer.unref();
 const offerTimer=dataDir===':memory:'&&!options.steelCalculator?null:setInterval(()=>steel.sentOffers.synchronize().catch(()=>console.error('Calculatoroffertes bijwerken mislukt.')),60000);offerTimer?.unref();
 let serveUren;
 const notifications=createNotifications({db,readState,fail,steel,getRoles:()=>roleManagement.config().roles,now:options.notificationClock??Date.now});
 // De beveiligde API en de periodieke controle gebruiken dezelfde lokale gegevens.
 function checkNotifications(){
  try{notifications.tick();}catch(error){console.error('Controle van meldingen mislukt.',error.message);}
 }
 function captureProjectWeek(){
  try{steel.captureProjectWeek(readState());}catch(error){console.error('Weekstand projectbewaking mislukt.',error.message);}
 }
 captureProjectWeek();
 const weeklyCaptureTimer=setInterval(captureProjectWeek,DAY);weeklyCaptureTimer.unref();
 const notificationTimer=setInterval(checkNotifications,60000);notificationTimer.unref();
 const assets=new Map([['/','index.html'],['/index.html','index.html'],['/login','index.html'],['/login/','index.html'],['/app.mjs','app.mjs'],['/steel-ui.mjs','steel-ui.mjs'],['/styles.css','styles.css'],['/model.mjs','model.mjs'],['/admin-overview.mjs','admin-overview.mjs'],['/controlekamer.mjs','controlekamer.mjs'],['/controlekamer-model.mjs','controlekamer-model.mjs'],['/inter-latin.woff2','inter-latin.woff2'],['/Inter-OFL.txt','Inter-OFL.txt'],['/call-report.mjs','call-report.mjs'],['/selected-contact.mjs','selected-contact.mjs'],['/bouwberichten-filters.mjs','bouwberichten-filters.mjs'],
  ...['projecten.css','project-list.mjs','company-choice.mjs','project-display.mjs','company-onboarding-ui.mjs','company-onboarding.css','notification-center.mjs','notification-rules.mjs','project-overview.mjs','monitoring.css','project-control-ui.mjs','project-forecast.mjs','roles-page.mjs','roles-page.css','role-resolver.mjs','permissions.mjs','role-preview.mjs','preparation-attention-ui.mjs','lead-call-popup.mjs','call-list-rules.mjs','call-list-commitment.mjs','call-list-ui.mjs','list-pages.mjs','call-list.css','bug-reports.mjs','bug-reports.css','html2canvas.mjs','project-page.mjs','purchase-orders.mjs','offer-mail.mjs','offer-dialog.mjs','offer-contact-history.mjs','offers-overview.mjs','offers-overview.css','controlekamer.css','space-grotesk-latin.woff2','Space-Grotesk-OFL.txt','customers-ui.mjs','customers.css','dv-products-ui.mjs','dv-offer-texts.mjs','dashboard-updates.mjs','maintenance-ui.mjs','maintenance-settings-ui.mjs','email-settings-ui.mjs','user-dossiers-ui.mjs','users-page.mjs','onderhoud.css','onderhoud-klant.mjs'].map(file=>['/'+file,file])]);
 const deployedCommit=process.env.RAILWAY_GIT_COMMIT_SHA;
 const dashboardVersion=/^[a-f0-9]{40}$/i.test(deployedCommit??'')?deployedCommit.toLowerCase():(()=>{
  const hash=createHash('sha256');
  for(const file of ['server.mjs','user-dossiers.mjs','role-management.mjs','steel/notifications.mjs','steel/notification-rules.mjs','steel/notification-time.mjs','steel/project-control.mjs',...[...new Set(assets.values())].sort().map(asset=>path.join('public',asset))]){
   const filename=path.join(ROOT,file);
   if(existsSync(filename))hash.update(file).update('\0').update(readFileSync(filename)).update('\0');
  }
  return hash.digest('hex');
 })();
 const dashboardHTML=readFileSync(path.join(ROOT,'public/index.html'),'utf8').replace('content="__DASHBOARD_VERSION__"','content="'+dashboardVersion+'"');
 const contentTypes={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8'};
 function headers(res,isApi=false){res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(self)');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self' https://firestop-calculatie-production.up.railway.app; frame-ancestors 'none'; base-uri 'none'; form-action 'self' https://firestop-calculatie-production.up.railway.app");res.setHeader('Cache-Control',isApi?'no-store':'no-cache');if(secureCookies)res.setHeader('Strict-Transport-Security','max-age=31536000');}
 function json(res,status,data){headers(res,true);res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));}
 async function body(req,maxBytes=65536){if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))fail(415,'Gebruik een JSON-verzoek.');let size=0;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>maxBytes)fail(413,'Dit verzoek is te groot.');chunks.push(chunk);}let parsed;try{parsed=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))||'{}');}catch{fail(400,'Het verzoek bevat ongeldige gegevens.');}if(!parsed||Array.isArray(parsed)||typeof parsed!=='object')fail(400,'Het verzoek bevat ongeldige gegevens.');return parsed;}
 const handler=async(req,res)=>{try{
  const url=new URL(req.url,'http://localhost');
  // Alleen voor opeenvolgende synchrone controles binnen dit verzoek. Na een
  // await blijven mutaties de sessie en rechten opnieuw uit de database lezen.
  let initialSession,initialState;
  const snapshot=()=>initialState??=readState();
  // Temporary credentials authorize only choosing a permanent password, never app data or integrations.
  if(url.pathname.startsWith('/api/')||url.pathname==='/uren'||url.pathname.startsWith('/uren/')){
   const reuse=url.pathname.startsWith('/uren/')||url.pathname==='/uren'||
     req.method==='GET'&&['/api/session','/api/state','/api/steel/projects','/api/project-overview','/api/steel/state','/api/controlekamer','/api/customers',
       '/api/maintenance-settings','/api/email-settings','/api/notifications','/api/call-list','/api/call-list/upcoming','/api/call-list/settings'].includes(url.pathname);
   const pendingSession=cookieSession(req,reuse?snapshot:readState),pending=pendingSession&&temporaryPassword(pendingSession.user.id);
   if(reuse)initialSession=pendingSession;
   if(pending&&!['/api/session','/api/auth/logout','/api/auth/change-password','/api/auth/login'].includes(url.pathname))fail(403,'Kies eerst een eigen wachtwoord.');
  }
  const steelHoursMatch=/^\/uren\/bedrijf\/([a-zA-Z0-9_-]+)\/(.*)$/.exec(url.pathname);
  if(steelHoursMatch){
    headers(res,true);const session=requireSession(initialSession),cid=steelHoursMatch[1],s=snapshot();
    const user=session.user,rights=hoursRights(user,cid);
    if(!s.companies.some(c=>c.id===cid)||!withinCompanyScope(user,cid)||
      (user.rbac?!rights:!hasRouteAccess(user,'uren')||!isAccessOwner(user)&&!user.urenRole||!hasCompanyScope(user)&&user.role!=='hoofdbeheerder'&&user.companyId!==cid))fail(403,'Geen toegang tot deze urenwerkplek.');
    if(!user.rbac&&hasCompanyScope(user)&&user.role!=='hoofdbeheerder'&&user.companyId!==cid&&!['GET','HEAD'].includes(req.method))fail(403,'Deze urenwerkplek is alleen-lezen.');
    if(req.method!=='GET'&&req.method!=='HEAD')checkOrigin(req);
    const members=hoursMembers(s.users,cid,user);
    url.pathname='/uren/'+(steelHoursMatch[2]||'index.html');
    if(url.pathname==='/uren/api/directory'){
      if(req.method!=='GET'||(rights?!rights.viewOthers:!isAccessOwner(user)&&user.urenRole!=='admin'))fail(403,'Alleen beschikbaar voor urenbeheer.');
      return json(res,200,{canEdit:false,users:members.map(u=>({id:u.id,name:u.name,email:!rights||rights.manage?u.email:undefined,role:u.urenRole||'',status:u.status,managed:!!u.rbac}))});
    }
    if(s.companies.find(c=>c.id===cid)?.modules?.hours===false)fail(403,'Urenregistratie is niet ingeschakeld voor dit bedrijf.');
    return await steelHours.get(cid).serve(req,res,url,publicOrigin||'http://'+req.headers.host,{...session,hoursCompany:cid},members);
  }
  if(url.pathname==='/uren'||url.pathname.startsWith('/uren/')){
   headers(res,true);
   const session=initialSession;
   if(!session && req.method==='GET' && ['/uren','/uren/'].includes(url.pathname)){res.writeHead(302,{Location:'/login#uren'});res.end();return;}
   if(!session)fail(401,'Meld je aan om verder te gaan.');
   if(session.user.rbac?!hoursCompany(session.user):!hasRouteAccess(session.user,'uren')||!isAccessOwner(session.user)&&!session.user.urenRole)fail(403,'Je hebt geen toegang tot Uren.');
   if(req.method!=='GET'&&req.method!=='HEAD')checkOrigin(req);
   if(url.pathname==='/uren'){res.writeHead(308,{Location:'/uren/'+url.search});res.end();return;}

   if(!session.user.rbac)historicalHours();
   const origin=canonicalOrigin?.host===req.headers.host?canonicalOrigin.origin:`${secureCookies?'https':'http'}://${req.headers.host}`;
   if(url.pathname==='/uren/'&&req.method==='GET'){
    res.setHeader('Content-Type','text/html; charset=utf-8');res.end(dashboardHTML);return;
   }
   const directory=snapshot();
   if(url.pathname==='/uren/api/directory'){
    const owner=isAccessOwner(session.user);
    if(session.user.rbac){
     const cid=hoursCompany(session.user),rights=hoursRights(session.user,cid);
     if(req.method!=='GET'||!rights?.viewOthers)fail(403,'Je hebt geen toegang tot dit urenoverzicht.');
     const members=hoursMembers(directory.users,cid,session.user);
     return json(res,200,{canEdit:false,users:members.map(u=>({id:u.id,name:u.name,email:rights.manage?u.email:undefined,role:u.urenRole||'',status:u.status,managed:!!u.rbac}))});
    }
    if(!owner&&session.user.urenRole!=='admin')fail(403,'Alleen beschikbaar voor urenbeheer.');
    if(req.method==='GET')return json(res,200,{canEdit:owner,users:directory.users.filter(u=>withinCompanyScope(session.user,u.companyId)&&(session.user.role==='hoofdbeheerder'||u.companyId===session.user.companyId)).map(u=>({id:u.id,name:u.name,email:u.email,status:u.status,company:directory.companies.find(c=>c.id===u.companyId)?.name||'',role:isAccessOwner(u)?'admin':u.urenRole||'',agency:u.urenAgency||'',owner:isAccessOwner(u),managed:!!u.rbac}))});
    if(req.method!=='POST'||!owner)fail(403,'Alleen de hoofdbeheerder kan urenrollen wijzigen.');
    const input=await body(req);
    if(!['','admin','worker','agency'].includes(input.role))fail(400,'Kies een geldige urenrol.');
    const agency=['worker','agency'].includes(input.role)?input.agency||null:null;
    if((agency&&(typeof agency!=='string'||!serveUren.hasAgency(agency)))||(input.role==='agency'&&!agency))fail(400,'Kies een bestaande bemiddelaar.');
    transaction(()=>{
     const s=readState(),target=s.users.find(u=>u.id===input.id);
     if(!target||isAccessOwner(target))fail(400,'Dit account kan niet worden gewijzigd.');
     if(target.rbac)fail(409,'Wijzig de urenrechten van deze gebruiker bij Beheer → Gebruikersrollen.');
     target.urenRole=input.role;target.urenAgency=agency;
     addFeed(s,session.user,null,'Urenrol gewijzigd voor '+target.name+'.');writeState(s);
    });
    return json(res,200,{ok:true});
   }
   if(session.user.rbac||session.user.role!=='hoofdbeheerder'||hasCompanyScope(session.user)){
    const cid=session.user.rbac?hoursCompany(session.user):withinCompanyScope(session.user,session.user.companyId)?session.user.companyId:session.user.role==='hoofdbeheerder'?directory.companies.find(c=>withinCompanyScope(session.user,c.id))?.id:null;
    if(!directory.companies.some(c=>c.id===cid&&c.modules?.hours!==false))fail(403,'Geen urenbedrijf toegewezen of urenregistratie uitgeschakeld.');
    const workspace=steelHours.get(cid);
    if(url.pathname==='/uren/api/session')return await workspace.serve(req,res,url,origin,{...session,hoursCompany:cid},hoursMembers(directory.users,cid,session.user));
    if(req.method==='GET'&&!url.pathname.startsWith('/uren/api/')){
     res.writeHead(302,{Location:'/uren/bedrijf/'+encodeURIComponent(cid)+'/'+url.pathname.slice(6)+url.search});res.end();return;
    }
    fail(403,'Open Uren opnieuw vanuit je bedrijfswerkplek. De historische urenwerkplek is alleen beschikbaar voor hoofdbeheer.');
   }
   return await serveUren.serve(req,res,url,origin,session,directory.users);
  }
  // Compare the actual host only: HTTPS terminates at Railway before this server.
  if(canonicalOrigin&&['GET','HEAD'].includes(req.method)&&assets.has(url.pathname)&&req.headers.host?.toLowerCase()!==canonicalOrigin.host&&!aliasHosts.has(req.headers.host?.toLowerCase())){headers(res);res.writeHead(308,{Location:canonicalOrigin.origin+url.pathname+url.search});res.end();return;}
  if(req.method==='GET'&&url.pathname==='/health')return json(res,200,{ok:true});
  if(req.method==='GET'&&url.pathname==='/api/version')return json(res,200,{version:dashboardVersion});
  if(url.pathname.startsWith('/api/')){
   headers(res,true);const ip=req.socket.remoteAddress||'unknown';
   if(url.pathname==='/api/steel/identity'&&req.method==='POST'){const input=await body(req,2048);const identity=steel.sentOffers.handles(input.purpose)?steel.sentOffers:steel.identity;return json(res,200,identity.exchange(input.code,input.purpose));}
   if(url.pathname==='/api/steel/dv-products'&&req.method==='POST'){
    // De Calculator haalt de prijslijst Producten DV op voor een sparingslijst.
    rate('calculator-dv:'+ip,120,60000);
    const input=await body(req,2048);
    const {actor,company}=steel.identity.calculatorWorkspace(input.lease,input.nativeId);
    if(!steel.allowed(actor,company.id,'calculeren')||actor.rbac&&(!can(actor,'finance.purchase',company.id)||!can(actor,'finance.hourly',company.id)||!can(actor,'finance.sale',company.id)))fail(403,'Je mag voor dit bedrijf niet calculeren.');
    return json(res,200,{products:dvProducts.list(),uurtariefCents:dvProducts.settings().hourlyRateCents});
   }
   if(url.pathname==='/api/steel/offer-mail'&&req.method==='POST'){
    // De Calculator laat offertes versturen vanaf het ingestelde afzenderadres.
    rate('calculator-mail:'+ip,60,60000);
    return json(res,200,await steel.calculatorMail(await body(req,28*1024*1024)));
   }
   if(url.pathname==='/api/steel/customers'&&req.method==='POST'){
    rate('calculator-customers:'+ip,240,60000);
    const input=await body(req,32768);
    const {actor,company}=steel.identity.calculatorWorkspace(input.lease,input.nativeId);
    if(actor.rbac&&(!can(actor,'menu.customers',company.id)||input.create!==undefined&&!can(actor,'admin.customers',company.id)))fail(403,'Je mag deze klantgegevens niet verwerken.');
    requireSection(actor,'customers');
    // De calculator mag alleen toevoegen. Wijzigen en verwijderen blijven in het dashboard.
    if(input.addContact!==undefined){
     if(typeof input.id!=='string'||input.create!==undefined)fail(400,'Kies eerst een klant.');
     rate('calculator-contact-create:'+actor.id,30,60000);
     const result=customerStore.saveContact(input.id,{values:input.addContact,confirmedDuplicates:input.confirmedDuplicates});
     if(result.duplicate)return json(res,409,{...result,error:'Er bestaat al een contactpersoon met deze naam.'});
     return json(res,200,result);
    }
    if(input.create!==undefined){
     if(input.id!==undefined)fail(400,'Een nieuwe klant heeft nog geen nummer.');
     rate('calculator-customer-create:'+actor.id,30,60000);
     const result=customerStore.saveCustomer({values:input.create,confirmedDuplicates:input.confirmedDuplicates});
     if(result.duplicate)return json(res,409,{...result,error:'Er staat al een klant op dit adres.'});
     return json(res,200,result);
    }
    if(!input.id)return json(res,200,customerStore.list());
    if(typeof input.id!=='string')fail(400,'Kies een geldige klant.');
    return json(res,200,customerStore.details(input.id));
   }
   if(url.pathname==='/api/customer-fields'){
    const session=authorized(req),actor=session.user;
    const mayEditFields=u=>u.rbac?Object.keys(u.rbac.byCompany).some(cid=>can(u,'menu.customer-fields',cid)&&can(u,'admin.customers',cid)):hasRouteAccess(u,'customer-fields')&&hasRouteAccess(u,'settings')&&isNavigationAdmin(u);
    if(!mayEditFields(actor))fail(403,'Je mag geen klantvelden wijzigen.');
    if(req.method==='GET')return json(res,200,customerStore.schema(true));
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);
    rate('customer-fields:'+actor.id,80,60000);
    const input=await body(req,32768);
    const current=authorized(req).user;
    if(!mayEditFields(current))fail(403,'De rechten voor klantvelden zijn gewijzigd.');
    return json(res,200,customerStore.saveField(input));
   }
   const customerPath=/^\/api\/customers(?:\/([\da-f-]{36})(\/contacts(?:\/([\da-f-]{36}))?)?)?$/.exec(url.pathname);
   if(customerPath){
    const session=req.method==='GET'&&url.pathname==='/api/customers'?requireSession(initialSession):authorized(req),actor=session.user;
    requireSection(actor,'customers');
    const [,customerId,contacts,contactId]=customerPath;
    if(req.method==='GET'&&!contacts)return json(res,200,customerId?customerStore.details(customerId):customerStore.list());
    const save=req.method==='POST'&&(!customerId||contacts&&!contactId);
    const remove=req.method==='DELETE'&&customerId&&(!contacts||contactId);
    if(!save&&!remove)fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);
    rate('customers:'+actor.id,120,60000);
    const input=await body(req,32768),current=authorized(req).user;
    requireSection(current,'customers');if(current.rbac&&!Object.keys(current.rbac.byCompany).some(cid=>can(current,'menu.customers',cid)&&can(current,'admin.customers',cid)))fail(403,'Het klantenbestand is alleen-lezen.');
    if(remove)return json(res,200,contacts?customerStore.deleteContact(customerId,contactId,input.version):customerStore.deleteCustomer(customerId,input.version));
    const result=contacts?customerStore.saveContact(customerId,input):customerStore.saveCustomer(input);
    if(result.duplicate)return json(res,409,{...result,error:contacts?'Er bestaat al een contactpersoon met deze naam.':'Er staat al een klant op dit adres.'});
    return json(res,200,result);
   }
   const klantPath=/^\/api\/klant\/([A-Za-z0-9_-]{40,64})(?:\/(bezoek|akkoord|foto\/([\da-f-]{36})))?$/.exec(url.pathname);
   if(klantPath){
    // Persoonlijke klantpagina voor rapport en offerte: alleen met het token uit de mail.
    const [,token,action,photoId]=klantPath;
    rate('klant:'+ip,600,60000);
    if(!action&&req.method==='GET'){const companies=readState().companies;return json(res,200,maintenance.customerView(token,id=>companies.find(c=>c.id===id)?.name??''));}
    if(action?.startsWith('foto')&&req.method==='GET'){const image=maintenance.customerPhoto(token,photoId);headers(res,true);res.writeHead(200,{'Content-Type':image.mime,'Cache-Control':'private, max-age=600'});res.end(image.bytes);return;}
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    checkOrigin(req);
    if(action==='bezoek'){rate('klant-bezoek:'+ip,240,60000);return json(res,200,maintenance.recordVisit(token,await body(req,2048)));}
    rate('klant-akkoord:'+ip,20,60000);
    return json(res,200,maintenance.accept(token,await body(req,256*1024)));
   }
   if(url.pathname==='/api/company-onboarding'){
    const session=authorized(req);
    if(req.method==='GET')return json(res,200,onboarding.list(session.user));
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);rate('company-onboarding:'+session.user.id,120,60000);
    const input=await body(req,8*1024*1024);
    if(input.action==='test')rate('email-test:'+session.user.id,10,60000);
    return json(res,200,await onboarding.action(authorized(req),input));
   }
   const installationDocument=/^\/api\/company-onboarding\/documents\/([a-z0-9-]+)$/.exec(url.pathname);
   if(installationDocument&&req.method==='GET'){
    const file=onboarding.document(authorized(req).user,installationDocument[1]);
    headers(res,true);res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,'Cache-Control':'no-store'});res.end(file.bytes);return;
   }
   const maintenanceAccess=(actor,s=readState())=>{
    const {companies,users}=s;
    const visible=companies.filter(c=>{
     if(c.modules?.maintenance===false)return false;
     if(actor.rbac) {
      const rights=maintenance.rights(actor,c.id);
      return rights.overview||rights.inspection;
     }
     return actor.role==='hoofdbeheerder'?withinCompanyScope(actor,c.id):c.id===actor.companyId||hasCompanyScope(actor)&&withinCompanyScope(actor,c.id);
    });
    const ids=new Set(visible.map(c=>c.id));
    return Object.assign(companyId=>ids.has(companyId),{actor,users,companies:visible});
   };
   if(url.pathname==='/api/email-settings'){
    if(req.method==='GET')return json(res,200,steel.emailAdministration(requireSession(initialSession).user,null,snapshot()));
    const session=authorized(req);
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);
    rate('email-settings:'+session.user.id,40,60000);
    const input=await body(req,12000);
    if(input.action==='test')rate('email-test:'+session.user.id,10,60000);
    return json(res,200,await steel.emailAdministration(authorized(req).user,input));
   }
   function maintenanceDetails(actor,dossier){
    const selected=maintenance.rights(actor,dossier.companyId).send?steel.emailSettings.resolve(dossier.companyId,'maintenance'):null;
    return {...dossier,mailFrom:selected?.sender?.email??'',mailBlocked:selected?.error??''};
   }
   if(url.pathname==='/api/maintenance-settings'){
    const session=req.method==='GET'?requireSession(initialSession):authorized(req),actor=session.user;
    requireSection(actor,'onderhoud');
    const editable=(user,cid)=>user.rbac?
      !!cid&&can(user,'menu.settings',cid)&&can(user,'admin.settings',cid)&&can(user,'menu.maintenance',cid)&&!['none','own'].includes(scopeFor(user,'admin',cid)):
      isNavigationAdmin(user)&&hasRouteAccess(user,'settings');
    const describe=(user,settings)=>({...settings,editable:editable(user,null),
     companies:settings.companies.map(c=>({...c,editable:editable(user,c.id)}))});
    if(req.method==='GET')return json(res,200,describe(actor,maintenance.timelineSettings(maintenanceAccess(actor,snapshot()).companies)));
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);
    rate('maintenance-settings:'+actor.id,60,60000);
    const input=await body(req,8192),current=authorized(req).user;
    if(!editable(current,input.companyId))fail(403,'Je mag deze onderhoudstijdlijn niet aanpassen.');
    return json(res,200,describe(current,maintenance.saveTimeline(input,current,maintenanceAccess(current).companies)));
   }
   const maintenancePhoto=/^\/api\/maintenance\/foto\/([\da-f-]{36})$/.exec(url.pathname);
   if(maintenancePhoto&&req.method==='GET'){
    const session=authorized(req);requireSection(session.user,'onderhoud');
    const allowed=maintenanceAccess(session.user);
    const image=maintenance.photo(maintenancePhoto[1],dossierId=>maintenance.canRead(dossierId,allowed));
    headers(res,true);res.writeHead(200,{'Content-Type':image.mime,'Cache-Control':'private, no-store'});res.end(image.bytes);return;
   }
   const maintenancePath=/^\/api\/maintenance(?:\/([\da-f-]{36}))?$/.exec(url.pathname);
   if(maintenancePath){
    const session=authorized(req),actor=session.user,dossierId=maintenancePath[1];
    requireSection(actor,'onderhoud');
    if(req.method==='GET'){
     const allowed=maintenanceAccess(actor);
     if(dossierId)return json(res,200,maintenanceDetails(actor,maintenance.details(dossierId,allowed)));
     return json(res,200,{dossiers:maintenance.list(allowed),companies:allowed.companies.map(({id,name,color})=>({id,name,color,
      access:maintenance.rights(actor,id),inspectors:maintenance.inspectors(actor,id,allowed.users)})),
      stages:MAINTENANCE_STAGES,reasons:REJECTION_REASONS});
    }
    if(!['POST','DELETE'].includes(req.method))fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);
    rate('maintenance:'+actor.id,240,60000);
    const input=await body(req,26*1024*1024),current=authorized(req).user;
    requireSection(current,'onderhoud');
    const allowed=maintenanceAccess(current);
    if(!current.rbac&&!hasRouteAccess(current,'maintenance')&&(req.method==='DELETE'||!dossierId||input.action!=='part'))fail(403,'Je mag alleen inspectieonderdelen registreren.');
    if(req.method==='DELETE'){if(!dossierId)fail(405,'Deze methode is niet toegestaan.');return json(res,200,maintenance.remove(dossierId,input.version,allowed));}
    if(!dossierId){if(readState().companies.find(c=>c.id===input.companyId)?.modules?.maintenance===false)fail(409,'Onderhoud is niet ingeschakeld voor dit bedrijf.');return json(res,200,maintenance.create(input.values??{},input.companyId,allowed));}
    switch(input.action){
     case 'update':return json(res,200,maintenance.update(dossierId,input,allowed));
     case 'advance':return json(res,200,maintenance.advance(dossierId,input,allowed));
     case 'part':return json(res,200,maintenance.savePart(dossierId,input,current,allowed));
     case 'link':{
      const result=maintenance.createLink(dossierId,input,current,allowed);
      const origin=canonicalOrigin?.origin??`${secureCookies?'https':'http'}://${req.headers.host}`;
      return json(res,200,{...maintenanceDetails(current,result.details),newLink:{url:origin+'/klant/'+result.token,token:result.token,kind:input.kind}});
     }
     case 'sendLink':{
      if(!hasRouteAccess(current,'maintenance'))fail(403,'Je mag geen onderhoudsmail versturen.');
      rate('maintenance-mail:'+current.id,25,60000);
      const dossier=maintenance.details(dossierId,allowed);
      if(!maintenance.rights(current,dossier.companyId).send)fail(403,'Je mag geen onderhoudsmail versturen.');
      const company=readState().companies.find(c=>c.id===dossier.companyId);
      const selected=steel.emailSettings.resolve(dossier.companyId,'maintenance');
      if(!company||!selected.sender)fail(409,selected.error||'Dit bedrijf is niet beschikbaar.');
      if(input.from!==selected.sender.email)fail(409,'De afzender is gewijzigd. Open de mail opnieuw.');
      const origin=canonicalOrigin?.origin??`${secureCookies?'https':'http'}://${req.headers.host}`;
      const send=message=>steel.sendMaintenanceEmail(company.id,message);
      const next=await maintenance.sendLink(dossierId,input,allowed,{from:selected.sender.email,send,origin,companyName:company.name});
      return json(res,200,maintenanceDetails(current,next));
     }
     case 'revoke':return json(res,200,maintenance.revokeLink(dossierId,input.linkId,allowed));
     default:fail(400,'Onbekende handeling.');
    }
   }
   if(url.pathname==='/api/dv-products/uurtarief'&&req.method==='POST'){
    // Het uurtarief bij de artikelen; de Calculator vult het in bij arbeid.
    const session=authorized(req);
    requireSection(session.user,'dv-products');if(session.user.rbac&&!Object.keys(session.user.rbac.byCompany).some(cid=>can(session.user,'menu.dv-products',cid)&&can(session.user,'calculator.laborPrices',cid)&&can(session.user,'finance.hourly',cid)))fail(403,'Je mag het uurtarief niet aanpassen.');
    csrf(req,session);
    rate('dv-products:'+session.user.id,120,60000);
    return json(res,200,dvProducts.saveSettings(await body(req,2048)));
   }
   const productPath=/^\/api\/dv-products(?:\/([\da-f-]{36}))?$/.exec(url.pathname);
   if(productPath){
    const session=authorized(req),actor=session.user,id=productPath[1];
    requireSection(actor,'dv-products');if(actor.rbac&&!Object.keys(actor.rbac.byCompany).some(cid=>can(actor,'menu.dv-products',cid)&&can(actor,'finance.purchase',cid)&&can(actor,'finance.hourly',cid)&&can(actor,'finance.sale',cid)&&(req.method==='GET'||can(actor,'calculator.standardPrices',cid))))fail(403,'Onvoldoende prijsrechten voor Producten DV.');
    if(req.method==='GET'&&!id)return json(res,200,{products:dvProducts.list(),settings:dvProducts.settings()});
    const save=req.method==='POST'&&!id,remove=req.method==='DELETE'&&id;
    if(!save&&!remove)fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);
    rate('dv-products:'+actor.id,120,60000);
    const input=await body(req,24576);
    requireSection(authorized(req).user,'dv-products');
    return json(res,200,remove?dvProducts.archive(id,input.version):dvProducts.save(input));
   }
   if(url.pathname==='/api/steel/projects'&&req.method==='GET'){
    const session=requireSession(initialSession);
    const counts={};
    return json(res,200,{viewer:session.user.id,csrfToken:session.csrf,...steel.projectList(session.user,snapshot(),counts),counts});
   }
   if(url.pathname.startsWith('/api/steel/')){
    if(url.pathname==='/api/steel/state'&&req.method==='GET'){
     let session=requireSession(initialSession);
     const view=url.searchParams.get('view')||'',requested=url.searchParams.get('panel');
     const panel=['offers','archive','waiting-orders','settings','offer-settings'].includes(requested)?requested:'';
     if(view==='offers'&&hasRouteAccess(session.user,'offers')){
      await steel.sentOffers.synchronize();
      // Synchronization can change data or access. Authenticate again using a fresh snapshot.
      initialState=undefined;
      session=requireSession(cookieSession(req,snapshot));
     }
     const data=steel.state(session.user,view,snapshot(),panel);
     return json(res,200,panel?{...data,viewer:session.user.id,csrfToken:session.csrf}:data);
    }
    const session=authorized(req);
    if(url.pathname==='/api/steel/action'&&req.method==='POST'){csrf(req,session);rate('steel:'+session.user.id,120,60000);return json(res,200,await steel.act(session,await body(req,4000000)));}
    if(url.pathname==='/api/steel/purchase-order'&&req.method==='POST'){
      csrf(req,session);rate('steel:'+session.user.id,120,60000);
      return json(res,200,await steel.act(session,{...await body(req,14000000),action:'purchaseOrderUpload'}));
    }
    if(url.pathname==='/api/steel/purchase-order'&&req.method==='GET'){
      const file=steel.purchaseOrderFile(session.user,url.searchParams.get('job'),url.searchParams.get('id'));
      const encoded=encodeURIComponent(file.name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16).toUpperCase());
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename=\"Inkooporder\"; filename*=UTF-8''"+encoded,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(file.bytes);return;
    }
    if(url.pathname==='/api/steel/project-file'&&req.method==='GET'){
      const pdf=steel.projectFile(session.user,url.searchParams.get('job'),url.searchParams.get('id'));
      const ext=pdf.type==='image/jpeg'?'jpg':pdf.type==='image/png'?'png':'pdf';
      res.writeHead(200,{'Content-Type':ext==='pdf'?'application/pdf':pdf.type,'Content-Disposition':'attachment; filename="Meerwerk.'+ext+'"','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(pdf);return;
    }
    if(url.pathname==='/api/steel/sent-drawing'&&req.method==='GET'){
     const current=url.searchParams.get('current')==='1';
     const pdf=await steel.drawingAttachment(session.user,url.searchParams.get('job'),current);
     res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':current?'inline; filename="Huidige-Calculator-tekening.pdf"':'inline; filename="Tekening.pdf"','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
     res.end(pdf);return;
    }
    if(url.pathname==='/api/steel/pdf'&&req.method==='GET'){const pdf=steel.attachment(session.user,url.searchParams.get('job'),Number(url.searchParams.get('version')),url.searchParams.get('uploaded')==='1');res.writeHead(200,{'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Content-Type':'application/pdf','Content-Disposition':(url.searchParams.get('open')==='1'?'inline':'attachment')+'; filename="Offerte.pdf"'});res.end(pdf);return;}
    fail(404,'Onderdeel niet gevonden.');
   }
   if(url.pathname.startsWith('/api/scraper/')){
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');rate(`scraper-auth:${ip}`,300,60000);scraperBroker.authorizeWorker(req);
    const p=await body(req,1024*1024);if(url.pathname==='/api/scraper/claim')return json(res,200,scraperBroker.claim(p));
    const route=/^\/api\/scraper\/jobs\/(scrape-[0-9a-f-]{36})\/(progress|batch|finish|fail)$/.exec(url.pathname);
    if(!route)fail(404,'Deze scraperfunctie bestaat niet.');return json(res,200,scraperBroker.report(route[1],route[2],p));
   }
   const importRoute=/^\/api\/import\/sources\/([^/]+)\/leads$/.exec(url.pathname);
   if(importRoute){
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');rate(`import-auth:${ip}`,120,60000);let sourceId;try{sourceId=decodeURIComponent(importRoute[1]);}catch{fail(401,'De importsleutel is ongeldig.');}
    const auth=authorizedImport(req,sourceId);rate(`import-source:${sourceId}`,60,60000);
    try{const p=await body(req,1024*1024);return json(res,200,importBatch(auth,p));}catch(error){try{importFailure(sourceId,error);}catch{console.error('Import status could not be recorded.');}throw error;}
   }
   if(url.pathname.startsWith('/api/bug-repair-agent/')){
    const secret=process.env.BUG_REPAIR_TOKEN||'',provided=String(req.headers.authorization||''),a=Buffer.from(provided),b=Buffer.from('Bearer '+secret);
    if(secret.length<32||a.length!==b.length||!timingSafeEqual(a,b))fail(403,'Niet toegestaan.');
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    if(url.pathname==='/api/bug-repair-agent/queue')return json(res,200,bugs.repairQueue());
    if(url.pathname==='/api/bug-repair-agent/result')return json(res,200,bugs.repairResult(await body(req,400000)));
    fail(404,'Deze functie bestaat niet.');
   }
   if(url.pathname==='/api/project-overview'&&req.method==='GET'){
    const actor=requireSession(initialSession).user;
    if(!hasRouteAccess(actor,'projects'))fail(403,'Je hebt geen toegang tot projecten.');
    return json(res,200,{rows:steel.projectOverview(actor,snapshot()).filter(row=>row.canSeeResult)});
   }
   if(['/api/notifications','/api/notifications/settings','/api/notifications/preview'].includes(url.pathname)){
    if(req.method==='GET'&&url.pathname==='/api/notifications'){
     const session=requireSession(initialSession);
     return json(res,200,notifications.list(session.user,snapshot()));
    }
    const session=authorized(req),settings=url.pathname.endsWith('/settings'),preview=url.pathname.endsWith('/preview');
    if((settings||preview)&&!hasRouteAccess(session.user,'notifications'))fail(403,'Je mag geen meldingsregels beheren.');
    if(req.method==='GET'&&settings)return json(res,200,notifications.settings(session.user));
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);
    rate('notification-actions:'+session.user.id,120,60000);
    const input=await body(req,32768),actor=authorized(req).user;
    if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'Ongeldige melding.');
    if((settings||preview)&&!hasRouteAccess(actor,'notifications'))fail(403,'Je mag geen meldingsregels beheren.');
    const result=preview?notifications.preview(actor,input):settings?notifications.settings(actor,input):notifications.act(actor,input);
    return json(res,200,result);
   }
   if(url.pathname==='/api/roles'&&req.method==='POST'){
    const session=authorized(req);csrf(req,session);
    rate('roles:'+session.user.id,120,60000);
    const input=await body(req,1024*1024);
    return json(res,200,transaction(()=>{
     const s=readState(),actor=requireSession(cookieSession(req,()=>s)).user;
     if(input.action==='preview'){
      if(actor.role!=='hoofdbeheerder'||!managesRoles(actor))fail(403,'Alleen hoofdbeheer kan een voorbeeld openen.');
      const user=s.users.find(u=>u.id===input.userId&&u.status==='actief');
      if(!user)fail(404,'Deze gebruiker is niet actief.');
      // Maak het voorbeeld zonder meldingen te synchroniseren of een dossier te openen.
      const view=hasCompanyScope(user)?assignedView(s,user,user.companyId):scopedCompany(s,user,user.companyId),visible=view.state;
      const jobs=steel.previewRecords(user,s),definitions=roleManagement.config().roles;
      const access=user.rbac??resolveRoles(user,roleManagement.snapshot(user,s,definitions,steel),definitions,s.companies);
      const companies=visible.companies.map(({id,name})=>{
       const permissions=access.byCompany[id]?.permissions??(user.role==='hoofdbeheerder'?permissionGroups(navigationSections).flatMap(g=>g.items.map(i=>i.key)):[]);
       const menu=navigationSections.flatMap(g=>g.items).filter(([route])=>hasRouteAccess(user,route)&&(!user.rbac||can(user,'menu.'+route,id)));
       const records=visible.leads.filter(l=>leadInScope(s,user,id,l.id)&&isLeadVisibleToCompany(s,l.id,id,user.id)).map(l=>l.title);
       return {id,name,menu,permissions,records,scopes:access.byCompany[id]?.scopes??{},jobs:jobs.filter(j=>j.company===id),people:visible.users.filter(u=>u.companyId===id).map(u=>u.name),canWork:visible.users.find(u=>u.id===user.id)?.steelPermissions?.find(e=>e.company===name)?.tasks??[]};
      });
      return {name:user.name,companies};
     }
     return roleManagement.handle(actor,input,s,steel,writeState);
    }));
   }
   if(url.pathname==='/api/user-dossier-settings'){
    const session=authorized(req);
    if(req.method==='GET')return json(res,200,{rules:userDossiers.administration(session.user)});
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);rate('dossier-rules:'+session.user.id,30,60000);
    const input=await body(req,1024*1024);
    return json(res,200,{rules:userDossiers.administration(authorized(req).user,input)});
   }
   if(url.pathname==='/api/user-dossiers'){
    const session=authorized(req);
    if(req.method==='GET')return json(res,200,userDossiers.list(session.user,url.searchParams.get('userId')||session.user.id));
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);rate('dossier-write:'+session.user.id,40,60000);
    const input=await body(req,Math.ceil(MAX_DOCUMENT_BYTES/3)*4+16384);
    return json(res,200,userDossiers.act(authorized(req).user,input));
   }
   const userDocumentDownload=/^\/api\/user-dossiers\/([a-f0-9-]{36})\/download$/.exec(url.pathname);
   if(userDocumentDownload&&req.method==='GET'){
    const session=authorized(req),file=userDossiers.download(session.user,userDocumentDownload[1]);
    const encoded=encodeURIComponent(file.filename).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
    headers(res,true);res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename=\"document\"; filename*=UTF-8''"+encoded,'Content-Length':file.bytes.length});res.end(file.bytes);return;
   }
   if(url.pathname==='/api/bug-reports'||url.pathname.startsWith('/api/bug-reports/')){
    const session=authorized(req),actor=session.user;
    if(url.pathname==='/api/bug-reports'&&req.method==='POST'){csrf(req,session);rate('bug-create:'+actor.id,10,60000);return json(res,201,bugs.add(actor,await body(req,3000000)));}
    if(hasCompanyScope(actor)||actor.role!=='hoofdbeheerder'||!hasRouteAccess(actor,'bug-reports'))fail(403,'Alleen beschikbaar voor hoofdbeheer.');
    rate('bug-admin:'+actor.id,120,60000);
    if(url.pathname==='/api/bug-reports'&&req.method==='GET')return json(res,200,{reports:bugs.list(),settings:bugs.settings()});
    if(url.pathname==='/api/bug-reports/settings'&&req.method==='POST'){csrf(req,session);return json(res,200,bugs.saveSettings(await body(req)));}
    const repairMatch=/^\/api\/bug-reports\/([a-f0-9-]{36})\/repair$/.exec(url.pathname);
    if(repairMatch&&req.method==='GET')return json(res,200,{repair:bugs.repairDetail(repairMatch[1])});
    const match=/^\/api\/bug-reports\/([a-f0-9-]{36})(\/image)?$/.exec(url.pathname);
    if(match&&match[2]&&req.method==='GET'){const row=bugs.get(match[1]);if(!row.image)fail(404,'Geen snapshot.');headers(res,true);res.writeHead(200,{'Content-Type':'image/png','Content-Length':row.image.length});res.end(Buffer.from(row.image));return;}
    if(match&&!match[2]&&req.method==='POST'){csrf(req,session);return json(res,200,bugs.update(match[1],actor,await body(req)));}
    fail(404,'Deze functie bestaat niet.');
   }
   if(req.method==='GET'&&url.pathname==='/api/session'){const session=initialSession;return json(res,200,session?sessionBody(session):{authenticated:false});}
   const leadImageRoute=/^\/api\/lead-images\/(lead-[0-9a-f-]{36})$/.exec(url.pathname);
   if(leadImageRoute&&['GET','HEAD'].includes(req.method)){
    const session=authorized(req);requireSection(session.user,'leads');const directory=readState();if(hasCompanyScope(session.user)){if(!directory.companies.some(c=>withinCompanyScope(session.user,c.id)&&leadInScope(directory,session.user,c.id,leadImageRoute[1])&&isLeadVisibleToCompany(directory,leadImageRoute[1],c.id,session.user.id)))fail(404,'Lead niet beschikbaar.');}else requireVisibleLead(directory,leadImageRoute[1],session.user);const image=db.prepare('SELECT mime,bytes,version FROM lead_images WHERE lead_id=?').get(leadImageRoute[1]);
    if(!image||url.searchParams.get('v')!==image.version)fail(404,'Deze projectimpressie bestaat niet.');
    const bytes=Buffer.from(image.bytes);
    res.writeHead(200,{'Content-Type':image.mime,'Content-Length':bytes.length,'Cache-Control':'private, no-store'});
    res.end(req.method==='HEAD'?undefined:bytes);return;
   }
   if(['GET','HEAD'].includes(req.method)&&url.pathname.startsWith('/api/company-logos/')){
    const session=authorized(req);let companyId;try{companyId=decodeURIComponent(url.pathname.slice('/api/company-logos/'.length));}catch{fail(404,'Dit logo bestaat niet.');}
    if(!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/.test(companyId))fail(404,'Dit logo bestaat niet.');
    if(!withinCompanyScope(session.user,companyId)||!hasCompanyScope(session.user)&&session.user.role!=='hoofdbeheerder'&&session.user.companyId!==companyId)fail(403,'Je kunt alleen het logo van je eigen bedrijf openen.');
    requireCompany(readState(),companyId);const logo=db.prepare('SELECT mime,bytes FROM company_logos WHERE company_id=?').get(companyId);if(!logo)fail(404,'Dit bedrijf heeft nog geen logo.');
    const bytes=Buffer.from(logo.bytes);headers(res,true);res.setHeader('Cache-Control','private, no-store');res.writeHead(200,{'Content-Type':logo.mime,'Content-Length':bytes.length});res.end(req.method==='HEAD'?undefined:bytes);return;
   }
   if(url.pathname==='/api/call-list'||url.pathname.startsWith('/api/call-list/')){
    const session=req.method==='GET'?requireSession(initialSession):authorized(req);
    if(req.method==='GET'&&url.pathname==='/api/call-list'){
     const page=url.searchParams.get('page');
     return json(res,200,callList.list(session.user,snapshot(),page===null?Infinity:20,Number(page)));
    }
    if(req.method==='GET'&&url.pathname==='/api/call-list/upcoming')return json(res,200,callList.upcoming(session.user,snapshot()));
    if(req.method==='GET'&&url.pathname==='/api/call-list/settings')return json(res,200,callList.admin(session.user,snapshot()));
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    checkOrigin(req);csrf(req,session);rate('call-list:'+session.user.id,300,60000);
    const input=await body(req,32768),user=authorized(req).user;
    if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'Geef geldige gegevens voor de bellijst op.');
    const method={'/api/call-list/settings':'saveConfig','/api/call-list/preferences':'savePreferences','/api/call-list/open':'open','/api/call-list/close':'close','/api/call-list/process':'process','/api/call-list/delete':'remove','/api/call-list/contact':'saveContact'}[url.pathname];
    if(!method)fail(404,'Deze bellijstfunctie bestaat niet.');
    return json(res,200,callList[method](user,input));
   }
   if(url.pathname==='/api/controlekamer'){
    const session=req.method==='GET'?requireSession(initialSession):authorized(req);
    if(req.method==='GET')return json(res,200,controlekamerData(session.user,url.searchParams,snapshot()));
    if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    csrf(req,session);
    const input=await body(req,32768);
    return json(res,200,saveControlekamer(authorized(req).user,input?.changes));
   }
   if(req.method==='GET'&&url.pathname==='/api/state'){
    const {user}=requireSession(initialSession),s=snapshot(),requested=url.searchParams.get('companyId');
    if(requested&&!withinCompanyScope(user,requested))fail(403,'Dit bedrijf is niet toegewezen.');
    const cid=requested||user.companyId;
    // Geen gedeelde gebruikerscache. De sessie, actuele rol en bedrijfskeuze
    // worden altijd gecontroleerd, ook als de grote leadlijst niet wijzigt.
    const stamp=company=>digest(JSON.stringify([stateGeneration,db.prepare('PRAGMA data_version').get().data_version,
      roleManagement.config().revision,user,company]));
    const since=url.searchParams.get('workspaceRevision');
    if(since&&since===stamp(cid)){
     return json(res,200,{unchanged:true,preparationAttention:steel.preparationAttention(user,s),
       documentAlerts:userDossiers.alerts(user,s)});
    }
    const result=scoped(s,user,cid);
    return json(res,200,{...result,workspaceRevision:stamp(result.companyId)});
   }
   if(req.method==='GET'&&url.pathname==='/api/source-logbook'){
    const session=authorized(req);if(!hasRouteAccess(session.user,'logbook'))fail(403,'Je hebt geen toegang tot dit onderdeel.');rate(`source-logbook:${session.user.id}`,120,60000);
    return json(res,200,scraperBroker.logbook({status:url.searchParams.get('status')||'all',sourceId:url.searchParams.get('sourceId')||'',limit:Number(url.searchParams.get('limit')||20),offset:Number(url.searchParams.get('offset')||0)}));
   }
   if(req.method!=='POST')fail(405,'Deze methode is niet toegestaan.');checkOrigin(req);
   if(url.pathname==='/api/auth/login'){
    rate(`login-ip:${ip}`,60);const p=await body(req);if(p.rememberMe!==undefined&&typeof p.rememberMe!=='boolean')fail(400,'Aangemeld blijven moet aan of uit staan.');const email=emailValue(p.email);rate(`login-email:${email}`,10);const credential=db.prepare('SELECT * FROM credentials WHERE email=?').get(email);const pending=credential&&temporaryPassword(credential.user_id),checkedHash=pending?.password_hash??credential?.password_hash;const matches=await hashWork(()=>passwordMatches(p.password,checkedHash));const user=credential&&readState().users.find(u=>u.id===credential.user_id&&u.status==='actief');if(!matches||!user||pending&&pending.expires_at<=Date.now())fail(401,'E-mailadres of wachtwoord klopt niet of het tijdelijke wachtwoord is verlopen.');if((temporaryPassword(user.id)?.password_hash??db.prepare('SELECT password_hash FROM credentials WHERE user_id=?').get(user.id)?.password_hash)!==checkedHash)fail(401,'Je wachtwoord is gewijzigd. Log opnieuw in.');const session=newSession(user,{rememberMe:!pending&&p.rememberMe===true});setCookie(res,session.raw,{maxAge:session.cookieMaxAge});return json(res,200,sessionBody(session));
   }
   if(url.pathname==='/api/invitations/preview'){rate(`preview:${ip}`,120);const p=await body(req),row=invitationByToken(p.token);return json(res,200,{invitation:invitationPublic(row,readState())});}
   if(url.pathname==='/api/auth/activate'){
    rate(`activate:${ip}`,20);const p=await body(req),initial=invitationByToken(p.token);const name=text(p.name??initial.name,'Naam',100);const hashed=await hashWork(()=>passwordHash(p.password));
    const session=transaction(()=>{const row=invitationByToken(p.token),s=readState();if(db.prepare('SELECT user_id FROM credentials WHERE email=?').get(row.email))fail(409,'Dit account is al actief. Meld je aan.');const accountCompanyId=accountCompany(s,row.role,row.company_id);let user=row.user_id?s.users.find(u=>u.id===row.user_id):null;if(!user){if(s.users.some(u=>u.email.toLowerCase()===row.email))fail(409,'Dit e-mailadres heeft al een account.');user={id:id('user'),email:row.email,companyId:accountCompanyId,role:row.role,status:'actief',name,...(row.role==='zzp'?{urenRole:'worker'}:{})};s.users.push(user);}else{if(user.status==='actief')fail(409,'Dit account is al actief.');Object.assign(user,{name,email:row.email,companyId:accountCompanyId,role:row.role,status:'actief'});if(row.role==='zzp'){user.urenRole='worker';delete user.urenAgency;}}roleManagement.activate(user,!!db.prepare('SELECT 1 FROM role_invitations WHERE id=?').get(row.id),invitationCompanies(row));db.prepare('INSERT INTO credentials(user_id,email,password_hash) VALUES(?,?,?)').run(user.id,user.email,hashed);db.prepare("UPDATE invitations SET status='accepted' WHERE id=?").run(row.id);writeState(s);return newSession(user);});setCookie(res,session.raw,{maxAge:session.cookieMaxAge});return json(res,200,sessionBody(session));
   }
   if(url.pathname==='/api/users/temporary-password'){
    const session=authorized(req);csrf(req,session);requirePasswordAdmin(session.user);rate('password-reset:'+session.user.id,20);
    const p=await body(req),targetId=text(p.userId,'Gebruiker',100);passwordResetTarget(session.user,targetId);
    const raw=randomBytes(18).toString('base64url'),hashed=await hashWork(()=>passwordHash(raw));
    const result=transaction(()=>{
     const actor=authorized(req).user;requirePasswordAdmin(actor);const target=passwordResetTarget(actor,targetId),now=Date.now();
     db.prepare('INSERT INTO temporary_passwords(user_id,password_hash,created_at,expires_at,creator_id) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET password_hash=excluded.password_hash,created_at=excluded.created_at,expires_at=excluded.expires_at,creator_id=excluded.creator_id').run(target.id,hashed,now,now+DAY,actor.id);
     db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id);
     const s=readState();addFeed(s,actor,target.companyId,`Tijdelijk wachtwoord gegenereerd voor ${target.name}`);writeState(s);
     return{password:raw,expiresAt:iso(now+DAY)};
    });
    return json(res,200,result);
   }
   if(url.pathname==='/api/auth/change-password'){
    const session=authorized(req);csrf(req,session);rate('password-change:'+session.user.id,20);
    const pending=temporaryPassword(session.user.id);if(!pending||pending.expires_at<=Date.now())fail(409,'Dit tijdelijke wachtwoord is verlopen of al gebruikt. Vraag de hoofdbeheerder om een nieuw wachtwoord.');
    const p=await body(req);if(p.password!==p.passwordConfirm)fail(400,'De wachtwoorden komen niet overeen.');
    const hashed=await hashWork(()=>passwordHash(p.password));
    if(await hashWork(()=>passwordMatches(p.password,pending.password_hash)))fail(400,'Kies een eigen wachtwoord dat verschilt van het tijdelijke wachtwoord.');
    const next=transaction(()=>{
     const current=authorized(req),reset=temporaryPassword(current.user.id);
     if(!reset||reset.password_hash!==pending.password_hash||reset.expires_at<=Date.now())fail(409,'Het tijdelijke wachtwoord is gewijzigd of verlopen. Log opnieuw in.');
     db.prepare('UPDATE credentials SET password_hash=? WHERE user_id=?').run(hashed,current.user.id);
     db.prepare('DELETE FROM temporary_passwords WHERE user_id=?').run(current.user.id);db.prepare('DELETE FROM sessions WHERE user_id=?').run(current.user.id);
     return newSession(current.user);
    });setCookie(res,next.raw,{maxAge:next.cookieMaxAge});return json(res,200,sessionBody(next));
   }
   if(url.pathname==='/api/auth/logout'){const session=cookieSession(req);if(session){csrf(req,session);db.prepare('DELETE FROM sessions WHERE token_hash=?').run(session.token_hash);}setCookie(res,'',{remove:true});return json(res,200,{authenticated:false});}
   if(url.pathname==='/api/action'){const session=authorized(req);csrf(req,session);rate(`action:${session.user.id}`,300,60000);const p=await body(req,384*1024);if(typeof p.type!=='string'||typeof p.companyId!=='string'||!p.payload||typeof p.payload!=='object'||Array.isArray(p.payload))fail(400,'Dit verzoek bevat ongeldige gegevens.');if(p.type.startsWith('invitation.'))rate(`invite:${session.user.id}`,40);return json(res,200,action(session.user,p.type,p.companyId,p.payload,publicOrigin||`${secureCookies?'https':'http'}://${req.headers.host}`));}
   fail(404,'Deze functie bestaat niet.');
  }
  if(['GET','HEAD'].includes(req.method)&&/^\/klant\/[A-Za-z0-9_-]{40,64}$/.test(url.pathname)){
   // De klantpagina zelf bevat geen gegevens; die komen pas met het token via /api/klant.
   headers(res);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(req.method==='HEAD'?undefined:readFileSync(path.join(ROOT,'public','onderhoud-klant.html')));return;
  }
  if(!['GET','HEAD'].includes(req.method))fail(405,'Deze methode is niet toegestaan.');const asset=assets.get(url.pathname);if(!asset)fail(404,'Deze pagina bestaat niet.');headers(res);res.writeHead(200,{'Content-Type':contentTypes[path.extname(asset)]});res.end(req.method==='HEAD'?undefined:asset==='index.html'?dashboardHTML:readFileSync(path.join(ROOT,'public',asset)));
 }catch(error){const status=error instanceof ApiError?error.status:500;if(status===500)console.error('Request failed:',error?.name||'Error');if(!res.headersSent)json(res,status,{error:status===500?'Er ging iets mis. Probeer het opnieuw.':error.message});else res.end();}};
 const server=http.createServer(handler);server.requestTimeout=30000;server.headersTimeout=15000;
 const close=()=>new Promise((resolve,reject)=>{clearInterval(bugTimer);clearInterval(steelTimer);clearInterval(offerTimer);clearInterval(weeklyCaptureTimer);clearInterval(notificationTimer);steelHours.close();serveUren?.close();if(server.listening){server.close(error=>{db.close();error?reject(error):resolve();});server.closeIdleConnections();}else{db.close();resolve();}});
 return{server,handler,close,maintenanceResult};
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const app=createApp();const port=Number(process.env.PORT||3000);app.server.listen(port,'0.0.0.0',()=>console.log(`MSGroup System luistert op poort ${port}`));
 for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>app.close().then(()=>process.exit(0)));
}


