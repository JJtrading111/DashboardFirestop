import {permissionGroups,routeArea,levels} from './permissions.mjs';
import {navigationSections} from './model.mjs';

const esc=s=>String(s??'').replace(/[<>&"']/g,x=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[x]));
// Geen sessiewissel. Alleen de door de server gefilterde weergave is beschikbaar.
export async function showRolePreview(userId,request){
 const data=await request({action:'preview',userId});
 const dialog=document.createElement('dialog');
 dialog.className='role-preview';dialog.setAttribute('aria-label','Bekijken als '+data.name);
 dialog.innerHTML='<header><div><small>Alleen lezen</small><h2>Bekijken als '+esc(data.name)+'</h2></div><select aria-label="Bedrijf">'+data.companies.map((c,i)=>'<option value="'+i+'">'+esc(c.name)+'</option>').join('')+'</select><button class="button secondary" type="button">Sluiten</button></header><div class="role-preview-grid"><nav aria-label="Toegankelijk menu"></nav><section></section></div>';
 const nav=dialog.querySelector('nav'),main=dialog.querySelector('section'),select=dialog.querySelector('select');
 const groups=permissionGroups(navigationSections);
 function render(id){
  const company=data.companies[Number(select.value)||0];
  const menu=company?.menu??[];
  const [route,title]=menu.find(row=>row[0]===id)??menu[0]??[];
  nav.innerHTML=navigationSections.map(group=>{
   const items=group.items.filter(([key])=>menu.some(([item])=>item===key));
   return items.length?'<h3>'+esc(group.title)+'</h3>'+items.map(([key,label])=>'<button type="button" aria-pressed="'+(route===key)+'" data-pv="'+esc(key)+'">'+esc(label)+'</button>').join(''):'';
  }).join('');
  if(!route){main.innerHTML='<p>Geen zichtbare menuonderdelen.</p>';return;}
  const area=routeArea(route);
  const admin={users:['users','invite','deleteUsers','readDossiers','editDossiers'],team:['companies','invite'],customers:['customers'],roles:['roles','users'],notifications:['notifications'],sources:['sources'],settings:['email','settings'],'offer-settings':['offers']};
  const items=groups.filter(g=>g.id===(route==='dashboard'?'dashboard':area)).flatMap(g=>g.items).filter(i=>area!=='admin'||admin[route]?.includes(i.key.split('.')[1]));
  const tags=items.filter(i=>company.permissions.includes(i.key)&&!['offers.delete','projects.delete'].includes(i.key));
  const records=area==='leads'?company.records:area==='admin'&&route==='users'?company.people:company.jobs.filter(j=>j.kind===area).map(j=>j.name);
  const info=company.scopes[area];
  main.innerHTML='<small>'+esc(company.name)+(info?' · '+esc(levels[info]):'')+'</small><h2>'+esc(title)+'</h2><h3>'+(route==='dashboard'?'Zichtbare onderdelen':'Toegestane handelingen')+'</h3>'+
   (tags.length?'<div>'+tags.map(item=>'<button type="button" class="button secondary small" disabled>'+esc(item.label)+'</button>').join('')+'</div>':'<p>Alleen inzage</p>')+
   (records.length?'<h3>Beschikbare gegevens ('+records.length+')</h3><ul>'+records.map(name=>'<li>'+esc(name)+'</li>').join('')+'</ul>':'')+
   (['projects','calculator','offers','hours'].includes(area)?'<h3>Financiële gegevens</h3><p>'+esc(groups.find(g=>g.id==='finance').items.filter(i=>company.permissions.includes(i.key)).map(i=>i.label).join(', ')||'Geen')+'</p>':'');
 }
 nav.onclick=e=>{if(e.target.dataset.pv)render(e.target.dataset.pv);};
 select.onchange=()=>render();
 dialog.querySelector('header button').onclick=()=>dialog.close();
 dialog.onclose=()=>dialog.remove();
 document.body.append(dialog);render();dialog.showModal();
}
