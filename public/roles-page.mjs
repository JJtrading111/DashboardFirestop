import {navigationSections} from './model.mjs';
import {resolveRoles} from './role-resolver.mjs';

const escape = value => String(value ?? '').replace(/[&<>"']/g, ch =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[ch]);
const color = value => /^#[0-9a-f]{6}$/i.test(value) ? value : '#2556CB';
const selected = yes => yes ? ' selected' : '';
const disabled = yes => yes ? ' disabled' : '';
const checked = yes => yes ? ' checked' : '';
const attr = (name, value) => ' data-rp-' + name + '="' + escape(value) + '"';
const plural = (n, one, many=one+'s') => n+' '+(n===1?one:many);
const lower = value => String(value || '').toLocaleLowerCase('nl');
const match = (query, ...values) => !query.trim() || values.some(v => lower(v).includes(lower(query.trim())));
const dot = role => `<i class="rp-dot" style="--rp-color:${color(role.color)}" aria-hidden="true"></i>`;
const icon = name => {
  const paths = {
    add:'M12 5v14M5 12h14', search:'m21 21-4.3-4.3M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
    close:'m6 6 12 12M6 18 18 6', edit:'M16 4l4 4M4 20l5-1L21 7a2.8 2.8 0 0 0-4-4L5 15z',
    copy:'M9 9h12v12H9zM5 15H3V3h12v2', people:'M7 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM1 20a6 6 0 0 1 12 0M15 5a4 4 0 0 1 0 7m1 3a6 6 0 0 1 6 5',
    preview:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2',
    grid:'M3 3h18v18H3zM3 9h18M3 15h18M10 3v18M16 3v18', list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
    history:'M3 4v6h6M3 10a9 9 0 1 1 2 8M12 7v5l3 2'
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
};
const button = (action, label, {id, kind='', glyph='', title='', off=false, extra=''}={}) =>
  `<button type="button" class="up-button ${kind}"${attr('act',action)}${id==null?'':attr('id',id)}${title?' title="'+escape(title)+'" aria-label="'+escape(title)+'"':''}${extra}${disabled(off)}>${glyph?icon(glyph):''}${escape(label)}</button>`;
const option = (id,name,value) => `<option value="${escape(id)}"${selected(id===value)}>${escape(name)}</option>`;
const search = (id, label, value) => `<label class="up-search">${icon('search')}<input type="search"${attr('query',id)} aria-label="${escape(label)}" placeholder="${escape(label)}" value="${escape(value)}"></label>`;
const time = at => {
  const date = new Date(at);
  return Number.isNaN(date.valueOf()) ? '' : date.toLocaleString('nl-NL',{dateStyle:'long',timeStyle:'short',timeZone:'Europe/Amsterdam'});
};
const notice = text => `<p class="up-notice">${escape(text)}</p>`;
const empty = text => `<p class="up-empty">${escape(text)}</p>`;
const dots = (roles, ids) => ids.map(id=>roles.find(r=>r.id===id)).filter(Boolean)
  .map(role=>`<span class="rp-tag">${dot(role)}${escape(role.name)}</span>`).join('');
const roleIds = user => [...new Set(Object.values(user.assignments || {}).flat())];
const exceptions = user => Object.values(user.exceptions || {}).reduce((n,flags)=>n+Object.keys(flags).length,0);
const names = (kind, list) => list.length ? `<details class="rp-block"><summary>${escape(kind)} <span>${list.length}</span></summary><p>${list.map(escape).join(', ')}</p></details>` : '';
const changes = list => list?.length ? '<ul class="rp-changes">'+list.map(change=>`<li>${escape(change)}</li>`).join('')+'</ul>' : '';

function menuGroups(groups) {
  const items = groups.find(g=>g.id==='menu')?.items || [];
  const remaining = new Set(items);
  const sections = navigationSections.map(group=>{
    const keys = new Set(group.items.map(([route])=>'menu.'+route));
    const included = items.filter(item=>keys.has(item.key));
    included.forEach(item=>remaining.delete(item));
    return {id:'menu-'+group.key,label:group.title,items:included};
  });
  if(remaining.size)sections.push({id:'menu-other',label:'Overige onderdelen',items:[...remaining]});
  return sections.filter(s=>s.items.length);
}
function emptyRole(areas) {
  return {name:'',description:'',color:'#245de4',archived:false,permissions:[],scopes:Object.fromEntries(areas.map(a=>[a.id,'selected']))};
}
function cloneRole(role) {
  return {name:'Kopie van '+role.name,description:role.description,color:color(role.color),
    archived:false,permissions:[...role.permissions],scopes:{...role.scopes}};
}
function setPermission(role, key, enabled) {
  const keys=new Set(role.permissions);
  if(enabled)keys.add(key);
  else keys.delete(key);
  role.permissions=[...keys];
}
function roleMembers(users, roleId) {
  return roleId ? users.filter(u=>roleIds(u).includes(roleId)||u.role===roleId&&!roleIds(u).length) : [];
}

export function createRolesPage({request,refresh,openPreview,notify=()=>{}}) {
  let data, page, loading, failure, view, queries, listFilter, matrixGroup, matrixEdits, dialog, confirm, busy, error, generation=0, focusReturn;
  let menus, tasks, allowed;
  function reset(){
    generation++;
    data=null;page=null;loading=null;failure='';view='list';queries={list:'',matrix:'',users:'',actions:'',exceptions:''};
    listFilter='active';matrixGroup='';matrixEdits=new Map();dialog=null;confirm=null;busy=false;error='';focusReturn=null;
  }
  reset();
  function install(result) {
    data=result;
    menus=menuGroups(data.groups);
    tasks=data.groups.filter(g=>g.id!=='menu');
    allowed=new Set(data.allowed);
  }
  async function load(){
    if(loading)return loading;
    const token=++generation;
    failure='';
    loading=(async()=>{
      try{
        const result=await request({action:'list'});
        if(generation===token)install(result);
      }catch(e){if(generation===token){data=null;failure=e.message||'Rollen laden is niet gelukt.';}}
      finally{if(generation===token){loading=null;refresh();}}
    })();
    return loading;
  }
  const roleById = id => data.roles.find(r=>r.id===id);
  const userById = id => data.users.find(u=>u.id===id);
  const withinRights = role => data.canPreview || role.permissions.every(k=>allowed.has(k));
  const editable = role => data.canManage && !role.protected && withinRights(role) &&
    (data.canPreview || !role.id || !roleIds(userById(data.actorId)||{}).includes(role.id));
  const isEditing = () => !!dialog || !!confirm || busy || matrixEdits.size>0;
  const changed = () => dialog && dialog.base!==JSON.stringify(dialog.draft);
  const active = () => data.roles.filter(r=>!r.archived);
  const groups = () => [...menus,...tasks];
  const draftRole = id => matrixEdits.get(id)||roleById(id);
  const inDialog = () => !!dialog || !!confirm;
  function heading(){
    const views=[['list','Rollen','list'],['matrix','Rechtenmatrix','grid'],['users','Gebruikers','people']];
    if(data.canPreview||data.canManage||data.history.length)views.push(['history','Geschiedenis','history']);
    return `<header class="up-heading"><div><p class="up-crumb">Beheer / Gebruikersrollen</p><h1>Gebruikersrollen</h1>
      <p>Stel per rol in wat iemand ziet en mag doen. Koppel de rollen per bedrijf aan gebruikers.</p></div>
      ${data.canManage?button('create','Nieuwe gebruikersrol',{kind:'up-primary',glyph:'add'}):''}</header>
      <nav class="rp-tabs" aria-label="Onderdelen gebruikersrollen">${views.map(([key,label,glyph])=>
        button('view',label,{id:key,glyph,extra:' aria-pressed="'+(view===key)+'"'})).join('')}</nav>`;
  }
  function listView() {
    const rows=data.roles.filter(r=>(listFilter==='all'||r.archived===(listFilter==='archived'))&&match(queries.list,r.name,r.description));
    return `<div class="rp-toolbar">${search('list','Zoek op rol of omschrijving',queries.list)}
      <select aria-label="Status van de rol" data-rp-filter="list">${option('active','Actieve rollen',listFilter)}${option('archived','Archief',listFilter)}${option('all','Alle rollen',listFilter)}</select>
      <span class="rp-count" role="status">${plural(rows.length,'rol','rollen')}</span></div>
      ${rows.length?`<div class="rp-directory"><div class="rp-columns" aria-hidden="true"><span>Gebruikersrol</span><span>Gebruikers</span><span>Type</span><span>Acties</span></div>
      ${rows.map(role=>{
        const count=roleMembers(data.users,role.id).length;
        const id=role.id, edit=editable(role);
        return `<div class="rp-row">
          <div class="rp-name">${dot(role)}<div><strong>${escape(role.name)}</strong>${role.archived?' <span class="up-badge up-warning">Inactief</span>':''}
          <small>${escape(role.description || plural(role.permissions.length,'recht','rechten'))}</small></div></div>
          <div>${button('members',String(count),{id,kind:'rp-link',glyph:'people',title:'Bekijk gebruikers van '+role.name})}</div>
          <div><span class="rp-type">${role.protected?icon('lock')+'Beschermd':role.system?'Standaard':'Eigen rol'}</span></div>
          <div class="rp-actions">${button('edit',edit?'Bewerken':'Bekijken',{id,kind:'rp-small',glyph:edit?'edit':'preview',title:(edit?'Bewerk ':'Bekijk ')+role.name})}
          ${data.canManage&&!role.protected&&withinRights(role)?button('duplicate','',{id,glyph:'copy',kind:'rp-small',title:'Dupliceer '+role.name}):''}</div></div>`;
      }).join('')}</div>`:empty('Geen rollen gevonden.')}`;
  }
  function matrixView(){
    const roles=active().map(role=>draftRole(role.id));
    const matches=groups().filter(g=>!matrixGroup||matrixGroup===g.id)
      .map(g=>({...g,items:g.items.filter(i=>match(queries.matrix,i.label,g.label))})).filter(g=>g.items.length);
    return `<div class="rp-toolbar">${search('matrix','Zoek een bevoegdheid',queries.matrix)}
      <select aria-label="Filter op onderdeel" data-rp-filter="matrix">${option('','Alle onderdelen',matrixGroup)}${groups().map(g=>option(g.id,(g.id.startsWith('menu-')?'Menu · ':'')+g.label,matrixGroup)).join('')}</select>
      ${data.canManage?`<div class="rp-actions">${matrixEdits.size?button('undo-matrix','Ongedaan maken'):''}${button('save-matrix','Wijzigingen bekijken',{off:!matrixEdits.size,kind:'up-primary'})}</div>`:''}</div>
      ${matrixEdits.size?notice(plural(matrixEdits.size,'rol','rollen')+' gewijzigd. Controleer de gevolgen voordat je opslaat.'):''}
      ${matches.length&&roles.length?`<div class="rp-matrix" tabindex="0" role="region" aria-label="Rechten per actieve rol"><table><thead><tr>
      <th scope="col">Bevoegdheid</th>${roles.map(role=>`<th scope="col">${dot(role)}${escape(role.name)}</th>`).join('')}</tr></thead>
      ${matches.map(g=>`<tbody><tr class="rp-section"><th scope="rowgroup">${g.id.startsWith('menu-')?'Menu · ':''}${escape(g.label)}</th><td colspan="${roles.length}"></td></tr>
      ${g.items.map(item=>`<tr><th scope="row">${escape(item.label)}</th>
      ${roles.map(role=>`<td class="${role.permissions.includes(item.key)!==roleById(role.id).permissions.includes(item.key)?'rp-updated':''}"><label><input type="checkbox"${attr('matrix',role.id)}${attr('key',item.key)} aria-label="${escape(role.name+' · '+g.label+' · '+item.label)}"${checked(role.permissions.includes(item.key))}${disabled(!editable(role)||!allowed.has(item.key))}></label></td>`).join('')}</tr>`).join('')}</tbody>`).join('')}</table></div>`:empty('Geen bevoegdheden gevonden.')}`;
  }
  function usersView(users=data.users) {
    const rows=users.filter(u=>match(queries.users,u.name,u.email,...roleIds(u).map(id=>roleById(id)?.name),...data.companies.filter(c=>u.assignments[c.id]?.length).map(c=>c.name)));
    return `<div class="rp-toolbar">${search('users','Zoek op naam, e-mail, bedrijf of rol',queries.users)}
      <span class="rp-count" role="status">${plural(rows.length,'gebruiker')}</span></div>
      ${rows.map(u=>{
        const n=exceptions(u), roles=roleIds(u);
        return `<div class="rp-person">
        <div><strong>${escape(u.name)}</strong><small>${escape(u.email)}</small></div>
        <div><div class="rp-tags">${dots(data.roles,roles.length?roles:[u.role])||'Geen rol toegewezen'}</div>${n?`<small>${plural(n,'uitzondering','uitzonderingen')}</small>`:''}</div>
        <div class="rp-actions">${data.canPreview&&u.status==='actief'&&u.id!==data.actorId?button('preview','',{id:u.id,glyph:'preview',title:'Bekijken als '+u.name,kind:'rp-small'}):''}
        ${button('user',data.canAssign&&u.canEdit?'Rollen wijzigen':'Bekijken',{id:u.id,kind:'rp-small',title:'Rollen van '+u.name})}</div></div>`;
      }).join('')||empty(users.length?'Geen gebruikers voor deze zoekopdracht.':'Er zijn nog geen gebruikers aan deze rol gekoppeld.')}`;
  }
  function historyView(){
    return `<div class="rp-history">${!data.canPreview?notice('Alleen de hoofdbeheerder kan de volledige wijzigingsgeschiedenis bekijken.'):''}${data.history.map(log=>`<details class="rp-block"><summary><div>
      <strong>${escape(log.summary)}</strong><small>${escape(log.actor)} · ${escape(time(log.at))}</small></div></summary>${changes(log.changes)}</details>`).join('')||empty('Er zijn nog geen wijzigingen vastgelegd.')}</div>`;
  }
  function body(){
    return view==='matrix'?matrixView():view==='users'?usersView():view==='history'?historyView():listView();
  }
  function general(role){
    const members=roleMembers(data.users,role.id);
    const canEdit=editable(role);
    return `<div class="rp-fields">
      ${!role.id?`<label class="rp-full">Gebaseerd op<select data-rp-template>${option('','Lege rol',dialog.template)}${active().filter(r=>!r.protected&&withinRights(r)).map(r=>option(r.id,r.name,dialog.template)).join('')}</select>
        <small>Een kopie krijgt dezelfde rechten en gegevensinstellingen. Latere wijzigingen staan los van het origineel.</small></label>`:''}
      <label class="rp-full">Rolnaam<input type="text" data-rp-field="name" required maxlength="80" autocomplete="off" placeholder="Bijvoorbeeld Werkvoorbereider" value="${escape(role.name)}"${disabled(!canEdit)}></label>
      <label class="rp-full">Omschrijving<textarea data-rp-field="description" rows="3" maxlength="1000" placeholder="Waarvoor wordt deze rol gebruikt?"${disabled(!canEdit)}>${escape(role.description)}</textarea></label>
      <label>Kleur<div class="rp-color"><input type="color" data-rp-field="color" value="${color(role.color)}"${disabled(!canEdit)}><span data-rp-swatch>${color(role.color).toUpperCase()}</span></div></label>
      <label>Status<select data-rp-field="archived"${disabled(!canEdit||!!members.length)}>${option('active','Actief',role.archived?'':'active')}${option('archived','Inactief (archief)',role.archived?'archived':'')}</select></label>
      ${role.id&&canEdit?`<div class="rp-full rp-management">
        <div>${button('archive',role.archived?'Herstellen uit archief':'Archiveren',{kind:'rp-small',off:!!members.length})}
        ${!role.system?button('delete','Verwijderen',{off:!!members.length,kind:'rp-small up-danger'}):''}</div>
        ${members.length?'<small>Koppel eerst alle gebruikers los voordat je deze rol buiten gebruik stelt.</small>':''}</div>`:''}
      ${role.protected?notice('Deze rol is beschermd en kan hier niet worden gewijzigd.'):''}
      </div>`;
  }
  // Laat de gevolgen van ontbrekende bovenliggende pagina’s direct zien.
  function inactiveRights(role){
    if(role.protected||role.archived)return [];
    const key=role.id||'concept';
    const {byCompany}=resolveRoles({companyId:'test'},{assignments:{test:[key]},exceptions:{}},[{...role,id:key}],[{id:'test'}]);
    const actual=new Set(byCompany.test?.permissions||[]);
    return data.groups.flatMap(g=>g.items.filter(i=>role.permissions.includes(i.key)&&!actual.has(i.key))
      .map(i=>g.label+' · '+i.label));
  }
  function warnings(role){
    const labels=inactiveRights(role);
    if(!labels.length)return '';
    return `<details class="rp-block rp-inactive"><summary>Niet actief binnen deze rol <span>${labels.length}</span></summary>
      <p>Controleer de bovenliggende menuknop en het toegangsniveau bij Gegevens en bedrijven. Een andere gekoppelde rol kan ook toegang geven.</p>
      ${changes(labels)}</details>`;
  }
  function permissions(role,menu){
    const dashboard=tasks.find(g=>g.id==='dashboard');
    const gs=menu?(dashboard?[...menus,{...dashboard,label:'Onderdelen van de Controlekamer'}]:menus):tasks.filter(g=>g.id!=='dashboard');
    const query=menu?'':queries.actions, canEdit=editable(role);
    const sections=gs.map(g=>{
      const items=g.items.filter(i=>match(query,g.label,i.label));
      if(!items.length)return '';
      const n=g.items.filter(i=>role.permissions.includes(i.key)).length;
      const available=g.items.filter(i=>allowed.has(i.key));
      const allSelected=available.every(i=>role.permissions.includes(i.key));
      const open=query || (menu && !dialog.collapsed.has(g.id)) || dialog.expanded.has(g.id);
      return `<details class="rp-block"${attr('group',g.id)}${open?' open':''}>
        <summary>${escape(g.label)}<span>${n} van ${g.items.length}</span></summary>
        ${canEdit&&available.length>1&&!query?`<div class="rp-group-tools">${button('group',allSelected?'Alles uitzetten':'Alles aanzetten',{id:g.id,kind:'rp-link'})}</div>`:''}
        <div class="rp-checks">${items.map(i=>`<label><input type="checkbox"${attr('permission',i.key)}${checked(role.permissions.includes(i.key))}${disabled(!canEdit||!allowed.has(i.key))}>${escape(i.label)}</label>`).join('')}</div>
        </details>`;
    }).join('');
    return `<div class="rp-intro"><p>${menu?'Kies de onderdelen die in het menu verschijnen. Stel de handelingen in onder Mag doen.':'Selecteer per onderdeel de toegestane handelingen. Controleer ook de toegang tot de bijbehorende pagina.'}</p>
      ${menu?'':search('actions','Zoek een handeling',query)}</div>
      ${warnings(role)}<div class="rp-permissions ${menu?'rp-menu':''}">${sections||empty('Geen handelingen gevonden.')}</div>`;
  }
  function scopes(role) {
    return `<div class="rp-intro"><p>Eigen bedrijf is het hoofdbedrijf van de gebruiker. Geselecteerde bedrijven zijn de bedrijven waarvoor deze rol is toegewezen.</p></div>
      ${warnings(role)}<div class="rp-scopes">${data.areas.map(area=>{
        const count=data.groups.flatMap(g=>g.items).filter(i=>i.area===area.id&&role.permissions.includes(i.key)).length;
        const level=role.scopes[area.id]||'none';
        return `<label><span>${escape(area.label)}${!count?'<small>Geen rechten gekozen</small>':level==='none'?'<small class="rp-alert">Rechten gekozen zonder gegevenstoegang</small>':'<small>'+plural(count,'recht','rechten')+' geselecteerd</small>'}</span>
          <select${attr('scope',area.id)}${disabled(!editable(role))}>${Object.entries(data.levels).filter(([id])=>id!=='all'||data.canPreview||id===level).map(([id,name])=>option(id,name,level)).join('')}</select></label>`;
      }).join('')}</div>`;
  }
  function roleContent(){
    const role=dialog.draft;
    switch(dialog.tab){
      case 'menu':return permissions(role,true);
      case 'actions':return permissions(role,false);
      case 'scopes':return scopes(role);
      case 'members':return `<div class="rp-intro"><p>${role.id?'Wijzig de rollen per gebruiker en per bedrijf.':'Sla de rol eerst op om gebruikers te koppelen.'}</p>
        ${role.id&&data.canAssign?button('all-users','Gebruikers koppelen',{glyph:'people'}):''}</div>${role.id?usersView(roleMembers(data.users,role.id)):''}`;
      default:return general(role);
    }
  }
  const canAssignAll = user => data.canAssignAll && data.canAssign && user.canEdit && data.companies.length>0;
  const assignable = role => !role.archived && !role.protected && withinRights(role);
  function addRole(id,companyId){
    const user=userById(dialog.id), role=roleById(id);
    if(!data.canAssign||!user?.canEdit||!role||!assignable(role)||(!companyId&&!canAssignAll(user)))return;
    for(const company of data.companies){
      if(companyId&&company.id!==companyId)continue;
      const ids=dialog.draft.assignments[company.id]??=[];
      if(!ids.includes(id))ids.push(id);
    }
  }
  function rolePicker(ids,company){
    const available=data.roles.filter(r=>assignable(r)&&!ids.includes(r.id));
    const target=company?attr('add',company.id):' data-rp-add-all';
    return `<select${target} aria-label="Rol toevoegen bij ${company?escape(company.name):'alle bedrijven'}"${disabled(!available.length)}>${option('','+ Rol toevoegen','')}${available.map(r=>option(r.id,r.name,'')).join('')}</select>`;
  }
  function allCompaniesRow(assignments){
    const common=active().filter(r=>data.companies.every(c=>assignments[c.id]?.includes(r.id))).map(r=>r.id);
    return `<section class="rp-company"><div><strong>Alle bedrijven</strong></div>
      <div>${common.length?`<div class="rp-tags">${dots(data.roles,common)}</div>`:''}<small>Kies een rol om die bij alle huidige bedrijven toe te voegen.</small></div>
      ${rolePicker(common)}</section>`;
  }
  function userCompanies(user) {
    const {assignments,companyId}=dialog.draft, canEdit=data.canAssign&&user.canEdit;
    return `<div class="rp-intro"><p>Combineer meerdere rollen per bedrijf. Persoonlijke uitzonderingen blijven behouden bij een rolwijziging en hebben voorrang op de rollen.</p></div>
      <label class="rp-line">Hoofdbedrijf<select data-rp-company${disabled(!canEdit)}>${!companyId?option('','Geen bedrijf',''):''}${data.companies.map(c=>option(c.id,c.name,companyId)).join('')}</select></label>
      ${!user.managed&&canEdit&&exceptions(user)?notice('Bestaande instellingen zijn als persoonlijke uitzonderingen overgenomen. Controleer ze onder Rechten en uitzonderingen.'):''}
      <div class="rp-company-list">${canAssignAll(user)?allCompaniesRow(assignments):''}${data.companies.map(company=>{
        const ids=assignments[company.id]||[];
        const assigned=ids.map(roleById).filter(Boolean);
        const count=Object.keys(dialog.draft.exceptions[company.id]||{}).length;
        const other=companyId!==company.id && assigned.some(r=>Object.values(r.scopes).includes('company'));
        return `<section class="rp-company">
        <div><strong>${escape(company.name)}</strong>${count?'<small>'+plural(count,'uitzondering','uitzonderingen')+'</small>':''}</div>
        <div><div class="rp-tags">${assigned.map(role=>`<span class="rp-tag">${dot(role)}${escape(role.name)}${role.archived?' (inactief)':''}
        ${canEdit?button('remove-role','',{glyph:'close',id:role.id,extra:attr('company',company.id),title:'Verwijder '+role.name+' bij '+company.name,kind:'rp-remove'}):''}</span>`).join('') || '<span class="up-muted">Geen rol toegewezen</span>'}</div>
        ${other?'<small class="rp-alert">Rechten voor alleen het eigen bedrijf gelden hier niet.</small>':''}</div>
        ${canEdit?rolePicker(ids,company):''}</section>`;
      }).join('')}</div>`;
  }
  function personal(user) {
    const {assignments,exceptions:overrides}=dialog.draft;
    const canEdit=data.canAssign&&user.canEdit;
    const effective=changed() || !user.effective ? resolveRoles({...user,companyId:dialog.draft.companyId},dialog.draft,data.roles,data.companies).byCompany : user.effective;
    const companies=data.companies.filter(c=>assignments[c.id]?.length||effective[c.id]?.permissions.length||Object.keys(overrides[c.id]||{}).length);
    if(!companies.length)return empty('Koppel eerst een rol aan een bedrijf.');
    const cid=companies.some(c=>c.id===dialog.cid)?dialog.cid:companies[0].id;
    const roles=(assignments[cid]||[]).map(roleById).filter(r=>r&&!r.archived);
    const assigned=!!roles.length;
    const actual=effective[cid]?.permissions??roles.flatMap(r=>r.permissions);
    const query=queries.exceptions;
    const count=exceptions(dialog.draft);
    return `<div class="rp-intro">
      <label class="rp-line">Bedrijf<select data-rp-enterprise>${companies.map(c=>option(c.id,c.name,cid)).join('')}</select></label>
      ${search('exceptions','Zoek menu of handeling',query)}</div>
      <div class="rp-intro"><div class="rp-tags">${dots(roles,roles.map(r=>r.id))||'Toegang via Alle bedrijven'}</div>
      ${canEdit?button('restore','Herstellen naar standaardrol',{kind:'rp-small',off:!count}):''}</div>
      <p class="rp-help">${plural(count,'persoonlijke uitzondering','persoonlijke uitzonderingen')} in totaal. Bij ‘Rol volgen’ werken wijzigingen van de rol automatisch door. Herstellen verwijdert alle persoonlijke uitzonderingen bij alle bedrijven.</p>
      <div class="rp-permissions">${groups().map(g=>{
        const filtered=g.items.filter(i=>match(query,i.label,g.label));
        if(!filtered.length)return '';
        const n=g.items.filter(i=>typeof overrides[cid]?.[i.key]==='boolean').length;
        return `<details class="rp-block"${attr('group',g.id)}${query||dialog.expanded.has(g.id)||n?' open':''}><summary>${g.id.startsWith('menu-')?'Menu · ':''}${escape(g.label)} <span>${n?plural(n,'uitzondering','uitzonderingen'):'Rol volgen'}</span></summary>
          <div class="rp-overrides">${filtered.map(i=>{
            const override=overrides[cid]?.[i.key], value=typeof override==='boolean'?String(override):'';
            const yes=actual.includes(i.key);
            return `<label><span>${escape(i.label)}<small class="${yes?'rp-yes':''}">${yes?'Toegestaan':'Niet toegestaan'} · ${value?'persoonlijke keuze':'via rol'}</small></span>
            <select${attr('override',i.key)}${attr('company',cid)}${disabled(!canEdit||!assigned||!allowed.has(i.key))}>
              ${option('','Rol volgen',value)}${option('true','Toestaan',value)}${option('false','Blokkeren',value)}</select></label>`;
          }).join('')}</div></details>`;
      }).join('')||empty('Geen rechten gevonden.')}</div>`;
  }
  function modal(){
    if(confirm)return confirmation();
    if(!dialog)return '';
    const role=dialog.kind==='role'?dialog.draft:null, user=role?null:userById(dialog.id);
    const canSave=role?editable(role):data.canAssign&&user.canEdit;
    const tabs=role?[['general','Algemeen'],['menu','Kan zien'],['actions','Mag doen'],['scopes','Gegevens en bedrijven'],['members','Gebruikers']]:
      [['companies','Rollen per bedrijf'],['exceptions','Rechten en uitzonderingen']];
    return `<div class="rp-overlay"><section class="rp-modal" role="dialog" aria-modal="true" aria-labelledby="rp-title">
      <header><div><p>${role?(role.id?'Gebruikersrol':'Gebruikersrollen'):escape(user.email)}</p>
      <h2 tabindex="-1" id="rp-title">${role?(role.id?dot(role)+escape(role.name):'Nieuwe gebruikersrol'):escape(user.name)}</h2></div>
      ${button('close','',{glyph:'close',kind:'rp-small',title:'Sluiten'})}</header>
      <nav class="rp-tabs" aria-label="Instellingen">${tabs.map(([id,label])=>button('tab',label,{id,extra:' aria-pressed="'+(dialog.tab===id)+'"'})).join('')}</nav>
      <div class="rp-scroll">${role?roleContent():dialog.tab==='exceptions'?personal(user):userCompanies(user)}</div>
      <div class="rp-error" role="alert">${escape(error)}</div>
      <footer><span data-rp-status class="rp-help" role="status">${changed()?'Nog niet opgeslagen':''}</span>
      <div class="rp-actions">${button('close',canSave?'Annuleren':'Sluiten',{off:busy})}
      ${canSave?button('save',busy?'Controleren…':'Wijzigingen bekijken',{kind:'up-primary',off:busy}):''}</div></footer>
      </section></div>`;
  }
  function confirmation(){
    const {impact,title,message,danger,yes}=confirm;
    return `<div class="rp-overlay"><section class="rp-modal rp-confirm" role="alertdialog" aria-modal="true" aria-labelledby="rp-title">
      <header><h2 tabindex="-1" id="rp-title">${escape(title)}</h2></header>
      <div class="rp-scroll">
      ${message?'<p>'+escape(message)+'</p>':''}
      ${impact?`<p>Deze wijziging raakt <strong>${plural(impact.users.length,'gebruiker')}</strong> en <strong>${plural(impact.companies.length,'bedrijf','bedrijven')}</strong>.</p>
      ${changes(impact.changes)}${names('Gebruikers',impact.users)}${names('Bedrijven',impact.companies)}`:''}</div>
      <div class="rp-error" role="alert">${escape(error)}</div>
      <footer><div class="rp-actions">${button('cancel','Annuleren',{off:busy})}${button('confirm',busy?'Bezig…':yes,{kind:danger?'up-danger':'up-primary',off:busy})}</div></footer>
      </section></div>`;
  }
  function html(){
    if(!data)return failure?`<div class="rp-failed" role="alert">${escape(failure)}${button('retry','Opnieuw proberen')}</div>`:'<p role="status">Gebruikersrollen laden…</p>';
    return `<div class="rp-main"${inDialog()?' inert':''}>${heading()}
      <div class="rp-error" role="alert">${inDialog()?'':escape(error)}</div>
      <section class="rp-panel">${body()}</section></div>
      <div class="rp-slot">${modal()}</div>`;
  }
  function render(){return '<div class="up-page rp-page" data-roles-page>'+html()+'</div>';}
  function paint({focus='',top=false,restore=false}={}){
    if(!page?.isConnected)return;
    const find=selector=>page.querySelector(selector);
    const scroll=find('.rp-scroll')?.scrollTop||0;
    const matrix=find('.rp-matrix');
    const x=matrix?.scrollLeft||0,y=matrix?.scrollTop||0;
    const tabX=find('.rp-modal .rp-tabs')?.scrollLeft||0;
    const input=page.ownerDocument.activeElement, start=input?.selectionStart, end=input?.selectionEnd;
    if(inDialog()&&find('.rp-slot')){
      find('.rp-main').setAttribute('inert','');
      find('.rp-slot').innerHTML=modal();
    }else page.innerHTML=html();
    if(find('.rp-scroll')&&!top)find('.rp-scroll').scrollTop=scroll;
    if(find('.rp-matrix')){find('.rp-matrix').scrollLeft=x;find('.rp-matrix').scrollTop=top?0:y;}
    if(find('.rp-modal .rp-tabs'))find('.rp-modal .rp-tabs').scrollLeft=tabX;
    let target=focus?find(focus):null;
    if(restore&&focusReturn){
      target=[...page.querySelectorAll('button[data-rp-act]')].find(b=>b.dataset.rpAct===focusReturn.rpAct&&b.dataset.rpId===focusReturn.rpId);
      focusReturn=null;
    }
    if(!target&&inDialog())target=find('#rp-title');
    target?.focus({preventScroll:true});
    if(target&&start!=null&&target.dataset.rpQuery)target.setSelectionRange?.(start,end);
  }
  function fail(message){
    error=message;
    const root=page?.querySelector?.(inDialog()?'.rp-modal .rp-error':'.rp-main .rp-error');
    if(root)root.textContent=error;
  }
  function ask(title,message,yes,run,danger=true) {
    confirm={title,message,yes,run,danger};
    error='';paint({top:true,focus:'[data-rp-act="cancel"]'});
  }
  function leave(run) {
    if(changed()||matrixEdits.size){
      ask('Wijzigingen weggooien?','Je wijzigingen zijn nog niet opgeslagen. Als je doorgaat, gaan deze verloren.','Wijzigingen weggooien',()=>{matrixEdits.clear();run();});
    }else run();
  }
  function close(){
    error='';dialog=null;confirm=null;paint({restore:true});
  }
  function editRole(role,tab='general',template=''){
    queries.actions='';queries.users='';error='';
    dialog={kind:'role',tab,template,draft:structuredClone(role),base:JSON.stringify(role),expanded:new Set(),collapsed:new Set()};
    paint({top:true,focus:role.id?'#rp-title':'[data-rp-field="name"]'});
  }
  function editUser(userId,{allCompanies=false}={}){
    const user=data&&userById(userId);
    if(!user){notify('Deze gebruiker is niet beschikbaar.');return;}
    const draft=structuredClone({userId:user.id,companyId:user.companyId,assignments:user.assignments,exceptions:user.exceptions});
    queries.exceptions='';error='';
    dialog={kind:'user',id:userId,tab:'companies',cid:user.companyId,draft,base:JSON.stringify(draft),expanded:new Set(),collapsed:new Set()};
    const primary=draft.assignments[draft.companyId]||[];
    if(allCompanies&&primary.length===1)addRole(primary[0]);
    paint({top:true,focus:allCompanies&&!changed()?'[data-rp-add-all]':''});
  }
  function openView(next){
    dialog=null;error='';view=next;
    paint({top:true,focus:'[data-rp-act="view"][data-rp-id="'+next+'"]'});
  }
  async function review(payload,title,danger=false){
    if(busy)return;
    const token=generation;
    const body=structuredClone({...payload,revision:data.revision});
    error='';busy=true;
    paint();
    try{
      const {impact}=await request(body);
      if(generation!==token)return;
      const warnings=(body.roles||[]).flatMap(role=>{
        const n=inactiveRights(role).length;
        if(!n)return [];
        return [role.name+' · '+plural(n,'recht','rechten')+' zonder de benodigde menutoegang of het benodigde toegangsniveau.'];
      });
      const message=warnings.join(' ')+(impact.users.length&&body.action==='save'?' Persoonlijke uitzonderingen blijven behouden.':'');
      confirm={title,message,impact,yes:danger?'Verwijderen':'Wijzigingen doorvoeren',danger,run:()=>commit(body)};
    }catch(e){if(token===generation)error=e.message||'Controle mislukt. Probeer het opnieuw.';}
    finally{
      if(token===generation){busy=false;paint({top:!!confirm,focus:'[data-rp-act="cancel"]'});}
    }
  }
  async function commit(body){
    if(busy)return;
    const token=generation;
    error='';busy=true;paint();
    try{
      const result=await request({...body,confirm:true});
      if(generation!==token)return;
      install(result);
    }catch(e){
      if(token!==generation)return;
      busy=false;error=e.message||'Opslaan mislukt. Probeer het opnieuw.';paint();return;
    }
    matrixEdits.clear();busy=false;
    close();notify('Wijzigingen opgeslagen.');
    await refresh(true);
  }
  function saveDialog(){
    const draft=dialog.draft;
    if(dialog.kind==='user'){
      if(!changed())return close();
      return review({action:'assign',...draft},'Rollen en uitzonderingen wijzigen');
    }
    draft.name=draft.name.trim();
    if(!draft.name){
      dialog.tab='general';error='Vul een rolnaam in.';paint({focus:'[data-rp-field="name"]'});return;
    }
    if(draft.id&&!changed())return close();
    return review({action:'save',roles:[draft]},draft.id?'Gebruikersrol wijzigen':'Gebruikersrol aanmaken');
  }
  async function click(e){
    const b=e.target.closest('button[data-rp-act]');
    if(!b||b.disabled||busy)return;
    const {rpAct:act,rpId:id,rpCompany:cid}=b.dataset;
    if(!inDialog())focusReturn={...b.dataset};
    const role=data&&roleById(id);
    switch(act){
      case 'retry':return load();
      case 'view':if(id!==view)leave(()=>openView(id));break;
      case 'all-users':return leave(()=>{queries.users='';openView('users');});
      case 'edit':case 'members':return leave(()=>editRole(role,act==='edit'?'general':'members'));
      case 'create':return leave(()=>editRole(emptyRole(data.areas)));
      case 'duplicate':return leave(()=>editRole(cloneRole(role),'general',role.id));
      case 'user':return leave(()=>editUser(id));
      case 'preview':return leave(async()=>{
        try{close();await openPreview(id);}
        catch(e){fail(e.message||'De voorbeeldweergave is niet beschikbaar.');}
      });
      case 'close':return leave(close);
      case 'cancel':confirm=null;error='';paint({restore:!dialog});break;
      case 'confirm':{
        const run=confirm.run;
        if(!confirm.impact)confirm=null;
        return run();
      }
      case 'tab':dialog.tab=id;error='';paint({top:true,focus:'[data-rp-act="tab"][data-rp-id="'+id+'"]'});break;
      case 'undo-matrix':matrixEdits.clear();error='';paint();break;
      case 'save-matrix':return review({action:'save',roles:[...matrixEdits.values()]},'Rechtenmatrix wijzigen');
      case 'save':return saveDialog();
      case 'archive':dialog.draft.archived=!dialog.draft.archived;return saveDialog();
      case 'delete':return review({action:'delete',id:dialog.draft.id},'Gebruikersrol verwijderen?',true);
      case 'group':{
        const items=groups().find(g=>g.id===id).items.filter(i=>allowed.has(i.key));
        const add=!items.every(i=>dialog.draft.permissions.includes(i.key));
        items.forEach(item=>setPermission(dialog.draft,item.key,add));
        dialog.expanded.add(id);paint({focus:'[data-rp-act="group"][data-rp-id="'+CSS.escape(id)+'"]'});break;
      }
      case 'remove-role':{
        const ids=dialog.draft.assignments[cid].filter(rid=>rid!==id);
        const remove=()=>{
          if(ids.length)dialog.draft.assignments[cid]=ids;
          else{delete dialog.draft.assignments[cid];delete dialog.draft.exceptions[cid];}
          paint();
        };
        if(!ids.length&&Object.keys(dialog.draft.exceptions[cid]||{}).length)
          ask('Laatste rol verwijderen?','De persoonlijke uitzonderingen bij dit bedrijf vervallen ook.','Rol verwijderen',remove);
        else remove();
        break;
      }
      case 'restore':return ask('Persoonlijke uitzonderingen herstellen?','Na het opslaan volgt deze gebruiker voor alle bedrijven weer de gekoppelde rollen.','Herstellen',()=>{dialog.draft.exceptions={};paint();});
    }
  }
  function input(e){
    const el=e.target,{rpQuery:query,rpField:field}=el.dataset;
    if(busy)return;
    if(query){
      queries[query]=el.value;
      paint({focus:'[data-rp-query="'+query+'"]',top:true});
    }else if(field&&field!=='archived'){
      dialog.draft[field]=el.value;
      if(field==='color')page.querySelector('[data-rp-swatch]').textContent=el.value.toUpperCase();
      page.querySelector('[data-rp-status]').textContent=changed()?'Nog niet opgeslagen':'';
    }
  }
  function change(e){
    const el=e.target;
    if(busy||el.disabled)return;
    const {rpField:field,rpFilter:filter,rpScope:scope,rpPermission:key,rpMatrix:mid,rpAdd:cid,rpCompany:company,rpOverride:override}=el.dataset;
    const value=el.value;
    if(filter){
      if(filter==='list')listFilter=value;
      else matrixGroup=value;
      paint({focus:'[data-rp-filter="'+filter+'"]',top:true});
    }else if(mid){
      const k=el.dataset.rpKey, base=roleById(mid), role=matrixEdits.get(mid)||structuredClone(base);
      setPermission(role,k,el.checked);
      if(role.permissions.length===base.permissions.length&&role.permissions.every(k=>base.permissions.includes(k)))matrixEdits.delete(mid);
      else matrixEdits.set(mid,role);
      paint({focus:'[data-rp-matrix="'+CSS.escape(mid)+'"][data-rp-key="'+CSS.escape(k)+'"]'});
    }else if(el.hasAttribute('data-rp-template')){
      const update=()=>editRole(value?cloneRole(roleById(value)):emptyRole(data.areas),'general',value);
      if(changed())ask('Andere basis kiezen?','Deze keuze vervangt de huidige naam, omschrijving en rechten in je concept.','Basis vervangen',update);
      else update();
    }else if(field==='archived'){
      dialog.draft.archived=value==='archived';paint({focus:'[data-rp-field="archived"]'});
    }else if(scope){
      dialog.draft.scopes[scope]=value;paint({focus:'[data-rp-scope="'+CSS.escape(scope)+'"]'});
    }else if(key){
      setPermission(dialog.draft,key,el.checked);dialog.expanded.add(el.closest('details').dataset.rpGroup);
      paint({focus:'[data-rp-permission="'+CSS.escape(key)+'"]'});
    }else if(el.hasAttribute('data-rp-company')){
      if(override){
        const flags=dialog.draft.exceptions[company]??={};
        if(!value)delete flags[override];else flags[override]=value==='true';
        if(!Object.keys(flags).length)delete dialog.draft.exceptions[company];
        dialog.expanded.add(el.closest('details').dataset.rpGroup);
        paint({focus:'[data-rp-override="'+CSS.escape(override)+'"]'});
      }else{
        dialog.draft.companyId=value;paint({focus:'select[data-rp-company]:not([data-rp-override])'});
      }
    }else if(value&&(cid||el.hasAttribute('data-rp-add-all'))){
      addRole(value,cid);
      paint({focus:cid?'[data-rp-add="'+CSS.escape(cid)+'"]':'[data-rp-add-all]'});
    }else if(el.hasAttribute('data-rp-enterprise')){
      dialog.cid=value;paint({focus:'[data-rp-enterprise]',top:true});
    }
  }
  function keydown(e){
    if(!inDialog())return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      if(busy)return;
      if(confirm){confirm=null;error='';paint({restore:!dialog});}
      else leave(close);
    }else if(e.key==='Tab'){
      const items=[...page.querySelectorAll('.rp-modal :is(button,input,select,textarea,summary):not(:disabled)')].filter(el=>el.getClientRects().length);
      const n=items.indexOf(e.target);
      if(n<0||(!e.shiftKey&&n===items.length-1)||(e.shiftKey&&n===0)){
        e.preventDefault();(e.shiftKey?items.at(-1):items[0])?.focus();
      }
    }
  }
  function bind(root){
    const el=root?.matches?.('[data-roles-page]')?root:root?.querySelector?.('[data-roles-page]');
    if(!el||el===page)return;
    page=el;
    page.addEventListener('click',click);
    page.addEventListener('change',change);
    page.addEventListener('input',input);
    page.addEventListener('keydown',keydown);
    page.addEventListener('toggle',e=>{
      const group=e.target.dataset.rpGroup;
      if(group&&dialog&&e.target.isConnected){
        if(e.target.open){dialog.expanded.add(group);dialog.collapsed.delete(group);}
        else{dialog.expanded.delete(group);dialog.collapsed.add(group);}
      }
    },true);
    if(inDialog())page.querySelector('#rp-title')?.focus({preventScroll:true});
  }
  return {render,bind,load,editUser,isEditing,reset};
}
