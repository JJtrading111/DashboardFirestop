import {can,permissionGroups} from './permissions.mjs';
import {dashboardRoles,roleName,hasRouteAccess,hasAccessRestrictions,isAccessOwner,isNavigationAdmin,orderedNavigation} from './model.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const a=esc;
const chief=role=>role==='hoofdbeheerder';
export const userRoleLabel=role=>roleName(role)+(chief(role)?' (alle bedrijven)':role==='bedrijfsbeheerder'?' (eigen bedrijf)':'');
const colors={flameguard:'#6A4CE2',flamestop:'#E0570F',flameseal:'#00A383',firestop:'#257DE0',hestia:'#C2388B'};
const dot=c=>c?'<span class="up-dot" style="--company-color:'+a(colors[c.name.toLowerCase()]||(/^#[0-9a-f]{6}$/i.test(c.color||'')?c.color:'#8B94A1'))+'"></span>':'';
const companyLabel=c=>c?dot(c)+esc(c.name):'<span class="up-muted">Geen bedrijf</span>';
const same=(x,y)=>x.length===y.length&&x.every(v=>y.includes(v));
const ids=(list,companies)=>companies.filter(c=>list.includes(c.id)).map(c=>c.id);
export function savedUserSettings(user,companies){
 const all=companies.map(c=>c.id);
 const visible=chief(user.role)?all:ids(user.visibleCompanyIds??[user.companyId],companies);
 const calc=chief(user.role)?all:ids(user.calcCompanies??[],companies).filter(id=>visible.includes(id));
 return {role:user.role,companyId:user.companyId||'',visible,calc,managed:!!user.rbac};
}
export function summarizeCompanies(selected,companies,visibility=false){
 const names=companies.filter(c=>selected.includes(c.id)).map(c=>c.name);
 if(!names.length)return visibility?'Geen bedrijf zichtbaar':'Geen';
 if(names.length===companies.length)return 'Alle bedrijven';
 if(names.length<=2)return names.join(', ');
 if(names.length===companies.length-1)return 'Alle behalve '+companies.find(c=>!selected.includes(c.id)).name;
 return names.length+' van '+companies.length+' bedrijven';
}
export const userMenuGroups=(u,settings)=>orderedNavigation(settings).map(group=>({...group,visible:u.status==='actief'?group.items.filter(([id])=>hasRouteAccess(u,id)):[]}));
const assigned=(u,role)=>u.role===role||Object.values(u.assignedRoles??{}).some(ids=>ids.includes(role));
const displayName=(c,id)=>c.roleAdmin?.roles.find(role=>role.id===id)?.name||(id==='geen-rol'?'Geen rol':userRoleLabel(id));
const roleNames=(c,u)=>[...new Set(Object.values(u.assignedRoles??{}).flat().concat(u.role))].map(id=>displayName(c,id)).join(', ');
export function filterUsers(users,companies,search,role,context={}){
 const q=search.trim().toLocaleLowerCase('nl');
 return users.filter(u=>(role==='all'||assigned(u,role))&&(!q||[u.name,u.email,roleNames(context,u),companies.find(c=>c.id===u.companyId)?.name].some(s=>String(s??'').toLocaleLowerCase('nl').includes(q))));
}
const disabled=b=>b?' disabled':'';
const pressed=b=>' aria-pressed="'+b+'"';
const button=(label,attrs,kind='')=>'<button type="button" class="up-button '+kind+'" '+attrs+'>'+label+'</button>';
const action=(label,type,u,kind='')=>button(label,'data-action="'+type+'" data-id="'+a(u.id)+'"',kind);
const mark=yes=>'<span class="up-mark '+(yes?'yes':'no')+'" aria-label="'+(yes?'Ja':'Nee')+'">'+(yes?'✓':'–')+'</span>';
const taskNames={aanvragen:'Calculatie aanvragen',calculeren:'Calculeren',verzenden:'Offerte verzenden',gunnen:'Project aanmaken',plannen:'Project plannen',melding:'Budgetmelding afhandelen'};
const hoursLabels={worker:'Medewerker',admin:'Beheerder',planner:'Planner'};
const svg=(d)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>';
const chevron=svg('m9 18 6-6-6-6');
const searchIcon=svg('m21 21-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0');
const plus=svg('M12 5v14M5 12h14');
function choiceButtons(roles,companies,role,companyId,{editable=true,owner=false,invite=false,labels={},inviteCompanies={},allRoles=[],showAll=false,allSelected=false}={}){
 const prefix=invite?'data-invite-choice':'data-up-choice';
 const roleButtons=roles.map(r=>{
  const allowed=inviteCompanies[r];
  const attrs=prefix+'="role" data-value="'+a(r)+'"'+pressed(role===r)+
   (allowed?' data-up-companies="'+a(JSON.stringify(allowed))+'"':'')+(allRoles.includes(r)?' data-up-all':'')+
   disabled(!editable||owner&&!chief(r)||!!allowed&&!allowed.includes(companyId));
  return button(esc(labels[r]||userRoleLabel(r)),attrs,'up-choice');
 });
 const none=button('Geen bedrijf',prefix+'="companyId" data-value=""'+pressed(!companyId)+disabled(!editable||!chief(role)),'up-choice');
 const all=companies.length&&(invite?allRoles.length:showAll)?button('Alle bedrijven',
  prefix+'="allCompanies"'+pressed(allSelected)+disabled(invite?!allRoles.includes(role):!editable||!companyId),'up-choice'):'';
 const singles=companies.map(c=>button(companyLabel(c),prefix+'="companyId" data-value="'+a(c.id)+'"'+pressed(!allSelected&&companyId===c.id)+disabled(!editable),'up-choice'));
 return '<div class="up-field"><div class="up-field-label">Rol</div><div class="up-choices up-roles" role="group" aria-label="Rol">'+roleButtons.join('')+'</div></div>'+
  '<div class="up-field"><div class="up-field-label">Bedrijf</div><div class="up-choices up-company-choices" role="group" aria-label="Bedrijf">'+none+all+singles.join('')+'</div></div>';
}
const chiefHelp='Een beheerder met toegang tot alle bedrijven kan ook zonder bedrijfskoppeling werken.';
export function invitationAccessFields(roles,companies,role,companyId,labels={},inviteCompanies={},allRoles=[]){
 return '<div class="up-invite" data-up-invite><input type="hidden" name="role" value="'+a(role)+'"><input type="hidden" name="companyId" value="'+a(companyId)+'">'+
  '<input type="hidden" name="allCompanies" value="false"><div data-up-invite-choices>'+
  choiceButtons(roles,companies,role,companyId,{invite:true,labels,inviteCompanies,allRoles})+
  '</div><p class="up-help" data-up-invite-help aria-live="polite"'+(!chief(role)?' hidden':'')+'>'+chiefHelp+'</p></div>';
}
export function handleInvitationChoice(target){
 const el=target.closest('[data-invite-choice]');if(!el||el.disabled)return false;
 const root=el.closest('[data-up-invite]'),role=root.querySelector('[name="role"]'),company=root.querySelector('[name="companyId"]');
 const scope=root.querySelector('[name="allCompanies"]'),all=root.querySelector('[data-invite-choice="allCompanies"]');
 const companies=[...root.querySelectorAll('[data-invite-choice="companyId"]')],none=companies.find(b=>!b.dataset.value);
 const roles=[...root.querySelectorAll('[data-invite-choice="role"]')];
 if(el===all)scope.value='true';
 else if(el.dataset.inviteChoice==='role')role.value=el.dataset.value;
 else{company.value=el.dataset.value;scope.value='false';}
 const every=scope.value==='true';
 // De laatste afzonderlijke keuze blijft het hoofdbedrijf voor onder meer urenregistratie.
 if(!company.value&&(every||!chief(role.value)))company.value=companies.find(b=>b.dataset.value)?.dataset.value||'';
 for(const b of roles)b.disabled=every?!b.hasAttribute('data-up-all'):
  !!b.dataset.upCompanies&&!JSON.parse(b.dataset.upCompanies).includes(company.value);
 if(roles.some(b=>b.disabled&&b.dataset.value===role.value))role.value=roles.find(b=>!b.disabled)?.dataset.value||'';
 none.disabled=!chief(role.value);
 for(const b of roles)b.setAttribute('aria-pressed',String(b.dataset.value===role.value));
 for(const b of companies)b.setAttribute('aria-pressed',String(!every&&b.dataset.value===company.value));
 if(all){
  all.disabled=!roles.some(b=>b.dataset.value===role.value&&b.hasAttribute('data-up-all'));
  all.setAttribute('aria-pressed',String(every));
 }
 const help=root.querySelector('[data-up-invite-help]');
 help.hidden=!every&&!chief(role.value);
 const primary=companies.find(b=>b.dataset.value===company.value);
 help.textContent=every?'Deze rol geldt bij alle huidige bedrijven. '+primary.textContent.trim()+' is het hoofdbedrijf.':chiefHelp;
 return true;
}
// Save only changed fields; after an account update the server supplies the new defaults.
export async function persistUserSettings({id,desired,stored,mutate,readSaved}){
 const next=desired;
 if(next.role!==stored.role||next.companyId!==stored.companyId){
  await mutate('user.update',{userId:id,role:next.role,companyId:next.companyId,
   ...(next.allCompanies?{allCompanies:true,companyIds:next.visible}:{})});
  const fresh=readSaved();
  if(fresh.managed)return fresh;
  if(!next.explicitVisible)next.visible=[...fresh.visible];
  if(!next.explicitCalc)next.calc=fresh.calc.filter(cid=>next.visible.includes(cid));
 }
 if(!chief(next.role)&&!same(next.visible,readSaved().visible))
  await mutate('user.visible-companies',{userId:id,companies:next.visible});
 if(!chief(next.role)&&!same(next.calc,readSaved().calc))
  await mutate('user.calc-companies',{userId:id,companies:next.calc});
 return next;
}
export function createUsersPage({getContext,mutate,render}){
 let viewer='',search='',filter='all',openId='',draft=null,busy=false,message='',error='',pending=null;
 const context=()=>getContext();
 function sync(){
  const c=context();
  if(viewer!==c.viewer.id){viewer=c.viewer.id;search='';filter='all';openId='';draft=null;pending=null;message='';error='';busy=false;}
  if(openId&&!c.users.some(u=>u.id===openId)){openId='';draft=null;pending=null;}
  return c;
 }
 const current=c=>c.users.find(u=>u.id===openId);
 const base=c=>current(c)?savedUserSettings(current(c),c.companies):null;
 const dirty=c=>{const b=base(c);return !!draft&&draft.touched&&!!b&&(draft.role!==b.role||draft.companyId!==b.companyId||!same(draft.visible,b.visible)||!same(draft.calc,b.calc));};
 const editability=(c,u)=>c.canManageRole(u);
 const canEditCompanies=(c,u)=>!u.rbac&&c.admin&&!chief(draft?.role||u.role);
 const canChooseAll=(c,u)=>canEditCompanies(c,u)&&editability(c,u)&&u.id!==c.viewer.id&&c.companies.length>0;
 const allSelected=(c,u)=>canChooseAll(c,u)&&draft.visible.includes(draft.companyId)&&c.companies.every(co=>draft.visible.includes(co.id));
 const switchingToManaged=(c,u)=>!u.rbac&&draft.role!==u.role&&c.roleAdmin?.roles.some(r=>r.id===draft.role&&r.managed);
 const calcEditable=(c,u)=>canEditCompanies(c,u)&&u.status==='actief'&&(!['administratie','zzp','inspecteur'].includes(draft.role)||hasRouteAccess({...u,role:draft.role,...(draft.role!==u.role?{menuAccess:undefined,sectionAccess:undefined}:{})},'calculator'));
 const reset=c=>{const b=base(c);draft=b?{...b,visible:[...b.visible],calc:[...b.calc],explicitVisible:false,explicitCalc:false,touched:false}:null;error='';message='';};
 const canSee=(c,u)=>u.id===c.viewer.id||c.admin;
 function summary(c,u,type){
  if(!canSee(c,u))return '<span class="up-muted">—</span>';
  const list=savedUserSettings(u,c.companies)[type],text=summarizeCompanies(list,c.companies,type==='visible');
  return '<span class="'+(!list.length?(type==='visible'?'up-badge up-warning':'up-muted'):'')+'" title="'+a(text)+'">'+esc(text)+'</span>';
 }
 function menuSummary(c,u){
  if(!canSee(c,u))return '—';
  const gs=userMenuGroups(u,c.settings),n=gs.filter(g=>g.visible.length).length;
  return n===gs.length?'Alles':n+' van '+gs.length;
 }
 function menuBox(c,u){
  const groups=userMenuGroups(u,c.settings),n=groups.filter(g=>g.visible.length).length;
  return '<section class="up-box"><div class="up-box-head"><h2>Kan zien in het menu</h2>'+(canSee(c,u)?'<span>'+ (n===groups.length?'Alle '+n:n+' van '+groups.length)+' onderdelen</span>':'')+'</div>'+
  (canSee(c,u)?'<div class="up-menu-grid">'+groups.map(g=>{const yes=g.visible.length>0,sub=!g.directRoute&&g.items.length>1,detail=!yes?'Verborgen':!sub?'Zichtbaar':g.visible.length===g.items.length?'Alle onderdelen':g.visible.map(([,name])=>name).join(', ');return '<div class="up-menu-item '+(!yes?'up-muted':'')+'">'+mark(yes)+'<div><strong>'+esc(g.title)+'</strong><small>'+esc(detail)+'</small></div>'+(sub?'<small>'+g.visible.length+' van '+g.items.length+'</small>':'')+'</div>';}).join('')+'</div>':'<p class="up-muted">Rechten alleen zichtbaar voor de hoofdbeheerder.</p>')+
  (c.canManageMenu(u)?'<div class="up-menu-action">'+action('Menutoegang wijzigen','edit-access',u)+'<span class="up-help">Opent Instellingen, onderdeel Toegang per gebruiker.</span></div>':'')+'</section>';
 }
 function rightsBox(c,u){
  if(u.rbac){
   const groups=permissionGroups([]).filter(g=>g.id!=='menu');
   return '<section class="up-box"><div class="up-box-head"><h2>Mag doen</h2></div>'+c.companies.filter(co=>u.rbac.byCompany[co.id]).map(co=>{
    const granted=groups.map(g=>[g.label,g.items.filter(i=>can(u,i.key,co.id)).map(i=>i.label)]).filter(([,items])=>items.length);
    return '<details class="up-granted"><summary>'+companyLabel(co)+' · '+granted.reduce((n,[,items])=>n+items.length,0)+' rechten</summary>'+granted.map(([label,items])=>'<p><strong>'+esc(label)+'</strong><br>'+esc(items.join(', '))+'</p>').join('')+'</details>';
   }).join('')+'</section>';
  }
  const active=u.status==='actief',hoursRole=active&&(isAccessOwner(u)?'admin':u.urenRole),hours=hoursRole&&hasRouteAccess(u,'uren');
  const items=[['Leads opvolgen en notities vastleggen',active&&hasRouteAccess(u,'leads')],['Gebruikers uitnodigen',active&&hasRouteAccess(u,'team')&&['hoofdbeheerder','bedrijfsbeheerder'].includes(u.role)&&!hasAccessRestrictions(u)],['Menutoegang beheren',active&&isNavigationAdmin(u)&&hasRouteAccess(u,'settings')],['Uren beheren',hours&&(isAccessOwner(u)||u.urenRole==='admin')],[hoursRole?'Urenrol: '+(hoursLabels[hoursRole]||hoursRole):'Geen urenrol',!!hoursRole]];
  return '<section class="up-box"><div class="up-box-head"><h2>Mag doen</h2><span>Volgt uit de rol en de bedrijven</span></div>'+
  (canSee(c,u)?'<h3>Algemene rechten</h3><div class="up-rights-grid">'+items.map(([label,yes])=>'<div class="up-right-item '+(!yes?'up-muted':'')+'">'+mark(yes)+esc(label)+'</div>').join('')+'</div><h3>Rechten per bedrijf</h3><div class="up-rights-scroll"><table class="up-rights-table"><thead><tr><th>Bedrijf</th>'+Object.values(taskNames).map(t=>'<th scope="col">'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+c.companies.map(co=>{const tasks=active?u.steelPermissions?.find(e=>e.company===co.name)?.tasks||[]:[];return '<tr><th scope="row">'+companyLabel(co)+'</th>'+Object.keys(taskNames).map(k=>'<td>'+mark(tasks.includes(k))+'</td>').join('')+'</tr>';}).join('')+'</tbody></table></div>':'<p class="up-muted">Rechten alleen zichtbaar voor de hoofdbeheerder.</p>')+
  (dirty(c)?'<p class="up-notice">Rol of bedrijven gewijzigd: dit overzicht wordt na het opslaan bijgewerkt.</p>':'')+'</section>';
 }
 function companiesBox(c,u){
  if(switchingToManaged(c,u)){
   const where=allSelected(c,u)?'alle huidige bedrijven':esc(c.companies.find(co=>co.id===draft.companyId)?.name||'het hoofdbedrijf');
   return '<section class="up-box"><div class="up-box-head"><h2>Bedrijven</h2></div><p>De nieuwe rol geldt voor '+where+' en bepaalt ook de calculatierechten.</p><p class="up-help">Na het opslaan kun je per bedrijf rollen en persoonlijke uitzonderingen aanpassen.</p></section>';
  }
  const all=chief(draft.role),editable=canEditCompanies(c,u);
  return '<section class="up-box"><div class="up-box-head"><h2>Bedrijven</h2>'+(canSee(c,u)?'<span>'+draft.visible.length+' zichtbaar · '+draft.calc.length+' calculeren</span>':'')+'</div>'+
  (!canSee(c,u)?'<p class="up-muted">Bedrijfstoegang alleen zichtbaar voor de hoofdbeheerder.</p>':'<table class="up-companies-table"><thead><tr><th>Bedrijf</th><th scope="col">Zichtbaar</th><th scope="col">Calculeren</th></tr></thead><tbody>'+c.companies.map(co=>'<tr><th scope="row">'+companyLabel(co)+'</th>'+['visible','calc'].map(k=>{const checked=draft[k].includes(co.id),off=busy||!editable||k==='calc'&&(!calcEditable(c,u)||!draft.visible.includes(co.id));return '<td><label class="up-check"><input type="checkbox" data-up-check="'+k+'" value="'+a(co.id)+'" aria-label="'+a(k==='visible'?co.name+' zichtbaar':'Calculeren voor '+co.name)+'"'+(checked?' checked':'')+disabled(off)+'><span aria-hidden="true">✓</span></label></td>';}).join('')+'</tr>').join('')+'</tbody></table><p class="up-help">'+(u.rbac?'Deze keuzes volgen uit rollen en persoonlijke uitzonderingen.':all?'Een beheerder van alle bedrijven ziet alle bedrijven en calculeert voor alle bedrijven. Dit volgt uit de rol.':'Zichtbaar: de bedrijven die de gebruiker samen ziet. Calculeren: voor deze bedrijven maakt de gebruiker calculaties en ziet hij de calculaties en offertes.')+'</p>')+'</section>';
 }
 function rolesBox(c,u,editable){
  const list=u.assignedRoles?c.companies.map(co=>u.assignedRoles[co.id]?.length?'<p>'+companyLabel(co)+' · '+esc(u.assignedRoles[co.id].map(r=>displayName(c,r)).join(', '))+'</p>':'').join(''):'';
  const assign=c.roleAdmin?.canAssign&&!chief(u.role)&&u.id!==c.viewer.id;
  const actions=(assign?action('Rollen en uitzonderingen','role-assign',u,'up-primary'):'')+
   (assign&&c.roleAdmin.canAssignAll&&(u.rbac||!c.admin)?action('Alle bedrijven','role-assign-all',u):'')+
   (c.roleAdmin?.canPreview&&u.status==='actief'?action('Bekijken als gebruiker','role-preview',u):'');
  const primary=c.companies.find(co=>co.id===draft.companyId);
  const buttons=actions?'<div class="up-menu-action">'+actions+'</div>':'';
  if(u.rbac)return '<p class="up-help">Hoofdbedrijf · '+companyLabel(primary)+'</p>'+list+'<p class="up-help">'+(u.exceptionsCount||0)+' persoonlijke uitzonderingen</p>'+buttons;
  const every=allSelected(c,u);
  const controls=choiceButtons(dashboardRoles.filter(id=>!c.roleAdmin||c.roleAdmin.roles.some(r=>r.id===id)),c.companies,draft.role,draft.companyId,{
   editable,owner:isAccessOwner(u),labels:Object.fromEntries((c.roleAdmin?.roles??[]).map(r=>[r.id,r.name])),
   showAll:canChooseAll(c,u),allSelected:every
  });
  const help=every?'<p class="up-help">'+esc(primary?.name)+' is het hoofdbedrijf.'+(switchingToManaged(c,u)?'':' Alle huidige bedrijven zijn zichtbaar. Calculatierechten stel je apart in.')+'</p>':'';
  return controls+help+buttons;
 }
 function panel(c,u){
  const changed=dirty(c),roleEditable=editability(c,u);
  const info=draft.companyId!==(u.companyId||'')?'Bij overplaatsing blijven notities, afspraken en resultaten bij het oorspronkelijke bedrijf.':chief(draft.role)?'Een beheerder met toegang tot alle bedrijven kan ook zonder bedrijfskoppeling werken.':'';
  const counts=c.documentSummaries?.[u.id];
  return '<div class="up-expanded" id="up-panel-'+a(u.id)+'"><div class="up-detail-grid up-detail-first"><section class="up-box"><div class="up-box-head"><h2>Rol en bedrijf</h2></div>'+rolesBox(c,u,roleEditable&&!busy)+(info?'<p class="up-help">'+info+'</p>':'')+(!chief(draft.role)&&!draft.companyId?'<p class="up-notice">Kies een bedrijf voor deze rol.</p>':'')+'</section>'+companiesBox(c,u)+'</div><div class="up-detail-grid up-detail-second">'+menuBox(c,u)+rightsBox(c,u)+'</div>'+
  '<div class="up-footer"><div class="up-footer-actions">'+(c.canDossier(u)?action('Dossier openen','user-dossier',u):'')+(counts?.expired?'<span class="up-badge up-expired">'+counts.expired+' verlopen</span>':'')+(counts?.expiring?'<span class="up-badge up-warning">'+counts.expiring+' verloopt binnenkort</span>':'')+(c.canReset(u)?action('Tijdelijk wachtwoord','temporary-password',u):'')+(c.canDelete(u)?action('Verwijderen','delete-user',u,'up-danger'):'')+'</div><div class="up-footer-actions"><span class="up-save-status '+(error||changed?'up-unsaved':'up-saved')+'" role="status">'+esc(error||(busy?'Opslaan…':changed?'Nog niet opgeslagen':message))+'</span>'+button('Ongedaan maken','data-up-action="undo"'+disabled(!changed||busy))+button(busy?'Opslaan…':'Wijzigingen opslaan','data-up-action="save"'+disabled(!changed||busy),'up-primary')+'</div></div></div>';
 }
 function rows(c){
  const selected=filterUsers(c.users,c.companies,search,filter,c);
  if(!selected.length)return '<p class="up-empty">'+(filter!=='all'&&!c.users.some(u=>u.role===filter)?'Er zijn nog geen gebruikers met de rol '+esc(displayName(c,filter))+'.':'Geen gebruikers gevonden voor deze zoekopdracht.')+'</p>';
  return selected.map((u,i)=>{const expanded=openId===u.id;
   return '<div class="up-user-row '+(i%2?'up-alt':'')+(expanded?' up-open':'')+'"><button type="button" class="up-row" data-up-open="'+a(u.id)+'" aria-expanded="'+expanded+'" aria-label="'+a((expanded?'Sluit':'Open')+' de gegevens van '+u.name)+'"'+(expanded?' aria-controls="up-panel-'+a(u.id)+'"':'')+'><span class="up-user"><span><strong>'+esc(u.name)+'</strong>'+(u.id===c.viewer.id?' <span class="up-badge up-you">Jij</span>':'')+'</span><small>'+esc(u.email)+'</small></span><span class="up-role-label '+(chief(u.role)?'up-chief':u.role==='bedrijfsbeheerder'?'up-own-admin':'')+'">'+esc(roleNames(c,u))+'</span><span class="up-company">'+companyLabel(c.companies.find(co=>co.id===u.companyId))+'</span><span>'+summary(c,u,'visible')+'</span><span>'+summary(c,u,'calc')+'</span><span>'+menuSummary(c,u)+'</span><span class="up-badge '+(u.status==='actief'?'up-active':'up-warning')+'">'+(u.status==='actief'?'Actief':'Uitgenodigd')+'</span><span class="up-chevron">'+chevron+'</span></button>'+(expanded&&draft?panel(c,u):'')+'</div>';
  }).join('');
 }
 function count(c){const n=filterUsers(c.users,c.companies,search,filter,c).length;return (filter==='all'&&!search.trim()?n:n+' van '+c.users.length)+(c.users.length===1?' gebruiker':' gebruikers');}
 function warning(){return pending?'<div class="up-confirm-backdrop"><section class="up-confirm" role="dialog" aria-modal="true" aria-labelledby="up-confirm-title"><h2 id="up-confirm-title">Niet-opgeslagen wijzigingen</h2><p>Wil je de wijzigingen opslaan voordat je verdergaat?</p><div>'+button('Annuleren','data-up-action="cancel-switch"')+button('Niet opslaan','data-up-action="discard-switch"')+button('Opslaan','data-up-action="save-switch"','up-primary')+'</div></section></div>':'';}
 function html(){
  const c=sync();if(openId&&!draft)reset(c);if(draft&&!dirty(c)&&!busy&&!error){const saved=message;reset(c);message=saved;}
  return '<div class="up-page" data-users-page><header class="up-heading"><div><p class="up-crumb">Beheer / Gebruikers</p><h1>Gebruikers en ZZP’ers</h1><p>Klik op een gebruiker om de rol, de bedrijven en de rechten te bekijken en te wijzigen.</p></div>'+(c.canInvite?button(plus+' Gebruiker uitnodigen','data-action="invite"','up-primary'):'')+'</header><section class="up-filters"><div class="up-filter-line"><label class="up-search">'+searchIcon+'<input type="search" data-up-search aria-label="Zoek op naam, e-mailadres, rol of bedrijf" placeholder="Zoek op naam, e-mailadres, rol of bedrijf" value="'+a(search)+'"></label><span data-up-count role="status">'+count(c)+'</span></div><div class="up-filter-roles"><strong>Rol</strong>'+['all',...(c.roleAdmin?.roles.map(r=>r.id)??dashboardRoles)].map(r=>button(esc(r==='all'?'Alle':displayName(c,r))+' <span>'+ (r==='all'?c.users.length:c.users.filter(u=>assigned(u,r)).length)+'</span>','data-up-filter="'+r+'"'+pressed(filter===r),'up-filter-choice')).join('')+'</div></section><section class="up-table"><div class="up-table-inner"><div class="up-column-head" aria-hidden="true">'+['Gebruiker','Rol','Bedrijf','Ziet bedrijven','Calculeert voor','Menu','Status',''].map(h=>'<span>'+h+'</span>').join('')+'</div><div data-up-rows>'+rows(c)+'</div></div></section><div data-up-warning>'+warning()+'</div></div>';
 }
 function repaint({focus}={}){
  const root=document.querySelector('[data-users-page]');if(!root)return;
  const c=sync();root.querySelector('[data-up-count]').textContent=count(c);
  root.querySelector('[data-up-rows]').innerHTML=rows(c);
  root.querySelector('[data-up-warning]').innerHTML=warning();
  for(const b of root.querySelectorAll('[data-up-filter]'))b.setAttribute('aria-pressed',String(b.dataset.upFilter===filter));
  if(focus)root.querySelector(focus)?.focus({preventScroll:true});
  if(pending){root.querySelector('[data-up-action="cancel-switch"]')?.focus();root.querySelector('.up-confirm').addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();pending=null;repaint();return;}if(e.key==='Tab'){const bs=[...e.currentTarget.querySelectorAll('button')];if(e.shiftKey&&document.activeElement===bs[0]){e.preventDefault();bs.at(-1).focus();}else if(!e.shiftKey&&document.activeElement===bs.at(-1)){e.preventDefault();bs[0].focus();}}});}
 }
 function chooseOpen(id){const c=sync();openId=id===openId?'':id;reset(c);pending=null;repaint({focus:'[data-up-open="'+CSS.escape(id)+'"]'});}
 function requestSwitch(next){const c=sync();if(busy)return;if(dirty(c)){pending=next;repaint();}else next();}
 function roleOrCompany(c,u,field,value){
  if(!editability(c,u)||busy)return;
  if(field==='allCompanies'){
   if(!canChooseAll(c,u)||!draft.companyId)return;
   draft.visible=c.companies.map(co=>co.id);
   draft.explicitVisible=true;draft.touched=true;message='';error='';
   return;
  }
  if(field==='role'&&!dashboardRoles.includes(value)||field==='companyId'&&value&&!c.companies.some(co=>co.id===value))return;
  const single=field==='companyId'&&value&&allSelected(c,u);
  if(draft[field]===value&&!single)return;
  if(single){draft.visible=[value];draft.explicitVisible=true;}
  const wasChief=chief(draft.role),b=base(c);draft[field]=value;
  if(chief(draft.role)){draft.visible=c.companies.map(co=>co.id);draft.calc=[...draft.visible];draft.explicitVisible=false;draft.explicitCalc=false;}
  else {
   if(wasChief){draft.visible=chief(b.role)?[draft.companyId].filter(Boolean):[...b.visible];draft.explicitVisible=false;draft.explicitCalc=false;}
   else if(!draft.explicitVisible&&!Array.isArray(u.visibleCompanyIds))draft.visible=[draft.companyId].filter(Boolean);
   if(!draft.explicitCalc)draft.calc=draft.role===b.role&&draft.companyId===b.companyId?[...b.calc]:[draft.companyId].filter(Boolean);
   draft.calc=draft.calc.filter(id=>draft.visible.includes(id));
  }
  draft.touched=true;message='';error='';
 }
 async function save(){
  let c=sync(),u=current(c);if(!u||!dirty(c)||busy)return false;
  if(!chief(draft.role)&&!draft.companyId){error='Kies een bedrijf voor deze rol.';repaint();return false;}
  busy=true;error='';message='';repaint();
  const next={...draft,visible:[...draft.visible],calc:[...draft.calc],allCompanies:allSelected(c,u)},original=base(c),id=u.id;
  try{
   await persistUserSettings({id,desired:next,stored:original,mutate,readSaved:()=>{c=sync();const b=base(c);if(!b)throw Error('Deze gebruiker is niet meer beschikbaar.');return b;}});
   c=sync();
   reset(c);message='Opgeslagen';
   const updated=current(c);if(updated&&filter!=='all'&&updated.role!==filter)filter=updated.role;
   if(updated&&!filterUsers([updated],c.companies,search,filter).length)search='';
   return true;
  }catch(e){draft=next;error=e.message||'Opslaan is niet gelukt.';return false;}
  finally{busy=false;render();}
 }
 function onInput(e){if(!e.target.matches('[data-up-search]'))return;search=e.target.value;repaint();}
 function onChange(e){
  const el=e.target;if(!el.matches('[data-up-check]'))return;
  const c=sync(),u=current(c);if(!u||busy||!canEditCompanies(c,u))return;
  const k=el.dataset.upCheck,id=el.value;
  if(k==='calc'&&(!calcEditable(c,u)||!draft.visible.includes(id)))return;
  draft[k]=ids(el.checked?[...draft[k],id]:draft[k].filter(v=>v!==id),c.companies);
  if(k==='visible'){draft.explicitVisible=true;draft.calc=draft.calc.filter(v=>draft.visible.includes(v));}
  else draft.explicitCalc=true;
  draft.touched=true;error='';message='';repaint({focus:'[data-up-check="'+k+'"][value="'+CSS.escape(id)+'"]'});
 }
 function onClick(e){
  const el=e.target.closest('button');if(!el||el.disabled)return;
  if(handleInvitationChoice(el)){e.preventDefault();return;}
  if(!el.closest('[data-users-page]'))return;
  if(el.dataset.upFilter){filter=el.dataset.upFilter;repaint();return;}
  if(el.dataset.upOpen){requestSwitch(()=>chooseOpen(el.dataset.upOpen));return;}
  const c=sync(),u=current(c);
  if(el.dataset.upChoice&&u){const field=el.dataset.upChoice,value=el.dataset.value;roleOrCompany(c,u,field,value);repaint({focus:'[data-up-choice="'+field+'"]'+(value===undefined?'':'[data-value="'+CSS.escape(value)+'"]')});return;}
  if(el.dataset.upAction){switch(el.dataset.upAction){
   case'undo':reset(c);repaint();break;
   case'save':void save();break;
   case'cancel-switch':pending=null;repaint({focus:'[data-up-open="'+CSS.escape(openId)+'"]'});break;
   case'discard-switch':{const next=pending;pending=null;reset(c);next?.();break;}
   case'save-switch':{const next=pending;pending=null;void save().then(ok=>{if(ok)next?.();});break;}
  }}
 }
 return {html,onInput,onChange,onClick,isEditing:()=>!!pending||busy||!!draft&&!!viewer&&dirty(context()),reset:()=>{viewer='';search='';filter='all';draft=null;openId='';pending=null;message='';error='';busy=false;},save};
}
