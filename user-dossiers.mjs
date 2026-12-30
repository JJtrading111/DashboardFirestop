import {can,scopeFor} from './public/permissions.mjs';
import {randomUUID} from 'node:crypto';
import {dossierRoles,dossierRole,roleName,hasRouteAccess,hasAccessRestrictions,isNavigationAdmin,withinCompanyScope} from './public/model.mjs';

export const MAX_DOCUMENT_BYTES=10*1024*1024;
const DAY=86400000;
const dayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
// Behoud de gezamenlijke historische meldingsregel voor de twee beheerniveaus.
const legacyRoles=()=>dossierRoles.map(id=>({id,name:roleName(id)}));
const legacyRecipients=id=>dossierRoles.includes(id)?[id==='beheerder'?'administratie':'beheerder']:[];
function memberships(user,rules){
 if(!user.roleBinding){
  const role=dossierRole(user.role);
  return [[user.companyId||rules[role]?.companyId,[role]]];
 }
 return Object.entries(user.roleBinding.assignments).map(([cid,ids])=>[cid,ids.map(dossierRole)]);
}
function dossierInfo(user,rules,labels,actor){
 const all=actor.id===user.id||isNavigationAdmin(actor);
 const roles=[...new Set(memberships(user,rules).flatMap(([cid,ids])=>all||cid===user.companyId?ids:[]))].filter(role=>labels.has(role));
 return {roleName:roles.map(role=>labels.get(role)).join(', ')||'Geen actieve rol',
  warningDays:roles.length?Math.max(...roles.map(role=>rules[role].days)):30};
}
const calendarDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
export function documentDaysLeft(expiresOn,now=Date.now()){
 return expiresOn?(Date.parse(expiresOn)-Date.parse(dayFormat.format(new Date(now))))/DAY:null;
}
export function canManageDossier(actor,target){
 if(!actor||!target||!hasRouteAccess(actor,'users')||!withinCompanyScope(actor,target.companyId))return false;
 if(actor.rbac)return can(actor,'menu.users',target.companyId)&&can(actor,'admin.editDossiers',target.companyId)&&target.role!=='hoofdbeheerder'&&(actor.id===target.id||scopeFor(actor,'admin',target.companyId)!=='own');
 if(isNavigationAdmin(actor))return true;
 return actor.role==='bedrijfsbeheerder'&&!hasAccessRestrictions(actor)&&actor.companyId===target.companyId&&target.role!=='hoofdbeheerder';
}
export function createUserDossiers({db,readState,fail,now=Date.now,getRoles=legacyRoles}){
 db.exec(`CREATE TABLE IF NOT EXISTS user_documents (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, label TEXT NOT NULL, filename TEXT NOT NULL,
 bytes BLOB NOT NULL, expires_on TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS user_documents_user ON user_documents(user_id);
 CREATE TABLE IF NOT EXISTS user_document_rules (id INTEGER PRIMARY KEY CHECK(id=1), rules TEXT NOT NULL);`);
 const query=(sql,...args)=>db.prepare(sql).all(...args),one=(sql,...args)=>db.prepare(sql).get(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
 const columns='id,user_id,label,filename,length(bytes) AS size,expires_on,created_at,updated_at,updated_by';
 const catalog=()=>new Map(getRoles().filter(role=>!role.archived).map(({id,name})=>[dossierRole(id),dossierRole(id)==='beheerder'?'Beheerder':name]));
 const storedRules=()=>JSON.parse(one('SELECT rules FROM user_document_rules WHERE id=1')?.rules||'{}');
 function settings(labels=catalog()){
  const saved=storedRules();
  return Object.fromEntries([...labels.keys()].map(id=>{
   const rule=saved[id],recipients=(rule?.recipients??legacyRecipients(id)).filter(r=>labels.has(r)&&r!==id);
   return [id,{days:rule?.days??30,recipients,...(id==='beheerder'?{companyId:rule?.companyId??null}:{})}];
  }));
 }
 const metadata=row=>({id:row.id,userId:row.user_id,label:row.label,filename:row.filename,size:row.size,expiresOn:row.expires_on,createdAt:row.created_at,updatedAt:row.updated_at,daysLeft:documentDaysLeft(row.expires_on,now())});
 function readable(actor,target){
  return actor.rbac&&target.role!=='hoofdbeheerder'&&withinCompanyScope(actor,target.companyId)&&can(actor,'menu.users',target.companyId)&&can(actor,'admin.readDossiers',target.companyId)&&(actor.id===target.id||scopeFor(actor,'admin',target.companyId)!=='own');
 }
 function targetFor(actor,userId,write=false){
  const target=readState().users.find(u=>u.id===userId&&u.status!=='historisch');
  if(!target||(!canManageDossier(actor,target)&&(write||actor.id!==target.id&&!readable(actor,target))))fail(404,'Dit gebruikersdossier is niet beschikbaar.');
  return target;
 }
 function documentFor(actor,id,write=false){
  const row=one('SELECT '+columns+' FROM user_documents WHERE id=?',String(id||''));
  if(!row)fail(404,'Dit document bestaat niet.');
  targetFor(actor,row.user_id,write);return row;
 }
 function list(actor,userId){
  const target=targetFor(actor,userId),labels=catalog(),{roleName,warningDays}=dossierInfo(target,settings(labels),labels,actor);
  return{user:{id:target.id,name:target.name,role:target.role,roleName},canEdit:canManageDossier(actor,target),warningDays,documents:query('SELECT '+columns+' FROM user_documents WHERE user_id=? ORDER BY label COLLATE NOCASE,created_at DESC',target.id).map(metadata)};
 }
 function fields(input){
  if(typeof input.label!=='string'||!input.label.trim()||input.label.trim().length>120||/[\x00-\x1f\x7f]/.test(input.label))fail(400,'Geef het document een benaming van maximaal 120 tekens.');
  const expiresOn=input.expiresOn===undefined||input.expiresOn===null||input.expiresOn===''?null:input.expiresOn;
  if(expiresOn!==null&&!calendarDate(expiresOn))fail(400,'Vul een geldige afloopdatum in.');
  return{label:input.label.trim(),expiresOn};
 }
 function upload(input){
  if(typeof input.filename!=='string'||!input.filename.trim()||input.filename.length>240||/[\\/\x00-\x1f\x7f]/.test(input.filename))fail(400,'Kies een geldig bestand.');
  if(!input.filename.isWellFormed())fail(400,'Kies een geldige bestandsnaam.');
  const ext=input.filename.toLowerCase().split('.').pop();
  if(!['pdf','jpg','jpeg','png','webp','doc','docx','xls','xlsx','txt','odt','ods'].includes(ext))fail(400,'Gebruik een PDF, afbeelding, Office- of tekstbestand.');
  const encoded=input.base64;
  if(typeof encoded!=='string'||!encoded||encoded.length>Math.ceil(MAX_DOCUMENT_BYTES/3)*4||!(/^[A-Za-z0-9+/]+={0,2}$/).test(encoded))fail(400,'Kies een geldig bestand van maximaal 10 MB.');
  const bytes=Buffer.from(encoded,'base64');
  if(!bytes.length||bytes.length>MAX_DOCUMENT_BYTES||bytes.toString('base64')!==encoded)fail(400,'Kies een geldig bestand van maximaal 10 MB.');
  return{filename:input.filename.trim(),bytes};
 }
 function act(actor,input){
  if(input.action==='add'){
   const target=targetFor(actor,input.userId,true),{label,expiresOn}=fields(input),{filename,bytes}=upload(input),id=randomUUID(),at=now();
   run('INSERT INTO user_documents VALUES(?,?,?,?,?,?,?,?,?)',id,target.id,label,filename,bytes,expiresOn,at,at,actor.id);
   return list(actor,target.id);
  }
  if(!['update','delete'].includes(input.action))fail(400,'Onbekende documenthandeling.');
  const row=documentFor(actor,input.id,true);
  if(input.action==='delete'){
   if(input.confirmed!==true)fail(400,'Bevestig het verwijderen van dit document.');
   run('DELETE FROM user_documents WHERE id=?',row.id);
  }else{
   const {label,expiresOn}=fields(input);
   if(input.base64!==undefined){
    const {filename,bytes}=upload(input);
    run('UPDATE user_documents SET label=?,expires_on=?,filename=?,bytes=?,updated_at=?,updated_by=? WHERE id=?',label,expiresOn,filename,bytes,now(),actor.id,row.id);
   }else run('UPDATE user_documents SET label=?,expires_on=?,updated_at=?,updated_by=? WHERE id=?',label,expiresOn,now(),actor.id,row.id);
  }
  return list(actor,row.user_id);
 }
 function download(actor,id){
  const row=documentFor(actor,id);
  return{filename:row.filename,bytes:Buffer.from(one('SELECT bytes FROM user_documents WHERE id=?',row.id).bytes)};
 }
 function administration(actor,input){
  if(!isNavigationAdmin(actor)||!hasRouteAccess(actor,'settings'))fail(403,'Alleen hoofdbeheer kan documentmeldingen instellen.');
  const labels=catalog();
  if(input!==undefined){
   const rules=input.rules;
   if(!rules||typeof rules!=='object'||Array.isArray(rules)||Object.keys(rules).length!==labels.size)fail(400,'Kies een meldingsregel voor elke rol.');
   const next=storedRules();
   for(const role of labels.keys()){
    const rule=rules[role];
    if(!rule||!Number.isInteger(rule.days)||rule.days<0||rule.days>365||!Array.isArray(rule.recipients)||rule.recipients.some(r=>!labels.has(r)||r===role))fail(400,'Kies 0–365 dagen en een andere ontvangende rol.');
    next[role]={days:rule.days,recipients:[...new Set(rule.recipients)]};
    if(role==='beheerder'){const companyId=rule.companyId||null;if(companyId&&!readState().companies.some(c=>c.id===companyId))fail(400,'Kies een bestaand bedrijf voor beheerders zonder bedrijf.');next[role].companyId=companyId;}
   }
   run('INSERT INTO user_document_rules VALUES(1,?) ON CONFLICT(id) DO UPDATE SET rules=excluded.rules',JSON.stringify(next));
  }
  return settings(labels);
 }
 function alerts(actor,s=readState()){
  if(actor.status!=='actief')return [];
  const labels=catalog(),rules=settings(labels),users=new Map(s.users.map(u=>[u.id,u]));
  const companies=new Map(s.companies.map(c=>[c.id,c.name]));
  // Een ruimere menutoegang in een ander bedrijf is geen roltoewijzing voor meldingen.
  const recipients=isNavigationAdmin(actor)?new Map([...companies.keys()].map(cid=>[cid,['beheerder']])):
   actor.roleBinding?new Map(memberships(actor,rules)):new Map([[actor.companyId,[dossierRole(actor.role)]]]);
  return query('SELECT '+columns+' FROM user_documents WHERE expires_on IS NOT NULL ORDER BY expires_on,label').flatMap(row=>{
   const owner=users.get(row.user_id),daysLeft=documentDaysLeft(row.expires_on,now());
   if(!owner||owner.id===actor.id||owner.status==='historisch')return [];
   for(const [cid,roles] of memberships(owner,rules)){
    const assigned=recipients.get(cid);
    if(!assigned||!companies.has(cid)||!withinCompanyScope(actor,cid))continue;
    const role=roles.find(id=>rules[id]&&daysLeft<=rules[id].days&&assigned.some(r=>rules[id].recipients.includes(r)));
    if(role)return [{id:row.id,userId:owner.id,userName:owner.name,role,roleName:labels.get(role),company:owner.companyId?companies.get(cid):'Hoofdbeheer',label:row.label,expiresOn:row.expires_on,daysLeft,canOpen:canManageDossier(actor,owner)||!!readable(actor,owner)}];
   }
   return [];
  });
 }
 function summaries(actor,s=readState()){
  const labels=catalog(),rules=settings(labels),users=new Map(s.users.filter(u=>canManageDossier(actor,u)||readable(actor,u)).map(u=>[u.id,dossierInfo(u,rules,labels,actor)]));
  const summary={};
  for(const row of query('SELECT user_id,expires_on FROM user_documents')){
   const owner=users.get(row.user_id);if(!owner)continue;
   const entry=summary[row.user_id]??={total:0,expiring:0,expired:0};entry.total++;
   const left=documentDaysLeft(row.expires_on,now());
   if(left!==null&&left<0)entry.expired++;
   else if(left!==null&&left<=owner.warningDays)entry.expiring++;
  }
  return summary;
 }
 return{list,act,download,administration,alerts,summaries,removeUser:userId=>run('DELETE FROM user_documents WHERE user_id=?',userId)};
}
