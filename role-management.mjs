import {resolveRoles} from './public/role-resolver.mjs';
import {randomUUID} from 'node:crypto';
import {navigationSections,hasRouteAccess,isAccessOwner,hasAccessRestrictions,visibleCompanyIds,dashboardRoles} from './public/model.mjs';
import {can,areas,levels,permissionGroups} from './public/permissions.mjs';
import {hoursCompany,hoursRights} from './uren/accounts.mjs';

const groups=permissionGroups(navigationSections);
const catalog=new Map(groups.flatMap(g=>g.items.map(item=>[item.key,item])));
const unavailable=new Set(['menu.bug-reports','menu.dv-offer-texts','offers.delete','projects.delete']);
const keys=[...catalog.keys()].filter(k=>!unavailable.has(k));
const levelOrder=Object.keys(levels);
const scopesFor=level=>Object.fromEntries(areas.map(({id})=>[id,level]));
const menus=routes=>routes.split(' ').map(route=>'menu.'+route);
const work=prefix=>keys.filter(k=>k.startsWith(prefix+'.'));
const only=(prefix,fields)=>fields.split(' ').map(field=>prefix+'.'+field);
const distinct=items=>[...new Set(items)];
const menuFor=user=>groups[0].items.map(i=>i.key).filter(key=>hasRouteAccess(user,key.slice(5)));
const commonOffers=only('offers','create edit download note callback chance status archive');
const leads=only('leads','create edit assign note callback export');
const worker=only('hours','register editOwn');
const prices=only('finance','purchase sale hourly margins');
const calculator=only('calculator','create editOwn editOthers duplicate transfer projectPrices');
const planner=only('projects','edit plan staff alerts');
const financially=work('finance');
const standardMenus=id=>menuFor({role:id,urenRole:id==='zzp'?'worker':undefined});
const companyAdmin=only('admin','companies invite users readDossiers editDossiers customers notifications');
const view=menus('dashboard offers projects waiting-orders customers');
const sales=[...work('dashboard'),...leads,...commonOffers,'offers.request','offers.convert','projects.create','finance.sale','admin.customers'];
function defaults(){
 const roles=[];
 function add(id,name,color,description,permissions,own=false){
  const scopes=scopesFor('selected');
  if(own)for(const area of ['hours','projects','maintenance'])scopes[area]='own';
  roles.push({id,name,color,description,permissions:distinct(permissions),scopes,protected:id==='hoofdbeheerder',system:true,archived:false});
 }
 add('hoofdbeheerder','Hoofdbeheerder','#162D48','Beheer van alle bedrijven. Deze rol is beschermd.',keys);
 roles[0].scopes=scopesFor('all');
 add('bedrijfsbeheerder','Bedrijfsbeheerder','#234FCB','Beheert een bedrijf en bewaakt de voortgang van projecten.',[...standardMenus('bedrijfsbeheerder'),'menu.roles',...sales,...companyAdmin,...work('projects'),...financially,'offers.send']);
 add('calculator','Calculator','#006E75','Maakt calculaties en werkt offertes uit.',[...standardMenus('calculator'),...calculator,...commonOffers,...prices,'offers.send','admin.customers']);
 add('verkoper','Verkoper','#235ABA','Volgt leads, offertes en verkoopkansen op.',[...standardMenus('verkoper'),...sales]);
 add('administratie','Administratie','#7A4D9D','Verwerkt offertes, projecten en klantgegevens.',[...standardMenus('administratie'),...commonOffers,'finance.sale','admin.customers']);
 add('zzp','ZZP','#6D778B','Registreert eigen uren.',[...menus('uren'),...worker],true);
 add('inspecteur','Inspecteur','#007759','Legt inspecties vast binnen Onderhoud.',['menu.maintenance-inspect','maintenance.inspect']);
 add('directie','Directie','#1F3879','Volgt bedrijfsresultaten en financiën.',[...view,...work('dashboard'),...menus('leads reports archive calculator uren maintenance'),...financially,'hours.viewOthers','hours.export','leads.export']);
 add('commercieel-manager','Commercieel manager','#94490B','Coördineert verkoop en offerteopvolging.',[...standardMenus('verkoper'),...sales,'offers.send','finance.margins','menu.seller-overview']);
 add('senior-calculator','Senior calculator','#185E72','Beheert calculaties, tarieven en marges.',[...standardMenus('calculator'),...work('calculator'),...prices,...commonOffers,'offers.send','admin.customers','menu.dv-products']);
 add('projectleider','Projectleider','#215BC1','Stuurt uitvoering, planning en budgetten aan.',[...view,...work('dashboard'),...planner,...financially,'projects.editBudget',...menus('uren maintenance calculator'),'hours.viewOthers','hours.approve','hours.plan','projects.purchase','projects.complete','offers.download']);
 add('werkvoorbereider','Werkvoorbereider','#765190','Bereidt de uitvoering en inkopen voor.',[...view,...planner,'finance.purchase','finance.budget','projects.purchase','offers.download']);
 add('planner','Planner','#9A5A10','Plant medewerkers en bekijkt uren.',[...menus('projects waiting-orders uren'),'projects.plan','projects.staff','hours.viewOthers','hours.plan']);
 add('uitvoerder','Uitvoerder','#127766','Volgt de uitvoering en controleert uren.',[...menus('projects uren maintenance-inspect'),...worker,'projects.edit','hours.viewOthers','hours.approve','maintenance.inspect']);
 add('monteur','Monteur','#545DA4','Werkt aan toegewezen projecten en registreert uren.',[...menus('uren projects'),...worker],true);
 add('financiele-administratie','Financiële administratie','#8B4F59','Bewaakt projectkosten en verwerkt uren.',[...view,...financially,...menus('uren archive'),'hours.viewOthers','hours.export','hours.approve','offers.download','projects.purchase']);
 add('inzage','Alleen inzage','#51647B','Kan dossiers raadplegen zonder wijzigingen aan te brengen.',[...view,...work('dashboard')]);
 return roles;
}
const isObject=v=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
const lookup=(roles,id)=>roles.find(role=>role.id===id);
const uses=(binding,id)=>Object.values(binding.assignments).some(ids=>ids.includes(id));
const directRoles=(user,companies)=>user.roleBinding??{assignments:Object.fromEntries(visibleCompanyIds(user,companies).map(cid=>[cid,[user.role]])),exceptions:{}};
const scopedRanks=scope=>levelOrder.indexOf(scope);
const areaFor=key=>catalog.get(key)?.area;
const label=key=>catalog.get(key)?.label||key;
const privileged=user=>user?.role==='hoofdbeheerder'&&!user.rbac&&hasRouteAccess(user,'roles')&&!hasAccessRestrictions(user);
export const managesRoles=user=>privileged(user)||can(user,'admin.roles');
export const assignsRoles=user=>privileged(user)||can(user,'admin.users')&&hasRouteAccess(user,'roles');
// Controleer de volledige bedrijvenlijst, ook wanneer de beheerder maar een deel ziet.
const canAssignAll=(actor,companies)=>companies.length>0&&assignsRoles(actor)&&
 (privileged(actor)||companies.every(c=>can(actor,'admin.users',c.id)));

