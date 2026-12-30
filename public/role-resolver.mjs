import {navigationSections} from './model.mjs';
import {areas,levels,permissionGroups} from './permissions.mjs';
const catalog=new Map(permissionGroups(navigationSections).flatMap(g=>g.items.map(item=>[item.key,item])));
const work=prefix=>[...catalog.keys()].filter(k=>k.startsWith(prefix+'.'));
const areaFor=key=>catalog.get(key)?.area;
const scopesFor=level=>Object.fromEntries(areas.map(({id})=>[id,level]));
const scopedRanks=scope=>Object.keys(levels).indexOf(scope);
const uses=(binding,id)=>Object.values(binding.assignments).some(ids=>ids.includes(id));
// Combineer per bedrijf. Alleen rechten uit de betreffende module kunnen bij
// 'alle bedrijven' doorwerken buiten de expliciete toewijzingen.
export function resolveRoles(user,binding,roles,companies){
 const byCompany={};
 const active=roles.filter(r=>!r.archived&&!r.protected&&uses(binding,r.id));
 for(const {id:cid} of companies){
  const assigned=binding.assignments[cid]??[], overrides=binding.exceptions[cid]??{};
  const permissions=new Set(),scopes=scopesFor('none');
  for(const role of active){
   const local=assigned.includes(role.id);
   for(const {id:area} of areas){
    const scope=role.scopes[area];
    if(scope==='none'||(!local&&scope!=='all')||(scope==='company'&&user.companyId!==cid))continue;
    const applicable=role.permissions.filter(k=>areaFor(k)===area);
    if(!applicable.length)continue;
    if(scopedRanks(scope)>scopedRanks(scopes[area]))scopes[area]=scope;
    for(const key of applicable)permissions.add(key);
   }
  }
  for(const [key,value] of Object.entries(overrides)){
   if(!value)permissions.delete(key);
   else if(assigned.length||permissions.size){
    const area=areaFor(key);
    if(scopes[area]==='none'){
     const levels=active.filter(r=>assigned.includes(r.id)).map(r=>r.scopes[area]).filter(l=>l!=='none'&&(l!=='company'||user.companyId===cid));
     scopes[area]=levels.sort((a,b)=>scopedRanks(b)-scopedRanks(a))[0]??'own';
    }
    permissions.add(key);
   }
  }
  if(scopes.admin==='own'){
   for(const key of work('admin'))if(!['admin.readDossiers','admin.editDossiers'].includes(key))permissions.delete(key);
   for(const key of ['roles','logbook','sources','settings','customers','dv-products','customer-fields','bug-reports','offer-settings','dv-offer-texts'])permissions.delete('menu.'+key);
  }
  for(const key of ['menu.bug-reports','menu.dv-offer-texts','offers.delete','projects.delete'])permissions.delete(key);
  if(!permissions.has('admin.notifications'))permissions.delete('menu.notifications');
  if(!permissions.has('menu.notifications'))permissions.delete('admin.notifications');
  if(!permissions.has('admin.customers'))permissions.delete('menu.customer-fields');
  if(['finance.hourly','finance.sale','finance.purchase'].some(key=>!permissions.has(key)))permissions.delete('menu.dv-products');
  if(overrides['menu.roles']===false)permissions.delete('admin.roles');
  if(permissions.has('admin.roles'))permissions.add('menu.roles');
  if(!permissions.has('menu.roles'))permissions.delete('admin.users');
  if(!permissions.has('admin.roles')&&!permissions.has('admin.users'))permissions.delete('menu.roles');
  if(!permissions.has('menu.users')){
   for(const key of ['admin.deleteUsers','admin.readDossiers','admin.editDossiers'])permissions.delete(key);
   if(!permissions.has('menu.team'))permissions.delete('admin.invite');
  }
  if(!permissions.has('menu.dashboard'))for(const key of work('dashboard'))permissions.delete(key);
  for(const [child,parent] of [['nieuw','calculator'],['archive','offers'],['upcoming-calls','calls'],['waiting-orders','projects']]){
   if(!permissions.has('menu.'+parent))permissions.delete('menu.'+child);
  }
  if(!permissions.has('menu.uren'))for(const key of work('hours'))permissions.delete(key);
  if(!permissions.has('menu.offers'))for(const key of work('offers'))permissions.delete(key);
  if(!permissions.has('menu.calculator'))for(const key of work('calculator'))permissions.delete(key);
  if(!permissions.has('menu.projects'))for(const key of work('projects'))permissions.delete(key);
  if(permissions.size||assigned.length)byCompany[cid]={permissions:[...permissions].sort(),scopes};
 }
 return {byCompany};
}