function attach(user,roles,companies){
 if(!user.roleBinding||user.role==='hoofdbeheerder')return;
 user.rbac=resolveRoles(user,user.roleBinding,roles,companies);
 user.visibleCompanyIds=Object.keys(user.rbac.byCompany);
 const hours=hoursRights(user,hoursCompany(user));
 user.urenRole=hours?(hours.worker?'worker':'admin'):'';
}
function describeChange(oldSet,newSet){
 const plus=newSet.filter(k=>!oldSet.includes(k)),minus=oldSet.filter(k=>!newSet.includes(k));
 return [...plus.map(k=>'Toegevoegd · '+label(k)),...minus.map(k=>'Vervalt · '+label(k))];
}
function compareScopes(before,after){
 return areas.filter(({id})=>before[id]!==after[id]).map(({id,label})=>label+' · '+levels[before[id]]+' → '+levels[after[id]]);
}
export function createRoleManagement({db,fail}){
 db.exec(`CREATE TABLE IF NOT EXISTS dashboard_roles(id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, roles TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS role_changes(id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, summary TEXT NOT NULL, changes TEXT NOT NULL);`);
 db.prepare('INSERT OR IGNORE INTO dashboard_roles VALUES (1,1,?)').run(JSON.stringify(defaults()));
 const config=()=>{const {revision,roles}=db.prepare('SELECT * FROM dashboard_roles WHERE id=1').get();return {revision,roles:JSON.parse(roles)};};
 function enrich(s){
  if(s.users.some(u=>u.roleBinding)){
   const {roles}=config();
   for(const user of s.users)attach(user,roles,s.companies);
  }
  return s;
 }
 function summary(s,viewer){
  const {roles,revision}=config();
  return {revision,canManage:managesRoles(viewer),canAssign:assignsRoles(viewer),canAssignAll:canAssignAll(viewer,s.companies),canPreview:privileged(viewer),
   roles:roles.filter(r=>!r.archived).map(role=>{
    const {id,name,color}=role;
    if(!viewer.rbac){
     const invite=permittedInvite(viewer,role,viewer.companyId);
     return {id,name,color,invite,managed:!!role.changed,inviteAll:invite&&s.companies.length>0&&s.companies.every(c=>permittedInvite(viewer,role,c.id))};
    }
    const inviteCompanies=Object.keys(viewer.rbac.byCompany).filter(cid=>permittedInvite(viewer,role,cid));
    return {id,name,color,invite:inviteCompanies.length>0,inviteCompanies,
     inviteAll:s.companies.length>0&&s.companies.every(c=>inviteCompanies.includes(c.id))};
   })};
 }
 function permittedInvite(actor,role,cid){
  if(!role||role.archived||!actor)return false;
  if(privileged(actor))return true;
  if(role.protected)return false;
  if(!actor.rbac)return actor.role==='bedrijfsbeheerder'&&cid===actor.companyId&&dashboardRoles.includes(role.id)&&!role.changed;
  return can(actor,'admin.invite',cid)&&role.permissions.every(key=>can(actor,key,cid)&&role.scopes[areaFor(key)]!=='all'&&scopedRanks(role.scopes[areaFor(key)])<=scopedRanks(actor.rbac.byCompany[cid].scopes[areaFor(key)]));
 }
 function validateInvite(actor,id,cid,companies=[cid]){
  const role=lookup(config().roles,id);
  if(actor?.status!=='actief'||!companies.includes(cid)||!companies.every(company=>permittedInvite(actor,role,company)))
   fail(403,companies.length>1?'Je mag deze rol niet bij alle gekozen bedrijven toekennen.':'Je mag deze rol niet toekennen.');
 }
 function activate(user,force=false,companies=[user.companyId]){
  const role=lookup(config().roles,user.role);
  if(!role||role.archived)fail(409,'De gekozen rol is niet meer actief.');
  if(!role.protected&&(force||role.changed||!dashboardRoles.includes(user.role))){
   user.roleBinding={assignments:Object.fromEntries(companies.map(id=>[id,[user.role]])),exceptions:{}};
   delete user.sectionAccess;delete user.menuAccess;delete user.urenAgency;
  }
 }
 // Bereken bestaande uitzonderingen zonder een account of diens sessies te wijzigen.
 function snapshot(u,s,roles,steel){
  if(u.roleBinding)return structuredClone(u.roleBinding);
  const binding=directRoles(u,s.companies),role=lookup(roles,u.role);
  if(!role||role.protected)return binding;
  const calcIds=steel.calcCompanies(u,s);
  for(const cid of Object.keys(binding.assignments)){
   const granted=new Set(menuFor(u));
   const has=route=>granted.has('menu.'+route);
   const grant=items=>items.forEach(k=>granted.add(k));
   if(has('dashboard'))grant(work('dashboard'));
   if(['leads','calls','callbacks','kanban'].some(has))grant(leads);
   if(has('customers'))granted.add('admin.customers');
   if(has('team')&&u.role==='bedrijfsbeheerder'&&!hasAccessRestrictions(u)&&u.companyId===cid)grant(companyAdmin.filter(k=>k!=='admin.customers'));
   if(has('uren')&&u.urenRole&&u.companyId===cid)grant(u.urenRole==='admin'?[...work('hours'),'finance.hourly']:worker);
   if(has('maintenance'))grant([...work('maintenance'),'finance.sale']);
   if(has('maintenance-inspect'))granted.add('maintenance.inspect');
   if(!calcIds.includes(cid))for(const route of ['calculator','nieuw','offers','archive'])granted.delete('menu.'+route);
   if(has('offers'))grant([...commonOffers,'offers.convert','finance.sale']);
   if(has('projects'))grant(financially);
   if(has('projects')&&u.role==='bedrijfsbeheerder'&&u.companyId===cid)grant(['projects.approveBudget','projects.close']);
   if(steel.allowed(u,cid,'calculeren',s))grant([...calculator,...prices]);
   for(const [task,rights] of Object.entries({aanvragen:['offers.request'],verzenden:['offers.send'],gunnen:['offers.convert','projects.create'],plannen:[...planner,'projects.complete','projects.editBudget','projects.purchase'],melding:['projects.alerts']})){
    if(steel.allowed(u,cid,task,s))grant(rights);
   }
   const overrides=Object.fromEntries(keys.filter(k=>granted.has(k)!==role.permissions.includes(k)).map(k=>[k,granted.has(k)]));
   for(const [id,value] of Object.entries(u.menuAccess||{}))if(catalog.has('menu.'+id))overrides['menu.'+id]=granted.has('menu.'+id)&&value;
   if(Object.keys(overrides).length)binding.exceptions[cid]=overrides;
  }
  return binding;
 }
 function handle(actor,input,s,steel,writeState){
  const canManage=managesRoles(actor),canAssign=assignsRoles(actor),chief=privileged(actor);
  if(!canManage&&!canAssign)fail(403,'Je mag geen gebruikersrollen beheren.');
  const {revision,roles}=config(),original=structuredClone(roles);
  const cids=s.companies.map(c=>c.id),companies=s.companies.filter(c=>chief||can(actor,'admin.users',c.id)||can(actor,'admin.roles',c.id));
  const allowed=chief?keys:keys.filter(key=>can(actor,key));
  const entries=s.users.filter(u=>u.status!=='historisch').map(u=>({u,b:snapshot(u,s,original,steel)}));
  const effective=(u,b,definitions)=>resolveRoles(u,b,definitions,s.companies).byCompany;
  const permitted=(entry,cid)=>chief||can(actor,'admin.users',cid)&&entry.permissions.every(key=>can(actor,key,cid)&&scopedRanks(entry.scopes[areaFor(key)])<=scopedRanks(actor.rbac.byCompany[cid].scopes[areaFor(key)]));
  const canEdit=({u,b})=>canAssign&&u.id!==actor.id&&u.role!=='hoofdbeheerder'&&
   (chief||can(actor,'admin.users',u.companyId)&&Object.entries(effective(u,b,original)).every(([cid,entry])=>permitted(entry,cid)));
  if(input.action==='list'){
   const users=entries.filter(({u,b})=>chief||u.id===actor.id||companies.some(c=>u.companyId===c.id)&&Object.keys(b.assignments).every(cid=>companies.some(c=>c.id===cid))).map(entry=>{
    const {u,b}=entry;
    return {id:u.id,name:u.name,email:u.email,role:u.role,status:u.status,companyId:u.companyId,...b,owner:isAccessOwner(u),
      canEdit:canEdit(entry),managed:!!u.roleBinding,effective:u.rbac?.byCompany??(u.role==='hoofdbeheerder'?{}:effective(u,b,roles))};
   });
   const history=chief?db.prepare('SELECT * FROM role_changes ORDER BY id DESC LIMIT 250').all().map(row=>({...row,changes:JSON.parse(row.changes)})):[];
   return {roles,groups,areas,levels,users,companies:companies.map(({id,name})=>({id,name})),history,actorId:actor.id,revision,canPreview:chief,canManage,canAssign,canAssignAll:canAssignAll(actor,s.companies),allowed};
  }
  if(revision!==input.revision)fail(409,'De rollen zijn intussen gewijzigd. Vernieuw de pagina en controleer opnieuw.');
  const changes=[],affected=new Map(),companyNames=new Set();
  const changed=new Set();
  let title='';
  function validateKeys(values){
   if(!Array.isArray(values)||values.length>keys.length||values.some(key=>!catalog.has(key)||unavailable.has(key)))fail(400,'Kies geldige bevoegdheden.');
  }
  function cleanRole(raw,old){
   if(old?.protected)fail(403,'De rol Hoofdbeheerder is beschermd.');
   if(!isObject(raw)||typeof raw.name!=='string'||!raw.name.trim()||raw.name.length>80||typeof raw.description!=='string'||raw.description.length>1000||
    typeof raw.color!=='string'||!/^#[0-9a-f]{6}$/i.test(raw.color)||typeof raw.archived!=='boolean'||!isObject(raw.scopes))fail(400,'Controleer de naam, omschrijving, kleur en status van de rol.');
   validateKeys(raw.permissions);
   const permissions=distinct(raw.permissions).sort(),scopes={};
   for(const {id} of areas){
    const value=raw.scopes[id];
    if(!levelOrder.includes(value))fail(400,'Kies per onderdeel een geldig toegangsniveau.');
    scopes[id]=value;
   }
   if(!chief&&[...permissions,...old?.permissions??[]].some(k=>!allowed.includes(k)||scopes[areaFor(k)]==='all'))fail(403,'Je kunt alleen rollen binnen je eigen bevoegdheden beheren.');
   const accessChanged=!old||describeChange(old.permissions,permissions).length>0||compareScopes(old.scopes,scopes).length>0||old.archived!==raw.archived;
   const role={id:old?.id??'rol-'+randomUUID(),name:raw.name.trim(),description:raw.description.trim(),color:raw.color,archived:raw.archived,permissions,scopes,
     system:!!old?.system,protected:false,changed:!!old?.changed||accessChanged};
   if(accessChanged)changed.add(role.id);
   if(old?.name!==role.name)changes.push(old?old.name+' → '+role.name:'Nieuwe rol · '+role.name);
   if(old&&old.description!==role.description)changes.push('Omschrijving · '+old.description+' → '+role.description);
   if(old&&old.color!==role.color)changes.push('Kleur · '+old.color+' → '+role.color);
   if(old&&old.archived!==role.archived)changes.push((role.archived?'Gearchiveerd · ':'Geactiveerd · ')+role.name);
   for(const change of [...describeChange(old?.permissions??[],permissions),...compareScopes(old?.scopes??scopesFor('none'),scopes)])changes.push(role.name+' · '+change);
   return role;
  }
  function applyBinding(entry,binding,companyId){
   const {u,b}=entry;
   const before=effective(u,b,original),after=effective({...u,companyId},binding,roles);
   if(!chief){
    if(u.id===actor.id||u.role==='hoofdbeheerder'||!can(actor,'admin.users',companyId)&&input.action==='assign')fail(403,'Je mag deze gebruiker niet wijzigen.');
    for(const [cid,entry] of [...Object.entries(before),...Object.entries(after)]){
     if(!can(actor,input.action==='assign'?'admin.users':'admin.roles',cid)||entry.permissions.some(k=>!can(actor,k,cid)||scopedRanks(entry.scopes[areaFor(k)])>scopedRanks(actor.rbac.byCompany[cid].scopes[areaFor(k)])))fail(403,'Deze wijziging valt buiten je eigen rechten of bedrijven.');
    }
   }
   affected.set(u.id,u.name);
   for(const {id,name} of s.companies){
    if(!before[id]&&!after[id])continue;
    const start=changes.length;
    const diff=[...describeChange(before[id]?.permissions??[],after[id]?.permissions??[]),...compareScopes(before[id]?.scopes??scopesFor('none'),after[id]?.scopes??scopesFor('none'))];
    if(diff.length){
     const grouped=(prefix)=>diff.filter(x=>x.startsWith(prefix)).map(x=>x.slice(prefix.length));
     const compact=[...['Toegevoegd · ','Vervalt · '].map(p=>grouped(p).length?p+grouped(p).join(', '):''),...diff.filter(x=>x.includes(' → '))].filter(Boolean);
     for(const change of compact)changes.push(u.name+' · '+name+' · '+change);
    }
    if(input.action==='assign'){
     const names=(list,source)=>list?.map(r=>lookup(source,r)?.name).join(', ')||'Geen';
     if(names(b.assignments[id],original)!==names(binding.assignments[id],roles))changes.push(name+' · '+names(b.assignments[id],original)+' → '+names(binding.assignments[id],roles));
     for(const key of distinct([...Object.keys(b.exceptions[id]??{}),...Object.keys(binding.exceptions[id]??{})])){
      const option=v=>v===true?'Toestaan':v===false?'Blokkeren':'Rol volgen';
      const prev=option(b.exceptions[id]?.[key]),next=option(binding.exceptions[id]?.[key]);
      if(prev!==next)changes.push(name+' · '+label(key)+' · '+prev+' → '+next);
     }
    }
    if(changes.length!==start||companyId!==u.companyId&&[companyId,u.companyId].includes(id))companyNames.add(name);
   }
   if(u.companyId!==companyId)changes.push('Hoofdbedrijf · '+s.companies.find(c=>c.id===u.companyId)?.name+' → '+s.companies.find(c=>c.id===companyId)?.name);
   u.companyId=companyId;u.roleBinding=binding;
   u.role=binding.assignments[companyId]?.[0]??Object.values(binding.assignments).flat()[0]??'geen-rol';
   delete u.menuAccess;delete u.sectionAccess;
   attach(u,roles,s.companies);
  }
  if(input.action==='assign'){
   const entry=entries.find(({u})=>u.id===input.userId);
   if(!entry||!canEdit(entry))fail(403,'Je mag deze gebruiker niet wijzigen.');
   if(!cids.includes(input.companyId)||!isObject(input.assignments)||!isObject(input.exceptions))fail(400,'Kies een geldig hoofdbedrijf en geldige rollen.');
   const assignments={},exceptions={};
   for(const [cid,ids] of Object.entries(input.assignments)){
    if(!cids.includes(cid)||!Array.isArray(ids)||ids.length>roles.length||ids.some(id=>!roles.some(r=>r.id===id&&!r.archived&&!r.protected)))fail(400,'Kies per bedrijf een of meer actieve rollen.');
    if(ids.length)assignments[cid]=distinct(ids);
   }
   for(const [cid,overrides] of Object.entries(input.exceptions)){
    if(!isObject(overrides)||!cids.includes(cid))fail(400,'Ongeldige uitzonderingen.');
    const list=Object.keys(overrides);validateKeys(list);
    if(!list.length)continue;
    if(!assignments[cid]||list.some(k=>typeof overrides[k]!=='boolean'||!allowed.includes(k)))fail(400,'Controleer de uitzonderingen per bedrijf.');
    exceptions[cid]=overrides;
   }
   applyBinding(entry,{assignments,exceptions},input.companyId);
   title='Rollen en uitzonderingen · '+entry.u.name;
  }else if(input.action==='save'&&canManage){
   if(!Array.isArray(input.roles)||!input.roles.length||input.roles.length>100)fail(400,'Kies een rol.');
   const saved=[];
   for(const raw of input.roles){
    const old=lookup(roles,raw?.id);
    if(raw?.id&&!old)fail(404,'Deze rol bestaat niet meer.');
    const role=cleanRole(raw,old);
    if(saved.includes(role.id))fail(400,'Kies iedere rol eenmaal.');
    if(!chief&&(entries.some(({u,b})=>u.id===actor.id&&uses(b,role.id))||db.prepare("SELECT 1 FROM invitations WHERE status='pending' AND role=? AND expires_at>?").get(role.id,Date.now())))fail(403,'Je mag je eigen rol niet wijzigen.');
    if(role.archived&&inUse(role.id))fail(409,'Wijs eerst een andere rol toe aan gebruikers en trek openstaande uitnodigingen in.');
    if(old)roles[roles.indexOf(old)]=role;else roles.push(role);
    saved.push(role.id);
   }
   if(new Set(roles.map(r=>r.name.toLocaleLowerCase('nl'))).size!==roles.length)fail(409,'Deze rolnaam bestaat al.');
   for(const entry of entries)if([...changed].some(id=>uses(entry.b,id)))applyBinding(entry,entry.b,entry.u.companyId);
   title=saved.length===1?'Gebruikersrol · '+lookup(roles,saved[0]).name:'Rechtenmatrix · '+saved.length+' rollen';
  }else if(input.action==='delete'&&canManage){
   const role=lookup(roles,input.id);
   if(!role||role.protected||role.system)fail(403,'Je kunt een standaardrol archiveren. Alleen eigen rollen kunnen worden verwijderd.');
   if(inUse(role.id))fail(409,'Deze rol is nog in gebruik door een gebruiker of uitnodiging.');
   if(!chief&&role.permissions.some(key=>!allowed.includes(key)))fail(403,'Onvoldoende rechten om deze rol te verwijderen.');
   roles.splice(roles.indexOf(role),1);
   title='Rol verwijderd · '+role.name;changes.push(title,...describeChange(role.permissions,[]));
  }else fail(403,'Deze wijziging is niet toegestaan.');
  function inUse(id){
   return entries.some(({b})=>uses(b,id))||!!db.prepare("SELECT 1 FROM invitations WHERE status='pending' AND role=? AND expires_at>?").get(id,Date.now());
  }
  if(!input.confirm)return {impact:{users:[...affected.values()],companies:[...companyNames],changes}};
  if(input.confirm!==true)fail(400,'Bevestig de wijzigingen.');
  db.prepare('UPDATE dashboard_roles SET revision=revision+1,roles=? WHERE id=1').run(JSON.stringify(roles));
  db.prepare('INSERT INTO role_changes(at,actor,summary,changes) VALUES(?,?,?,?)').run(new Date().toISOString(),actor.name,title,JSON.stringify(changes));
  writeState(s);
  return handle(actor,{action:'list'},s,steel,writeState);
 }
 return {enrich,summary,validateInvite,activate,handle,config,snapshot};
}
