import {createNotificationCenter} from './notification-center.mjs';
import {createNotificationRules} from './notification-rules.mjs';
import {createProjectOverview} from './project-overview.mjs';
import {dossierBody,documentAlertsBody,documentRulesHTML,encodeDocument} from './user-dossiers-ui.mjs';
import {createRolesPage} from './roles-page.mjs';
import {showRolePreview} from './role-preview.mjs';
import {can} from './permissions.mjs';
import {createUsersPage,invitationAccessFields} from './users-page.mjs';
import {attentionHTML,mountAttentionSettings} from './preparation-attention-ui.mjs';
import {buildLeadActivity,getWorkspace,callEligibility,indexCallEligibility,indexLeadVisibility,isLeadVisibleToCompany,callOutcomeNames,reportRows,nextFollowUpAt,sortFollowUpLeads,leadSourceIds,leadMatchesSource,buildAdminOverview,effectiveLeadContact,hasLeadContact,contactFingerprint,partyContact,buildCallReport,renderControlekamer,enhanceControlekamer,updateControlekamerClock,navigationSections,hasCompanyScope,accessAreas,accessAreaForRoute,hasSectionAccess,hasAccessRestrictions,isAccessOwner,orderedNavigation,hasRouteAccess,isNavigationAdmin,dashboardRoles,roleName} from './model.mjs';
import {mountEmailSettings} from './email-settings-ui.mjs';
import {mountCustomers,mountCustomerFields,openNewCustomerDialog,openNewContactDialog} from './customers-ui.mjs';
import {mountDvProducts} from './dv-products-ui.mjs';
import {mountMaintenance} from './maintenance-ui.mjs';
import {companyInstallationSummary,openCompanyInstallation,reconcileCompanyInstallation} from './company-onboarding-ui.mjs';
import {mountMaintenanceSettings} from './maintenance-settings-ui.mjs';
import {mountDvOfferTexts} from './dv-offer-texts.mjs';
import {dashboardUpdates} from './dashboard-updates.mjs';
import {listPage,pageControls,focusPage} from './list-pages.mjs';
import {mountCallList,mountCallListSettings} from './call-list-ui.mjs';
import {orderedControlekamerSections} from './controlekamer-model.mjs';

const PREF='bouwberichten-live-preferences-v1';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=p=>`${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,7)}`;
const fmt=(v,opts={})=>v?new Intl.DateTimeFormat('nl-NL',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Amsterdam',...opts}).format(new Date(v)):'—';
const day=v=>fmt(v,{hour:undefined,minute:undefined});
const names={bouw:'Bouwberichten.nl',hotels:'Hotels',vve:'VvE',outlook:'Outlook'};
const priorityNames={high:'Hoog',medium:'Normaal',low:'Laag'};
const routes=navigationSections.flatMap(section=>section.items);
const requestedRoute=()=>routes.find(([id])=>id===location.hash.slice(1))?.[0];
let directoryView;
let emailSettingsView,callListView,callSettingsView,preparationSettingsView,maintenanceSettingsView;
function destroyCallViews(){emailSettingsView?.destroy();emailSettingsView=null;preparationSettingsView?.destroy();preparationSettingsView=null;callListView?.destroy();callSettingsView?.destroy();callListView=null;callSettingsView=null;}
const collapsedMenuGroups=new Set();

let offerPreparation=null;
let linkedCallOffer=new URLSearchParams(location.search).get('belactieOfferte')||null;
function steelPanel(view,lead="",layout=''){
 const preparation=view==='offers'&&offerPreparation?.viewer===ui.userId?' data-preparation-offer="'+esc(JSON.stringify(offerPreparation.data))+'"':'';
 return `<steel-workspace view="${esc(view)}" viewer="${esc(ui.userId)}" company="${esc(ui.companyId)}" lead="${esc(lead)}" scope="${esc(layout==='controlekamer'?(controlekamerState.companyId==="all"?"":controlekamerState.companyId):"")}" layout="${esc(layout)}"${preparation}${view==='projects'&&linkedProject?' open-project="'+esc(linkedProject)+'"':''}></steel-workspace>`;
}
const preparationAction=async(action,body={})=>{
 const result=await api('/api/steel/action',{method:'POST',body:{action,...body}});
 if(['preparationDocuments','preparationUpdate','preparationSave','preparationDelete','preparationOpen'].includes(action))void noticeCenter.refresh();
 return result;
};
let linkedPreparation=null,linkedProject=null;
const preparationStatuses={
  wachten_op_stukken:'Wachten op stukken',
  wachten_klant:'Wachten op reactie klant',
  klaar_voor_calculatie:'Klaar voor calculatie',
  in_behandeling:'Calculatie in behandeling',
  on_hold:'On hold'
};
function preparationStatusSelect(){
  return `<select name="status">${Object.entries(preparationStatuses).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select>`;
}
function bindPreparationStatus(fields,today,onChange){
  fields.followUp.required=fields.status.value==='wachten_klant';
  fields.status.onchange=()=>{
    const waiting=fields.status.value==='wachten_klant';
    if(waiting&&!fields.followUp.value)fields.followUp.value=suggestedFollowUp(today);
    if(!waiting&&fields.followUp.required)fields.followUp.value='';
    fields.followUp.required=waiting;
    onChange?.();
  };
}
function preparationBlocked(row){
  return row.status==='wachten_op_stukken'||(row.leadId&&(!row.serverUrl||!row.customerId||!row.deadline));
}
function preparationStatusOf(row){
  return row.status==='te_calculeren'?'klaar_voor_calculatie':row.status;
}
function preparationDue(date,today){
  if(!date)return '–';
  const timing=date<today?'late':date===today?'today':'later';
  const label=timing==='late'?'Te laat · ':timing==='today'?'Vandaag · ':'';
  return `<span class="prep-due ${timing}">${label}${esc(date.split('-').reverse().join('-'))}</span>`;
}
function suggestedFollowUp(today){
  const day=new Date(today+'T12:00:00Z');
  for(let left=3;left>0;){
    day.setUTCDate(day.getUTCDate()+1);
    if(day.getUTCDay()%6!==0)left--;
  }
  return day.toISOString().slice(0,10);
}
async function preparationDetails(root,id,today,back,companies,calculators){
  if(root.querySelector('dialog'))return;
  const dialog=document.createElement('dialog');
  dialog.className='offers-dialog prep-detail';
  dialog.setAttribute('aria-label','Traject bewerken');
  dialog.innerHTML='<header><h2>Traject bewerken</h2><button class="offers-dismiss" type="button" aria-label="Sluiten">×</button></header><p role="status">Traject laden…</p>';
  root.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.showModal();
  const message=dialog.querySelector('p');
  try{
    const {row,members,events,fixedCalculators={},attention=null}=await preparationAction('preparationDetail',{id});
    const rights=row.preparationRights;
    companies=companies.filter(c=>c.id===row.company||rights?.transfer!==false&&c.canTransfer!==false);
    if(!dialog.open)return;
    const current=preparationStatusOf(row);
    const changeNames={company:'Bedrijf',offerNumber:'Offertenummer',kind:'Soort',name:'Projectnaam',projectType:'Projecttype',applicant:'Aanvrager',contact:'Contactpersoon',received:'Binnenkomst',deadline:'Indiening',deadlineTime:'Tijdstip indiening',serverUrl:'Stukken op server',status:'Status',calculator:'Calculator',followUp:'Opvolgdatum'};
    function describe(key,value){
      if(!value)return 'Geen';
      if(key==='status')return preparationStatuses[value==='te_calculeren'?'klaar_voor_calculatie':value];
      return ['received','deadline','followUp'].includes(key)?value.split('-').reverse().join('-'):value;
    }
    function history(event){
      const changes=Object.entries(event.changes).map(([key,[before,after]])=>
        `<div>${changeNames[key]} · ${esc(describe(key,before))} → ${esc(describe(key,after))}</div>`).join('');
      return `<li><strong>${esc(event.author)}</strong> · ${esc(new Date(event.created).toLocaleString('nl-NL',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'}))}${changes}${event.note?`<p>${esc(event.note)}</p>`:''}</li>`;
    }
    dialog.querySelector('h2').textContent=row.name;
    if(attention)dialog.insertAdjacentHTML('beforeend','<section data-attention-dialog><p>'+(attention.unseenReminder?'Deze aanvraag is na vijf werkdagen nog niet gezien.':attention.unseen?'Nieuwe aanvraag voor jou.':'Wekelijkse controle: zijn de stukken al ontvangen?')+'</p><button type="button" class="button primary" data-attention-id="'+esc(row.id)+'" data-attention-ack="'+(attention.unseen?'seen':'reviewed')+'">'+(attention.unseen?'Gezien':'Controle uitgevoerd · stukken ontbreken')+'</button><p data-attention-status role="status"></p></section>');
    message.textContent=[row.offerNumber,row.applicant].filter(Boolean).join(' · ');
    if(rights?.edit===false){
      dialog.setAttribute('aria-label','Traject bekijken');
      const details=[
        ['Bedrijf',companies.find(c=>c.id===row.company)?.name],['Soort',row.kind],['Projecttype',row.projectType],
        ['Binnenkomst',describe('received',row.received)],['Indiening',[describe('deadline',row.deadline),row.deadlineTime].filter(Boolean).join(' · ')],
        ['Status',describe('status',current)],['Opvolgdatum',describe('followUp',row.followUp)],
        ['Calculator',members.find(c=>c.id===row.calculatorId)?.name]
      ];
      dialog.insertAdjacentHTML('beforeend',`<dl>${details.map(([label,value])=>`<dt>${label}</dt><dd>${esc(value||'—')}</dd>`).join('')}</dl>
        <h3>Geschiedenis</h3><ol>${events.map(history).join('')||'<li>Nog geen notities of wijzigingen.</li>'}</ol>`);
      return;
    }
    const applicants=await preparationAction('calculationApplicants');
    if(!dialog.open)return;
    dialog.insertAdjacentHTML('beforeend',`<form>
      <label>Bedrijf<select name="targetCompany" required>${companies.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
      <label>Offertenummer<input name="offerNumber" maxlength="80" value="${esc(row.offerNumber||'')}" placeholder="Automatisch"><small>${row.offerNumber?'Maak leeg voor een nieuw automatisch nummer.':'Vul hier een eigen nummer in.'}</small></label>
      <label>Soort<select name="kind" required><option value="ST">ST · Staalbekleding</option><option value="DV">DV · Doorvoeringen</option></select></label>
      <label>Projecttype<select name="projectType">${row.projectType?'':'<option value="">Nog niet gekozen</option>'}<option value="aanbesteding">Aanbesteding</option><option value="opdracht">Opdracht</option></select></label>
      <label class="wide">Projectnaam<input name="name" required minlength="2" maxlength="254" value="${esc(row.name)}"></label>
      <label>Aanvrager zoeken<input type="search" placeholder="Zoek op bedrijfsnaam of plaats" autocomplete="off"></label>
      <label>Aanvrager<select name="customerId" ${row.customerId?'required':''}></select></label>
      <label class="wide">Contactpersoon<select name="contactId"></select><small data-person></small></label>
      <label>Datum binnenkomst<input name="received" type="date" required value="${esc(row.received)}"></label>
      <label>Indieningsdatum<input name="deadline" type="date" ${row.deadline?'required':''} value="${esc(row.deadline)}"></label>
      <label>Tijdstip indiening (optioneel)<input name="deadlineTime" type="time" value="${esc(row.deadlineTime)}"><small>Nederlandse tijd. Leeg betekent de hele dag.</small></label>
      <label class="wide" hidden data-delay-reason>Reden voor uitstel<textarea name="deadlineReason" rows="2" maxlength="2000"></textarea></label>
      <label class="wide">Stukken op server<input name="serverUrl" type="url" placeholder="https://" value="${esc(row.serverUrl||'')}"></label>
      <label>Status${preparationStatusSelect()}</label>
      <label>Verantwoordelijke calculator<select name="calculatorId"><option value="">Niet toegewezen</option>${members.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>
      <label>Opvolgdatum<input name="followUp" type="date" value="${esc(row.followUp)}"></label>
      <label class="wide">Interne notitie<textarea name="note" rows="4" maxlength="4000" placeholder="Welke vraag is gesteld of welke afspraak is gemaakt?"></textarea></label>
      <p role="alert"></p><div class="preparation-actions"><button type="submit" class="offers-primary">Opslaan</button><button type="button" class="button secondary" data-cancel>Annuleren</button></div>
      </form><h3>Geschiedenis</h3><ol>${events.map(history).join('')||'<li>Nog geen notities of wijzigingen.</li>'}</ol>`);
    const form=dialog.querySelector('form'),fields=form.elements,submit=form.querySelector('[type=submit]');
    const checkTerm=()=>{
      const later=!!row.deadline&&fields.deadline.value+'T'+(fields.deadlineTime.value||'24:00')>row.deadline+'T'+(row.deadlineTime||'24:00');
      form.querySelector('[data-delay-reason]').hidden=!later;
      fields.deadlineReason.disabled=!later;fields.deadlineReason.required=later;
    };
    fields.deadline.oninput=fields.deadlineTime.oninput=checkTerm;checkTerm();
    fields.targetCompany.value=row.company;
    fields.targetCompany.disabled=rights?.transfer===false;
    fields.kind.value=row.kind;
    fields.projectType.value=row.projectType||'';
    fields.targetCompany.onchange=()=>{
      const company=fields.targetCompany.value,select=fields.calculatorId;
      const available=company===row.company?members:calculators[company]||[];
      const current=fixedCalculators[company]||select.value;
      select.disabled=fields.status.value==='wachten_op_stukken'&&!!fixedCalculators[company];select.title=select.disabled?'Vaste calculator, instelbaar via Beheer':'';
      select.replaceChildren(new Option('Niet toegewezen',''),...available.map(c=>new Option(c.name,c.id)));
      if(available.some(c=>c.id===current))select.value=current;
    };
    const search=form.querySelector('[type=search]'),customer=fields.customerId,person=fields.contactId;
    const hint=form.querySelector('[data-person]');
    if(row.customerId&&!applicants.some(c=>c.id===row.customerId))
      applicants.push({id:row.customerId,name:row.applicant});
    function filterCustomers(selected){
      const term=search.value.trim().toLowerCase();
      const matches=applicants.filter(c=>[c.name,c.city].join(' ').toLowerCase().includes(term));
      customer.replaceChildren(new Option(matches.length?'Kies een aanvrager':'Geen resultaten',''),
        ...matches.map(c=>new Option([c.name,c.city].filter(Boolean).join(' · '),c.id)));
      customer.value=selected;
    }
    let request=0;
    async function loadContacts(){
      const customerId=customer.value,token=++request;
      const original=customerId===row.customerId;
      person.replaceChildren(new Option('Kies een contactpersoon',''));
      person.required=!!customerId&&(!original||!!row.contactId);
      person.disabled=true;
      hint.textContent=customerId?'Contactpersonen laden…':'Kies eerst een aanvrager.';
      if(!customerId)return;
      try{
        const list=await preparationAction('preparationContacts',{customerId});
        if(token!==request)return;
        for(const c of list)person.add(new Option([c.name,c.email].filter(Boolean).join(' · '),c.id));
        if(original&&row.contactId){
          if(!list.some(c=>c.id===row.contactId))person.add(new Option('Huidige contactpersoon niet meer beschikbaar',row.contactId));
          person.value=row.contactId;
        }
        person.disabled=false;
        hint.textContent=list.length?'':'Geen contactpersonen gevonden bij deze aanvrager.';
      }catch(error){if(token===request)hint.textContent=error.message;}
    }
    filterCustomers(row.customerId);
    search.oninput=()=>{filterCustomers('');void loadContacts();};
    customer.onchange=loadContacts;
    void loadContacts();
    fields.status.value=current;
    if(row.calculatorId&&!members.some(c=>c.id===row.calculatorId))
      fields.calculatorId.add(new Option('Niet meer beschikbaar',row.calculatorId));
    fields.calculatorId.value=row.calculatorId;
    function fixedCalculator(){
      if(rights?.transfer===false){fields.calculatorId.disabled=true;return;}
      const fixed=fixedCalculators[fields.targetCompany.value];fields.calculatorId.disabled=fields.status.value==='wachten_op_stukken'&&!!fixed;if(fields.calculatorId.disabled)fields.calculatorId.value=fixed;fields.calculatorId.title=fields.calculatorId.disabled?'Vaste calculator, instelbaar via Beheer':'';}
    fixedCalculator();fields.status.addEventListener('change',fixedCalculator);
    bindPreparationStatus(fields,today);
    fields.note.oninput=()=>{submit.textContent=fields.note.value.trim()?'Notitie toevoegen en opslaan':'Opslaan';};
    form.querySelector('[data-cancel]').onclick=()=>dialog.close();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      if(customer.value!==row.customerId&&person.disabled){
        form.querySelector('[role=alert]').textContent='Kies een aanvrager en contactpersoon.';
        return;
      }
      const data=Object.fromEntries(new FormData(form));
      submit.disabled=true;
      dialog.oncancel=e=>e.preventDefault();
      dialog.querySelectorAll('button:not(#toast-root *)').forEach(button=>button.disabled=true);
      try{
        await preparationAction('preparationUpdate',{id,revision:row.revision,...data});
        dialog.close();
        if(root.isConnected)await back('Traject bijgewerkt.');
      }catch(error){
        form.querySelector('[role=alert]').textContent=error.message;
        dialog.oncancel=null;
        dialog.querySelectorAll('button:not(#toast-root *)').forEach(button=>button.disabled=false);
      }
    };
  }catch(error){message.textContent=error.message;}
}
const preparationRoots=new WeakSet();
function bindPreparationDialogs(root){
  if(preparationRoots.has(root))return;
  preparationRoots.add(root);
  let pressed;
  function outside(event){
    const dialog=event.target;
    if(!dialog.matches('dialog.offers-dialog[open]'))return;
    const rect=dialog.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)return dialog;
  }
  root.addEventListener('pointerdown',event=>{pressed=outside(event);},true);
  root.addEventListener('click',event=>{
    const dialog=pressed;
    pressed=null;
    if(!dialog||dialog!==outside(event)||dialog.querySelector('[type=submit]:disabled'))return;
    if(dialog.requestClose)dialog.requestClose();
    else if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
  },true);
}

function bindPreparationTable(table,viewer,rows,names,calculators,offerCompanies){
  const key='nieuw.table.v1.'+viewer;
  let saved;
  try{saved=JSON.parse(localStorage.getItem(key));}catch{}
  const heads=[...table.tHead.rows[0].cells],body=table.tBodies[0];
  const items=rows.map((r,i)=>({
    tr:body.rows[i],
    values:[r.kind+' '+(r.projectType||''),names.get(r.company),r.offerNumber,r.name,r.applicant,
      r.received,[r.deadline,r.deadlineTime].filter(Boolean).join(" "),preparationStatuses[preparationStatusOf(r)],r.followUp,
      calculators[r.company]?.find(c=>c.id===r.calculatorId)?.name,
      r.serverUrl?'Aanwezig':'Ontbreekt',preparationBlocked(r)?0:offerCompanies.includes(r.company)?2:1]
  }));
  const collator=new Intl.Collator('nl',{numeric:true,sensitivity:'base'});
  let active=saved?.sort,dir=saved?.dir===-1?-1:1;
  const clamp=n=>Math.max(80,Math.min(1200,Math.round(n)));
  const widths=heads.map((th,i)=>Number.isFinite(saved?.widths?.[i])?clamp(saved.widths[i]):null);
  const remember=()=>{try{localStorage.setItem(key,JSON.stringify({sort:active,dir,widths}));}catch{}};
  function sort(){
    heads.forEach((head,i)=>{
      if(i===active)head.setAttribute('aria-sort',dir===1?'ascending':'descending');
      else head.removeAttribute('aria-sort');
      head.querySelector('span').textContent=i===active?(dir===1?'↑':'↓'):'↕';
    });
    if(!heads[active])return;
    const sorted=items.slice().sort((a,b)=>{
      const x=a.values[active]??'',y=b.values[active]??'';
      if(x===''||y==='')return Number(x==='')-Number(y==='');
      return dir*collator.compare(x,y);
    });
    for(const item of sorted)body.append(item.tr);
  }
  const group=document.createElement('colgroup');
  const cols=heads.map(()=>group.appendChild(document.createElement('col')));
  table.prepend(group);
  const base=[145,125,155,250,220,165,155,190,140,150,270,400];
  function layout(){
    const free=widths.filter(w=>w===null).length;
    const total=base.reduce((sum,w,i)=>sum+(widths[i]??w),0);
    const extra=Math.max(0,table.parentElement.clientWidth-total)/(free||1);
    const sizes=base.map((w,i)=>widths[i]??(w+extra));
    table.style.width=sizes.reduce((a,b)=>a+b,0)+'px';
    cols.forEach((col,i)=>{
      col.style.width=sizes[i]+'px';
      heads[i].lastElementChild.setAttribute('aria-valuenow',Math.round(sizes[i]));
    });
  }
  heads.forEach((head,i)=>{
    const label=head.textContent;
    head.innerHTML='<button type="button">'+esc(label)+' <span aria-hidden="true"></span></button><div class="offer-resize" tabindex="0" role="separator" aria-orientation="vertical" aria-valuemin="80" aria-valuemax="1200"></div>';
    const handle=head.lastElementChild;
    handle.setAttribute('aria-label','Breedte '+label);
    handle.title='Sleep voor breedte · dubbelklik om te herstellen';
    head.firstElementChild.onclick=()=>{
      dir=active===i?-dir:1;
      active=i;
      sort();remember();
    };
    handle.ondblclick=()=>{widths[i]=null;layout();remember();};
    handle.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();
      widths[i]=clamp(head.offsetWidth+(e.key==='ArrowRight'?10:-10));
      layout();remember();
    };
    handle.onpointerdown=e=>{
      if(e.button!==0)return;
      e.preventDefault();
      const start=e.clientX,width=head.offsetWidth;
      handle.setPointerCapture(e.pointerId);
      handle.onpointermove=move=>{
        widths[i]=clamp(width+move.clientX-start);
        layout();
      };
      handle.onlostpointercapture=()=>{handle.onpointermove=null;remember();};
    };
  });
  sort();layout();
  const observer=new ResizeObserver(()=>{
    if(table.isConnected)layout();
    else observer.disconnect();
  });
  observer.observe(table.parentElement);
}

async function mountPreparation(root,viewer,start,notice='',filter='all'){
  bindPreparationDialogs(root);
  root.innerHTML=`<header class="offers-header"><h1>Nieuw</h1><button type="button" class="offers-primary" data-new disabled><span aria-hidden="true">+</span> Nieuw traject</button></header>
    <div class="offers-toolbar"><strong data-count></strong><button type="button" class="button secondary" data-refresh>Vernieuwen</button></div>
    <div class="prep-filters" aria-label="Filter op status"></div><p role="status"></p><div class="offers-table-frame"><div class="offers-scroll" tabindex="0" aria-label="Nieuwe trajecten"><table><thead><tr>
    ${['ST/DV','Bedrijf','Offertenummer','Projectnaam','Aanvrager','Datum binnenkomst','Indieningsdatum','Status','Opvolgdatum','Calculator','Stukken','Actie'].map(label=>'<th scope="col">'+label+'</th>').join('')}
    </tr></thead><tbody></tbody></table></div></div>`;
  const create=root.querySelector('[data-new]'),refresh=root.querySelector('[data-refresh]'),status=root.querySelector('[role=status]');
  const back=(message='')=>mountPreparation(root,viewer,start,typeof message==='string'?message:'',filter);
  refresh.onclick=()=>back();
  status.textContent='Trajecten laden…';
  try{
    const {companies,rows,today,previews={},offerCompanies=[],calculators={}}=await preparationAction('preparationList');
    if(!create.isConnected)return;
    const localNow=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format(new Date());
    const names=new Map(companies.map(c=>[c.id,c.name]));
    const createCompanies=companies.filter(c=>c.canCreate!==false);
    const date=value=>value?value.split('-').reverse().join('-'):'–';
    root.querySelector('[data-count]').textContent=rows.length+' '+(rows.length===1?'traject':'trajecten');
    root.querySelector('tbody').innerHTML=rows.map(row=>`<tr data-trajectory="${esc(row.id)}">
      <td><span class="offer-kind offer-kind-${row.kind==='DV'?'DV':'ST'}">${esc(row.kind)}</span>${row.projectType?'<span class="offer-request">'+(row.projectType==='opdracht'?'Opdracht':'Aanbesteding')+'</span>':''}</td>
      <td>${esc(names.get(row.company))}</td><td>${esc(row.offerNumber||'–')}</td><td><button type="button" class="prep-name" data-detail>${esc(row.name)}</button></td><td>${esc(row.applicant)}</td>
      <td>${esc(date(row.received))}</td><td>${esc(date(row.deadline))}${row.deadlineTime?' · '+esc(row.deadlineTime):''}</td><td><span class="prep-status ${preparationStatusOf(row)}">${preparationStatuses[preparationStatusOf(row)]}</span>${row.deadline&&(row.deadline<today||row.deadline===today&&row.deadlineTime&&row.deadlineTime<=localNow)?' <strong class="ck-offer-overdue">· Te laat</strong>':''}</td>
      <td>${preparationDue(row.followUp,today)}</td><td>${esc(calculators[row.company]?.find(c=>c.id===row.calculatorId)?.name||'Niet toegewezen')}</td>
      <td><div class="preparation-actions">${row.serverUrl?'<a class="button secondary small" href="'+esc(row.serverUrl)+'" target="_blank" rel="noopener noreferrer">Stukken op server</a>':''}
        <button type="button" class="button secondary small" data-documents="${esc(row.id)}">${row.serverUrl?'Link wijzigen':'Stukken op server'}</button>
        ${row.status==='wachten_op_stukken'?'<button type="button" class="button secondary small" data-documents="'+esc(row.id)+'">Klaar voor calculatie</button>':''}</div></td>
      <td><div class="preparation-actions"><button type="button" class="button secondary small" data-open="${esc(row.id)}" ${preparationBlocked(row)?'disabled title="Zet het traject eerst klaar voor calculatie"':''}>Calculatie openen</button>
      ${!preparationBlocked(row)&&offerCompanies.includes(row.company)?`<button type="button" class="button secondary small" data-prepare-offer="${esc(row.id)}">Offerte aanmaken</button>`:''}
      <button type="button" class="button secondary small" data-remove-preparation="${esc(row.id)}" aria-label="Traject ${esc(row.name)} verwijderen">Verwijderen</button></div></td></tr>`).join('')||
      '<tr><td colspan="12" class="offers-empty">Nog geen trajecten.'+(createCompanies.length?' Klik op Nieuw traject om een aanvraag in te voeren.':'')+'</td></tr>';
    const trs=root.querySelectorAll('[data-trajectory]');
    rows.forEach(({preparationRights:rights},i)=>{
      if(!rights)return;
      if(!rights.edit)trs[i].querySelectorAll('[data-documents]').forEach(button=>button.remove());
      if(!rights.open)trs[i].querySelector('[data-open]')?.remove();
      if(!rights.remove)trs[i].querySelector('[data-remove-preparation]')?.remove();
    });
    bindPreparationTable(root.querySelector('table'),viewer,rows,names,calculators,offerCompanies);
    const filters=root.querySelector('.prep-filters');
    const groups={all:'Alle trajecten',...preparationStatuses};
    filters.innerHTML=Object.entries(groups).map(([key,label])=>{
      const count=rows.filter(row=>key==='all'||preparationStatusOf(row)===key).length;
      return `<button type="button" data-filter="${key}">${label} (${count})</button>`;
    }).join('');
    function applyFilter(key){
      filter=key;
      for(const button of filters.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.filter===key));
      let shown=0;
      rows.forEach((row,index)=>{
        trs[index].hidden=key!=='all'&&preparationStatusOf(row)!==key;
        if(!trs[index].hidden)shown++;
      });
      status.textContent=rows.length&&!shown?'Geen trajecten met deze status.':'';
    }
    filters.onclick=event=>{
      const button=event.target.closest('button');
      if(button)applyFilter(button.dataset.filter);
    };
    applyFilter(filter);
    if(notice)status.textContent=notice;
    if(linkedPreparation){
      const id=linkedPreparation;
      linkedPreparation=null;
      void preparationDetails(root,id,today,back,companies,calculators);
    }
    if(createCompanies.length){
      create.disabled=false;
      create.onclick=()=>preparationForm(root,viewer,createCompanies,start,back,previews,today);
    }else create.remove();
    root.querySelector('tbody').onclick=async event=>{
      const tr=event.target.closest('[data-trajectory]');
      if(tr&&(!event.target.closest('button,a')||event.target.closest('[data-detail]'))){
        void preparationDetails(root,tr.dataset.trajectory,today,back,companies,calculators);
        return;
      }
      const remove=event.target.closest('[data-remove-preparation]');
      if(remove){
        const row=rows.find(item=>item.id===remove.dataset.removePreparation);
        if(!row||remove.disabled)return;
        const label=row.name+(row.offerNumber?' ('+row.offerNumber+')':'');
        if(!window.confirm('Traject “'+label+'” verwijderen uit Nieuw?\n\nEen bestaande calculatie en de bestanden op de server blijven bewaard.'))return;
        const actions=remove.closest('tr');
        actions.inert=true;
        remove.disabled=true;
        try{
          await preparationAction('preparationDelete',{id:row.id,revision:row.revision,openedAt:row.openedAt});
          if(remove.isConnected)await back('Traject “'+label+'” verwijderd.');
        }catch(error){
          actions.inert=false;
          remove.disabled=false;
          status.textContent=error.message;
        }
        return;
      }
      const documents=event.target.closest('[data-documents]');
      if(documents){
        const row=rows.find(item=>item.id===documents.dataset.documents);
        if(row)void preparationDocuments(root,row,back);
        return;
      }
      const offer=event.target.closest('[data-prepare-offer]');
      if(offer){
        const row=rows.find(item=>item.id===offer.dataset.prepareOffer);
        if(row&&ui.userId===viewer&&ui.route==='nieuw'&&canOpenRoute('offers')){
          offerPreparation={viewer,data:row};navTo('offers');
        }
        return;
      }
      const button=event.target.closest('[data-open]');
      if(!button||button.disabled)return;
      button.disabled=true;
      try{
        const prepared=await preparationAction('preparationOpen',{id:button.dataset.open});
        if(button.isConnected)start(prepared);
      }catch(error){status.textContent=error.message;button.disabled=false;}
    };
  }catch(error){status.textContent=error.message;}
}
async function preparationDocuments(root,row,back){
  if(root.querySelector('[data-documents-dialog]'))return;
  const dialog=document.createElement('dialog');
  dialog.className='offers-dialog';dialog.dataset.documentsDialog='';
  dialog.setAttribute('aria-labelledby','documents-title');
  dialog.innerHTML=`<header><h2 id="documents-title">Stukken op server</h2><button type="button" class="offers-dismiss" data-close aria-label="Sluiten">×</button></header>
    <p>${esc(row.name)}</p><form>
    <label>Link naar de stukken<input type="url" name="serverUrl" maxlength="2048" placeholder="https://" value="${esc(row.serverUrl||'')}"></label>
    ${!row.customerId?'<label>Aanvrager<select name="customerId"><option value="">Kies een bedrijf</option></select></label>':''}
    ${!row.deadline?'<label>Indieningsdatum<input type="date" name="deadline" min="'+esc(row.received)+'"></label><label>Tijdstip indiening (optioneel)<input type="time" name="deadlineTime"></label>':''}
    <p data-message role="alert"></p><div class="preparation-actions"><button type="button" class="button secondary" data-close>Annuleren</button>
    <button type="submit" class="button secondary" value="save">Link opslaan</button>
    <button type="submit" class="offers-primary" value="ready">Klaar voor calculatie</button></div></form>`;
  root.append(dialog);
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.querySelectorAll('[data-close]').forEach(button=>button.onclick=()=>dialog.close());
  dialog.showModal();
  const customer=dialog.querySelector('[name=customerId]'),message=dialog.querySelector('[data-message]');
  let loading=!!customer,busy=false;
  if(customer){
    customer.disabled=true;
    try{
      const applicants=await preparationAction('calculationApplicants');
      if(!dialog.isConnected)return;
      customer.innerHTML='<option value="">Kies een bedrijf</option>'+applicants.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
      customer.disabled=false;loading=false;
    }catch(error){message.textContent=error.message;}
  }
  dialog.querySelector('form').onsubmit=async event=>{
    event.preventDefault();
    if(busy||loading)return;
    const values=Object.fromEntries(new FormData(event.currentTarget)),ready=event.submitter?.value==='ready';
    if(ready&&(!values.serverUrl||(!row.customerId&&!values.customerId)||(!row.deadline&&!values.deadline))){
      message.textContent='Vul de serverlink, aanvrager en indieningsdatum in voordat je het traject klaarzet.';return;
    }
    busy=true;dialog.querySelectorAll('[type=submit]').forEach(b=>b.disabled=true);
    try{
      await preparationAction('preparationDocuments',{id:row.id,revision:row.revision,...values,ready});
      dialog.close();await back(ready?'Klaar voor calculatie. De stukken zijn binnen.':'Serverlink opgeslagen.');
    }catch(error){message.textContent=error.message;}
    finally{busy=false;dialog.querySelectorAll('[type=submit]').forEach(b=>b.disabled=false);}
  };
}
function preparationForm(root,viewer,companies,start,back,previews={},today) {
  const key='calculation-preparation:'+viewer, requestId=crypto.randomUUID();
  let draft={};
  try { draft=JSON.parse(sessionStorage.getItem(key))||{}; } catch {}
  const choice=(name,title,items)=>`<div class="nt-panel"><fieldset class="nt-group"><legend>${title}<small aria-hidden="true" data-choice-status="${name}"></small></legend><input type="hidden" name="${name}"><div class="nt-options">${items.map(([value,label,badge,description])=>`<button type="button" class="nt-choice" data-group="${name}" data-value="${esc(value)}" aria-pressed="false"><span class="nt-badge" data-badge="${esc(value)}">${badge}</span><span><strong>${esc(label)}</strong>${description?`<small>${description}</small>`:''}</span><span class="nt-radio" aria-hidden="true"></span></button>`).join('')}</div></fieldset></div>`;
  const logo=id=>{
    const src=companyLogoSource(state.companies.find(c=>c.id===id));
    return src?`<img src="${esc(src)}" alt="">`:'';
  };
  const kinds={ST:'Staalbekleding',DV:'Doorvoeringen'};
  const types={aanbesteding:'Aanbesteding',opdracht:'Opdracht'};
  root.innerHTML=`<div class="nt-page"><header class="offers-header"><div><h1>Nieuw traject</h1><p>Leg het project vast en start daarna de calculatie.</p></div><button type="button" class="button secondary" data-back>← Terug naar overzicht</button></header>
    <form class="nt-layout">
      <div class="nt-card nt-fields">
        <section>${choice('company','Bedrijf',companies.map(c=>[c.id,c.name,logo(c.id)]))}</section>
        <section class="nt-pair nt-choices">${choice('kind','Soort',Object.entries(kinds).map(([value,label])=>[value,value,value,label]))}${choice('projectType','Projecttype',Object.entries(types).map(([value,label])=>[value,label,icon(value==='opdracht'?'check':'building')]))}</section>
        <section class="nt-panel"><h2>Project<small data-project-status></small></h2><div class="nt-pair"><label>Projectnaam<input name="name" required minlength="2" maxlength="254" placeholder="Bijvoorbeeld: Distributiecentrum Heerenveen-Zuid"></label>
          <div><label for="applicant-search">Aanvrager</label><input type="hidden" name="customerId"><div data-lookup><div class="nt-search">${icon('search')}<input id="applicant-search" type="search" placeholder="Zoek op bedrijfsnaam of plaats" autocomplete="off" aria-controls="applicant-list" disabled></div><div id="applicant-list"></div><small data-search-status role="status"></small>
            <button type="button" class="button secondary small" data-add-applicant aria-haspopup="dialog" hidden>+ Nieuwe klant toevoegen</button>
          </div><div class="nt-selected" data-selected hidden><span></span><button type="button" class="button secondary" data-change>Wijzigen</button></div></div></div>
          <div class="nt-contact">
            <label for="nt-person">Contactpersoon <small>Verplicht</small></label>
            <select id="nt-person" name="contactId" required disabled aria-describedby="nt-person-help"><option value="">Kies eerst een aanvrager</option></select>
            <small id="nt-person-help" role="status"></small>
            <button type="button" class="button secondary small" data-add-person aria-haspopup="dialog" hidden>+ Nieuwe contactpersoon</button>
            <button type="button" class="button secondary" data-retry-contacts hidden>Opnieuw laden</button>
          </div>
        </section>
        <section class="nt-panel"><h2>Offertenummer en stukken</h2>
          <div class="nt-pair">
            <label>Eigen offertenummer<input name="offerNumber" maxlength="80" placeholder="Automatisch" autocomplete="off">
              <small>Laat leeg voor de automatische nummering van het gekozen bedrijf.</small></label>
            <label>Stukken op server<input type="url" name="serverUrl" maxlength="2048" placeholder="https://" aria-describedby="nt-link-help">
              <small id="nt-link-help" role="status">Optioneel. Plak de link naar de projectmap.</small></label>
          </div>
        </section>
        <section class="nt-panel"><h2>Opvolging</h2>
          <div class="nt-pair">
            <label>Status${preparationStatusSelect()}<small data-status-help></small></label>
            <label>Opvolgdatum<input type="date" name="followUp"><small data-follow-help></small></label>
          </div>
        </section>
        <section class="nt-panel"><h2>Datums<small>Indieningsdatum verplicht</small></h2><div class="nt-pair"><label>Datum binnenkomst<input type="date" name="received" required></label><label>Indieningsdatum<input type="date" name="deadline" required aria-describedby="nt-deadline"><small id="nt-deadline"></small></label></div><label>Tijdstip indiening (optioneel)<input type="time" name="deadlineTime"><small>Nederlandse tijd. Zonder tijdstip geldt de hele indieningsdag.</small></label></section>
      </div>
      <aside class="nt-card nt-summary" aria-label="Samenvatting"><div class="nt-panel"><h2 data-number-title>Verwacht offertenummer</h2><output data-number></output><small data-number-help></small></div><dl class="nt-panel"></dl><p data-ready role="status"></p><button class="offers-primary" type="submit" value="save" disabled>Traject opslaan</button><button class="button secondary" type="submit" value="start" disabled>Calculatie starten →</button><p data-message role="status">Klanten laden…</p><button type="button" data-retry class="button secondary" hidden>Opnieuw laden</button></aside>
    </form></div>`;
  const form=root.querySelector('form'), fields=form.elements;
  const find=s=>form.querySelector(s);
  const project=fields.namedItem('name'), search=find('#applicant-search'), results=find('#applicant-list'), buttons=[...form.querySelectorAll('[type=submit]')];
  const message=find('[data-message]'), selected=find('[data-selected]'), retry=find('[data-retry]');
  let applicants=[], busy=false;
  const personSelect=fields.contactId, personHelp=find('#nt-person-help'), retryContacts=find('[data-retry-contacts]');
  let people=[], contactRequest=0;
  const addApplicant=find('[data-add-applicant]'),addPerson=find('[data-add-person]');
  const canCreate=()=>canOpenRoute('customers')&&(!companies.some(c=>c.canAddCustomer!==undefined)||
    companies.some(c=>c.id===fields.company.value&&c.canAddCustomer));
  const directoryApi=(path,body)=>api('/api/'+path,body?{method:'POST',body}:{method:'GET'});
  const searchable=c=>({...c,searchText:normalize(c.name+' '+(c.city||''))});
  let definitions;
  async function createInDirectory(button){
    if(button.disabled||!canCreate())return;
    const customerId=fields.customerId.value;
    button.disabled=true;
    try{
      definitions??=(await directoryApi('customers')).definitions;
      if(!form.isConnected||customerId!==fields.customerId.value||busy)return;
      if(button===addApplicant){
        openNewCustomerDialog(root,{
          fields:definitions.customer,name:search.value.trim(),api:directoryApi,
          onSelect:customer=>{
            if(!form.isConnected)return;
            const {id,values}=customer;
            applicants=applicants.filter(c=>c.id!==id);
            applicants.push(searchable({id,name:values.name,city:values.city}));
            applicants.sort((a,b)=>a.name.localeCompare(b.name,'nl'));
            search.disabled=false;
            message.textContent='';
            showApplicant(id);
            changed();
            addPerson.focus();
          }
        });
      }else{
        openNewContactDialog(root,{
          fields:definitions.contact,customer:{id:customerId},api:directoryApi,
          onSelect:async result=>{
            if(!form.isConnected||fields.customerId.value!==customerId)return;
            await loadContacts(customerId,result.contactId);
            if(!form.isConnected||fields.customerId.value!==customerId)return;
            changed();
            personSelect.focus();
          }
        });
      }
    }catch(error){
      (button===addApplicant?find('[data-search-status]'):personHelp).textContent=error.message;
    }finally{button.disabled=false;}
  }
  addApplicant.onclick=()=>createInDirectory(addApplicant);
  addPerson.onclick=()=>createInDirectory(addPerson);
  const dateFormat=new Intl.DateTimeFormat('nl-NL',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
  const printDay=v=>v?dateFormat.format(new Date(v+'T12:00:00Z')).replaceAll('.',''):'';
  const normalize=v=>v.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('nl');
  fields.kind.value=Object.hasOwn(kinds,draft.kind)?draft.kind:'';
  fields.projectType.value=draft.projectType==='opdracht'?'opdracht':'aanbesteding';
  project.value=draft.name||'';
  fields.received.value=draft.received||new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(new Date());
  fields.deadline.value=draft.deadline||'';
  fields.deadlineTime.value=draft.deadlineTime||'';
  fields.offerNumber.value=draft.offerNumber||'';
  fields.serverUrl.value=draft.serverUrl||'';
  fields.status.value=Object.hasOwn(preparationStatuses,draft.status)?draft.status:'klaar_voor_calculatie';
  fields.followUp.value=draft.followUp||'';
  bindPreparationStatus(fields,today,changed);
  fields.customerId.value=draft.customerId||'';
  const values=()=>Object.fromEntries(new FormData(form));
  function refresh(){
    const v=values(), customer=applicants.find(c=>c.id===v.customerId), company=companies.find(c=>c.id===v.company);
    for(const b of form.querySelectorAll('[data-group]'))b.setAttribute('aria-pressed',String(v[b.dataset.group]===b.dataset.value));
    project.setCustomValidity(v.name.trim().length<2?'Vul minstens twee tekens in.':'');
    const choices={company:company?.name,kind:v.kind,projectType:types[v.projectType]};
    for(const label of form.querySelectorAll('[data-choice-status]')){
      const value=choices[label.dataset.choiceStatus];
      label.textContent=value?'Gekozen: '+value:'Nog kiezen';
      label.classList.toggle('nt-pending',!value);
    }
    const projectStatus=find('[data-project-status]');
    const person=people.find(c=>c.id===v.contactId);
    const complete=v.name.trim().length>=2&&!!customer&&!!person;
    projectStatus.textContent=complete?'Ingevuld':'Nog invullen';
    projectStatus.classList.toggle('nt-pending',!complete);
    const manual=v.offerNumber.trim();
    const number=manual||previews[v.company]?.[v.kind];
    find('[data-number-title]').textContent=manual?'Eigen offertenummer':'Verwacht offertenummer';
    const link=URL.canParse(v.serverUrl)?new URL(v.serverUrl):null;
    const invalidLink=v.serverUrl&&(!link||!['https:','http:'].includes(link.protocol)||link.username||link.password||fields.serverUrl.validity.typeMismatch);
    const linkHelp=find('#nt-link-help');
    linkHelp.textContent=invalidLink?'Vul een geldige http- of https-link naar de stukken in.':'Optioneel. Plak de link naar de projectmap.';
    linkHelp.classList.toggle('nt-error',!!invalidLink);
    find('[data-number]').textContent=number||'—';
    find('[data-number]').classList.toggle('nt-empty',!number);
    find('[data-number-help]').textContent=number?'Wordt definitief bij het opslaan.':'Kies een bedrijf en een soort.';
    const days=(fields.deadline.valueAsNumber-fields.received.valueAsNumber)/86400000;
    const help=find('#nt-deadline');
    help.textContent=!v.deadline?'Verplicht. De uiterste dag waarop de offerte binnen moet zijn.':!v.received?'Vul de datum van binnenkomst in.':days<0?'Let op: deze datum ligt vóór de datum van binnenkomst.':days===0?'Dezelfde dag als binnenkomst.':`${days} ${days===1?'dag':'dagen'} na binnenkomst.`;
    help.classList.toggle('nt-error',days<0);
    if(fields.deadline.min!==v.received)fields.deadline.min=v.received;
    const rows=[['Bedrijf',company?.name,'nog kiezen'],['Soort',v.kind&&`${v.kind} · ${kinds[v.kind]}`,'nog kiezen'],['Projecttype',types[v.projectType]],['Status',preparationStatuses[v.status]],['Project',v.name.trim(),'nog invullen'],['Aanvrager',customer?.name,'nog kiezen'],['Contactpersoon',person?.name,customer?'nog kiezen':'eerst aanvrager kiezen'],['Binnenkomst',printDay(v.received),'geen'],['Indiening',[printDay(v.deadline),v.deadlineTime].filter(Boolean).join(' · '),'geen']];
    if(v.followUp)rows.push(['Opvolging',printDay(v.followUp)]);
    if(link&&!invalidLink)rows.push(['Stukken op server',link.host]);
    const blocked=preparationBlocked(v);
    find('[data-status-help]').textContent=blocked?'Sla het traject op en zet het via Stukken op server klaar voor calculatie.':'';
    find('[data-follow-help]').textContent=fields.followUp.required?'Verplicht bij wachten op reactie van de klant.':'Optioneel';
    find('dl').innerHTML=rows.map(([label,value,empty],i)=>`<div><dt>${label}</dt><dd class="${value?'':'nt-empty'}">${i===0&&value?logo(v.company):''}${esc(value||empty)}</dd></div>`).join('');
    const missing=[!company&&'bedrijf',!v.kind&&'soort',!v.name.trim()&&'projectnaam',!customer&&'aanvrager',!person&&'contactpersoon',!v.received&&'datum binnenkomst',!v.deadline&&'indieningsdatum',fields.followUp.required&&!v.followUp&&'opvolgdatum'].filter(Boolean);
    const problem=missing.length?'Nog nodig: '+new Intl.ListFormat('nl').format(missing)+'.':v.name.trim().length<2?'Vul minstens twee tekens in bij projectnaam.':days<0?'Controleer de indieningsdatum.':invalidLink?'Controleer de link naar de stukken.':'';
    const ready=find('[data-ready]');
    ready.textContent=problem||'Alles is ingevuld.';
    ready.classList.toggle('nt-ready',!problem);
    addApplicant.hidden=!canCreate();
    addPerson.hidden=!v.customerId||!canCreate();
    for(const b of buttons){
      const start=b.value==='start';
      if(start)b.hidden=company?.canStart===false;
      b.disabled=busy||!!problem||start&&(blocked||b.hidden);
    }
  }
  function changed(){
    refresh();
    try { sessionStorage.setItem(key,JSON.stringify(values())); } catch {}
  }
  function showMatches(){
    const terms=normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    const matches=terms.length?applicants.filter(c=>terms.every(t=>c.searchText.includes(t))):[];
    results.innerHTML=matches.map(c=>`<button type="button" data-applicant="${esc(c.id)}"><strong>${esc(c.name)}</strong><span>${esc(c.city)}</span></button>`).join('');
    find('[data-search-status]').textContent=!terms.length?'Typ een paar letters om in het klantenbestand te zoeken.':!matches.length?'Geen aanvrager gevonden met deze zoekterm.':`${matches.length} ${matches.length===1?'resultaat':'resultaten'}. Klik om te kiezen.`;
  }
  async function loadContacts(customerId,preferredId){
    const request=++contactRequest;
    people=[];
    retryContacts.hidden=true;
    personSelect.disabled=true;
    personSelect.replaceChildren(new Option(customerId?'Contactpersonen laden…':'Kies eerst een aanvrager',''));
    personHelp.textContent='';
    addPerson.hidden=!customerId||!canCreate();
    if(!customerId)return;
    try{
      const contacts=await preparationAction('preparationContacts',{customerId});
      if(request!==contactRequest||!form.isConnected)return;
      people=contacts;
      personSelect.replaceChildren(new Option(people.length?'Kies een contactpersoon':'Geen contactpersonen beschikbaar',''));
      for(const person of people){
        personSelect.add(new Option([person.name,person.email].filter(Boolean).join(' · '),person.id));
      }
      personSelect.disabled=!people.length;
      if(people.some(person=>person.id===preferredId))personSelect.value=preferredId;
      if(!people.length)personHelp.textContent=canCreate()?'Voeg een contactpersoon toe voor deze aanvrager.':'Voeg eerst een contactpersoon toe bij deze aanvrager in het klantenbestand.';
      retryContacts.hidden=!!people.length;
      refresh();
    }catch(error){
      if(request!==contactRequest||!form.isConnected)return;
      personSelect.replaceChildren(new Option('Laden mislukt',''));
      personHelp.textContent=error.message;
      retryContacts.hidden=false;
    }
  }
  retryContacts.onclick=()=>loadContacts(fields.customerId.value,draft.contactId);
  function showApplicant(id,preferredId){
    const c=applicants.find(item=>item.id===id);
    fields.customerId.value=c?.id||'';
    void loadContacts(fields.customerId.value,preferredId);
    selected.hidden=!c;
    find('[data-lookup]').hidden=!!c;
    selected.querySelector('span').innerHTML=c?`<strong>${esc(c.name)}</strong><small>${esc(c.city)}</small>`:'';
    search.value='';
    showMatches();
  }
  const backButton=root.querySelector('[data-back]');
  backButton.onclick=()=>back();
  form.onclick=e=>{
    const b=e.target.closest('[data-group]');
    if(b){fields.namedItem(b.dataset.group).value=b.dataset.value;changed();}
  };
  results.onclick=e=>{
    const b=e.target.closest('[data-applicant]');
    if(b){showApplicant(b.dataset.applicant);changed();find('[data-change]').focus();}
  };
  find('[data-change]').onclick=()=>{showApplicant('');changed();search.focus();};
  search.oninput=showMatches;
  search.onkeydown=e=>{if(e.key==='ArrowDown'||e.key==='Enter'){e.preventDefault();results.querySelector('button')?.focus();}};
  form.oninput=e=>{if(e.target!==search&&e.target!==fields.status)changed();};
  form.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();
    if(busy||buttons[0].disabled||!form.reportValidity())return;
    const data=values(), open=e.submitter?.value==='start';
    data.name=data.name.trim();
    busy=true;
    backButton.disabled=true;
    find('.nt-fields').inert=true;
    refresh();
    try {
      const {id,offerNumber}=await preparationAction('preparationSave',{...data,id:requestId});
      try {sessionStorage.removeItem(key);} catch {}
      if(!form.isConnected)return;
      let prepared;
      if(open){
        try { prepared=await preparationAction('preparationOpen',{id}); }
        catch(error){
          if(form.isConnected)back('Traject opgeslagen met offertenummer '+offerNumber+'. '+error.message);
          return;
        }
      }
      if(form.isConnected){if(open)start(prepared);else back('Traject opgeslagen met offertenummer '+offerNumber+'.');}
    } catch(error){message.textContent=error.message;
      busy=false;
      backButton.disabled=false;
      find('.nt-fields').inert=false;
      refresh();}
  };
  async function load(){
    retry.hidden=true;
    try{
      const customers=await preparationAction('calculationApplicants');
      if(!form.isConnected)return;
      applicants=customers.sort((a,b)=>a.name.localeCompare(b.name,'nl')).map(searchable);
      addApplicant.hidden=!canCreate();
      search.disabled=!customers.length&&!canCreate();
      message.textContent=customers.length?'':'Er staan nog geen bedrijven in het klantenbestand.';
      showApplicant(fields.customerId.value,draft.contactId);refresh();
    } catch(error){message.textContent=error.message;retry.hidden=false;}
  }
  retry.onclick=load;
  refresh();showMatches();return load();
}

let preparedCalculation=null;
function canManageCompanyTerms(){return isChief()&&!hasCompanyScope(currentUser())&&canOpenRoute('settings');}
function companyTermsButton(){return canManageCompanyTerms()?btn('Algemene voorwaarden','company-terms','secondary'):'';}
async function openCompanyTerms(){
 if(!canManageCompanyTerms()||document.querySelector('#company-terms-editor'))return;
 const companyId=company().id||state.companies[0]?.id;
 const request=(action,data={})=>api('/api/steel/action',{method:'POST',body:{action,company:companyId,...data}});
 const dialog=document.createElement('dialog');
 dialog.id='company-terms-editor';
 dialog.setAttribute('aria-labelledby','company-terms-title');
 dialog.style.cssText='max-width:min(48rem,95vw);width:100%;max-height:90vh;padding:1.5rem;border:1px solid #ccc;border-radius:12px';
 dialog.innerHTML='<h2 id="company-terms-title">Algemene voorwaarden per bedrijf</h2><label class="field">Calculatorbedrijf<select disabled></select></label><div data-fields hidden><label class="field">Algemene voorwaarden<textarea rows="9"></textarea></label><label class="field">Eigen voorwaarden voor doorvoeringen (optioneel)<textarea rows="5"></textarea></label><p>Laat dit tweede veld leeg om voor doorvoeringen de algemene voorwaarden van dit bedrijf te gebruiken.</p></div><p role="status">Bedrijven laden…</p><div class="actions"><button type="button" class="button secondary" data-close>Sluiten</button> <button type="button" class="button primary" data-save disabled>Opslaan</button></div>';
 document.body.append(dialog);dialog.showModal();
 const picker=dialog.querySelector('select'),[standard,dv]=dialog.querySelectorAll('textarea'),status=dialog.querySelector('[role=status]'),save=dialog.querySelector('[data-save]'),fields=dialog.querySelector('[data-fields]');
 let original=null,selected='',busy=false;
 const dirty=()=>original&&(original.standard!==standard.value||original.dv!==dv.value);
 const sync=()=>{save.disabled=busy||!dirty();picker.disabled=busy||!picker.options.length;standard.disabled=dv.disabled=busy;};
 const discard=()=>!dirty()||window.confirm('Wil je de wijzigingen voor dit bedrijf verwerpen?');
 const close=()=>{if(!busy&&discard())dialog.close();};
 dialog.oncancel=e=>{e.preventDefault();close();};dialog.onclose=()=>dialog.remove();dialog.querySelector('[data-close]').onclick=close;
 dialog.oninput=sync;
 async function read(){
   selected=picker.value;original=null;fields.hidden=true;busy=true;sync();status.textContent='Voorwaarden laden…';
   try{original=await request('companyTerms',{profileId:Number(selected)});standard.value=original.standard;dv.value=original.dv;fields.hidden=false;status.textContent='';}
   catch(e){status.textContent=e.message;}finally{busy=false;sync();}
 }
 picker.onchange=()=>{if(!discard()){picker.value=selected;return;}void read();};
 save.onclick=async()=>{if(save.disabled)return;busy=true;sync();status.textContent='Opslaan…';
   try{original=await request('companyTerms',{profileId:Number(selected),save:true,standard:standard.value,dv:dv.value,version:original.version});
     standard.value=original.standard;dv.value=original.dv;status.textContent='Voorwaarden opgeslagen voor '+picker.selectedOptions[0].textContent+'.';
   }catch(e){status.textContent=e.message;}finally{busy=false;sync();}
 };
 try{const companies=await request('catalog');for(const c of companies)picker.add(new Option(c.name,String(c.id)));
   if(companies.length)await read();else status.textContent='Er zijn nog geen calculatorbedrijven.';
 }catch(e){status.textContent=e.message;}
}
function calculatorPage(){
 return companyTermsButton()+'<ms-calculator '+(preparedCalculation?.viewer===ui.userId?'data-preparation="'+esc(JSON.stringify(preparedCalculation.data))+'" ':'')+'viewer="'+esc(ui.userId)+'"></ms-calculator>';
}
const hoursEntry=location.pathname==='/uren/';
let hoursSource='/uren/index.html'+(hoursEntry?location.search+location.hash:'');
if(hoursEntry)history.replaceState(null,'','/#uren');
let hoursFrame=null;
function closeHoursFrame(){
 hoursFrame?.remove();hoursFrame=null;
 document.body.classList.remove('hours-open');
}
function syncHoursFrame(){
 const slot=document.querySelector('[data-hours-slot]');
 if(!slot||!session?.authenticated||loggingOut||!canOpenRoute('uren')){
  closeHoursFrame();return;
 }
 document.body.classList.add('hours-open');
 if(!hoursFrame){
  hoursFrame=document.createElement('iframe');
  hoursFrame.className='hours-frame';
  hoursFrame.title='Urenregistratie';
  hoursFrame.allow='geolocation';
  hoursFrame.src=isChief()&&!hasCompanyScope(currentUser())?hoursSource:'/uren/bedrijf/'+encodeURIComponent(hasCompanyScope(currentUser())?company().id:currentUser().companyId)+'/index.html'+hoursSource.slice('/uren/index.html'.length);
  hoursSource='/uren/index.html';
  document.body.appendChild(hoursFrame);
 }
 const bounds=slot.getBoundingClientRect();
 const footerTop=$('.page-footer-wrap')?.getBoundingClientRect().top??window.innerHeight;
 Object.assign(hoursFrame.style,{left:bounds.left+'px',top:bounds.top+'px',width:bounds.width+'px',height:Math.max(0,Math.min(window.innerHeight,footerTop)-bounds.top)+'px'});
}
window.addEventListener('resize',()=>{if(hoursFrame)syncHoursFrame();});
const icons={calculator:'M6 3h12v18H6z M9 7h6 M9 11h1 M14 11h1 M9 14h1 M14 14h1 M9 17h1 M14 17h1',grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',layers:'m12 3 9 5-9 5-9-5 9-5 M3 12l9 5 9-5 M3 16l9 5 9-5',board:'M3 4h18v16H3z M9 4v16 M15 4v16 M5.5 8h1 M11.5 8h1 M17.5 8h1',phone:'M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3.1 5.2 2 2 0 0 1 5.1 3h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L9 11a16 16 0 0 0 4 4l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2z',calendar:'M4 5h16v16H4z M16 3v4 M8 3v4 M4 11h16 M8 15h2 M14 15h2',activity:'M3 12h4l3-8 4 16 3-8h4',chart:'M4 3v17h17 M8 15v-4 M13 15V7 M18 15V4',link:'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2',users:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M22 21v-2a4 4 0 0 0-3-3.9 M16 3.1a4 4 0 0 1 0 7.8',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z',search:'M21 21l-5-5 M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14',plus:'M12 5v14 M5 12h14',bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',chevron:'m9 5 7 7-7 7',close:'m6 6 12 12 M6 18 18 6',mail:'M3 5h18v14H3z m0 0 9 7 9-7',clock:'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18 M12 7v5l3 2',check:'m5 12 4 4L19 6',building:'M4 21V3h11v18 M15 10h5v11 M7 7h4 M7 11h4 M7 15h4 M2 21h20',download:'M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5',edit:'m15 4 5 5 M4 20l4-1L21 6l-4-4L4 15z',menu:'M3 6h18 M3 12h18 M3 18h18',shield:'m12 3 9 4v5c0 5-9 9-9 9s-9-4-9-9V7z m-4 9 3 3 5-6',spark:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z'};
const icon=(name)=>`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]||icons.layers}"/></svg>`;
let state=null,session=null,authError='',authBusy=false,authRemember=false,activation=null,activationToken=null,activationInvalid=false,loggingOut=false,authGeneration=0;
const initialFragment=new URLSearchParams(location.hash.slice(1));
if(initialFragment.has('activate')){activationToken=initialFragment.get('activate');initialFragment.delete('activate');history.replaceState(null,'',location.pathname+location.search);}
let pref;try{pref=JSON.parse(localStorage.getItem(PREF));}catch{}pref||={};
const ui={route:requestedRoute()??'dashboard',userId:null,companyId:pref.companyId||null,query:'',source:'all',priority:'all',status:'all',owner:'all',availability:'all',constructionFrom:'',constructionTo:'',deliveryFrom:'',deliveryTo:'',projectDateSort:null,drawer:null,modal:null,feedFilter:'all',reportCompany:'current',reportSeller:'all',reportSource:'all',reportFrom:'',reportTo:'',dismissed:pref.dismissed||[],mobile:false};
let transient=[],lastFocus=null,drawerScroll=0;
let navigationDraft=null,menuAccessDraft=null,navigationBusy=false,menuAccessBusy=false;
const accessFingerprint=user=>JSON.stringify([user.id,user.role,user.urenRole,user.companyId,user.rbac??null,user.sectionAccess??{},user.menuAccess??{},user.visibleCompanyIds??null]);
const navigationEditing=()=>ui.route==='settings'&&!!(navigationDraft?.dirty||menuAccessDraft?.dirty||navigationBusy||menuAccessBusy);
let sourceLogbookVersion=0;
const emptySourceLogbook=()=>({viewerId:null,entries:[],status:'failed',source:'all',loaded:false,loading:false,error:'',total:0,hasMore:false,workerOnline:true,busyJobId:null});
let sourceLogbook=emptySourceLogbook();
function clearSourceLogbook(){sourceLogbookVersion++;sourceLogbook=emptySourceLogbook();}
let leadDraft=null,leadReturn=null;
let adminNavigationVersion=0,adminNavigationBusy=false;
const kanbanPageSize=6,kanbanLimits=new Map();
const initialControlekamer=()=>({companyId:'all',userId:'',data:null,section:'',playing:true,slideEnd:0,editing:false,
 type:'all',showAll:false,noteType:'all',showAllNotes:false,offerTab:'company',offerType:'all',openApplicantGroups:new Set(),
 drafts:new Map(),saving:false,saved:false,nextAt:0,updatedUntil:0,busy:false,error:'',view:null,popup:null});
const controlekamerState=initialControlekamer();
const controlekamerMotion=matchMedia('(prefers-reduced-motion: reduce)');
let controlekamerRequest=0;
Object.assign(ui,{callbackCompany:'all',adminCompany:'all',adminPeriod:'7d',adminType:'notes-status',adminActivityLimit:30,adminAttentionLimit:6,adminReturn:null,adminCallsPeriod:'today',adminCompanyDetails:false,deletedLeadQuery:''});
function defaultCallReportDates(){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));const to=parts.year+'-'+parts.month+'-'+parts.day;return{from:new Date(Date.parse(to+'T12:00:00Z')-29*86400000).toISOString().slice(0,10),to};}
Object.assign(ui,{reportView:'calls',callReportCompany:'all',callReportSeller:'all',callReportGroupBy:'day',callReportFrom:defaultCallReportDates().from,callReportTo:defaultCallReportDates().to});
const leadContactFields=['contactName','contactEmail','contactPhone'];
const leadFields=['status','priority','ownerId','commitment','calculation',...leadContactFields];
const combinedWorkspace=()=>!!state&&state.companies.length>1&&(isChief()||hasCompanyScope(currentUser()));
const currentUser=()=>state.users.find(x=>x.id===ui.userId)||state.users[0];
const isChief=()=>currentUser().role==='hoofdbeheerder';
const canManageSources=()=>isChief()||can(currentUser(),'menu.sources',company().id)&&can(currentUser(),'admin.sources',company().id);
const canSee=key=>hasSectionAccess(currentUser(),key);
const canOpenRoute=route=>(route!=='roles'||state.roleAdmin?.canManage||state.roleAdmin?.canAssign)
 &&(route!=='notifications'||currentUser()?.rbac||currentUser()?.role==='bedrijfsbeheerder'||isNavigationAdmin(currentUser()))
 &&hasRouteAccess(currentUser(),route);
const may=(key,cid)=>!currentUser().rbac||can(currentUser(),key,cid);
const mayDeleteLead=()=>isChief()||can(currentUser(),'leads.delete')&&state.companies.every(c=>can(currentUser(),'leads.delete',c.id));
const roleLabel=role=>state?.roleLabels?.[role]||state?.roleAdmin?.roles.find(r=>r.id===role)?.name||roleName(role);
const canManageAccounts=()=>currentUser().rbac?can(currentUser(),'admin.invite'):canManage()&&!hasAccessRestrictions(currentUser());
const isAdminOverview=()=>!!state&&isChief()&&canOpenRoute(ui.route)&&['dashboard','all-companies'].includes(ui.route);
const isControlekamer=()=>!!state&&canOpenRoute('dashboard')&&ui.route==='dashboard';
const isAllKanban=()=>!!state&&(isChief()||combinedWorkspace())&&canOpenRoute('kanban')&&ui.route==='kanban'&&!ui.kanbanScoped;
const isAllCallbacks=()=>!!state&&(isChief()||combinedWorkspace())&&canOpenRoute('callbacks')&&ui.route==='callbacks';
const canManage=()=>currentUser().rbac?can(currentUser(),'admin.companies'):isChief()||currentUser().role==='bedrijfsbeheerder';
const company=()=>state.companies.find(x=>x.id===ui.companyId)||state.companies[0]||{id:null,name:'Hoofdbeheer',initials:'HB',columns:[],color:'#dce8ff'};
const activeUsers=()=>state.users.filter(u=>u.companyId===company().id&&u.status!=='uitgenodigd');
const userName=id=>state.users.find(x=>x.id===id)?.name||'Niet toegewezen';
const work=l=>getWorkspace(state,company().id,typeof l==='string'?l:l.id);
const reportingCompanies=()=>[...state.companies,...(isChief()?state.archivedCompanies||[]:[])];
const reportingCompanyOptions=()=>reportingCompanies().map(c=>[c.id,c.name+(state.companies.some(active=>active.id===c.id)?'':' (verwijderd)')]);
const companyName=id=>reportingCompanies().find(c=>c.id===id)?.name||'Onbekend bedrijf';
const accountCompanyName=account=>account.allCompanies||!account.companyId&&account.role==='hoofdbeheerder'?'Alle bedrijven':companyName(account.companyId);
const companyLogoSource=c=>typeof c?.logoUrl==='string'&&c.logoUrl.startsWith('/api/company-logos/')?c.logoUrl:null;
function companyLogoMarkup(c){const src=companyLogoSource(c);return src?`<span class="company-logo has-image"><img class="company-logo-image" src="${esc(src)}" alt="Logo van ${esc(c.name)}" loading="lazy"></span>`:`<span class="company-logo" style="background:${esc(c.color||'#dce8ff')}">${esc(c.initials||c.name.slice(0,2))}</span>`;}
function dashboardBrand(){const c=company(),src=companyLogoSource(c);return `<span class="brand-mark ${src?'has-company-logo':''}">${src?`<img class="dashboard-company-logo" src="${esc(src)}" alt="Logo van ${esc(c.name)}">`:icon('building')}</span><span class="sr-only">${esc(c.name)} · MSGroup System</span>`;}
function mobileCompanyLogo(){const c=company(),src=companyLogoSource(c);return src?`<img class="mobile-company-logo" src="${esc(src)}" alt="Logo van ${esc(c.name)}">`:'';}
function companyEditorHTML(c){return modalShell('Bedrijf bewerken',`<form id="company-edit-form"><input type="hidden" name="companyId" value="${esc(c.id)}"><label class="field"><span>Bedrijfsnaam</span><input name="name" required maxlength="120" value="${esc(c.name)}" autocomplete="organization"></label><div class="company-logo-editor"><div class="company-logo-preview" aria-label="Voorbeeld bedrijfslogo"></div><div class="company-logo-controls"><label class="field"><span>Bedrijfslogo</span><input class="logo-file-input" type="file" accept="image/png,image/jpeg,image/webp" data-company-logo aria-describedby="logo-upload-note"></label><p class="logo-upload-note" id="logo-upload-note">PNG, JPG of WebP, maximaal 5 MB. We verkleinen het bestand automatisch.</p>${btn('Logo verwijderen','remove-company-logo','ghost small')}<p class="company-logo-status" aria-live="polite"></p></div></div><p class="muted help-text">Het logo verschijnt linksboven in het dashboard van dit bedrijf, ook wanneer gebruikers opnieuw inloggen.</p>${formButtons('Wijzigingen opslaan')}</form>`);}
function updateCompanyLogoPreview(){
 const m=ui.modal;if(m?.type!=='edit-company')return;
 const c=state.companies.find(item=>item.id===m.id),preview=$('.company-logo-preview'),status=$('.company-logo-status');
 if(preview)preview.innerHTML=m.logoDraft?`<img src="${esc(m.logoDraft)}" alt="Voorbeeld van het bedrijfslogo">`:`<span>${esc(c?.initials||'Logo')}</span>`;
 if(status){status.textContent=m.logoBusy?'Logo voorbereiden…':m.logoError||'';status.setAttribute('role',m.logoError?'alert':'status');}
 const submit=$('#company-edit-form [type=submit]');if(submit)submit.disabled=!!m.logoBusy;
 const remove=$('[data-action="remove-company-logo"]');if(remove)remove.disabled=!!m.logoBusy||!m.logoDraft;
 const file=$('[data-company-logo]');if(file)file.disabled=!!m.logoBusy;
}
async function prepareCompanyLogo(file){
 if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('Kies een PNG-, JPG- of WebP-afbeelding.');
 if(file.size>5*1024*1024)throw Error('Kies een afbeelding van maximaal 5 MB.');
 const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('De afbeelding kon niet worden gelezen.'));reader.readAsDataURL(file);});
 const image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Deze afbeelding kan niet worden geopend. Kies een ander bestand.'));img.src=data;});
 if(!image.naturalWidth||!image.naturalHeight||image.naturalWidth>12000||image.naturalHeight>12000)throw Error('Kies een kleinere, geldige afbeelding.');
 let scale=Math.min(1,512/Math.max(image.naturalWidth,image.naturalHeight));
 const canvas=document.createElement('canvas'),context=canvas.getContext('2d');if(!context)throw Error('Je browser kan dit logo niet voorbereiden.');
 for(let attempt=0;attempt<5;attempt++){
  canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
  const png=canvas.toDataURL('image/png');if(png.length*3/4<=192*1024)return png;
  const webp=canvas.toDataURL('image/webp',0.9);if(webp.length*3/4<=192*1024)return webp;
  scale*=0.75;
 }
 throw Error('Het logo blijft te groot. Kies een kleinere afbeelding.');
}
const statusName=id=>company().columns.find(c=>c.id===id)?.name||'Nieuw';
function save(){try{localStorage.setItem(PREF,JSON.stringify({companyId:ui.companyId,dismissed:ui.dismissed}));}catch{}}
let mutationQueue=Promise.resolve(),pendingMutations=0,refreshVersion=0,lastSync=null,workspaceRevision=null;
const updates=dashboardUpdates({beforeRefresh:()=>mutationQueue});
async function api(path,{method='GET',body,publicRequest=false,csrfToken=session?.csrfToken,signal}={}){
 const requestSession=session,requestGeneration=authGeneration;
 const headers={Accept:'application/json'};
 if(body!==undefined)headers['Content-Type']='application/json';
 if(csrfToken&&method!=='GET')headers['X-CSRF-Token']=csrfToken;
 let response;try{response=await fetch(path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:'same-origin',cache:'no-store',...(signal?{signal}:{})});}catch{throw Error('Geen verbinding met de server. Probeer het opnieuw.');}
 const result=await response.json().catch(()=>({error:'De server gaf geen geldig antwoord.'}));
 if(!response.ok){if(response.status===403&&result.error==='Kies eerst een eigen wachtwoord.'&&session===requestSession){session={...session,passwordChangeRequired:true};state=null;ui.modal=null;ui.drawer=null;renderAuth();}if(response.status===401&&!publicRequest&&!loggingOut&&requestGeneration===authGeneration&&session===requestSession){session=null;state=null;refreshVersion++;ui.modal=null;ui.drawer=null;authError='Je sessie is verlopen. Log opnieuw in.';renderAuth();}const error=Error(result.error||'De actie kon niet worden uitgevoerd.');error.status=response.status;error.details=result;throw error;}
 return result;
}
function applyServer(result){if(!session?.authenticated)throw Error('Je sessie is verlopen. Log opnieuw in.');workspaceRevision=result.workspaceRevision??null;state=result.state;ui.userId=result.userId;ui.companyId=result.companyId;lastSync=new Date();save();}
async function refreshState(companyId=ui.companyId,{renderPage=true,force=false,preserveEditing=false,checkWorkspace=false}={}){
 if(loggingOut||!session?.authenticated||(!force&&pendingMutations))return;
 const version=++refreshVersion;
 const popup=ui.modal;
 const actorSession=session;let result,recoveredCompany=false;
 const params=new URLSearchParams();
 if(companyId)params.set('companyId',companyId);
 if(checkWorkspace&&workspaceRevision)params.set('workspaceRevision',workspaceRevision);
 try{result=await api('/api/state'+(params.size?'?'+params:''));}
 catch(error){if(![403,404].includes(error.status)||!companyId||loggingOut||version!==refreshVersion||session!==actorSession)throw error;result=await api('/api/state');recoveredCompany=!result.state.companies.some(c=>c.id===companyId);}
 if(loggingOut||version!==refreshVersion||session!==actorSession||!session?.authenticated)return;
 const previousAccess=state?accessFingerprint(currentUser()):null;
 if(result.unchanged){
  if(!state||!checkWorkspace||!['projects','uren'].includes(ui.route))return;
  state.preparationAttention=result.preparationAttention;
  state.documentAlerts=result.documentAlerts;
  lastSync=new Date();
 }else{
  applyServer(result);
  reconcileCompanyInstallation(state.companyInstallation?state.companies:null);
 }
 if(previousAccess!==null&&previousAccess!==accessFingerprint(currentUser())){
  // Een wijziging van toegangsrechten maakt ook lokaal bewaarde schermen ongeldig.
  closeHoursFrame();
  clearMonitoring();destroyCallViews();rolesEditor.reset();rolesViewer=null;usersEditor.reset();
  document.querySelector('.role-preview')?.remove();
  document.querySelector('#app')?.replaceChildren();
  ui.modal=null;ui.drawer=null;leadDraft=null;leadReturn=null;ui.adminReturn=null;resetFilters();render();return result;
 }
 if(recoveredCompany){ui.modal=null;ui.drawer=null;leadDraft=null;leadReturn=null;ui.adminReturn=null;resetFilters();if(ui.adminCompany===companyId)ui.adminCompany='all';}
 if(closeUnavailableLead())return result;
 if(ui.modal&&['callback','call-outcome','project-photo','select-party-contact','delete-lead'].includes(ui.modal.type)&&ui.modal.id&&!workspaceLeadAvailable(ui.modal.id)){ui.modal=null;render();return result;}
 // Offer settings owns its draft, focus and dialogs throughout background synchronization.
 const editing=notificationRules.isEditing()||(ui.route==='roles'&&rolesEditor.isEditing())||emailSettingsView?.isEditing()||preparationSettingsView?.isEditing()||maintenanceSettingsView?.isEditing()||(['maintenance','maintenance-inspect'].includes(ui.route)&&directoryView?.isEditing?.())||callListView?.isEditing()||callSettingsView?.isEditing()||updates.open||ui.route==='bug-reports'||!!document.getElementById?.('bug-report-dialog')||ui.route==='offer-settings'||navigationEditing()||(ui.route==='users'&&usersEditor.isEditing())||ui.modal||ui.drawer||ui.mobile||$('.nav-panel:popover-open')||document.activeElement?.matches('input,select,textarea');
 if(recoveredCompany||renderPage&&!(preserveEditing&&editing))render();else{if(ui.route==='deleted-leads')renderDeletedLeadResults();if(preserveEditing&&(!popup||popup===ui.modal)&&['source-scraper','document-alerts'].includes(ui.modal?.type))renderOverlay();const notifications=$('[data-document-notifications]');if(notifications){const markup=documentNotificationButton();if(notifications.innerHTML!==markup)notifications.innerHTML=markup;}renderToasts();mountMonitoring();}
 return result;
}
function closeUnavailableLead(){
 if(!ui.drawer||workspaceLeadAvailable(ui.drawer))return false;
 const archived=state.archivedLeads?.some(lead=>lead.id===ui.drawer);
 ui.modal=null;leadDraft=null;closeLeadDrawer({saved:true});
 toast(archived?'Deze lead is voor alle bedrijven verwijderd. De rapportages blijven bewaard.':'Deze lead is tijdelijk niet beschikbaar voor dit bedrijf. De rapportages blijven bewaard.');
 return true;
}
function mutate(type,payload={},targetCompany=ui.companyId||''){
 const actorSession=session,generation=authGeneration;
 pendingMutations++;
 refreshVersion++;
 const job=mutationQueue.then(async()=>{
  if(loggingOut||generation!==authGeneration||!actorSession?.authenticated||session!==actorSession)throw Error('Je sessie is gewijzigd. Voer de actie opnieuw uit.');
  const result=await api('/api/action',{method:'POST',body:{type,companyId:targetCompany,payload}});
  if(loggingOut||generation!==authGeneration||session!==actorSession)throw Error('Je sessie is gewijzigd. Voer de actie opnieuw uit.');
  applyServer(result);
  closeUnavailableLead();
  return result;
 });
 mutationQueue=job.catch(()=>{});
 return job.finally(()=>{pendingMutations--;});
}
async function switchCompany(id){
 if(!isChief())throw Error('Je kunt alleen je eigen bedrijf openen.');
 await mutationQueue;ui.drawer=null;ui.modal=null;ui.reportSeller='all';resetFilters();await refreshState(id,{force:true});
}
function showInviteLink(result){
 const details=result.result||{};
 if(!details.token)throw Error('De uitnodiging is opgeslagen, maar de link ontbreekt. Maak een nieuwe link.');
 const inviteUrl=location.origin+'/#activate='+encodeURIComponent(details.token);
 openModal('invite-link',null,{inviteUrl,invitation:details.invitation});
}
function passwordField(name,label,activating){
 const inputId='auth-'+name;
 return `<div class="field"><label for="${inputId}">${esc(label)}</label><div class="password-field"><input id="${inputId}" name="${name}" type="password" required ${activating?'minlength="12" autocomplete="new-password" aria-describedby="activation-password-requirements activation-password-error" aria-invalid="false"':'autocomplete="current-password"'} maxlength="256"><button type="button" class="button ghost password-toggle" data-action="toggle-password" aria-controls="${inputId}" aria-pressed="false" aria-label="${esc(label)} tonen">Tonen</button></div></div>`;
}
function activationPasswordRequirements(){
 return '<section id="activation-password-requirements" aria-label="Voorwaarden voor je wachtwoord"><strong>Voorwaarden voor je wachtwoord</strong><ul aria-live="polite"><li data-password-rule="length" data-state="pending"><span data-rule-text>Minimaal 12 en maximaal 256 tekens.</span></li><li data-password-rule="match" data-state="pending"><span data-rule-text>Herhaal precies hetzelfde wachtwoord.</span></li></ul></section><p id="activation-password-error" data-activation-password-error role="alert" hidden></p>';
}
function showActivationError(form,message){const error=form.querySelector('[data-activation-password-error]');if(error){if(error.textContent!==message)error.textContent=message;error.hidden=!message;}}
function updateActivationPasswordFeedback(form,{submitted=false,editedField=''}={}){
 if(!['activation-form','password-change-form'].includes(form?.getAttribute('id')))return false;
 if(submitted)form.dataset.activationSubmitted='true';
 if(editedField==='password')form.dataset.passwordEdited='true';if(editedField==='passwordConfirm')form.dataset.confirmEdited='true';
 const password=form.querySelector('[name="password"]'),confirmation=form.querySelector('[name="passwordConfirm"]'),name=form.querySelector('[name="name"]');if(!password||!confirmation)return false;
 const attempted=form.dataset.activationSubmitted==='true',lengthOK=password.value.length>=12&&password.value.length<=256,matchOK=!!confirmation.value&&password.value===confirmation.value;
 const lengthState=lengthOK?'valid':attempted||password.value||form.dataset.passwordEdited?'invalid':'pending';
 const matchState=matchOK?'valid':attempted||confirmation.value||form.dataset.confirmEdited?'invalid':'pending';
 const rule=(key,value,text)=>{const node=form.querySelector('[data-password-rule="'+key+'"]');if(node){node.dataset.state=value;const label=node.querySelector('[data-rule-text]');if(label.textContent!==text)label.textContent=text;}};
 rule('length',lengthState,lengthState==='valid'?'Minimaal 12 en maximaal 256 tekens: in orde.':lengthState==='invalid'?'Minimaal 12 en maximaal 256 tekens: nog niet in orde.':'Minimaal 12 en maximaal 256 tekens.');
 rule('match',matchState,matchState==='valid'?'De twee wachtwoorden zijn gelijk.':matchState==='invalid'?(confirmation.value?'De twee wachtwoorden zijn niet gelijk.':'Herhaal het wachtwoord ook in het tweede veld.'):'Herhaal precies hetzelfde wachtwoord.');
 password.setAttribute('aria-invalid',String(lengthState==='invalid'));confirmation.setAttribute('aria-invalid',String(matchState==='invalid'));
 const nameOK=form.getAttribute('id')==='password-change-form'||!!name?.value.trim()&&name.value.trim().length<=100;if(name&&attempted){name.setAttribute('aria-invalid',String(!nameOK));name.setAttribute('aria-describedby','activation-password-error');}
 const message=attempted&&!nameOK?'Vul je naam in (maximaal 100 tekens).':lengthState==='invalid'?(password.value.length>256?'Je wachtwoord is te lang. Gebruik maximaal 256 tekens.':password.value?'Je wachtwoord is te kort. Gebruik minimaal 12 tekens.':'Vul een wachtwoord in van 12 tot 256 tekens.'):matchState==='invalid'?(confirmation.value.length>256?'Het herhaalde wachtwoord is te lang. Gebruik maximaal 256 tekens.':confirmation.value?'De wachtwoorden komen niet overeen. Vul in beide velden hetzelfde wachtwoord in.':'Herhaal je wachtwoord in het tweede veld.') :'';
 showActivationError(form,message);
 if(submitted&&message)(!nameOK?name:!lengthOK?password:confirmation)?.focus();
 return nameOK&&lengthOK&&matchOK;
}
function passwordChangeMarkup(){
 return '<main id="main" class="auth-shell" tabindex="-1"><section class="auth-intro"><div class="brand"><span>MSGroup System</span></div></section><section class="auth-card"><span class="badge blue">Tijdelijk wachtwoord</span><h1 class="auth-title">Kies een eigen wachtwoord</h1><p>Je bent ingelogd met een tijdelijk wachtwoord. Kies eerst een eigen wachtwoord om verder te gaan.</p>'+(authError?'<div class="auth-error" role="alert">'+esc(authError)+'</div>':'')+'<form id="password-change-form" novalidate>'+passwordField('password','Nieuw wachtwoord',true)+passwordField('passwordConfirm','Herhaal je wachtwoord',true)+activationPasswordRequirements()+'<button type="submit" class="button primary auth-submit" '+(authBusy?'disabled':'')+'>Wachtwoord opslaan</button></form><button type="button" class="button secondary" data-action="reset-logout">Terug naar inloggen</button></section></main>';
}
function authMarkup(){
 if(session?.authenticated&&session.passwordChangeRequired)return passwordChangeMarkup();
 const activating=!!activationToken,invalid=activating&&activationInvalid;
 const intro='<main id="main" class="auth-shell" tabindex="-1"><section class="auth-intro"><div class="brand"><span class="brand-mark">'+icon('building')+'</span><span>MSGroup System</span></div></section><section class="auth-card"><span class="badge blue">'+(activating?'Uitnodiging':'Jouw werkplek')+'</span><h1 class="auth-title">'+(activating?'Welkom bij het team':'Log in op je dashboard')+'</h1><p>'+(activating?'Activeer je account met deze persoonlijke uitnodiging.':'Gebruik het e-mailadres en wachtwoord van je geactiveerde account.')+'</p>'+(authError?'<div class="auth-error" role="alert">'+esc(authError)+'</div>':'');
 let content;
 if(invalid)content='<p>Vraag de beheerder om een nieuwe uitnodigingslink. Een link werkt één keer en heeft een vervaldatum.</p><button class="button secondary" data-action="show-login">Naar inloggen</button>';
 else if(activating&&!activation)content='<p role="status">Uitnodiging controleren…</p>';
 else content='<form id="'+(activating?'activation-form':'login-form')+'"'+(activating?' novalidate':'')+'>'+(activating?'<div class="invitation-summary"><strong>'+esc(activation.companyName)+'</strong><span>'+esc(activation.roleLabel||roleName(activation.role))+'</span><span>Geldig tot '+fmt(activation.expiresAt)+'</span></div><label class="field"><span>Je naam</span><input name="name" required maxlength="100" autocomplete="name" value="'+esc(activation.name)+'"></label>':'')+'<label class="field"><span>E-mailadres</span><input name="email" type="email" required maxlength="160" autocomplete="username" '+(activating?'readonly value="'+esc(activation.email)+'"':'')+'></label>'+passwordField('password',activating?'Kies een wachtwoord':'Wachtwoord',activating)+(activating?passwordField('passwordConfirm','Herhaal je wachtwoord',true)+activationPasswordRequirements()+'<p class="muted help-text">'+(activation.role==='hoofdbeheerder'?'Als hoofdbeheerder heb je toegang tot alle bedrijven.':'Je account is gekoppeld aan '+esc(activation.companyName)+'.')+'</p>':'<label class="remember-login"><input name="rememberMe" type="checkbox" value="true" '+(authRemember?'checked':'')+'><span>Aangemeld blijven<small>30 dagen op dit apparaat</small></span></label><p class="muted help-text">Nog geen account of je wachtwoord vergeten? Vraag je beheerder om hulp.</p>')+'<button type="submit" class="button primary auth-submit" '+(authBusy?'disabled':'')+'>'+(authBusy?'Even geduld…':activating?'Account activeren':'Inloggen')+'</button></form>';
 return intro+content+'<div class="auth-bottom">'+icon('shield')+' Alleen toegang na een uitnodiging.</div></section></main>';
}
function renderAuth(){
 reconcileCompanyInstallation(null);
 closeHoursFrame();clearMonitoring();rolesEditor.reset();rolesViewer=null;document.querySelector('.role-preview')?.remove();usersEditor.reset();destroyCallViews();updates.mount(null);globalThis.MSGroupBugs?.syncBugReporter(null);resetControlekamerRuntime();navigationDraft=null;menuAccessDraft=null;navigationBusy=false;menuAccessBusy=false;ui.menuAccessUser=null;document.body.classList.remove('ck-dashboard');clearSourceLogbook();document.body.classList.remove('overlay-open');$('#overlay-root').innerHTML='';if(toastRoot){toastRoot.innerHTML='';syncToastLayer();}$('#app').innerHTML=authMarkup();}
function updateLogoutUI(){
 const root=$('.modal');if(!root||ui.modal?.type!=='account')return;
 const button=root.querySelector('[data-action="logout"]'),close=root.querySelectorAll('[data-action="close-modal"]'),error=root.querySelector('[data-logout-error]');
 if(button){button.disabled=loggingOut;button.textContent=loggingOut?'Uitloggen…':'Uitloggen';button.setAttribute('aria-busy',String(loggingOut));}
 close.forEach(button=>{button.disabled=loggingOut;});
 if(error){error.textContent=ui.modal.logoutError||'';error.hidden=!ui.modal.logoutError;}
}
async function logout(){
 if(loggingOut)return;
 loggingOut=true;authGeneration++;refreshVersion++;if(ui.modal?.type==='account')ui.modal.logoutError='';updateLogoutUI();
 try{
  const signal=AbortSignal.timeout(15000);
  // A different tab may have renewed the browser cookie since this page loaded.
  const latest=await api('/api/session',{publicRequest:true,signal});
  const result=await api('/api/auth/logout',{method:'POST',body:{},publicRequest:true,csrfToken:latest.authenticated?latest.csrfToken:null,signal});
  if(result.authenticated!==false)throw Error('Uitloggen is niet bevestigd. Probeer het opnieuw.');
  session=null;state=null;refreshVersion++;authGeneration++;activation=null;activationToken=null;activationInvalid=false;authError='';authBusy=false;authRemember=false;
  ui.route='dashboard';ui.userId=null;ui.companyId=null;ui.drawer=null;ui.modal=null;ui.mobile=false;ui.dismissed=[];Object.assign(ui,{callbackCompany:'all',adminCompany:'all',adminPeriod:'7d',adminType:'notes-status',adminActivityLimit:30,adminAttentionLimit:6,adminReturn:null,adminCallsPeriod:'today',adminCompanyDetails:false,deletedLeadQuery:''});resetFilters();
  transient=[];leadDraft=null;leadReturn=null;lastFocus=null;lastSync=null;clearSourceLogbook();
  try{localStorage.removeItem(PREF);}catch{}
  renderAuth();location.replace('/');
 }catch(error){
  loggingOut=false;
  if(ui.modal?.type==='account'){ui.modal.logoutError=error.message||'Uitloggen is niet gelukt. Probeer het opnieuw.';updateLogoutUI();}
  else if(state)toast(error.message||'Uitloggen is niet gelukt. Probeer het opnieuw.','amber');
 }
}
async function initialize(){
 $('#app').innerHTML='<div class="app-loading" role="status">MSGroup System laden…</div>';
 try{
  if(activationToken){try{const response=await api('/api/invitations/preview',{method:'POST',body:{token:activationToken},publicRequest:true});activation=response.invitation;}catch(error){authError=error.message;activationInvalid=true;}renderAuth();return;}
  session=await api('/api/session',{publicRequest:true});
  if(session.authenticated&&session.passwordChangeRequired){state=null;renderAuth();return;}
  if(session.authenticated){if(location.pathname==='/login'||location.pathname==='/login/')history.replaceState(null,'','/#'+ui.route);if(session.user?.role!=='hoofdbeheerder'||!ui.companyId)ui.companyId=session.user.companyId;await refreshState(ui.companyId,{force:true});}else renderAuth();
 }catch(error){authError=error.message;renderAuth();}
}
async function authenticate(form,data){
 if(authBusy)return;
 const activating=form.getAttribute('id')==='activation-form';if(!activating)authRemember=data.rememberMe==='true';
 if(activating&&!updateActivationPasswordFeedback(form,{submitted:true}))return;
 authBusy=true;authError='';const submit=form.querySelector('[type="submit"]');submit.disabled=true;submit.textContent='Even geduld…';
 if(activating){showActivationError(form,'');form.querySelectorAll('input,button').forEach(control=>{control.dataset.authWasDisabled=String(control!==submit&&control.disabled);control.disabled=true;});}
 try{
  session=await api(activating?'/api/auth/activate':'/api/auth/login',{method:'POST',body:activating?{token:activationToken,name:data.name,password:data.password}:{email:data.email,password:data.password,rememberMe:authRemember},publicRequest:true});
  if(activating)form.querySelectorAll('input[type="password"],input[name="password"],input[name="passwordConfirm"]').forEach(input=>{input.value='';});
  activationToken=null;activation=null;authBusy=false;if(session.passwordChangeRequired){state=null;renderAuth();return;}if(location.pathname==='/login'||location.pathname==='/login/')history.replaceState(null,'','/#'+ui.route);ui.companyId=session.user?.companyId||null;ui.drawer=null;ui.modal=null;await refreshState(ui.companyId,{force:true});
 }catch(error){
  authBusy=false;authError=error.message;
  if(activating&&activationToken&&form.isConnected){form.querySelectorAll('[data-auth-was-disabled]').forEach(control=>{control.disabled=control.dataset.authWasDisabled==='true';delete control.dataset.authWasDisabled;});submit.textContent='Account activeren';showActivationError(form,error.message||'Je account kon niet worden geactiveerd. Probeer het opnieuw.');}
  else renderAuth();
 }finally{delete data.password;delete data.passwordConfirm;}
}
function toast(text,tone='green'){if(loggingOut)return;const id=uid('toast');transient.push({id,text,tone});renderToasts();setTimeout(()=>{transient=transient.filter(t=>t.id!==id);renderToasts();},6500);}
function callbacks(){
 const cid=company().id;
 if(!cid)return [];
 if(combinedWorkspace())return allOpenCompanyCallbacks();
 // Alleen bestaande terugbelafspraken tellen, zonder voor iedere lead een werkblad te maken.
 const workspace=state.workspaces[cid]??{},visible=indexLeadVisibility(state),viewer=currentUser().id;
 const all=isAdminOverview()||isAllKanban()||isAllCallbacks(),now=Date.now();
 return state.leads.flatMap(lead=>{
  const items=workspace[lead.id]?.callbacks;
  if(!items?.length||!all&&!visible(lead.id,cid,viewer,now))return [];
  return items.filter(cb=>!cb.done).map(cb=>({...cb,lead}));
 }).sort((a,b)=>new Date(a.dueAt)-new Date(b.dueAt));
}
function callbackAssigneeOptions(companyId,assignee){
 const members=companyId?state.users.filter(user=>user.companyId===companyId&&user.status==='actief'):[];
 const placeholder=members.some(user=>user.id===assignee)?'':'<option value="">Kies een verkoper</option>';
 return placeholder+members.map(user=>`<option value="${esc(user.id)}" ${user.id===assignee?'selected':''}>${esc(user.name)}</option>`).join('');
}
function eligible(l){return callEligibility(state,l.id,company().id,currentUser().id);}
function workspaceLeadAvailable(leadId){return !!state?.leads.some(lead=>lead.id===leadId)&&(isAdminOverview()||isAllKanban()||isAllCallbacks()||isLeadVisibleToCompany(state,leadId,company().id,currentUser().id));}
function workspaceLeads(){
 if(isAdminOverview()||isAllKanban()||isAllCallbacks())return state.leads.slice();
 const visible=indexLeadVisibility(state),cid=company().id,user=currentUser().id,now=Date.now();
 return state.leads.filter(lead=>visible(lead.id,cid,user,now));
}
const projectDateColumns={scheduleStart:'Start bouw',scheduleEnd:'Oplevering'};
const leadSortColumns={
 title:{label:'Project & organisatie',orders:['A naar Z','Z naar A']},
 scheduleStart:{label:'Start bouw',orders:['vroeg naar laat','laat naar vroeg']},
 scheduleEnd:{label:'Oplevering',orders:['vroeg naar laat','laat naar vroeg']},
 source:{label:'Bron',orders:['A naar Z','Z naar A']},
 priority:{label:'Prioriteit',orders:['hoog naar laag','laag naar hoog']},
 status:{label:'Status',orders:['eerste naar laatste kolom','laatste naar eerste kolom']},
 owner:{label:'Verkoper',orders:['A naar Z','Z naar A']},
 followup:{label:'Opvolging',orders:['belbaar naar wachttijd','wachttijd naar belbaar']}
};
const leadCollator=new Intl.Collator('nl-NL',{numeric:true,sensitivity:'base'});
function compareLeadTitles(a,b){return leadCollator.compare(a.title||'',b.title||'')||leadCollator.compare(a.organization||'',b.organization||'')||leadCollator.compare(a.city||'',b.city||'')||String(a.id).localeCompare(String(b.id));}
function leadSortValue(lead,field,c,workspace,permission){
 const w=workspace?.[lead.id];
 switch(field){
  case'title':return String(lead.title||'').trim()||null;
  case'scheduleStart':case'scheduleEnd':return isProjectDate(lead.projectDetails?.[field])?lead.projectDetails[field]:null;
  case'source':return leadSourceIds(lead).map(sourceName).sort(leadCollator.compare).join(' · ')||null;
  case'priority':return ({high:0,medium:1,low:2})[w?.priority??'medium']??null;
  case'status':{const rank=c.columns.findIndex(column=>column.id===(w?.status??c.columns[0]?.id));return rank<0?null:rank;}
  case'owner':{const owner=state.users.find(user=>user.id===w?.ownerId);return owner?.name?.trim()||null;}
  case'followup':{const call=permission(lead.id);return call.reason==='callback'?0:call.allowed?1:2;}
  default:return null;
 }
}
function sortLeadRows(leads,sort,workspace,c=company(),permission){
 if(sort?.field==='followup')permission??=indexCallEligibility(state,c.id,currentUser().id);
 const explicit=sort&&Object.hasOwn(leadSortColumns,sort.field)&&['asc','desc'].includes(sort.direction);
 const values=explicit?new Map(leads.map(lead=>[lead.id,leadSortValue(lead,sort.field,c,workspace,permission)])):null;
 const timestamps=explicit?null:new Map(leads.map(lead=>[lead.id,Date.parse(lead.updatedAt)||0]));
 return [...leads].sort((a,b)=>{
  if(explicit){
   const first=values.get(a.id),second=values.get(b.id);
   if((first===null)!==(second===null))return first===null?1:-1;
   const difference=first===null?0:typeof first==='number'?first-second:leadCollator.compare(first,second);
   if(difference)return difference*(sort.direction==='asc'?1:-1);
   if(sort.field==='title'){const secondary=leadCollator.compare(a.organization||'',b.organization||'')||leadCollator.compare(a.city||'',b.city||'');if(secondary)return secondary*(sort.direction==='asc'?1:-1);}
  }else{
   const rank=lead=>({high:0,medium:1,low:2})[workspace?.[lead.id]?.priority]??1;
   const updated=lead=>timestamps.get(lead.id);
   const difference=rank(a)-rank(b)||updated(b)-updated(a);if(difference)return difference;
  }
  return compareLeadTitles(a,b);
 });
}
const isProjectDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value??'')&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
function matchesProjectDate(date,from,to){
 if(!from&&!to)return true;
 return isProjectDate(date)&&(!from||date>=from)&&(!to||date<=to);
}
function leadSearchText(lead){
 let projectId='';
 try{const url=new URL(lead.sourceUrl),match=/^\/projecten\/(\d{1,16})\/?$/.exec(url.pathname);if(url.origin==='https://portal.bouwberichten.nl'&&!url.username&&!url.password&&match)projectId=match[1];}catch{}
 const externalId=String(lead.importExternalId??'');
 return [lead.title,lead.organization,lead.city,lead.contact,...(lead.tags??[]),externalId.startsWith('url:')?'':externalId,projectId].join(' ').toLowerCase();
}
function filteredLeads(c=company(),candidates=workspaceLeads()){
 const dateList=ui.route==='leads'||ui.route==='calls',sort=dateList?ui.projectDateSort:null;
 const query=ui.query.trim().toLowerCase(),userId=currentUser().id,workspace=state.workspaces[c.id];
 const permission=ui.availability!=='all'||sort?.field==='followup'?indexCallEligibility(state,c.id,userId):null;
 const leads=candidates.filter(l=>{
  const w=workspace?.[l.id];
  return (!dateList||(matchesProjectDate(l.projectDetails?.scheduleStart,ui.constructionFrom,ui.constructionTo)&&matchesProjectDate(l.projectDetails?.scheduleEnd,ui.deliveryFrom,ui.deliveryTo)))&&(!query||leadSearchText(l).includes(query))&&(ui.source==='all'||leadMatchesSource(l,ui.source))&&(ui.priority==='all'||(w?.priority??'medium')===ui.priority)&&(ui.status==='all'||(w?.status??c.columns[0]?.id??'nieuw')===ui.status)&&(ui.owner==='all'||w?.ownerId===(ui.owner==='me'?userId:ui.owner))&&(ui.availability==='all'||permission(l.id).allowed);
 });
 return sortLeadRows(leads,sort,workspace,c,permission);
}
function navTo(route,{scopedKanban=false}={}){if(ui.route==='notifications'&&route!=='notifications'&&!notificationRules.mayLeave())return false;closeRailPanel();adminNavigationVersion++;ui.route=route;ui.kanbanScoped=route==='kanban'&&scopedKanban;ui.drawer=null;ui.modal=null;ui.mobile=false;location.hash=route;render();}
function btn(text,action,style='secondary',extra=''){return `<button type="button" class="button ${style}" data-action="${action}" ${extra}>${text}</button>`;}
const activeSources=()=>state.sources.filter(s=>!s.deleted);
const leadSources=()=>activeSources().filter(s=>s.id!=='outlook'&&s.kind!=='mail');
const sourceName=id=>state?.sources.find(s=>s.id===id)?.name||names[id]||'Onbekende bron';
function leadSourceOptions(){const leads=ui.route==='reports'?[...state.leads,...(state.reportLeads||[]),...(state.archivedLeads||[])]:workspaceLeads();return state.sources.filter(s=>s.id!=='outlook'&&s.kind!=='mail'&&(!s.deleted||leads.some(l=>leadMatchesSource(l,s.id)))).map(s=>[s.id,s.name+(s.deleted?' (verwijderd)':'')]);}
function sourceBadge(source){return `<span class="source-chip source-${esc(source)}">${esc(sourceName(source))}</span>`;}

function leadSourceBadges(l){return '<span class="lead-source-badges">'+leadSourceIds(l).map(sourceBadge).join('')+'</span>';}
function sourceProvider(s){return s?.provider==='bouwberichten'||!s?.provider&&s?.id==='bouw'?'bouwberichten':'generic';}
function sourceFilterURL(s){try{const url=new URL(s.filterUrl);return url.protocol==='https:'&&url.hostname==='portal.bouwberichten.nl'&&!url.username&&!url.password&&url.pathname.replace(/\/$/,'')==='/projecten'&&url.hash?url.href:'';}catch{return '';}}
function sourceFilterHTML(s,live=false){
 if(sourceProvider(s)!=='bouwberichten')return '';
 const url=sourceFilterURL(s),summary=typeof s.filterSummary==='string'?s.filterSummary:'';
 return '<div class="source-filter"><strong>Opgeslagen Bouwfilter</strong><p '+(live?'data-scraper-filter-summary':'')+'>'+esc(summary||'Nog geen filterlink ingesteld.')+'</p>'+(url||live?'<a class="source-filter-link" '+(url?'href="'+esc(url)+'"':'hidden')+' '+(live?'data-scraper-filter-link':'')+' target="_blank" rel="noopener noreferrer"><span>Open filter in Bouwberichten '+icon('link')+'</span><small '+(live?'data-scraper-filter-url':'')+'>'+esc(url)+'</small></a>':'')+'</div>';
}
function sourceEditorHTML(s=null,draft={}){
 const values=s||draft,provider=sourceProvider(values),bouw=provider==='bouwberichten';
 return modalShell(s?'Bron configureren':'Bron toevoegen','<form id="source-form">'+(s?'<input type="hidden" name="id" value="'+esc(s.id)+'">':'')+'<label class="field"><span>Naam van de bron</span><input name="name" required maxlength="120" value="'+esc(values.name||'')+'" placeholder="'+(bouw?'Bouwberichten – Gegund vanaf 01-01-2026':'Bijv. Woningcorporaties')+'"></label><label class="field"><span>Soort bron</span><select name="provider" data-source-provider><option value="generic" '+(!bouw?'selected':'')+'>Algemene bron</option><option value="bouwberichten" '+(bouw?'selected':'')+'>Bouwberichten.nl (filter)</option></select></label><div class="source-filter-fields" data-bouw-filter-fields '+(!bouw?'hidden':'')+'><label class="field"><span>Filterlink (optioneel)</span><textarea name="filterUrl" rows="4" maxlength="16000" placeholder="https://portal.bouwberichten.nl/projecten#projects[filters]..." aria-describedby="source-filter-help" '+(!bouw?'disabled':'')+'>'+esc(values.filterUrl||'')+'</textarea></label><p class="source-filter-help" id="source-filter-help">Kopieer de link nadat de filters zijn gekozen. De link moet de filtercriteria bevatten; alleen een opgeslagen zoekopdracht is niet genoeg. Maak voor iedere selectie een eigen bron, bijvoorbeeld ‘Bouwberichten – Gegund vanaf 01-01-2026’.</p></div><label class="field"><span>Bron-URL (optioneel)</span><input name="url" type="url" value="'+esc(values.url||(bouw?'https://portal.bouwberichten.nl/projecten':''))+'" placeholder="https://..." maxlength="500"></label><label class="field"><span>Gebruikersnaam (optioneel)</span><input name="username" value="'+esc(values.username||'')+'" autocomplete="off" maxlength="160"></label><div class="info-box"><strong>Een eigen selectie per bron</strong><p>Een bron of filterlink opslaan start geen import. Iedere bron krijgt eigen importinstellingen en een eigen token. Een project dat in meerdere filters voorkomt, houdt dezelfde notities, belgeschiedenis en opvolging per bedrijf.</p></div>'+formButtons(s?'Voorbereiding opslaan':'Bron toevoegen')+'</form>');
}


function sourceImportStatus(s){
 if(s.id==='outlook'||s.kind==='mail')return {label:'Toekomstig',tone:'neutral'};
 if(!s.importConfigured)return {label:'Niet gekoppeld',tone:'amber'};
 if(!s.importEnabled)return {label:'Gepauzeerd',tone:'neutral'};
 return s.lastImportAt?{label:'Import actief',tone:'green'}:{label:'Import gereed',tone:'blue'};
}
function importCountSummary(counts){return ['created','updated','unchanged'].map((key,i)=>Number(counts[key]||0)+' '+['nieuw','bijgewerkt','ongewijzigd'][i]).join(' · ')+(counts.excluded?' · '+Number(counts.excluded)+' uitgesloten na verwijderen':'');}
function sourceImportSummary(s){
 const counts=s.lastImportCounts;
 return '<div class="import-summary"><span>'+(s.lastImportAt?'Laatste import: '+esc(fmt(s.lastImportAt)):'Nog geen leads geïmporteerd')+'</span>'+(counts?'<span>'+importCountSummary(counts)+'</span>':'')+'</div>'+(s.lastImportError?'<p class="import-error" role="status">Laatste import mislukt: '+esc(s.lastImportError)+'</p>':'');
}
function sourceImportHTML(s,m){
 const status=sourceImportStatus(s),endpoint=m.importUrl||location.origin+'/api/import/sources/'+encodeURIComponent(s.id)+'/leads';
 const example=JSON.stringify({runId:'proef-1',items:[{externalId:'project-123',title:'Renovatie hotel',organization:'Hotel Voorbeeld',city:'Utrecht',sourceUrl:'https://voorbeeld.nl/project/123'}]},null,2);
 return modalShell('Import instellen · '+esc(s.name),'<div class="source-import-status"><span class="badge '+status.tone+'">'+status.label+'</span></div><p>Een connector kan leads naar deze bron sturen met een eigen importtoken. Het importadres gebruikt dit token, zonder beheerlogin van het dashboard. Een eventuele bronlogin stel je afzonderlijk in bij de scraper. Een token maken haalt nog geen gegevens op.</p>'+sourceFilterHTML(s)+'<div class="import-connection"><label class="field" for="source-import-url"><span>Importadres · POST met JSON</span></label><div class="import-copy-row"><input id="source-import-url" type="text" readonly value="'+esc(endpoint)+'" autocomplete="off" spellcheck="false">'+btn('Kopiëren','copy-import-url')+'</div><p class="import-help">Dit adres accepteert alleen leads voor '+esc(s.name)+'. Gebruik in je connector de header <code>Authorization: Bearer &lt;importtoken&gt;</code>.</p></div>'+(m.importToken?'<div class="import-token-box"><label class="field" for="source-import-token"><span>Nieuw importtoken · alleen nu zichtbaar</span></label><div class="import-copy-row"><input id="source-import-token" type="text" readonly value="'+esc(m.importToken)+'" autocomplete="off" spellcheck="false">'+btn('Token kopiëren','copy-import-token','primary')+'</div><p class="import-help">Bewaar dit token veilig bij je connector. Na het sluiten kun je het niet opnieuw bekijken.</p></div>':'')+'<div class="source-import-actions">'+btn(s.importConfigured?'Importtoken vernieuwen':'Importtoken maken','rotate-source-import','primary','data-id="'+esc(s.id)+'"')+'</div><p class="import-help">'+(s.importConfigured?'Een nieuw token maakt het vorige direct ongeldig. Werk je connector daarna bij.':'Het token geeft alleen toegang tot de import van deze bron, zonder toegang tot accounts, notities of belgegevens.')+'</p>'+sourceImportSummary(s)+'<details class="import-example"><summary>Voorbeeld voor je connector</summary><p class="import-help">Geef elk project een vast <code>externalId</code>. Herhaal dezelfde aanlevering met dezelfde <code>runId</code>; een nieuwe aanlevering krijgt een nieuwe run-ID. Contactgegevens zijn optioneel.</p><pre>'+esc(example)+'</pre></details>','<div class="source-import-footer">'+(s.importConfigured?btn(s.importEnabled?'Import pauzeren':'Import hervatten','toggle-source-import','secondary','data-id="'+esc(s.id)+'"')+btn('Token intrekken','revoke-source-import','danger','data-id="'+esc(s.id)+'"'):'')+btn('Sluiten','close-modal')+'</div>');
}


function sourceScraperStatus(s){
 const scraper=s.scraper||{};if(!scraper.available)return {label:'Nog niet beschikbaar',tone:'neutral'};
 const test=scraper.jobMode==='test'||!scraper.jobMode&&!scraper.lastTestPassed;
 return {not_configured:{label:'Login vereist',tone:'amber'},ready:{label:'Klaar',tone:'blue'},queued:{label:test?'Proef ingepland':'Ophalen ingepland',tone:'blue'},running:{label:test?'Proef bezig':'Ophalen bezig',tone:'blue'},test_passed:{label:'Proef geslaagd',tone:'green'},active:{label:'Actief',tone:'green'},login_required:{label:'Login vereist',tone:'amber'},error:{label:'Fout bij ophalen',tone:'red'}}[scraper.status]||{label:'Login vereist',tone:'amber'};
}
function sourceScraperCardHTML(s){if(!canManageSources()||sourceProvider(s)!=='bouwberichten')return '';const status=sourceScraperStatus(s);return '<div class="scraper-card-status"><span>Automatisch ophalen</span><span class="badge '+status.tone+'">'+status.label+'</span></div>';}
function manualScrapeBlock(s){
 const scraper=s.scraper||{};
 if(['queued','running'].includes(scraper.status))return 'Er staat al een ophaalronde klaar of er wordt opgehaald.';
 if(!scraper.available)return 'De scraper is nog niet beschikbaar.';
 if(!sourceFilterURL(s))return 'Sla eerst een filterlink op.';
 if(s.importEnabled===false)return 'Hervat eerst de import voor deze bron.';
 if(!scraper.configured)return 'Verbind eerst je Bouwberichten-account.';
 if(!scraper.lastTestPassed)return 'Laat eerst een proef met deze bron slagen.';
 return '';
}
function sourceManualRunButton(s){
 const reason=manualScrapeBlock(s);
 const attributes='data-id="'+esc(s.id)+'" aria-label="Nu ophalen: '+esc(s.name)+'"';
 return btn('Nu ophalen','run-source-scraper','primary',attributes+(reason?' disabled title="'+esc(reason)+'"':''));
}
const validScraperTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function scraperScheduleTime(scraper){
 if(validScraperTime(scraper.scheduleTime))return scraper.scheduleTime;
 if(scraper.nextRunAt&&Number.isFinite(Date.parse(scraper.nextRunAt)))return new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(scraper.nextRunAt));
 return '06:00';
}
function sourceScraperHTML(s,m){
 const scraper=s.scraper||{},status=sourceScraperStatus(s),filter=!!sourceFilterURL(s),working=['queued','running'].includes(scraper.status),busy=!!m.scraperBusy,available=!!scraper.available,disabled=!available||!filter||busy||working;
 let body='<div class="scraper-status-heading"><span class="badge '+status.tone+'" data-scraper-status>'+status.label+'</span><span class="scraper-worker" data-scraper-worker hidden></span></div>'+sourceFilterHTML(s,true);
 body+='<div class="info-box" data-scraper-missing-filter '+(filter?'hidden':'')+'><strong>Stel eerst je Bouwfilter in</strong><p>Deze bron heeft een filterlink met de gekozen criteria nodig voordat je projecten kunt ophalen.</p>'+btn('Bron configureren','source-config','secondary','data-id="'+esc(s.id)+'"')+'</div><div class="info-box" data-scraper-unavailable '+(available?'hidden':'')+'><strong>Automatisch ophalen wordt klaargezet</strong><p>De beveiligde scraper is voor deze werkplek nog niet beschikbaar. Je bronfilter en bestaande leads blijven bewaard.</p></div><p class="scraper-help" data-scraper-offline hidden>De scraper is nog niet online. Een ingeplande proef kan pas starten wanneer hij online is.</p>';
 body+='<form id="source-scraper-form" data-source-id="'+esc(s.id)+'"><input type="hidden" name="id" value="'+esc(s.id)+'"><h3>Beveiligde bronlogin</h3><p class="scraper-help">Gebruik je account van Bouwberichten. De bronlogin wordt versleuteld bij de scraper opgeslagen en komt niet in GitHub. Je wachtwoord wordt hier nooit teruggetoond.</p><label class="field" for="scraper-username"><span>E-mailadres of gebruikersnaam</span></label><input id="scraper-username" name="username" type="text" required maxlength="254" autocomplete="username" value="'+esc(scraper.username||s.username||'')+'" '+(disabled?'disabled':'')+'><div class="field scraper-password"><label for="scraper-password">Wachtwoord van Bouwberichten</label><div class="password-field"><input id="scraper-password" name="password" type="password" required maxlength="256" autocomplete="current-password" '+(disabled?'disabled':'')+'><button type="button" class="button ghost password-toggle" data-action="toggle-password" aria-controls="scraper-password" aria-pressed="false" aria-label="Wachtwoord van Bouwberichten tonen" '+(disabled?'disabled':'')+'>Tonen</button></div></div><p class="scraper-error" data-scraper-action-error role="alert" hidden></p><button type="submit" class="button primary scraper-connect" '+(disabled?'disabled':'')+'>Beveiligd verbinden en proef starten</button></form>';
 body+='<section class="scraper-run-panel"><h3>Projecten ophalen</h3><p class="scraper-help">Na een geslaagde proef kun je de volledige filterselectie direct ophalen, ook als dagelijks ophalen aanstaat.</p><div class="scraper-run-actions">'+btn('Proef met 5 projecten','test-source-scraper','secondary','data-id="'+esc(s.id)+'" disabled')+btn('Volledige selectie nu ophalen','run-source-scraper','primary','data-id="'+esc(s.id)+'" disabled')+'</div><label class="scraper-schedule"><input type="checkbox" data-scraper-schedule="'+esc(s.id)+'" disabled><span><strong>Dagelijks ophalen</strong><small data-scraper-plan-help></small></span></label><div class="scraper-schedule-time"><label class="field" for="scraper-daily-time"><span>Tijdstip (Nederlandse tijd)</span><input id="scraper-daily-time" type="time" step="60" required value="'+esc(m.scheduleTimeDraft??scraperScheduleTime(scraper))+'" data-scraper-time="'+esc(s.id)+'" aria-describedby="scraper-time-help" disabled></label><button type="button" class="button secondary" data-action="save-source-scraper-time" data-id="'+esc(s.id)+'" disabled>Tijd opslaan</button></div><p id="scraper-time-help" class="scraper-help">Dit tijdstip geldt voor deze bron. Zomer- en wintertijd worden automatisch gevolgd.</p><p class="scraper-error" data-scraper-schedule-error role="alert" hidden></p></section>';
 body+='<section class="scraper-run-panel scraper-last-run"><h3>Laatste ophaalronde</h3><dl><dt>Gestart</dt><dd data-scraper-started>—</dd><dt>Afgerond</dt><dd data-scraper-finished>—</dd><dt data-scraper-processed-label hidden>Verwerkt</dt><dd data-scraper-processed hidden></dd></dl><div class="scraper-counts" data-scraper-counts hidden><span><strong data-scraper-count="created">0</strong> nieuw</span><span><strong data-scraper-count="updated">0</strong> bijgewerkt</span><span><strong data-scraper-count="unchanged">0</strong> ongewijzigd</span><span data-scraper-excluded hidden><strong data-scraper-count="excluded">0</strong> uitgesloten na verwijderen</span></div><p class="scraper-help" data-scraper-empty>Er is nog geen ophaalronde afgerond.</p><p class="scraper-error" data-scraper-source-error role="status" hidden></p></section>';
 return modalShell('Automatisch ophalen · '+esc(s.name),body,'<div class="source-import-footer">'+btn('Bronlogin verwijderen','disconnect-source-scraper','danger','data-id="'+esc(s.id)+'" hidden')+btn('Sluiten','close-modal')+'</div>',false,'data-scraper-source-id="'+esc(s.id)+'"');
}
function updateScraperLoginForm(form,s,m){
 const scraper=s.scraper||{},disabled=!!(!scraper.available||!sourceFilterURL(s)||m.scraperBusy||['queued','running'].includes(scraper.status));
 form.querySelectorAll('input:not([type=hidden]),button').forEach(control=>{if(control.disabled!==disabled)control.disabled=disabled;});
 const submit=form.querySelector('[type=submit]'),label=m.scraperBusy?'Even geduld…':'Beveiligd verbinden en proef starten';if(submit&&submit.textContent!==label)submit.textContent=label;
}
function updateScraperModal(modal,s,m){
 const scraper=s.scraper||{},status=sourceScraperStatus(s),available=!!scraper.available,filter=!!sourceFilterURL(s),busy=!!m.scraperBusy,working=['queued','running'].includes(scraper.status),disabled=!available||!filter||busy||working;
 const text=(selector,value)=>{const node=modal.querySelector(selector),next=String(value);if(node&&node.textContent!==next)node.textContent=next;};
 const hidden=(selector,value)=>{const node=modal.querySelector(selector),next=!!value;if(node&&node.hidden!==next)node.hidden=next;};
 const disable=(selector,value)=>{const node=modal.querySelector(selector),next=!!value;if(node&&node.disabled!==next)node.disabled=next;};
 text('#modal-title','Automatisch ophalen · '+s.name);text('[data-scraper-filter-summary]',s.filterSummary||'Nog geen filterlink ingesteld.');const filterUrl=sourceFilterURL(s),filterLink=modal.querySelector('[data-scraper-filter-link]');if(filterLink){if(filterUrl&&filterLink.getAttribute('href')!==filterUrl)filterLink.setAttribute('href',filterUrl);else if(!filterUrl&&filterLink.hasAttribute('href'))filterLink.removeAttribute('href');}hidden('[data-scraper-filter-link]',!filterUrl);text('[data-scraper-filter-url]',filterUrl);
 const statusNode=modal.querySelector('[data-scraper-status]'),statusClass='badge '+status.tone;if(statusNode&&statusNode.className!==statusClass)statusNode.className=statusClass;text('[data-scraper-status]',status.label);
 const worker=modal.querySelector('[data-scraper-worker]'),workerClass='scraper-worker'+(scraper.workerOnline?' online':'');if(worker&&worker.className!==workerClass)worker.className=workerClass;text('[data-scraper-worker]','Scraper '+(scraper.workerOnline?'online':'nog niet online'));hidden('[data-scraper-worker]',!available);
 hidden('[data-scraper-missing-filter]',filter);hidden('[data-scraper-unavailable]',available);hidden('[data-scraper-offline]',!available||scraper.workerOnline);
 const form=modal.querySelector('#source-scraper-form');if(form)updateScraperLoginForm(form,s,m);
 text('[data-scraper-action-error]',m.scraperError||'');hidden('[data-scraper-action-error]',!m.scraperError);
 disable('[data-action="test-source-scraper"]',disabled||!scraper.configured);disable('[data-action="run-source-scraper"]',busy||!!manualScrapeBlock(s));
 const planning=modal.querySelector('[data-scraper-schedule]');if(planning&&!busy&&planning.checked!==!!scraper.scheduleEnabled)planning.checked=!!scraper.scheduleEnabled;disable('[data-scraper-schedule]',!available||!filter||busy||!scraper.lastTestPassed);
 const timeInput=modal.querySelector('[data-scraper-time]'),savedTime=scraperScheduleTime(scraper);
 if(timeInput&&!m.scheduleTimeDirty&&document.activeElement!==timeInput&&timeInput.value!==savedTime)timeInput.value=savedTime;
 disable('[data-scraper-time]',!available||!filter||!scraper.configured||busy);disable('[data-action="save-source-scraper-time"]',!available||!filter||!scraper.configured||busy||!m.scheduleTimeDirty);
 text('[data-action="save-source-scraper-time"]',m.scheduleSaving?'Opslaan…':'Tijd opslaan');text('[data-scraper-schedule-error]',m.scheduleTimeError||'');hidden('[data-scraper-schedule-error]',!m.scheduleTimeError);
 const scheduleHelp=scraper.scheduleEnabled?(scraper.nextRunAt?'Volgende keer: '+fmt(scraper.nextRunAt)+' · Nederlandse tijd':'Dagelijks om '+savedTime+' · Nederlandse tijd'):(scraper.lastTestPassed?'Na aanzetten haalt deze bron dagelijks op het gekozen tijdstip projecten op.':'Een geslaagde proef is nodig om de planning aan te zetten.');text('[data-scraper-plan-help]',scheduleHelp);
 text('[data-scraper-started]',fmt(scraper.lastStartedAt));text('[data-scraper-finished]',fmt(scraper.lastFinishedAt));const processed=scraper.lastProcessed!=null;hidden('[data-scraper-processed-label]',!processed);hidden('[data-scraper-processed]',!processed);text('[data-scraper-processed]',processed&&!working&&scraper.lastCounts?.unstableSelection?selectionNote(scraper.lastProcessed,scraper.lastCounts):processed?Number(scraper.lastProcessed)+(scraper.lastTotal!=null?' van '+Number(scraper.lastTotal):'')+' projecten':'');
 hidden('[data-scraper-counts]',!scraper.lastCounts);hidden('[data-scraper-empty]',!!scraper.lastCounts);hidden('[data-scraper-excluded]',!scraper.lastCounts?.excluded);for(const key of ['created','updated','unchanged','excluded'])text('[data-scraper-count="'+key+'"]',Number(scraper.lastCounts?.[key]||0));
 text('[data-scraper-source-error]',scraper.lastError||'');hidden('[data-scraper-source-error]',!scraper.lastError);hidden('[data-action="disconnect-source-scraper"]',!scraper.configured);disable('[data-action="disconnect-source-scraper"]',busy);
 const ariaBusy=String(busy);if(modal.getAttribute('aria-busy')!==ariaBusy)modal.setAttribute('aria-busy',ariaBusy);
}

function editScraperScheduleTime(input){
 const modal=ui.modal;if(!state||modal?.type!=='source-scraper'||input.dataset.scraperTime!==modal.id||modal.scraperBusy)return;
 modal.scheduleTimeDraft=input.value;modal.scheduleTimeDirty=true;modal.scheduleTimeError='';
 const source=leadSources().find(source=>source.id===modal.id);if(source)updateScraperModal($('.modal'),source,modal);
}
async function saveScraperSchedule(id,enabled,{timeOnly=false}={}){
 if(!state||!canManageSources())return;
 const modal=ui.modal,source=leadSources().find(source=>source.id===id&&sourceProvider(source)==='bouwberichten');
 if(!source||modal?.type!=='source-scraper'||modal.id!==id||modal.scraperBusy)return;
 const time=$('[data-scraper-time]')?.value??modal.scheduleTimeDraft??scraperScheduleTime(source.scraper||{});
 modal.scheduleTimeDraft=time;
 if((enabled||timeOnly)&&!validScraperTime(time)){modal.scheduleTimeDirty=true;modal.scheduleTimeError='Kies een geldig tijdstip (uu:mm).';updateScraperModal($('.modal'),source,modal);return;}
 modal.scraperBusy=true;modal.scheduleSaving=true;modal.scheduleTimeError='';updateScraperModal($('.modal'),source,modal);
 try{
  await mutate('source.scraper.schedule',{id,enabled,...(validScraperTime(time)?{time}:{})});
  if(validScraperTime(time)){const updated=leadSources().find(source=>source.id===id);modal.scheduleTimeDraft=scraperScheduleTime(updated?.scraper||{});modal.scheduleTimeDirty=false;}
  toast(timeOnly?'Tijdstip opgeslagen.':enabled?'Dagelijks ophalen staat aan.':'Dagelijks ophalen staat uit.');
 }catch(error){modal.scheduleTimeError=error.message||'Het tijdstip kon niet worden opgeslagen. Probeer het opnieuw.';if(state&&ui.modal!==modal)toast(modal.scheduleTimeError,'amber');}
 finally{modal.scraperBusy=false;modal.scheduleSaving=false;if(state&&ui.modal===modal)renderOverlay();}
}

async function scraperAction(type,id,payload={}){
 if(!canManageSources())throw Error('Alleen de hoofdbeheerder kan automatisch ophalen instellen.');
 const source=leadSources().find(s=>s.id===id&&sourceProvider(s)==='bouwberichten'),modal=ui.modal;if(!source||modal?.type!=='source-scraper'||modal.id!==id)throw Error('Open eerst de instellingen voor automatisch ophalen.');
 if(modal.scraperBusy)return;modal.scraperError='';modal.scraperBusy=true;renderOverlay();
 try{return await mutate(type,{id,...payload});}catch(error){modal.scraperError=error.message||'Deze actie is niet gelukt. Probeer het opnieuw.';throw error;}finally{modal.scraperBusy=false;if(state)render();}
}
async function connectSourceScraper(form,data){
 const id=data.id,modal=ui.modal,payload={username:String(data.username||'').trim(),password:String(data.password||'')};if(modal?.type==='source-scraper')modal.scraperError='';delete data.password;const password=form.querySelector('[name="password"]');if(password)password.value='';
 try{if(!payload.username||!payload.password)throw Error('Vul je gebruikersnaam en het wachtwoord van Bouwberichten in.');await scraperAction('source.scraper.configure',id,payload);toast('Bronlogin beveiligd opgeslagen. De proef met 5 projecten is ingepland.');}catch(error){if(state&&ui.modal===modal){modal.scraperError=error.message||'Verbinden is niet gelukt. Probeer het opnieuw.';renderOverlay();}throw error;}finally{payload.password='';}
}

const logbookStatuses={failed:['Mislukt','red'],running:['Bezig met ophalen','blue'],queued:['Ingepland','amber'],finished:['Geslaagd','green'],cancelled:['Geannuleerd','gray']};
function logbookDiagnosticHTML(error){
 const detail=error?.diagnostic;if(!detail)return '';
 const stages={configuration:'Broninstellingen controleren',login:'Inloggen bij Bouwberichten',listing:'Projectselectie ophalen',detail:'Projectgegevens ophalen',organisations:'Betrokken partijen ophalen',presentation:'Projectpresentatie openen',mapping:'Projectgegevens verwerken',progress:'Voortgang doorgeven',import:'Projecten opslaan',finish:'Ophaalpoging afronden'};
 const authReasons={invalid_filter:'De filterlink is ongeldig.',invalid_configuration:'De broninstellingen zijn onvolledig.',browser_start_failed:'De bron kon niet worden geopend.',navigation_failed:'De inlogpagina kon niet worden geladen.',unexpected_origin:'De aanmelding kwam op een onverwachte website terecht.',interactive_verification:'De bron vraagt om een extra handmatige controle.',submit_missing:'De inlogknop kon niet worden gevonden.',email_step_error:'Het e-mailadres kon niet worden verzonden.',password_step_error:'Het wachtwoord kon niet worden verzonden.',login_timeout:'De aanmelding duurde te lang.',control_interaction_failed:'Het inlogformulier kon niet worden bediend.',request_not_allowed:'De bron weigerde deze aanvraag.',browser_closed:'De verbinding met de bron is gesloten.'};
 const details=[];if(stages[detail.stage])details.push('Stap: '+stages[detail.stage]);
 if(Number.isInteger(detail.status))details.push('Antwoordcode: '+detail.status);
 if(Number.isSafeInteger(detail.expectedTotal)&&Number.isSafeInteger(detail.observedTotal))details.push('Verwacht: '+detail.expectedTotal+' projecten · ontvangen: '+detail.observedTotal);
 if(authReasons[detail.authReason])details.push(authReasons[detail.authReason]);
 return details.length?'<p>'+details.map(esc).join('<br>')+'</p>':'';
}
function sourceLogbookContext(){
 if(!state||!session?.authenticated||!canOpenRoute('logbook')){clearSourceLogbook();return false;}
 if(sourceLogbook.viewerId!==currentUser().id){clearSourceLogbook();sourceLogbook.viewerId=currentUser().id;}
 return true;
}
function selectionNote(processed,counts){
 return 'Wisselende selectie · '+Number(processed)+' unieke projecten verwerkt. De bron meldde als laatste '+Number(counts.observedTotal)+' projecten. De volgende ronde controleert de selectie opnieuw.';
}
function sourceLogbookEntries(){
 const log=sourceLogbook;
 if(!log.entries.length)return '<div class="panel panel-body" role="status">'+(log.loading?'Logboek laden…':log.error?'Het logboek kon niet worden geladen. Klik op Vernieuwen om het opnieuw te proberen.':log.status==='failed'?'Geen mislukte ophaalpogingen in deze selectie.':'Geen ophaalpogingen in deze selectie.')+'</div>';
 return log.entries.map(entry=>{
  const [label,tone]=logbookStatuses[entry.status]||['Onbekend','gray'],source=state.sources.find(s=>s.id===entry.sourceId&&!s.deleted),failed=entry.status==='failed';
  const count=Number(entry.processed)||0,total=entry.total==null?'':String(Number(entry.total)||0),error=entry.error;
  const retry=failed&&canManageSources()?btn(log.busyJobId===entry.id?'Inplannen…':'Opnieuw proberen','retry-source-import','primary','data-id="'+esc(entry.sourceId)+'" data-job-id="'+esc(entry.id)+'"'+(!entry.canRetry||log.busyJobId?' disabled':'')+(!entry.canRetry?' title="'+esc(entry.retryBlockedReason||'Opnieuw proberen is niet beschikbaar.')+'"':'')):'';
  return '<article class="logbook-entry" data-logbook-job="'+esc(entry.id)+'"><div class="logbook-entry-head"><div><h2>'+esc(entry.sourceName)+'</h2><span class="muted">'+(entry.mode==='full'?'Volledige selectie':'Proef met 5 projecten')+(entry.retryOf?' · Nieuwe poging':'')+'</span></div><span class="badge '+tone+'">'+label+'</span></div><div class="logbook-meta"><span>Ingepland: '+fmt(entry.queuedAt)+'</span>'+(entry.startedAt?'<span>Gestart: '+fmt(entry.startedAt)+'</span>':'')+(entry.finishedAt?'<span>Afgerond: '+fmt(entry.finishedAt)+'</span>':'')+'</div><div class="logbook-meta"><strong>'+(entry.counts?.unstableSelection?selectionNote(count,entry.counts):count+(total?' van '+total:'')+' projecten verwerkt')+'</strong><span>'+importCountSummary(entry.counts||{})+'</span></div>'+(error?'<div class="logbook-error"><p><strong>'+esc(error.message)+'</strong></p>'+logbookDiagnosticHTML(error)+(error.advice?'<p>'+esc(error.advice)+'</p>':'')+'</div>':'')+(failed&&entry.retryBlockedReason?'<p class="scraper-help">'+esc(entry.retryBlockedReason)+'</p>':'')+'<div class="logbook-actions">'+retry+(canManageSources()&&source&&sourceProvider(source)==='bouwberichten'?btn('Automatisch ophalen','source-scraper','secondary','data-id="'+esc(entry.sourceId)+'"'):'')+'</div></article>';
 }).join('');
}
function sourceLogbookPage(){
 if(!sourceLogbookContext())return heading('Logboek','Alleen de hoofdbeheerder kan het logboek van de bronnen bekijken.');
 const log=sourceLogbook,options=new Map(state.sources.filter(s=>sourceProvider(s)==='bouwberichten').map(s=>[s.id,s.name]));
 for(const entry of log.entries)if(!options.has(entry.sourceId))options.set(entry.sourceId,entry.sourceName);
 if(log.source!=='all'&&!options.has(log.source))options.set(log.source,'Verwijderde bron');
 return heading('Logboek','Bekijk ophaalpogingen per bron, de reden van een fout en de voortgang van een nieuwe poging.',btn(log.loading?'Vernieuwen…':'Vernieuwen','refresh-source-logbook','secondary',log.loading?'disabled':''))+'<section class="logbook-page"><div class="logbook-filters"><label class="field"><span>Status</span><select data-logbook-filter="status"><option value="failed" '+(log.status==='failed'?'selected':'')+'>Mislukt</option><option value="all" '+(log.status==='all'?'selected':'')+'>Alle pogingen</option>'+['running','queued','finished','cancelled'].map(status=>'<option value="'+status+'" '+(log.status===status?'selected':'')+'>'+logbookStatuses[status][0]+'</option>').join('')+'</select></label><label class="field"><span>Bron</span><select data-logbook-filter="source"><option value="all">Alle bronnen</option>'+[...options].map(([id,name])=>'<option value="'+esc(id)+'" '+(log.source===id?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label></div><p class="scraper-error" data-logbook-page-error role="alert" '+(!log.error?'hidden':'')+'>'+esc(log.error)+'</p><p class="scraper-help" data-logbook-worker '+(log.workerOnline?'hidden':'')+'>De scraper is momenteel niet online. Een ingeplande poging wacht tot de verbinding is hersteld.</p><div class="source-logbook" aria-busy="'+log.loading+'">'+sourceLogbookEntries()+'</div><div class="logbook-actions">'+btn(log.loading?'Laden…':'Meer laden','more-source-logbook','secondary',(log.hasMore?'':'hidden ')+(log.loading?'disabled':''))+'<span class="muted" data-logbook-total>'+log.entries.length+' van '+log.total+' pogingen · maximaal de laatste 100 per selectie</span></div></section>';
}
function updateSourceLogbookView(){
 // Update only the logbook: an open source form and its unfinished fields stay intact.
 if(!state||!session?.authenticated||!canOpenRoute('logbook')||ui.route!=='logbook'||sourceLogbook.viewerId!==currentUser().id)return;
 const root=$('.logbook-page');if(!root)return;
 const log=sourceLogbook,content=root.querySelector('.source-logbook');if(content){content.innerHTML=sourceLogbookEntries();content.setAttribute('aria-busy',String(log.loading));}
 const error=root.querySelector('[data-logbook-page-error]');if(error){error.textContent=log.error;error.hidden=!log.error;}
 const worker=root.querySelector('[data-logbook-worker]');if(worker)worker.hidden=log.workerOnline;
 const filter=root.querySelector('[data-logbook-filter="status"]');if(filter)filter.value=log.status;
 const total=root.querySelector('[data-logbook-total]');if(total)total.textContent=log.entries.length+' van '+log.total+' pogingen · maximaal de laatste 100 per selectie';
 const refresh=$('[data-action="refresh-source-logbook"]');if(refresh){refresh.disabled=log.loading||!!log.busyJobId;refresh.textContent=log.loading?'Vernieuwen…':'Vernieuwen';}
 const more=root.querySelector('[data-action="more-source-logbook"]');if(more){more.hidden=!log.hasMore;more.disabled=log.loading||!!log.busyJobId;more.textContent=log.loading?'Laden…':'Meer laden';}
}
async function refreshSourceLogbook({append=false,quiet=false}={}){
 if(!sourceLogbookContext()||ui.route!=='logbook')return;
 const log=sourceLogbook,viewerId=log.viewerId,version=++sourceLogbookVersion,status=log.status,source=log.source;
 const offset=append?log.entries.length:0;
 log.loading=true;log.error='';updateSourceLogbookView();
 const query=new URLSearchParams({status,limit:quiet?String(Math.max(20,log.entries.length)): '20',offset:String(offset)});if(source!=='all')query.set('sourceId',source);
 const current=()=>sourceLogbook===log&&version===sourceLogbookVersion&&session?.authenticated&&state&&canOpenRoute('logbook')&&currentUser().id===viewerId;
 try{
  const result=await api('/api/source-logbook?'+query);if(!current())return;
  log.entries=append?[...new Map([...log.entries,...result.entries].map(entry=>[entry.id,entry])).values()]:result.entries;
  log.total=result.total;log.hasMore=result.hasMore;log.workerOnline=result.workerOnline;
 }catch(error){if(current())log.error=error.message||'Het logboek kon niet worden geladen.';}
 finally{if(current()){log.loading=false;log.loaded=true;updateSourceLogbookView();}}
}
async function retrySourceImport(id,jobId){
 if(!sourceLogbookContext()||sourceLogbook.busyJobId)return;
 const log=sourceLogbook,entry=log.entries.find(entry=>entry.id===jobId&&entry.sourceId===id),startingStatus=log.status,startingSource=log.source;if(!entry?.canRetry)return;
 log.busyJobId=jobId;log.error='';updateSourceLogbookView();
 try{
  await mutate('source.scraper.retry',{id,jobId});
  if(sourceLogbook!==log||!state||!canManageSources()||currentUser().id!==log.viewerId)return;
  if(log.status===startingStatus&&log.source===startingSource)log.status='all';toast('Nieuwe ophaalpoging ingepland.');await refreshSourceLogbook();
 }catch(error){if(sourceLogbook===log)log.error=error.message||'De nieuwe poging kon niet worden ingepland.';}
 finally{if(sourceLogbook===log){log.busyJobId=null;updateSourceLogbookView();}}
}

function priorityBadge(p){return `<span class="priority ${p}">${esc(priorityNames[p])}</span>`;}
function deletedLeadTime(lead){const value=Date.parse(lead.deletedAt);return Number.isFinite(value)?value:-Infinity;}
function deletedLeadSearchText(value){return String(value??'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('nl-NL');}
function deletedLeadEntries(){
 if(!state||!canOpenRoute('deleted-leads'))return[];
 const query=deletedLeadSearchText(ui.deletedLeadQuery).trim();
 return(Array.isArray(state.archivedLeads)?state.archivedLeads:[]).filter(lead=>lead&&typeof lead.id==='string'&&(!query||deletedLeadSearchText([lead.title,lead.organization,lead.city,lead.importExternalId,lead.projectDetails?.projectNumber,lead.deletedByName,lead.deletionReason].join(' ')).includes(query))).sort((a,b)=>deletedLeadTime(b)-deletedLeadTime(a)||a.id.localeCompare(b.id));
}
function deletedLeadResultsHTML(leads){
 if(!leads.length)return '<div class="empty-state"><h3>'+(state.archivedLeads?.length?'Geen verwijderde leads gevonden':'Nog geen leads verwijderd')+'</h3><p>'+(state.archivedLeads?.length?'Pas je zoekopdracht aan.':'Hier verschijnen leads die een hoofdbeheerder voor alle bedrijven heeft verwijderd.')+'</p></div>';
 return '<table class="deleted-leads-table"><thead><tr><th>Lead</th><th>Verwijderd door</th><th>Verwijderd op</th><th>Reden</th></tr></thead><tbody>'+leads.map(lead=>{
  const external=lead.importExternalId||lead.projectDetails?.projectNumber,bouw=state.sources.some(source=>leadSourceIds(lead).includes(source.id)&&sourceProvider(source)==='bouwberichten'),validTime=Number.isFinite(deletedLeadTime(lead));
  return '<tr data-deleted-lead data-lead-id="'+esc(lead.id)+'"><td data-label="Lead"><strong>'+esc(lead.title||'Naam niet vastgelegd')+'</strong>'+(external?'<div class="lead-meta">'+(bouw?'Bouwberichten-ID':'Bron-ID')+': '+esc(external)+'</div>':'')+(lead.organization||lead.city?'<div class="lead-meta">'+esc([lead.organization,lead.city].filter(Boolean).join(' · '))+'</div>':'')+'</td><td data-label="Verwijderd door">'+esc(lead.deletedByName?.trim()||'Niet vastgelegd')+'</td><td data-label="Verwijderd op">'+(validTime?'<time datetime="'+esc(lead.deletedAt)+'">'+fmt(lead.deletedAt,{year:'numeric'})+'</time>':'Niet vastgelegd')+'</td><td data-label="Reden" class="deleted-lead-reason">'+esc(lead.deletionReason?.trim()||'Geen reden opgegeven')+'</td></tr>';
 }).join('')+'</tbody></table>';
}
function deletedLeadCountText(leads){const total=state.archivedLeads?.length||0;return leads.length+(ui.deletedLeadQuery.trim()?' van '+total:'')+' verwijderde lead'+(leads.length===1&&!ui.deletedLeadQuery.trim()?'':'s');}
function deletedLeadsPage(){
 if(!canOpenRoute('deleted-leads'))return heading('Geen toegang','Dit overzicht is niet ingeschakeld voor jouw account.','','Beheer');
 const leads=deletedLeadEntries();
 return heading('Verwijderde leads',isChief()?'Wie een lead voor alle bedrijven heeft verwijderd, wanneer en met welke reden.':'Verwijderde leads met opgeslagen opvolging van jouw bedrijf.','',''+(isChief()?'Hoofdbeheer · Alle bedrijven':company().name))+'<section class="panel deleted-leads-panel"><div class="toolbar"><label class="search">'+icon('search')+'<input id="deleted-lead-search" type="search" maxlength="300" aria-label="Zoek verwijderde leads" placeholder="Zoek project, ID, beheerder of reden…" value="'+esc(ui.deletedLeadQuery)+'"></label>'+btn('Wis zoekopdracht','deleted-leads-reset','ghost small')+'</div><div class="panel-head"><h2>Verwijderhistorie</h2><span class="badge neutral" data-deleted-lead-count aria-live="polite">'+deletedLeadCountText(leads)+'</span></div><div data-deleted-lead-results>'+deletedLeadResultsHTML(leads)+'</div></section><p class="muted help-text">Nieuwste verwijderingen bovenaan. Tijden zijn Nederlandse tijd. Historische rapportages blijven bewaard en de import slaat deze leads over.</p>';
}
function renderDeletedLeadResults(){
 if(!state||!canOpenRoute('deleted-leads')||ui.route!=='deleted-leads')return;
 const root=$('[data-deleted-lead-results]'),count=$('[data-deleted-lead-count]');if(!root)return;
 const leads=deletedLeadEntries();root.innerHTML=deletedLeadResultsHTML(leads);if(count)count.textContent=deletedLeadCountText(leads);
}
function updateDeletedLeadSearch(event){
 const input=event.target;if(!state||!canOpenRoute('deleted-leads')||ui.route!=='deleted-leads'||input.id!=='deleted-lead-search'||!input.isConnected)return;
 ui.deletedLeadQuery=input.value;if(!event.isComposing)renderDeletedLeadResults();
}
function heading(title,subtitle,actions='',eyebrow=company().name){return `<div class="page-heading"><div><div class="eyebrow">${esc(eyebrow)}</div><h1>${title}</h1><p>${subtitle}</p></div><div class="heading-actions">${actions}</div></div>`;}
function empty(message='Geen leads gevonden.',action=''){return `<div class="empty-state">${icon('layers')}<h3>${message}</h3><p>Pas je filters aan of voeg een nieuwe lead toe.</p>${action}</div>`;}
function resetFilters(){listNumbers.clear();kanbanLimits.clear();Object.assign(ui,{query:'',source:'all',priority:'all',status:'all',owner:'all',availability:'all',constructionFrom:'',constructionTo:'',deliveryFrom:'',deliveryTo:''});}
function sidebarSection(key,title,shape,items,due=0,directRoute){
 const active=items.some(([id])=>ui.route===id);
 if(directRoute){
  if(!items.some(([id])=>id===directRoute))return '';
  return `<div class="rail-section"><button type="button" class="rail-trigger${active?' is-current':''}" data-nav-section="${key}" data-route="${directRoute}" aria-label="${title}" ${ui.route===directRoute?'aria-current="page"':''}>${icon(shape)}<span>${key==='home'?'Controle<wbr>kamer':title}</span>${key==='nieuw'&&state.preparationAttention?.count?'<span class="nav-count">'+state.preparationAttention.count+'</span>':''}</button></div>`;
 }
 const panelId='nav-panel-'+key;
 const links=items.map(([id,label,linkIcon])=>`<button type="button" class="nav-item ${ui.route===id?'active':''}" data-route="${id}" ${ui.route===id?'aria-current="page"':''}>${icon(linkIcon)}<span>${label}</span>${key==='projects'?'<span class="nav-count" hidden data-project-badge="'+id+'"></span>':''}${id==='callbacks'&&due?`<span class="nav-count">${due}</span>`:''}</button>`).join('');
 if(key==='projects'&&active)return `<div class="rail-section rail-projects"><button type="button" class="rail-trigger is-current" data-action="project-links" data-nav-section="projects" aria-controls="${panelId}" aria-expanded="true">${icon(shape)}<span>${title}</span><span class="rail-chevron" aria-hidden="true">${icon('chevron')}</span></button><nav id="${panelId}" class="rail-project-links" aria-label="Projecten">${links}</nav></div>`;
 return `<div class="rail-section"><button type="button" class="rail-trigger${active?' is-current':''}" data-action="rail-panel" data-nav-section="${key}" aria-controls="${panelId}" aria-expanded="false" ${active?'aria-current="page"':''}>${icon(shape)}<span>${title}</span><span class="rail-chevron" aria-hidden="true">${icon('chevron')}</span></button><nav class="nav-panel" id="${panelId}" popover="manual" aria-label="${title}"><h2>${title}</h2><div class="nav-panel-links">${links}</div></nav></div>`;
}
function positionRailPanel(panel=$('.nav-panel:popover-open')){
 if(!panel)return;
 const triggerTop=panel.previousElementSibling.getBoundingClientRect().top;
 const top=Number.parseInt(getComputedStyle(panel).getPropertyValue('--rail-panel-top'),10)||12;
 const bottom=document.documentElement.clientHeight-panel.offsetHeight-12;
 panel.style.top=Math.max(top,Math.min(triggerTop,bottom))+'px';
}
function closeRailPanel(restoreFocus=false){
 const panel=$('.nav-panel:popover-open');
 if(!panel)return false;
 const trigger=panel.previousElementSibling;
 panel.hidePopover();
 trigger.setAttribute('aria-expanded','false');
 if(restoreFocus)trigger.focus({preventScroll:true});
 return true;
}
function openRailPanel(trigger,route){
 const panel=document.getElementById(trigger.getAttribute('aria-controls'));
 panel.showPopover();
 trigger.setAttribute('aria-expanded','true');
 positionRailPanel(panel);
 if(route===null)return;
 const links=[...panel.querySelectorAll('.nav-item')];
 (links.find(link=>link.dataset.route===route)||links[0])?.focus();
}
window.addEventListener('resize',()=>positionRailPanel());
window.addEventListener('blur',()=>setTimeout(()=>{
 if(document.activeElement?.matches?.('iframe'))closeRailPanel();
},0));
document.addEventListener('scroll',event=>{
 if(event.target.matches?.('.rail-links'))positionRailPanel();
},true);
function setMobileMenu(open){
 const sidebar=$('.rail-sidebar'),toggle=$('.menu-toggle');if(!sidebar||!toggle)return;
 ui.mobile=open;sidebar.classList.toggle('open',open);toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'Menu sluiten':'Menu openen');
 if(open)(sidebar.querySelector('.rail-trigger.is-current')||sidebar.querySelector('.rail-trigger'))?.focus({preventScroll:true});
 else{
  closeRailPanel();
  toggle.focus({preventScroll:true});
 }
}
function hideUnavailableRouteLinks(){
 for(const link of document.querySelectorAll?.('[data-route]')||[])if(!canOpenRoute(link.dataset.route)&&!link.classList.contains('brand'))link.remove();
}
const notificationRules=createNotificationRules({api,onSave:()=>void noticeCenter.refresh()});
const noticeCenter=createNotificationCenter({api,notify:toast,open:openMonitoredRecord,
 settings:{canManage:()=>canOpenRoute('notifications'),open:()=>navTo('notifications')}});
const projectOverview=createProjectOverview({api,open:row=>openMonitoredRecord({company:row.company,projectId:row.id})});
function clearMonitoring(){
 noticeCenter.reset();notificationRules.reset();projectOverview.reset();
 linkedProject=linkedPreparation=linkedCallOffer=null;
}
function openMonitoredRecord(row){
 const route=row.projectId?'projects':row.offerId?'offers':'nieuw';
 if(!canOpenRoute(route)||!state.companies.some(c=>c.id===row.company)||!may('menu.'+route,row.company)){
  toast('Je hebt geen toegang meer tot dit dossier.','amber');return false;
 }
 const openDialog=document.querySelector('dialog[open]:not(.mn-dialog)')||document.querySelector('steel-workspace')?.shadowRoot?.querySelector('dialog[open]');
 if((openDialog||ui.modal||ui.drawer||rolesEditor.isEditing()||document.querySelector('.nt-page')||ui.route==='calculator')&&!confirm('Wil je dit dossier openen? Niet-opgeslagen wijzigingen op het huidige scherm kunnen verloren gaan.'))return false;
 const previous=ui.companyId;
 ui.companyId=row.company;
 if(route==='projects')linkedProject=row.projectId;
 if(route==='offers')linkedCallOffer=row.offerId;
 if(route==='nieuw')linkedPreparation=row.preparationId;
 if(navTo(route)===false){linkedProject=linkedPreparation=linkedCallOffer=null;ui.companyId=previous;return false;}
 document.querySelector('#main')?.scrollTo?.(0,0);
 return true;
}
function projectCompanies(full){
 const u=currentUser();
 if(!canOpenRoute('projects'))return [];
 return state.companies.filter(c=>u.rbac?
  can(u,'menu.projects',c.id)&&can(u,'finance.results',c.id)&&(full||can(u,'menu.dashboard',c.id)):
  isChief()||u.role==='bedrijfsbeheerder'&&u.companyId===c.id);
}
function overviewSlot(){
 return projectCompanies(false).length?'<div data-pb-root></div>':'';
}
function mountBoard(){
 const slot=$('[data-pb-root]');
 projectOverview.mount(slot,{viewer:ui.userId,stamp:isControlekamer()?controlekamerState.nextAt:lastSync,full:false,companyId:isControlekamer()?controlekamerState.companyId:'all',companies:slot?projectCompanies(false):[]});
}
function mountMonitoring(){
 noticeCenter.mount($('[data-mn-bell]'),ui.userId,lastSync);
 const area=$('[data-notification-rules]');
 if(area)void notificationRules.mount(area,ui.companyId);
 else if(ui.route!=='notifications')notificationRules.reset();
 mountBoard();
}
function documentNotificationButton(){
 const total=state?.documentAlerts?.length||0;
 return total?`<button class="button secondary small document-notification" data-action="document-alerts" aria-label="${total} documentmeldingen" title="Documentmeldingen">${icon('bell')} <span class="document-notification-label">Documenten</span><strong>${total}</strong></button>`:'';
}
function render(){
 if(loggingOut){syncHoursFrame();return;}
 if(!state||!session?.authenticated){renderAuth();return;}
 const home=routes.find(([id])=>canOpenRoute(id))?.[0]??'dashboard';
 if(!requestedRoute())ui.route=home;
 const railScroll=$('.rail-links')?.scrollTop||0;
 const openPanel=$('.nav-panel:popover-open');
 const openSection=openPanel?.previousElementSibling.dataset.navSection;
 const focusedMenuRoute=openPanel?.contains(document.activeElement)?document.activeElement.dataset.route:null;
 if(!isControlekamer()&&document.body.classList.contains('ck-dashboard'))resetControlekamerRuntime();
 disposeControlekamerView();document.body.classList.toggle('ck-dashboard',isControlekamer());
 if(!isChief()&&!currentUser().rbac)ui.companyId=currentUser().companyId;if(!state.companies.some(c=>c.id===ui.companyId))ui.companyId=state.companies[0]?.id||null;
 const page=routes.find(r=>r[0]===ui.route)||routes[0],due=(isAllCallbacks()?allOpenCompanyCallbacks():callbacks()).filter(c=>Date.parse(c.dueAt)<=Date.now()).length;
 const section=navigationSections.find(group=>group.items.includes(page));
 const crumb=canOpenRoute(ui.route)?(ui.route==='projects'?(linkedProject||$('steel-workspace[view="projects"]')?.openProjectId?'Project':'Overzicht'):page[1]):'Dashboard';
 const sectionCrumb=!section.directRoute&&canOpenRoute(ui.route)&&section.title!==crumb
  ?`<span>${esc(section.title)}</span><b class="breadcrumb-divider" aria-hidden="true">/</b>`:'';
 const menu=orderedNavigation(state.settings);
 const navItems=menu.flatMap(({key,title,shape,items,directRoute})=>{
  const available=items.filter(([id])=>canOpenRoute(id));
  return items.length&&!available.length?[]:[sidebarSection(key,title,shape,available,due,directRoute)];
 }).join('');
 const allKanban=isAllKanban(),sharedDirectory=['customers','dv-products','maintenance','maintenance-inspect'].includes(ui.route);
 const globalWorkspace=allKanban||isAllCallbacks()||sharedDirectory||(isChief()&&['offers','archive'].includes(ui.route)),allCompanies=isAdminOverview()||globalWorkspace;
 const wideWorkspace=allKanban||['users','roles','notifications','calls','upcoming-calls','leads','nieuw','offers','archive','projects','waiting-orders','customers','dv-products','calculator','uren','maintenance','maintenance-inspect'].includes(ui.route);
 const markup=`<div class="app-shell"><div class="rail-backdrop" data-action="menu" aria-hidden="true"></div><nav id="dashboard-sidebar" aria-label="Hoofdmenu" class="sidebar rail-sidebar ${ui.mobile?'open':''}"><a href="#${home}" class="brand" title="MSGroup System" data-route="${home}">${dashboardBrand()}</a><div class="rail-links">${navItems}</div><div class="sidebar-footer"><button type="button" class="profile-button" data-action="account" aria-label="Account van ${esc(currentUser().name)}, ${esc(roleLabel(currentUser().role))}" title="${esc(currentUser().name)} · ${esc(roleLabel(currentUser().role))}"><span class="avatar">${esc(currentUser().name.split(' ').map(s=>s[0]).slice(0,2).join(''))}</span></button></div></nav><div class="workspace"><header class="topbar"><button class="button icon menu-toggle" data-action="menu" aria-controls="dashboard-sidebar" aria-expanded="${String(ui.mobile)}" aria-label="${ui.mobile?'Menu sluiten':'Menu openen'}">${icon('menu')}</button>${mobileCompanyLogo()}<nav class="breadcrumbs" aria-label="Kruimelpad">${sectionCrumb}<strong aria-current="page">${esc(crumb)}</strong></nav><div class="top-actions">${state.companies.length===1&&companyLogoSource(company())?`<img class="workspace-company-logo" src="${esc(companyLogoSource(company()))}" alt="${esc(company().name)}">`:''}<button class="button icon mn-bell" type="button" aria-label="Meldingen" data-mn-bell>${icon('bell')}<b hidden></b></button><span data-document-notifications>${documentNotificationButton()}</span>${canSee('leads')?`<button class="button icon" data-route="callbacks" aria-label="Terugbelafspraken, ${due} verlopen" title="Terugbelafspraken">${icon('phone')}${due?'<span class="notification-dot"></span>':''}</button>`:''}</div></header><main id="main" class="main${wideWorkspace?' main-full-width':''}${ui.route==='calculator'?' main-full-width main-calculator':''}${ui.route==='users'?' main-users':''}" tabindex="-1">${adminReturnBanner()}${renderPage()}</main><div class="page-footer-wrap${isControlekamer()?' ck-page-footer':''}${wideWorkspace?' page-footer-wide':''}"><footer class="page-footer"><span>${isControlekamer()?'MSGroup System · automatisch vernieuwd iedere 30 seconden · tijden in Nederland · cijfers uitsluitend uit opgeslagen dashboardgegevens':'MSGroup System'}</span><span data-bug-report-slot></span></footer></div></div></div>`;
 const retainedEmail=$('[data-email-settings]');
 const retainedAttention=$('[data-preparation-attention-settings]');
 const retainedCalls=$('[data-call-list]'),retainedCallSettings=$('[data-call-list-settings]'),retainedMaintenance=$('[data-maintenance-settings]');
 const existing=$('ms-calculator'), existingOffers=$('steel-workspace[view="offers"],steel-workspace[view="archive"]');
 const keepCalculator=ui.route==='calculator'&&canOpenRoute('calculator')&&existing?.getAttribute('viewer')===ui.userId;
 const keepOffers=['offers','archive'].includes(ui.route)&&existingOffers?.getAttribute('view')===ui.route&&canOpenRoute(ui.route)&&existingOffers?.getAttribute('viewer')===ui.userId&&existingOffers.getAttribute('company')===String(ui.companyId??'');
 const currentCrm=$('[data-crm-view]'),keepCrm=['customers','customer-fields','dv-products','dv-offer-texts','maintenance','maintenance-inspect'].includes(ui.route)&&canOpenRoute(ui.route)
  &&currentCrm?.dataset.crmView===ui.route&&currentCrm.dataset.viewer===ui.userId&&currentCrm.dataset.company===String(ui.companyId??'');
 const preparation=$('[data-preparation-view]');
 const keepRules=ui.route==='notifications'&&canOpenRoute('notifications')&&$('[data-notification-rules]')?.dataset.viewer===ui.userId;
 const projects=$('steel-workspace[view="projects"]');
 const keepProjects=ui.route==='projects'&&!linkedProject&&canOpenRoute('projects')&&projects?.getAttribute('viewer')===ui.userId&&projects.getAttribute('company')===String(ui.companyId??'');
 const keepPreparation=ui.route==='nieuw'&&!linkedPreparation&&canOpenRoute('nieuw')&&preparation?.dataset.viewer===ui.userId;
 if(keepCalculator||keepOffers&&!linkedCallOffer||keepCrm||keepPreparation||keepRules||keepProjects){
  // Keep open forms and controls intact during dashboard refreshes.
  const next=document.createElement('template');next.innerHTML=markup;
  for(const selector of ['#dashboard-sidebar','.topbar','.page-footer-wrap']){
   $(selector).replaceWith(next.content.querySelector(selector));
  }
  if(keepOffers&&!existingOffers.busy&&!existingOffers.shadowRoot.querySelector('dialog[open]'))void existingOffers.load();
  if(keepProjects)projects.updateProjectBadges?.();
  if(keepProjects&&!projects.busy&&!projects.openProjectId&&!projects.shadowRoot?.querySelector('dialog[open]'))void projects.load({background:true});
  if(keepCrm)void directoryView?.refresh?.();
 }else{
  $('#app').innerHTML=markup;
  if(ui.route==='projects')linkedProject=null;
  if(ui.route==='calculator')preparedCalculation=null;
  if(ui.route==='offers')offerPreparation=null;
  const slot=$('[data-preparation-view]');
  if(slot)mountPreparation(slot,ui.userId,data=>{
   if(!Number.isSafeInteger(data.nativeCompanyId)||data.nativeCompanyId<=0)throw Error('Het gekozen bedrijf kon niet worden overgenomen. Open het traject opnieuw.');
   preparedCalculation={viewer:ui.userId,data};navTo('calculator');
  });
  const crm=$('[data-crm-view]');
  directoryView=crm?.dataset.crmView==='customers'?mountCustomers(crm,{api,editable:!currentUser().rbac||state.companies.some(c=>can(currentUser(),'menu.customers',c.id)&&can(currentUser(),'admin.customers',c.id))}):
   crm?.dataset.crmView==='dv-products'?mountDvProducts(crm,{api,
     editRate:!currentUser().rbac||state.companies.some(c=>can(currentUser(),'menu.dv-products',c.id)&&can(currentUser(),'calculator.laborPrices',c.id)),
     editProducts:!currentUser().rbac||state.companies.some(c=>can(currentUser(),'menu.dv-products',c.id)&&can(currentUser(),'calculator.standardPrices',c.id))}):
   ['maintenance','maintenance-inspect'].includes(crm?.dataset.crmView)?mountMaintenance(crm,{api,view:crm.dataset.crmView==='maintenance-inspect'?'inspect':'overview',viewer:ui.userId}):undefined;
  if(crm?.dataset.crmView==='customer-fields')mountCustomerFields(crm,{api});
   if(crm?.dataset.crmView==='dv-offer-texts')void mountDvOfferTexts(crm,{api,companyId:company().id||state.companies[0]?.id});
 }
 if(ui.route==='offers'&&linkedCallOffer){const panel=$('steel-workspace[view="offers"]');if(panel){panel.offerDialogId=linkedCallOffer;linkedCallOffer=null;}}
 const emailSlot=$('[data-email-settings]');
 if(emailSlot){
  if(retainedEmail?.dataset.viewer===ui.userId&&emailSettingsView){emailSlot.replaceWith(retainedEmail);void emailSettingsView.refresh();}
  else{emailSettingsView?.destroy();emailSettingsView=mountEmailSettings(emailSlot,{api,companyId:company().id});}
 }else{emailSettingsView?.destroy();emailSettingsView=null;}
 const attentionSettings=$('[data-preparation-attention-settings]');
 if(attentionSettings){if(retainedAttention?.dataset.viewer===ui.userId&&preparationSettingsView){attentionSettings.replaceWith(retainedAttention);void preparationSettingsView.refresh();}else{preparationSettingsView?.destroy();preparationSettingsView=mountAttentionSettings(attentionSettings,{api,onChanged:()=>refreshState(ui.companyId,{force:true,renderPage:false})});}}else{preparationSettingsView?.destroy();preparationSettingsView=null;}
 const maintenanceSlot=$('[data-maintenance-settings]');
 if(maintenanceSlot){if(retainedMaintenance?.dataset.viewer===ui.userId&&maintenanceSettingsView){maintenanceSlot.replaceWith(retainedMaintenance);void maintenanceSettingsView.refresh();}else{maintenanceSettingsView?.destroy();maintenanceSettingsView=mountMaintenanceSettings(maintenanceSlot,{api});}}else{maintenanceSettingsView?.destroy();maintenanceSettingsView=null;}
 const callSlot=$('[data-call-list]'),settingsSlot=$('[data-call-list-settings]');
 const callOptions={api,upcoming:ui.route==='upcoming-calls',onTrajectory:async(item,target)=>{if(item.jobId){callOptions.onOffer(item);return;}if(!canOpenRoute('leads'))throw Error('Je hebt geen toegang tot dit leadtraject.');await openAdminLead(item.companyId,item.leadId,target);},onChanged:()=>refreshState(ui.companyId,{force:true,renderPage:false}),onCounts:counts=>{if(state)state.myCallList=counts;},onOffer:item=>{
  if(isChief()||combinedWorkspace())ui.companyId=item.companyId;
  navTo('offers');const panel=$('steel-workspace[view="offers"]');if(panel){panel.offerDialogId=item.jobId;}
 }};
 if(callSlot){
  if(retainedCalls?.dataset.viewer===ui.userId&&retainedCalls.dataset.mode===callSlot.dataset.mode&&callListView){if(callSlot!==retainedCalls)callSlot.replaceWith(retainedCalls);void callListView.refresh();}
  else{callListView?.destroy();callListView=mountCallList(callSlot,callOptions);}
 }else{callListView?.destroy();callListView=null;}
 if(settingsSlot){
  if(retainedCallSettings?.dataset.viewer===ui.userId&&callSettingsView){if(settingsSlot!==retainedCallSettings)settingsSlot.replaceWith(retainedCallSettings);void callSettingsView.refresh();}
  else{callSettingsView?.destroy();callSettingsView=mountCallListSettings(settingsSlot,callOptions);}
 }else{callSettingsView?.destroy();callSettingsView=null;}
 $('.rail-links').scrollTop=railScroll;
 if(openSection){
  const trigger=$('[data-action="rail-panel"][data-nav-section="'+openSection+'"]');
  if(trigger)openRailPanel(trigger,focusedMenuRoute);
 }
 if(ui.route==='roles'&&canOpenRoute('roles')){
  rolesEditor.bind($('#app'));
  if(rolesViewer!==ui.userId){rolesViewer=ui.userId;void rolesEditor.load();}
 }else if(rolesViewer){rolesViewer=null;rolesEditor.reset();}
 mountMonitoring();applyRoleControls($('#app'));
 updates.mount(ui.userId,$('.top-actions'));
 hideUnavailableRouteLinks();renderOverlay();renderToasts();save();mountControlekamerView();syncHoursFrame();globalThis.MSGroupBugs?.syncBugReporter({user:currentUser(),route:ui.route,api});if(ui.route==='bug-reports')globalThis.MSGroupBugs?.mountBugAdmin($('[data-bug-admin]'),api);
 if(ui.route==='logbook'&&canOpenRoute('logbook')&&!sourceLogbook.loaded&&!sourceLogbook.loading)void refreshSourceLogbook();
}
function applyRoleControls(root){
 if(!currentUser().rbac||!root)return;
 const actions={'new-lead':'leads.create','export':'leads.export','export-report':'leads.export','export-call-report':'leads.export',callback:'leads.callback','complete-callback':'leads.callback','edit-callback':'leads.callback','call-outcome':'leads.note','steel-request':'offers.request','select-party-contact':'leads.edit','edit-company':'admin.companies'};
 for(const control of root.querySelectorAll('[data-action]')){
  const key=actions[control.dataset.action];
  if(key&&!can(currentUser(),key,control.dataset.companyId||company().id))control.hidden=true;
 }
 for(const field of root.querySelectorAll('[data-work]')){
  const key=field.dataset.work;
  field.disabled=!may(key==='ownerId'?'leads.assign':['commitment','calculation'].includes(key)?'offers.request':'leads.edit',company().id);
 }
 const note=root.querySelector('#note-form');
 if(note&&!may('leads.note',company().id))note.hidden=true;
 for(const card of root.querySelectorAll('.kanban-card'))if(!may('leads.edit',card.dataset.companyId||company().id))card.draggable=false;
}
function renderPage(){if(hasCompanyScope(currentUser())&&!state.companies.length&&!['dashboard','customers','dv-products'].includes(ui.route))return heading('Geen bedrijven toegewezen','Je beheerder kan bedrijven toewijzen onder Beheer → Gebruikers.');if(!canOpenRoute(ui.route))return heading('Geen toegang','Kies een beschikbaar onderdeel in het menu.');if(!state.companies.length&&['leads','kanban','calls','upcoming-calls','callbacks','feed'].includes(ui.route))return heading('Voeg een bedrijf toe','Maak een bedrijfswerkplek aan om leads op te volgen.',btn('Bedrijf toevoegen','new-company','primary'));switch(ui.route){case'seller-overview':return !company().id?heading('Voeg een bedrijf toe','Maak een bedrijfswerkplek aan om het verkopersoverzicht te bekijken.',btn('Bedrijf toevoegen','new-company','primary')):sellerDashboardPage();case'leads':return leadsPage();case'kanban':return kanbanPage();case'calls':case'upcoming-calls':return callsPage();case'callbacks':return callbacksPage();case'feed':return feedPage();case'reports':return reportsPage();case'sources':return sourcesPage();case'logbook':return sourceLogbookPage();case'deleted-leads':return deletedLeadsPage();case'all-companies':return adminOverviewPage();case'team':return teamPage();case'users':return usersPage();case'roles':return rolesEditor.render();case'notifications':return '<section data-notification-rules data-viewer="'+esc(ui.userId)+'"></section>';case'settings':return settingsPage();case'bug-reports':return heading('Bugmeldingen','Verzamel en behandel meldingen uit alle bedrijven.')+'<section data-bug-admin></section>';case'offer-settings':return steelPanel('offer-settings');case'archive':return steelPanel('archive');case'offers':return steelPanel('offers');case'maintenance':case'maintenance-inspect':case'customers':case'customer-fields':case'dv-products':case'dv-offer-texts':return '<section data-crm-view="'+esc(ui.route)+'" data-viewer="'+esc(ui.userId)+'" data-company="'+esc(ui.companyId)+'"></section>';case'projects':return steelPanel('projects');case'waiting-orders':return steelPanel('waiting-orders');case'uren':if(!isAccessOwner(currentUser())&&!currentUser().urenRole)return heading('Uren','Vraag de hoofdbeheerder om je een urenrol te geven.');if(hasCompanyScope(currentUser())&&state.companies.length>1)return heading('Uren','Urenwerkplekken van je toegewezen bedrijven.')+state.companies.filter(c=>may('menu.uren',c.id)).map(c=>'<a class="button secondary" href="/uren/bedrijf/'+encodeURIComponent(c.id)+'/index.html" target="_blank" rel="noopener">'+esc(c.name)+'</a>').join(' ');return '<div data-hours-slot></div>';case'nieuw':return '<section class="offers-page preparation-page" data-preparation-view data-viewer="'+esc(ui.userId)+'"></section>';case'calculator':return calculatorPage();default:return dashboardPage();}}
function myCallCounter(counts){return counts&&canOpenRoute('calls')?'<section class="cl-counter" data-call-counter><div><strong>Mijn bellijst · '+counts.total+'</strong><p>'+counts.overdue+' achterstallig · '+counts.new+' nieuwe leads beschikbaar</p></div><a class="button primary" href="#calls" data-route="calls">Open mijn bellijst</a></section>':'';}
function dashboardPage(){return controlekamerPage();}
function sellerDashboardPage(){const all=workspaceLeads(),workspace=state.workspaces[company().id],permission=indexCallEligibility(state,company().id,currentUser().id),available=all.filter(l=>permission(l.id).allowed),selected=filteredLeads(company(),all),todo=callbacks(),due=todo.filter(c=>new Date(c.dueAt)<=Date.now()),commitments=all.filter(l=>workspace?.[l.id]?.commitment).length,calc=all.filter(l=>workspace?.[l.id]?.calculation).length;return `${heading('Elke kans in beeld.','Van eerste signaal naar een goed gesprek. Dit is je werkvoorraad voor vandaag.',btn(`${icon('plus')} Nieuwe lead`,'new-lead','primary'))}<div class="stats-grid">${stat('Centrale leads',all.length,`${leadSources().length} bronnen`,'layers','blue')}${stat('Nu te bellen',available.length,`${all.length-available.length} binnen de belwachttijd`,'phone','green')}${stat('Terugbelafspraken',todo.length,`${due.length} vragen nu aandacht`,'calendar','amber')}${stat('Toezeggingen',commitments,`${calc} klaar voor calculatie`,'chart','blue')}</div><div class="content-grid"><section class="panel"><div class="panel-head"><div><div class="eyebrow">AAN DE SLAG</div><h2>Kansen om op te pakken</h2></div><button class="button ghost small" data-route="leads">Alle leads bekijken</button></div><div class="filter-row dashboard-filters"><div class="tabs"><button class="tab ${ui.availability==='all'?'active':''}" data-action="dash-filter" data-value="all">Alle kansen</button><button class="tab ${ui.availability==='available'?'active':''}" data-action="dash-filter" data-value="available">Nu belbaar</button><button class="tab ${ui.owner==='me'?'active':''}" data-action="dash-filter" data-value="me">Mijn leads</button></div></div>${leadTable(selected.slice(0,6),true)}<div class="panel-bottom"><span>${selected.length} kansen in je selectie</span><button class="button secondary small" data-route="calls">${icon('phone')} Open mijn bellijst</button></div></section><div class="dashboard-right"><section class="panel"><div class="panel-head"><h2>Je terugbelmomenten</h2><span class="badge amber">${due.length} openstaand</span></div><div class="panel-body callback-list">${todo.slice(0,3).map(c=>callbackCard(c)).join('')||'<p class="muted">Je planning is helemaal bij.</p>'}</div><button class="panel-link" data-route="callbacks">Bekijk de volledige planning</button></section><section class="panel"><div class="panel-head"><h2>Laatste signalen</h2>${icon('activity')}</div><div class="news-list">${feedItems().slice(0,3).map(newsItem).join('')}</div><button class="panel-link" data-route="feed">Open de nieuwsfeed</button></section></div></div><section class="sources-strip"><div>${icon('link')}<strong>Je bronnen, op één plek</strong><span class="muted">Beheer de importinstellingen per bron.</span></div><div>${leadSources().map(s=>`${sourceBadge(s.id)}<span class="muted source-demo">${sourceImportStatus(s).label}</span>`).join('')}${canSee('sources')?'<button class="button ghost small" data-route="sources">Beheer bronnen</button>':''}</div></section>`;}
const adminActivityNames={call:'Belmoment',note:'Notitie',status:'Statuswijziging',followup:'Terugbelafspraak',update:'Wijziging',source:'Bronupdate',result:'Resultaat'};
function adminReturnBanner(){return isChief()&&ui.adminReturn&&!['offers','archive'].includes(ui.route)&&!isAdminOverview()&&!isAllKanban()?'<div class="admin-return-bar admin-overview-return"><span>Werkplek van <strong>'+esc(company().name)+'</strong></span>'+btn(ui.adminReturn.route==='dashboard'?'Terug naar Controlekamer':'Terug naar alle bedrijven','admin-return-overview','secondary small')+'</div>':'';}
function adminStat(key,label,value,meta,name,tone){return '<div data-admin-stat="'+key+'">'+stat(label,value,meta,name,tone)+'</div>';}
function adminLeadButton(item,label='Bekijk lead'){return item.leadId&&item.companyId?btn(label,'admin-open-lead','ghost small','data-id="'+esc(item.leadId)+'" data-company-id="'+esc(item.companyId)+'"'):item.leadId?btn(label,'open-lead','ghost small','data-id="'+esc(item.leadId)+'"'):'';}
function adminCompanyCard(row){
 const c=state.companies.find(c=>c.id===row.id),metric=(label,value)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
 return '<article class="admin-company-card" data-company-id="'+esc(row.id)+'"><div class="admin-company-head">'+companyLogoMarkup(c)+'<div><h2>'+esc(row.name)+'</h2><p>'+row.activeUsers+' actieve accounts</p></div>'+(row.overdueCallbacks?'<span class="badge amber">'+row.overdueCallbacks+' te laat</span>':'')+'</div><dl class="admin-company-metrics">'+metric('Leads in opvolging',row.workedLeads)+metric('Belmomenten vandaag',row.callsToday)+metric('Open afspraken',row.openCallbacks)+metric('Toezeggingen',row.commitments)+metric('Klaar voor calculatie',row.calculations)+metric('Belmomenten totaal',row.totalCalls)+'</dl><div class="admin-company-columns" aria-label="Kanban-statussen van '+esc(row.name)+'">'+row.columns.map(column=>'<span class="badge neutral">'+esc(column.name)+' <strong>'+column.count+'</strong></span>').join('')+'</div><p class="admin-company-last">'+(row.lastActivityAt?'Laatste activiteit: '+fmt(row.lastActivityAt,{year:'numeric'}):'Nog geen activiteit vastgelegd.')+'</p><div class="admin-company-actions">'+btn('Open werkplek','admin-open-company','primary small','data-company-id="'+esc(row.id)+'" data-value="kanban"')+btn('Afspraken','admin-open-company','secondary small','data-company-id="'+esc(row.id)+'" data-value="callbacks"')+btn('Rapportage','admin-open-company','ghost small','data-company-id="'+esc(row.id)+'" data-value="reports"')+'</div></article>';
}
function adminActivityItem(item){return '<article class="admin-activity-item" data-admin-activity data-company-id="'+esc(item.companyId||'central')+'"><div class="admin-activity-meta"><span class="badge '+(item.companyId?'green':'blue')+'">'+esc(item.companyName)+'</span><span>'+esc(adminActivityNames[item.type]||'Activiteit')+'</span><time datetime="'+esc(item.at)+'">'+fmt(item.at,{year:'numeric'})+'</time></div><h3>'+esc(item.text)+'</h3>'+(item.detail?'<p>'+esc(item.detail).replace(/\n/g,'<br>')+'</p>':'')+'<div class="admin-activity-meta"><span>'+esc(item.actorName||'Maker niet vastgelegd')+'</span>'+(item.leadTitle?'<span>'+esc(item.leadTitle)+'</span>':'')+adminLeadButton(item)+'</div></article>';}
function adminAttentionItem(item){return '<article class="admin-attention-item" data-admin-attention data-company-id="'+esc(item.companyId)+'"><div class="admin-activity-meta"><span class="badge amber">'+esc(item.companyName)+'</span></div><h3>'+esc(item.leadTitle||'Lead')+'</h3><p>'+esc(item.text)+'</p>'+(item.dueAt?'<p><time datetime="'+esc(item.dueAt)+'">'+fmt(item.dueAt,{year:'numeric'})+'</time></p>':'')+(item.assigneeName?'<p>Voor '+esc(item.assigneeName)+(item.creatorName?' · gemaakt door '+esc(item.creatorName):'')+'</p>':'')+adminLeadButton(item,'Open opvolging')+'</article>';}
function adminSourcesPanel(){
 if(!canSee('sources'))return '';
 const sources=state.sources.filter(s=>!s.deleted),errors=sources.filter(s=>s.lastImportError||s.scraper?.lastError||['error','login_required'].includes(s.scraper?.status)),running=sources.filter(s=>['running','queued'].includes(s.scraper?.status)).length;
 return '<section class="panel"><div class="panel-head"><h2>Bronnen</h2><span class="badge '+(errors.length?'red':'neutral')+'">'+errors.length+' meldingen</span></div><div class="panel-body">'+(running?'<p>'+running+' bronnen zijn bezig of ingepland.</p>':'')+(errors.slice(0,3).map(source=>'<div class="admin-attention-item" data-admin-source-alert><strong>'+esc(source.name)+'</strong><p>'+esc(source.scraper?.lastError||source.lastImportError||'Ophalen vraagt aandacht.')+'</p></div>').join('')||'<p class="muted">Geen ophaalfouten gemeld.</p>')+'<button class="button secondary small" data-route="logbook">Open logboek</button></div></section>';
}
function adminAttentionSection(data){
 const issues=state.sources.filter(source=>!source.deleted&&(source.lastImportError||source.scraper?.lastError||['error','login_required'].includes(source.scraper?.status))).length;
 return '<section data-admin-attention-section><div class="section-heading"><div><h2>Nu aandacht nodig</h2><p>Verlopen afspraken, hoge prioriteiten zonder verantwoordelijke en bronmeldingen van alle bedrijven.</p></div><span class="badge amber">'+(data.attentionTotal+issues)+'</span></div><div class="admin-priority-grid"><section class="panel"><div class="panel-head"><h2>Opvolging</h2><span class="badge amber">'+data.attentionTotal+' aandachtspunten</span></div><div class="admin-attention-list">'+(data.attention.slice(0,ui.adminAttentionLimit).map(adminAttentionItem).join('')||'<div class="empty-state"><h3>Opvolging op orde</h3><p>Geen verlopen afspraken of hoge prioriteiten zonder verantwoordelijke.</p></div>')+'</div>'+(data.attentionTotal>ui.adminAttentionLimit&&ui.adminAttentionLimit<500?'<div class="panel-body">'+btn('Meer aandachtspunten','admin-more-attention','secondary')+'</div>':'')+'</section>'+adminSourcesPanel()+'</div></section>';
}
function adminCallingSection(data,report){
 const week=ui.adminCallsPeriod==='week',label=week?'Deze week':'Vandaag',count=row=>week?row.callsThisWeek:row.callsToday;
 const rows=[...data.companies].sort((a,b)=>count(b)-count(a)||a.name.localeCompare(b.name,'nl'));
 return '<section data-admin-calling-section><div class="section-heading"><div><h2>Hoeveel wordt er gebeld?</h2><p>Geregistreerde belmomenten per bedrijf en medewerker. Ook nulactiviteiten blijven zichtbaar.</p></div><label class="field"><span>Belactiviteit</span><select data-admin-calls-period><option value="today" '+(!week?'selected':'')+'>Vandaag</option><option value="week" '+(week?'selected':'')+'>Deze week</option></select></label></div><div class="admin-call-grid"><section class="panel"><div class="panel-head"><h2>Per bedrijf</h2><span class="badge blue">'+label+'</span></div><div class="table-wrap"><table class="admin-company-calls-table"><thead><tr><th>Bedrijf</th><th>'+label+'</th><th></th></tr></thead><tbody>'+rows.map(row=>'<tr data-admin-company-calls data-company-id="'+esc(row.id)+'"><td><strong>'+esc(row.name)+'</strong></td><td data-admin-company-call-count><strong>'+count(row)+'</strong></td><td>'+btn('Rapport','admin-open-call-report','ghost small','data-company-id="'+esc(row.id)+'"')+'</td></tr>').join('')+'</tbody></table></div></section><section class="panel"><div class="panel-head"><h2>Per medewerker</h2><span class="badge blue">'+label+'</span></div><div class="table-wrap"><table class="admin-staff-table"><thead><tr><th>Medewerker</th><th>Bedrijf</th><th>'+label+'</th></tr></thead><tbody>'+report.rows.map(row=>'<tr data-admin-staff data-user-id="'+esc(row.sellerId)+'"><td>'+btn(esc(row.sellerName),'admin-open-call-report','ghost small','data-user-id="'+esc(row.sellerId)+'"')+'</td><td>'+esc(row.companyNames.join(', ')||'Hoofdbeheer')+'</td><td data-admin-staff-count><strong>'+row.total+'</strong></td></tr>').join('')+(report.rows.length?'':'<tr><td colspan="3">Nog geen medewerkers of belmomenten vastgelegd.</td></tr>')+'</tbody></table></div></section></div><div class="admin-calls-footer">'+btn('Uitgebreide belrapportage','admin-open-call-report','secondary')+'<span>Iedere belregistratie telt één keer; meerdere telefoontjes bij dezelfde lead tellen apart.</span></div></section>';
}
function disposeControlekamerView(){
 controlekamerState.view?.dispose();
 controlekamerState.view=null;
}
function resetControlekamerRuntime(){
 controlekamerRequest++;
 controlekamerState.popup?.remove();
 disposeControlekamerView();
 Object.assign(controlekamerState,initialControlekamer());
}
function controlekamerClock(){
 const room=controlekamerState;
 return {seconds:room.nextAt?Math.max(0,Math.ceil((room.nextAt-Date.now())/1000)):30,
  busy:room.busy,updated:Date.now()<room.updatedUntil,error:room.error};
}
const controlekamerPlaying=()=>controlekamerState.playing&&!controlekamerMotion.matches&&(controlekamerState.data?.visible.length??0)>1;
function restartControlekamerSlides(){controlekamerState.slideEnd=Date.now()+8000;}

function controlekamerPreparations(data){
 const attention=data.preparationAttention?attentionHTML(data.preparationAttention,data.companies,{canAcknowledge:data.viewer.id===ui.userId}):'';
 const followUps=data.preparationFollowUps;
 if(!followUps?.rows.length)return attention;
 return attention+'<section class="panel prep-followups"><h2>Trajecten opvolgen ('+followUps.rows.length+')</h2><div>'+
  followUps.rows.map(row=>'<button type="button" data-action="ck-preparation" data-id="'+esc(row.id)+'">'+preparationDue(row.followUp,followUps.today)+
   '<strong>'+esc(row.name)+'</strong><span>'+esc(data.companies.find(c=>c.id===row.company)?.name)+' · '+esc(row.offerNumber)+'</span><span>'+esc(row.calculator||'Niet toegewezen')+'</span></button>').join('')+'</div></section>';
}
function controlekamerSteelPanel(data){
 if(data.viewer.id===ui.userId)return steelPanel('dashboard',undefined,'controlekamer');
 const rows=data.steelReports||[];
 const money=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
 const ratio=(n,total)=>total?Math.round(n/total*100)+'%':'—';
 return '<p>Staaloffertes sinds de start van het staaltraject. Iedere aanbesteding telt één keer.</p>'+
  (rows.length?'<div class="ck-offer-scroll" tabindex="0" aria-label="Staaltraject per bedrijf"><table class="ck-numeric-table"><thead><tr>'+
   ['Bedrijf','Verzonden dossiers','Open','Open bedrag excl. btw','Offerte / opgevolgde leads','Gewonnen / beslist'].map(label=>'<th scope="col">'+label+'</th>').join('')+
   '</tr></thead><tbody>'+rows.map(row=>'<tr><th scope="row">'+esc(data.companies.find(c=>c.id===row.company)?.name)+'</th>'+
   [row.sent,row.open,money.format(row.openCents/100),ratio(row.sentFromLeads??row.sent,row.processed),ratio(row.won,row.decided)].map(value=>'<td>'+esc(value)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="ck-empty">Geen staaltrajectgegevens voor deze selectie.</p>');
}
function controlekamerHTML(){
 const room=controlekamerState, data=room.data;
 if(!data)return renderControlekamer({},controlekamerClock());
 for(const group of document.querySelectorAll('#controlekamer-root [data-ck-offer-applicants]')){
  if(group.open)room.openApplicantGroups.add(group.dataset.ckOfferApplicants);
  else room.openApplicantGroups.delete(group.dataset.ckOfferApplicants);
 }
 const remaining=Math.max(0,Math.min(8000,room.slideEnd-Date.now()));
 return renderControlekamer(data,{projectOverview:data.viewer?.id===ui.userId?overviewSlot():'',...room,...controlekamerClock(),roleName,pending:room.drafts.size>0,
  playing:controlekamerPlaying(),reduced:controlekamerMotion.matches,remaining,progress:1-remaining/8000,
  callCounter:myCallCounter(data.myCallList),preparationAttention:controlekamerPreparations(data),
  steelPanel:room.section==='offers'&&room.offerTab==='steel'?controlekamerSteelPanel(data):''});
}
function controlekamerPage(){return '<div id="controlekamer-root">'+controlekamerHTML()+'</div>';}
function mountControlekamerView(replay=false){
 if(!isControlekamer())return;
 const root=$('#controlekamer-root');if(!root)return;
 const room=controlekamerState;
 room.view=enhanceControlekamer(root,{replay});
 mountBoard();
 updateControlekamerClock(root,controlekamerClock());
 if(!room.data&&!room.busy&&!room.nextAt)void refreshControlekamer({replay:true});
}
function renderControlekamerContent(focusTarget=document.activeElement,{replay=false}={}){
 if(!isControlekamer())return;
 const root=$('#controlekamer-root');if(!root)return;
 const focus=focusTarget?.dataset?Object.entries(focusTarget.dataset):[],stage=root.querySelector('[data-ck-stage]');
 const previousSection=stage?.dataset.ckStage,sectionScroll=stage?.scrollTop||0;
 const x=scrollX,y=scrollY,main=$('#main'),top=main?.scrollTop||0;
 disposeControlekamerView();root.innerHTML=controlekamerHTML();mountControlekamerView(replay);
 if(focus.length){
  const next=[...root.querySelectorAll('[data-action],a[data-route],summary[data-ck-offer-group]')].find(element=>focus.every(([key,value])=>element.dataset[key]===value));
  next?.focus({preventScroll:true});
 }
 const nextStage=root.querySelector('[data-ck-stage]');
 if(nextStage?.dataset.ckStage===previousSection&&nextStage)nextStage.scrollTop=sectionScroll;
 if(main)main.scrollTop=top;
 window.scrollTo(x,y);
}
function showControlekamerSection(id,target){
 const room=controlekamerState;
 if(!room.data?.visible.includes(id))return;
 const changed=room.section!==id;
 room.section=id;
 restartControlekamerSlides();
 renderControlekamerContent(target,{replay:changed});
}
function stepControlekamer(direction,target){
 const room=controlekamerState, items=room.data?.visible??[];
 if(items.length<2)return;
 const index=items.indexOf(room.section);
 showControlekamerSection(items[(index+items.length+direction)%items.length],target);
}
async function refreshControlekamer({manual=false,replay=manual,force=false,target=document.activeElement}={}){
 if(!isControlekamer()||loggingOut||(controlekamerState.busy&&!force)||adminNavigationBusy)return false;
 const room=controlekamerState, request=++controlekamerRequest, actorSession=session;
 const current=()=>request===controlekamerRequest&&session===actorSession&&!loggingOut&&isControlekamer();
 room.busy=true;room.error='';updateControlekamerClock($('#controlekamer-root'),controlekamerClock());
 try{
  if(manual)await mutationQueue;
  if(!current())return false;
  const query=new URLSearchParams({companyId:room.companyId,tab:room.offerTab});
  if(room.userId&&room.userId!==ui.userId)query.set('userId',room.userId);
  const draft=room.drafts.get(room.userId||ui.userId);
  if(draft)query.set('sections',draft.sections.join(','));
  const result=await api('/api/controlekamer?'+query);
  if(!current())return false;
  if(manual&&result.users){
   for(const user of result.users){
    const pending=room.drafts.get(user.id);
    if(pending)pending.expected=user.sections;
   }
  }
  const newSection=!result.visible.includes(room.section);
  room.data=result;room.userId=result.viewer.id;room.companyId=result.companyId;
  if(newSection)room.section=result.visible[0]??'';
  if(replay||newSection||!room.slideEnd)restartControlekamerSlides();
  room.nextAt=Date.now()+30000;room.updatedUntil=manual?Date.now()+1600:0;
  void noticeCenter.refresh();
  renderControlekamerContent(target,{replay:replay||newSection});
  return true;
 }catch(error){
  if(current()){
   if([403,404].includes(error.status)&&room.userId&&room.userId!==ui.userId){
    room.drafts.delete(room.userId);
    Object.assign(room,{userId:ui.userId,companyId:'all',section:'',data:null});
    return refreshControlekamer({force:true,replay:true,target});
   }
   if(error.status===403)room.data=null;
   room.error=error.message||'Vernieuwen is niet gelukt.';
   room.updatedUntil=0;room.nextAt=Date.now()+30000;
   renderControlekamerContent(target);
  }
  return false;
 }finally{
  if(current()){room.busy=false;updateControlekamerClock($('#controlekamer-root'),controlekamerClock());}
 }
}
async function toggleControlekamerSection(id,target){
 const room=controlekamerState,data=room.data;
 if(!room.editing||room.saving||!data?.users)return;
 const account=data.users.find(user=>user.id===data.viewer.id);
 if(!account)return;
 const expected=room.drafts.get(account.id)?.expected??account.sections;
 const previous=room.drafts.get(account.id)?.sections??data.visible;
 const sections=orderedControlekamerSections(previous.includes(id)?previous.filter(section=>section!==id):[...previous,id]);
 if(JSON.stringify(sections)===JSON.stringify(expected))room.drafts.delete(account.id);
 else room.drafts.set(account.id,{id:account.id,expected,sections});
 room.saved=false;
 if(data.visible.includes(id)&&!sections.includes(id)){
  data.visible=data.visible.filter(section=>section!==id);
  if(room.section===id){room.section=data.visible[0]??'';restartControlekamerSlides();}
  renderControlekamerContent(target,{replay:true});
 }
 await refreshControlekamer({force:true,target});
}
async function saveControlekamerSections(target){
 const room=controlekamerState;
 if(room.saving||!room.drafts.size)return;
 const actor=session;
 room.saving=true;renderControlekamerContent(target);
 try{
  await api('/api/controlekamer',{method:'POST',body:{changes:[...room.drafts.values()]}});
  if(session!==actor||!isControlekamer())return;
  room.drafts.clear();room.saved=true;
  await refreshControlekamer({force:true,target});
 }catch(error){
  if(session===actor&&isControlekamer())toast(error.message,'amber');
 }finally{
  if(session===actor&&isControlekamer()){room.saving=false;renderControlekamerContent(target);}
 }
}
function openControlekamerOffer(target){
 const room=controlekamerState;
 if(room.popup||!canOpenRoute('offers'))return;
 const panel=document.createElement('steel-workspace');
 panel.setAttribute('view','offers');panel.setAttribute('popup-only','');panel.setAttribute('viewer',ui.userId);
 panel.setAttribute('company',target.dataset.companyId);panel.offerDialogId=target.dataset.jobId;
 room.popup=panel;
 const close=event=>{
  if(room.popup!==panel)return;
  room.popup=null;panel.remove();restartControlekamerSlides();
  if(event.type==='offer-popup-error')toast(event.detail?.message||'Deze offerte is niet beschikbaar.','amber');
  if(isControlekamer())void refreshControlekamer({force:true,target});
 };
 panel.addEventListener('offer-popup-closed',close,{once:true});
 panel.addEventListener('offer-popup-error',close,{once:true});
 document.body.append(panel);
}
async function tickControlekamer(){
 if(loggingOut||!session?.authenticated||!isControlekamer()||document.hidden)return;
 const room=controlekamerState,root=$('#controlekamer-root');
 if(root)updateControlekamerClock(root,controlekamerClock());
 if(!room.busy&&!room.popup&&controlekamerPlaying()&&Date.now()>=room.slideEnd)stepControlekamer(1);
 if((!room.nextAt||Date.now()>=room.nextAt)&&!room.busy&&!room.popup&&!pendingMutations&&!adminNavigationBusy)await refreshControlekamer();
}
controlekamerMotion.addEventListener('change',()=>{
 if(!isControlekamer())return;
 restartControlekamerSlides();
 renderControlekamerContent();
});
async function controlekamerAction(target){
 if(!isControlekamer())return;
 const actorSession=session,generation=authGeneration;
 const kind=target.dataset.kind,companyId=target.dataset.companyId||controlekamerState.companyId,userId=target.dataset.userId||'all',leadId=target.dataset.leadId;
 if(kind==='history'&&canOpenRoute('all-companies')){
  Object.assign(ui,{adminCompany:companyId,adminPeriod:'today',adminType:'notes-status',adminActivityLimit:30});
  navTo('all-companies');
  requestAnimationFrame(()=>$('#admin-activity-history')?.focus());
  return;
 }
 if(kind==='phase'&&canOpenRoute('kanban')){
  const phase=controlekamerState.data?.pipeline?.columns.find(column=>column.id===target.dataset.phase);
  if(!phase)return;
  const columnIds=new Set(phase.companyColumns.map(column=>column.columnId));
  if(companyId==='all'){
   resetFilters();if(columnIds.size===1)ui.status=[...columnIds][0];
   navTo('kanban');
  }else if(await openAdminCompany(companyId,'kanban')&&session===actorSession&&generation===authGeneration){
   ui.status=target.dataset.columnId;render();
  }
  return;
 }
 if(kind==='callbacks'&&companyId==='all'&&canOpenRoute('callbacks')){navTo('callbacks');return;}
 if(kind==='preparations'&&canOpenRoute('nieuw')){navTo('nieuw');return;}
 if(kind==='logbook'&&canOpenRoute('logbook')){
  ui.adminReturn={route:ui.route,x:scrollX,y:scrollY};clearSourceLogbook();
  sourceLogbook.viewerId=currentUser().id;
  sourceLogbook.source=target.dataset.sourceId||'all';
  if(target.closest('.ck-scraper-alert'))sourceLogbook.status='all';
  navTo('logbook');return;
 }
 if(kind==='report'){
  await refreshState(ui.companyId,{force:true,renderPage:false,preserveEditing:true});
  if(isControlekamer()&&!loggingOut&&session===actorSession&&generation===authGeneration){ui.adminCallsPeriod='today';openAdminCallReport(companyId,userId);}
  return;
 }
 if(kind==='kanban'||kind==='callbacks'){
  const opened=await openAdminCompany(companyId,kind==='kanban'?'kanban':'callbacks');
  if(!opened||loggingOut||session!==actorSession||generation!==authGeneration)return;
  if(kind==='kanban'&&ui.route==='kanban'&&ui.companyId===companyId&&target.dataset.columnId){ui.status=target.dataset.columnId;render();}return;
 }
 if(kind==='lead'||kind==='callback'){
  const opened=await openAdminLead(companyId,leadId,target);
  if(!opened||loggingOut||session!==actorSession||generation!==authGeneration)return;
  if(kind==='callback'&&ui.drawer===leadId&&ui.companyId===companyId&&!loggingOut)openModal('callback',leadId);
 }
}
function adminOverviewPage(){
 if(!canOpenRoute('all-companies'))return heading('Geen toegang','Dit overzicht is niet ingeschakeld voor jouw account.');
 const data=buildAdminOverview(state,{companyId:isChief()?ui.adminCompany:company().id,attentionCompanyId:'all',period:ui.adminPeriod,activityType:ui.adminType,limit:Math.max(ui.adminActivityLimit,ui.adminAttentionLimit)}),t=data.totals;
 const report=buildCallReport({...state,archivedCompanies:[]},{companyId:'all',groupBy:'day',from:ui.adminCallsPeriod==='week'?data.weekStart:data.today,to:data.today});
 const options=(values,current)=>values.map(([value,label])=>'<option value="'+esc(value)+'" '+(value===current?'selected':'')+'>'+esc(label)+'</option>').join('');
 const summary='<div class="stats-grid compact-stats admin-overview-summary">'+adminStat('callsToday','Telefoontjes vandaag',t.callsToday,isChief()?'Alle bedrijven':company().name,'phone','green')+adminStat('callsThisWeek','Telefoontjes deze week',t.callsThisWeek,'Sinds maandag · Nederlandse tijd','phone','blue')+adminStat('callers','Medewerkers met belmomenten',report.totals.users,ui.adminCallsPeriod==='week'?'Deze week':'Vandaag','users','blue')+'</div>';
 const historyFilters='<div class="admin-overview-filters panel"><label class="field"><span>Bedrijf in tijdlijn</span><select data-admin-filter="company">'+options(isChief()?[['all','Alle bedrijven'],...state.companies.map(c=>[c.id,c.name])]:[[company().id,company().name]],isChief()?ui.adminCompany:company().id)+'</select></label><label class="field"><span>Periode voor tijdlijn</span><select data-admin-filter="period">'+options([['today','Vandaag'],['7d','Laatste 7 dagen'],['30d','Laatste 30 dagen'],['all','Alle opgeslagen activiteit']],ui.adminPeriod)+'</select></label><label class="field"><span>Gebeurtenis</span><select data-admin-filter="type">'+options([['notes-status','Notities en statuswijzigingen'],['all','Alle gebeurtenissen'],...Object.entries(adminActivityNames)],ui.adminType)+'</select></label>'+btn('Wis filters','admin-reset-filters','ghost small')+'</div>';
 const historyTitle=ui.adminType==='notes-status'?'Notities en statuswijzigingen':ui.adminType==='all'?'Alle gebeurtenissen':adminActivityNames[ui.adminType]||'Activiteit';
 const history='<section class="panel"><div class="panel-head"><h2>'+esc(historyTitle)+'</h2><span class="badge neutral">'+data.activityTotal+' gebeurtenissen</span></div><div class="admin-activity-list">'+(data.activity.slice(0,ui.adminActivityLimit).map(adminActivityItem).join('')||'<div class="empty-state"><h3>Geen activiteit in deze selectie</h3><p>Kies een andere periode of een ander bedrijf.</p></div>')+'</div>'+(data.activityTotal>ui.adminActivityLimit?'<div class="panel-body">'+(ui.adminActivityLimit<500?btn('Meer activiteit tonen','admin-more-activity','secondary'):'<p class="muted">De laatste 500 gebeurtenissen worden getoond. Verfijn de selectie voor een gerichter overzicht.</p>')+'</div>':'')+'</section>';
 return '<div class="admin-overview"><div class="page-heading"><div><div class="eyebrow">'+(isChief()?'HOOFDBEHEER · ALLE BEDRIJVEN':esc(company().name))+'</div><h1>'+(isChief()?'Alle bedrijven in beeld':'Jouw bedrijf in beeld')+'</h1><p>Eerst wat aandacht nodig heeft. Daarna belactiviteit, notities en statuswijzigingen.</p></div><div class="heading-actions">'+btn('Vernieuwen','admin-refresh','secondary')+'</div></div>'+adminAttentionSection(data)+summary+adminCallingSection(data,report)+'<details class="admin-company-details" '+(ui.adminCompanyDetails?'open':'')+'><summary>Volledige bedrijfsstatus ('+t.companyCount+' bedrijven)</summary><div class="admin-company-grid">'+data.companies.map(adminCompanyCard).join('')+'</div></details><section class="admin-history-section" id="admin-activity-history" tabindex="-1"><div class="section-heading"><div><h2>Wat is er gebeurd?</h2><p>Met bedrijf, medewerker en tijdstip. Kies hieronder welke gebeurtenissen je wilt zien.</p></div></div>'+historyFilters+'<p class="admin-overview-note">Deze filters gelden alleen voor de tijdlijn. Aandachtspunten en belactiviteit hierboven blijven over '+(isChief()?'alle bedrijven':'jouw bedrijf')+' zichtbaar.</p>'+history+'</section><p class="admin-overview-note">Automatisch ververst ongeveer iedere 30 seconden. Weken beginnen op maandag en tijden volgen de Nederlandse tijd.</p></div>';
}
function openAdminCallReport(companyId='all',sellerId='all'){
 if(!canOpenRoute('reports'))throw Error('Deze rapportage is niet ingeschakeld voor jouw account.');
 if(!isChief()){if(companyId!=='all'&&companyId!==company().id)throw Error('Je kunt alleen je eigen bedrijf bekijken.');companyId=company().id;}
 const data=buildAdminOverview(state),back=isAdminOverview()?{route:ui.route,x:scrollX,y:scrollY}:ui.adminReturn;
 ui.adminReturn=back;Object.assign(ui,{reportView:'calls',callReportCompany:companyId,callReportSeller:sellerId,callReportGroupBy:'day',callReportFrom:ui.adminCallsPeriod==='week'?data.weekStart:data.today,callReportTo:data.today});navTo('reports');
}
async function openAdminCompany(companyId,route='kanban'){
 if(!isChief()&&!combinedWorkspace()){if(companyId!==company().id||!canOpenRoute(route))throw Error('Je kunt alleen een ingeschakeld onderdeel van je eigen bedrijf openen.');resetFilters();navTo(route);return true;}
 if(adminNavigationBusy||leadDraft?.saving)return false;
 if(!state.companies.some(c=>c.id===companyId))throw Error('Dit bedrijf is niet meer beschikbaar.');
 const origin=ui.route,actorSession=session,version=++adminNavigationVersion,back=isAdminOverview()?{route:origin,x:scrollX,y:scrollY}:ui.adminReturn;
 adminNavigationBusy=true;
 try{await mutationQueue;await refreshState(companyId,{renderPage:false,force:true});if(loggingOut||session!==actorSession||version!==adminNavigationVersion||ui.route!==origin||(!isChief()&&!combinedWorkspace())||ui.companyId!==companyId)return false;ui.adminReturn=back;if(route==='reports'){ui.callReportCompany=companyId;ui.callReportSeller='all';ui.reportCompany=companyId;ui.reportSeller='all';}resetFilters();navTo(['kanban','callbacks','reports','leads'].includes(route)?route:'kanban',{scopedKanban:true});return true;}
 finally{adminNavigationBusy=false;}
}
async function openAdminLead(companyId,leadId,target){
 if(!isChief()&&!combinedWorkspace()){if(companyId!==company().id)throw Error('Je kunt alleen je eigen bedrijf bekijken.');return openLeadDrawer(leadId,target)!==false;}
 if(adminNavigationBusy||leadDraft?.saving)return false;
 const origin=ui.route,actorSession=session,version=++adminNavigationVersion;adminNavigationBusy=true;
 try{await mutationQueue;await refreshState(companyId,{renderPage:false,force:true});if(loggingOut||session!==actorSession||version!==adminNavigationVersion||ui.route!==origin||(!isChief()&&!combinedWorkspace())||ui.companyId!==companyId)return false;if(!state.leads.some(l=>l.id===leadId))throw Error('Deze lead is niet meer beschikbaar.');return openLeadDrawer(leadId,target)!==false;}
 finally{adminNavigationBusy=false;}
}
function returnAdminOverview(){const back=ui.adminReturn||{route:'all-companies',x:0,y:0};ui.adminReturn=null;navTo(back.route);requestAnimationFrame(()=>window.scrollTo(back.x,back.y));}

function stat(label,value,meta,i,tone){return `<div class="stat-card"><div class="stat-top"><span class="stat-label">${label}</span><span class="stat-icon ${tone}">${icon(i)}</span></div><div class="stat-value">${value}</div><div class="stat-meta">${meta}</div></div>`;}
function filters({columns=company().columns,users=activeUsers()}={}){return `<div class="toolbar"><label class="search">${icon('search')}<input id="lead-search" type="search" placeholder="Zoek project, organisatie, plaats of Bouwberichten-ID…" aria-label="Zoek leads" data-field="query" value="${esc(ui.query)}"></label>${selectFilter('source','Bron',[['all','Alle bronnen'],...leadSourceOptions()])}${selectFilter('priority','Prioriteit',[['all','Alle prioriteiten'],...Object.entries(priorityNames)])}${selectFilter('status','Status',[['all','Alle statussen'],...columns.map(c=>[c.id,c.name])])}${selectFilter('owner','Verkoper',[['all','Alle verkopers'],['me','Mijn leads'],...users.map(u=>[u.id,u.name])])}<button class="button ghost small" data-action="reset-filters">Wis filters</button></div>`;}
function selectFilter(field,label,options){return `<label class="filter-select"><span class="sr-only">${label}</span><select data-field="${field}" aria-label="${label}">${options.map(([v,l])=>`<option value="${v}" ${ui[field]===v?'selected':''}>${esc(l)}</option>`).join('')}</select></label>`;}
function projectDateFilter(label,key){
 const from=ui[key+'From'],to=ui[key+'To'],invalid=!!(from&&to&&from>to);
 const errorId=key+'-range-error',errorAttrs=invalid?` aria-invalid="true" aria-describedby="${errorId}"`:'';
 return `<fieldset class="project-date-filter"><legend>${label}</legend>
  <label for="${key}-from">Vanaf <input id="${key}-from" type="date" data-field="${key}From" value="${esc(from)}" max="${esc(to||'9999-12-31')}"${errorAttrs}></label>
  <label for="${key}-to">Tot en met <input id="${key}-to" type="date" data-field="${key}To" value="${esc(to)}" min="${esc(from)}" max="9999-12-31"${errorAttrs}></label>
  ${invalid?`<p id="${errorId}" role="status">Kies een einddatum op of na de begindatum.</p>`:''}
 </fieldset>`;
}
function projectDateFilters(){
 return `<div class="project-date-filters">${projectDateFilter('Start bouw','construction')}${projectDateFilter('Oplevering','delivery')}</div>`;
}
function projectDateHeader(field,label){return leadSortHeader(field,label);}
function leadSortHeader(field,label=leadSortColumns[field]?.label){
 const direction=ui.projectDateSort?.field===field?ui.projectDateSort.direction:null;
 const orders=leadSortColumns[field]?.orders||['A naar Z','Z naar A'];
 const arrows=[['asc','↑',orders[0]],['desc','↓',orders[1]]];
 return `<th class="${Object.hasOwn(projectDateColumns,field)?'project-date-cell ':''}lead-sort-cell" scope="col"${direction?` aria-sort="${direction==='asc'?'ascending':'descending'}"`:''}><span class="project-date-heading">${esc(label)}<span class="project-date-arrows">${arrows.map(([value,arrow,order])=>`<button type="button" id="sort-${field}-${value}" data-action="sort-project-date" data-id="${field}" data-value="${value}" aria-pressed="${direction===value}" aria-label="${esc(label)} sorteren van ${order}" title="${esc(label)} sorteren van ${order}">${arrow}</button>`).join('')}</span></span></th>`;
}
function projectDateCell(value){
 const date=projectDay(value);
 return `<td class="project-date-cell">${date?`<time datetime="${esc(value)}">${esc(date)}</time>`:'<span class="muted">Onbekend</span>'}</td>`;
}
const listNumbers=new Map();
function listWithControls(items,key,size,label){
 const page=listPage(items,listNumbers.get(key),size);
 listNumbers.set(key,page.number);
 return {...page,controls:pageControls(page,esc(key),esc(label))};
}
function leadTable(leads,compact=false,c=company()){
 if(!leads.length)return empty();
 const {rows,controls}=compact?{rows:leads,controls:''}:listWithControls(leads,'leads-'+c.id,15,'Leads van '+c.name);
 const workspace=state.workspaces[c.id],permission=indexCallEligibility(state,c.id,currentUser().id);
 return controls+ `<div class="table-wrap"><table><thead><tr>${compact?'<th>Project & organisatie</th><th>Bron</th><th>Prioriteit</th><th>Status</th><th>Opvolging</th>':Object.keys(leadSortColumns).map(field=>leadSortHeader(field)).join('')}<th><span class="sr-only">Openen</span></th></tr></thead><tbody>${rows.map(l=>{const w=workspace?.[l.id]??{status:c.columns[0]?.id,priority:'medium'},e=permission(l.id);return `<tr><td><button class="lead-title" data-action="open-lead" data-company-id="${esc(c.id)}" data-id="${l.id}">${esc(l.title)}</button><div class="lead-meta">${esc(l.organization)} <span>·</span> ${esc(l.city)}</div></td>${compact?'':`${projectDateCell(l.projectDetails?.scheduleStart)}${projectDateCell(l.projectDetails?.scheduleEnd)}`}<td>${leadSourceBadges(l)}</td><td>${priorityBadge(w.priority)}</td><td><span class="status-pill status-${c.columns.findIndex(c=>c.id===w.status)}">${esc(c.columns.find(col=>col.id===w.status)?.name||w.status)}</span></td>${compact?'':`<td><span class="seller-cell">${esc(w.ownerId?userName(w.ownerId):'Niet toegewezen')}</span></td>`}<td><span class="call-state ${e.allowed?'available':'waiting'}">${icon(e.allowed?'phone':'clock')}${e.reason==='callback'?'Eigen terugbelmoment':e.allowed?'Nu belbaar':'Wachttijd'}</span><div class="lead-meta">${w.commitment?'Toezegging':''}${w.commitment&&w.calculation?' · ':''}${w.calculation?'Calculatie':''}</div></td><td><button class="button icon small" data-action="open-lead" data-company-id="${esc(c.id)}" data-id="${l.id}" aria-label="Open ${esc(l.title)}">${icon('chevron')}</button></td></tr>`;}).join('')}</tbody></table></div>`+controls;}
function combinedLeadRows(){
 const visible=indexLeadVisibility(state),now=Date.now(),viewer=currentUser().id;
 return state.companies.map(c=>'<section><h2>'+esc(c.name)+'</h2>'+leadTable(filteredLeads(c,state.leads.filter(l=>visible(l.id,c.id,viewer,now))),false,c)+'</section>').join('');
}
function leadsPage(){if(combinedWorkspace())return heading('Alle leads','Opvolging per bedrijf.',btn(icon('plus')+' Nieuwe lead','new-lead','primary'))+'<section class="panel">'+filters()+projectDateFilters()+'<div data-lead-search-results>'+combinedLeadRows()+'</div></section>';const leads=filteredLeads();return `${heading('Alle leads','Eén centrale voorraad. De opvolging die je hier ziet, hoort bij je actieve bedrijf.',`${btn(`${icon('download')} Exporteer selectie`,'export','secondary')}${btn(`${icon('plus')} Nieuwe lead`,'new-lead','primary')}`)}<section class="panel">${filters()}${projectDateFilters()}<div class="section-heading"><strong data-lead-search-count aria-live="polite">${leads.length} leads</strong><span class="muted">Statussen en notities van ${esc(company().name)}</span></div><div data-lead-search-results>${leadTable(leads)}</div></section>`;}
function kanbanColumns(leads=filteredLeads(),c=company(),allCompanies=false){
 const workspace=state.workspaces[c.id];
 const byStatus=new Map(c.columns.map(column=>[column.id,[]]));
 for(const lead of leads)byStatus.get(workspace?.[lead.id]?.status??c.columns[0]?.id)?.push(lead);
 return c.columns.map((column,i)=>{
  const selected=byStatus.get(column.id);
  const cards=column.id==='opvolgen'?sortFollowUpLeads(state,c.id,selected):selected;
  const limit=allCompanies?(kanbanLimits.get(c.id+':'+column.id)??kanbanPageSize):cards.length;
  const remaining=Math.max(0,cards.length-limit);
  return `<section class="kanban-column" data-column="${esc(column.id)}" data-company-id="${esc(c.id)}" aria-label="${esc(column.name)}"><div class="kanban-head"><span class="column-marker marker-${i}"></span><h2>${esc(column.name)}</h2><span class="column-count">${cards.length}</span>${!allCompanies&&canManage()?`<button class="button icon small" data-action="columns" aria-label="Kolom ${esc(column.name)} hernoemen">${icon('edit')}</button>`:''}</div>${cards.slice(0,limit).map(l=>{
   const w=workspace?.[l.id]??getWorkspace(state,c.id,l.id),next=column.id==='opvolgen'?nextFollowUpAt(state,c.id,l.id):null;
   const followUp=column.id==='opvolgen'?`<div class="kanban-date ${next&&Date.parse(next)<=Date.now()?'overdue':''}">${icon('clock')}${next?`<time datetime="${next}">${fmt(next)}</time>`:'<span class="muted">Geen terugbelmoment</span>'}</div>`:'';
   return `<article class="kanban-card" draggable="true" data-lead="${l.id}" data-action="open-lead" data-id="${l.id}"${allCompanies?` data-company-id="${esc(c.id)}"`:''} role="button" tabindex="0" aria-haspopup="dialog" aria-label="Open ${esc(l.title)}"><div class="card-top">${leadSourceBadges(l)}${priorityBadge(w.priority)}</div><h3 class="lead-title">${esc(l.title)}</h3><p class="lead-meta">${esc(l.organization)}<br>${esc(l.city)}</p>${followUp}<div class="card-tags">${w.commitment?'<span class="badge green">Toezegging</span>':''}${w.calculation?'<span class="badge blue">Calculatie</span>':''}</div><div class="card-footer"><span>${esc(w.ownerId?userName(w.ownerId).split(' ')[0]:'Niet toegewezen')}</span><span>${icon('mail')} ${w.notes.length} notities</span></div></article>`;
  }).join('')}${allCompanies?(remaining?btn('Toon '+Math.min(remaining,kanbanPageSize)+' van '+remaining+' meer','kanban-more','kanban-add'):''):`<button class="kanban-add" data-action="new-lead" data-status="${esc(column.id)}">${icon('plus')} Lead toevoegen</button>`}</section>`;
 }).join('');
}
function companyKanbanBoards(){
 return state.companies.map(c=>`<section class="kanban-company" aria-labelledby="kanban-company-${esc(c.id)}"><div class="kanban-company-heading"><div>${companyLogoMarkup(c)}<h2 id="kanban-company-${esc(c.id)}">${esc(c.name)}</h2></div>${btn('Open bedrijfsbord','admin-open-company','secondary small',`data-company-id="${esc(c.id)}" data-value="kanban"`)}</div><div class="kanban" data-kanban-board="${esc(c.id)}">${kanbanColumns(filteredLeads(c,state.leads),c,true)}</div></section>`).join('');
}
function showMoreKanbanCards(target){
 if(!isAllKanban())return;
 const column=target.closest('[data-column]'),{companyId,column:status}=column.dataset;
 const key=companyId+':'+status,oldLimit=kanbanLimits.get(key)??kanbanPageSize;
 const left=column.closest('.kanban').scrollLeft;
 kanbanLimits.set(key,oldLimit+kanbanPageSize);
 renderLeadSearchResults();
 const current=$(`[data-column="${CSS.escape(status)}"][data-company-id="${CSS.escape(companyId)}"]`);
 if(!current)return;
 current.closest('.kanban').scrollLeft=left;
 current.querySelectorAll('.kanban-card')[oldLimit]?.focus({preventScroll:true});
}
function kanbanPage(){
 const help='<p class="muted help-text">Opvolgen staat op datum van het vroegste open terugbelmoment, de vroegste datum bovenaan. Leads zonder terugbelmoment staan onderaan.</p>';
 if(isAllKanban()){
  const namesByStatus=new Map();
  for(const {columns} of state.companies)for(const {id,name} of columns){
   if(!namesByStatus.has(id))namesByStatus.set(id,new Set());
   namesByStatus.get(id).add(name);
  }
  const columns=[...namesByStatus].map(([id,names])=>({id,name:[...names].join(' / ')}));
  const users=state.users.filter(user=>user.companyId&&user.status!=='uitgenodigd');
  return `${heading('Kanban','Bekijk en volg leads op per bedrijf.','', 'Alle bedrijven')}${filters({columns,users})}<div class="kanban-companies" data-lead-search-results>${companyKanbanBoards()}</div>${help}`;
 }
 const allBoards=isChief()?'<button type="button" class="button secondary" data-route="kanban">Alle bedrijfsborden</button>':'';
 return `${heading('Van kans naar opdracht','Klik op een kaart om de lead te openen of sleep deze naar een andere kolom.',`${allBoards}${canManage()?btn(`${icon('edit')} Kolommen beheren`,'columns'):''}${btn(`${icon('plus')} Nieuwe lead`,'new-lead','primary')}`)}${filters()}<div class="kanban" data-lead-search-results>${kanbanColumns()}</div>${help}`;
}
function callsPage(){return '<section data-call-list data-mode="'+esc(ui.route)+'" data-viewer="'+esc(ui.userId)+'"></section>';}
function renderLeadSearchResults(){
 const results=$('[data-lead-search-results]');if(!results)return;
 if(combinedWorkspace()&&['leads','calls'].includes(ui.route)){results.innerHTML=combinedLeadRows();return;}
 if(isAllKanban()){results.innerHTML=companyKanbanBoards();return;}
 const leads=filteredLeads();
 results.innerHTML=ui.route==='kanban'?kanbanColumns(leads):leadTable(leads);
 const count=$('[data-lead-search-count]'),available=$('[data-call-search-count]');
 if(count)count.textContent=leads.length+' leads';
 if(available)available.textContent=leads.filter(lead=>eligible(lead).allowed).length+' leads nu belbaar';
}
function allOpenCompanyCallbacks(){
 const leads=new Map(state.leads.map(lead=>[lead.id,lead]));
 return state.companies.flatMap(c=>Object.entries(state.workspaces[c.id]??{}).flatMap(([leadId,w])=>{
  const lead=leads.get(leadId);
  return lead?(w.callbacks??[]).filter(cb=>!cb.done).map(cb=>({...cb,lead,companyId:c.id,companyName:c.name,notes:w.notes??[]})):[];
 })).sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt)||leadCollator.compare(a.companyName,b.companyName)||a.id.localeCompare(b.id));
}
function callbackCard(c,inWorkbook=false){
 const due=Date.parse(c.dueAt)<=Date.now(),leadId=esc(c.lead.id);
 const companyAttributes=c.companyId?` data-company-id="${esc(c.companyId)}"`:'',attributes=`data-id="${esc(c.id)}" data-lead-id="${leadId}"${companyAttributes}`;
 const leadAttributes=`data-id="${leadId}"${companyAttributes}`;
 const notes=c.notes?.length?[...c.notes].sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt)):[];
 return `<article class="callback-card"${c.companyId?` data-callback-id="${esc(c.id)}"`:''}><div class="callback-card-heading"><div class="callback-time ${due?'overdue':''}">${icon('clock')} ${due?'Nu opvolgen · ':''}<time datetime="${esc(c.dueAt)}">${fmt(c.dueAt,c.companyId?{year:'numeric'}:{})}</time></div>${c.companyName?`<span class="badge neutral">${esc(c.companyName)}</span>`:''}</div>
   ${inWorkbook?'':`<button class="lead-title" data-action="open-lead" ${leadAttributes}>${esc(c.lead.title)}</button>`}
   ${c.description?`<p class="callback-description">${esc(c.description)}</p>`:''}<p class="lead-meta">Voor ${esc(userName(c.assigneeId))} · Gemaakt door ${esc(c.creatorName)}</p>
   ${notes.length?`<div class="callback-notes"><strong>Leadnotities</strong><ul>${notes.map(note=>`<li><p>${esc(note.text)}</p><span class="muted">${[note.authorName,Number.isFinite(Date.parse(note.createdAt))?fmt(note.createdAt,{year:'numeric'}):''].filter(Boolean).map(esc).join(' · ')}</span></li>`).join('')}</ul></div>`:''}
   <div class="callback-actions">${inWorkbook?'':btn('Open lead','open-lead','ghost small',leadAttributes)}${btn('Wijzigen','edit-callback','ghost small',attributes)+btn(`${icon('check')} Afgehandeld`,'complete-callback','secondary small',attributes)}</div></article>`;
}
function callbacksPage(){
 const global=isAllCallbacks();
 if(isChief()&&ui.callbackCompany!=='all'&&!state.companies.some(c=>c.id===ui.callbackCompany))ui.callbackCompany='all';
 const selected=global&&isChief()?state.companies.find(c=>c.id===ui.callbackCompany):null;
 const open=(global?allOpenCompanyCallbacks():callbacks()).filter(c=>!selected||c.companyId===selected.id),due=open.filter(c=>Date.parse(c.dueAt)<=Date.now());
 const page=listWithControls(open,'callbacks',12,'Terugbelafspraken');
 const scope=selected?.name||(global?'Alle bedrijven':company().name),title=global&&!selected?'Planning van alle bedrijven':'Planning van '+scope;
 const actions=(global?state.leads.length:workspaceLeads().length)?btn(icon('plus')+' Terugbelafspraak','callback','primary'):btn(icon('plus')+' Nieuwe lead','new-lead','primary');
 const filter=global&&isChief()?'<label class="field callback-company-filter"><span>Bedrijf</span><select data-callback-company aria-label="Bedrijf voor terugbelafspraken"><option value="all">Alle bedrijven</option>'+state.companies.map(c=>'<option value="'+esc(c.id)+'" '+(selected?.id===c.id?'selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select></label>':'';
 return heading('Geen terugbelmoment missen',global?'Open terugbelafspraken, op datum en tijd.':"Afspraken voor jou en je collega's. De maker blijft zichtbaar bij iedere afspraak.",actions,esc(scope))+filter+'<div class="stats-grid compact-stats">'+stat('Open afspraken',open.length,esc(scope),'calendar','blue')+stat('Nu opvolgen',due.length,'Vervallen terugbelmomenten','clock','amber')+stat('Voor mij',open.filter(c=>c.assigneeId===currentUser().id).length,'Persoonlijk toegewezen','users','green')+'</div><section class="panel"><div class="panel-head"><h2>'+esc(title)+'</h2><span class="badge neutral">'+open.length+' '+(open.length===1?'afspraak':'afspraken')+'</span></div>'+page.controls+'<div class="callback-grid panel-body '+(global?'callback-grid-all':'')+'">'+(page.rows.map(c=>callbackCard(c)).join('')||'<div class="empty-state"><h3>Geen open terugbelafspraken</h3><p>Maak een terugbelafspraak vanuit een lead.</p></div>')+'</div>'+page.controls+'</section><p class="muted help-text">Meldingen rechtsonder verschijnen in dit geopende dashboard. Wijzigingen worden binnen ongeveer 30 seconden opgehaald.</p>';
}
function feedItems(){
 const all=combinedWorkspace(),cid=company().id,viewer=currentUser().id,now=Date.now();
 const ids=new Set(state.leads.map(lead=>lead.id)),visible=indexLeadVisibility(state);
 const items=state.feed.filter(f=>(!f.companyId||all||f.companyId===cid)&&
  (!f.leadId||!ids.has(f.leadId)||isAdminOverview()||isAllKanban()||isAllCallbacks()||visible(f.leadId,cid,viewer,now)));
 const overdue=callbacks().filter(c=>new Date(c.dueAt)<=Date.now()).map(c=>({id:'signal-'+c.id,leadId:c.lead.id,type:'followup',text:`Terugbelmoment voor ${userName(c.assigneeId)}: ${c.lead.title}`,authorName:c.creatorName,at:c.dueAt,companyId:company().id}));return [...overdue,...items].filter(f=>ui.feedFilter==='all'||(ui.feedFilter==='source'?!f.companyId:f.type==='followup')).sort((a,b)=>new Date(b.at)-new Date(a.at));}
function newsItem(f){const lead=state.leads.find(l=>l.id===f.leadId),isGlobal=!f.companyId;return `<article class="news-item"><span class="news-icon ${f.type==='followup'?'amber':isGlobal?'blue':'green'}">${icon(f.type==='followup'?'clock':isGlobal?'layers':'activity')}</span><div class="news-body"><span class="news-kicker">${isGlobal?'CENTRALE PROJECTUPDATE':f.type==='followup'?'OPVOLGSIGNAAL':'JOUW BEDRIJF'}</span><p>${esc(f.text)}</p><div class="news-time">${fmt(f.at)} · ${esc(f.authorName||'Demobron')}${lead?` · <button data-action="open-lead" data-id="${lead.id}" class="text-link">Bekijk lead</button>`:''}</div></div></article>`;}
function feedPage(){const page=listWithControls(feedItems(),'feed',25,'Nieuwsfeed');return `${heading('Wat speelt er?','Nieuwe leads, projectwijzigingen en signalen om op te volgen. Alle bronupdates zijn demonstraties.')}<section class="panel"><div class="filter-row"><div class="tabs">${[['all','Alle signalen'],['source','Projectupdates'],['followup','Opvolgsignalen']].map(([v,l])=>`<button class="tab ${ui.feedFilter===v?'active':''}" data-action="feed-filter" data-value="${v}">${l}</button>`).join('')}</div></div>${page.controls}<div class="news-list full-news">${page.rows.map(newsItem).join('')||empty('Geen signalen in deze selectie.')}</div>${page.controls}</section>`;}

function callReportData(){return buildCallReport(state,{companyId:isChief()||combinedWorkspace()?ui.callReportCompany:company().id,sellerId:ui.callReportSeller,groupBy:ui.callReportGroupBy,from:ui.callReportFrom,to:ui.callReportTo});}
function reportViewTabs(){return canOpenRoute('reports')?'<div class="tabs call-report-tabs" aria-label="Rapportage kiezen">'+[['calls','Belactiviteit'],['conversion','Conversie']].map(([value,label])=>'<button type="button" class="tab '+(ui.reportView===value?'active':'')+'" data-action="report-view" data-value="'+value+'" aria-pressed="'+(ui.reportView===value)+'">'+label+'</button>').join('')+'</div>':'';}
function reportsPage(){return reportViewTabs()+(ui.reportView==='calls'?callReportPage():conversionReportsPage());}
function callReportPage(){
 if(!canOpenRoute('reports'))return heading('Geen toegang','Deze rapportage is niet ingeschakeld voor jouw account.');
 const data=callReportData(),options=(values,selected)=>values.map(([value,label])=>'<option value="'+esc(value)+'" '+(value===selected?'selected':'')+'>'+esc(label)+'</option>').join('');
 const sellers=new Map(state.users.filter(user=>ui.callReportCompany==='all'||user.companyId===ui.callReportCompany).map(user=>[user.id,user.name]));for(const row of data.rows)if(!sellers.has(row.sellerId))sellers.set(row.sellerId,row.sellerName);
 const filter=(name,label,items,current)=>'<label class="field"><span>'+label+'</span><select data-call-report-filter="'+name+'">'+options(items,current)+'</select></label>';
 return '<div class="call-report-page">'+heading('Belactiviteit per gebruiker','Het aantal geregistreerde belmomenten per dag, week of maand.',btn(icon('download')+' Rapport exporteren','export-call-report','secondary',data.error?'disabled':''),isChief()?'Hoofdbeheer · '+(ui.callReportCompany==='all'?'Alle bedrijven':companyName(ui.callReportCompany)):company().name)+'<section class="panel call-report-filters">'+filter('groupBy','Indeling',[['day','Per dag'],['week','Per week'],['month','Per maand']],ui.callReportGroupBy)+filter('company','Bedrijf',isChief()?[['all','Alle bedrijven'],...reportingCompanyOptions()]:[[company().id,company().name]],isChief()?ui.callReportCompany:company().id)+filter('seller','Gebruiker',[['all','Alle gebruikers'],...[...sellers].sort((a,b)=>a[1].localeCompare(b[1],'nl'))],ui.callReportSeller)+'<label class="field"><span>Vanaf</span><input type="date" data-call-report-filter="from" value="'+esc(ui.callReportFrom)+'" aria-label="Belactiviteit vanaf"></label><label class="field"><span>Tot en met</span><input type="date" data-call-report-filter="to" value="'+esc(ui.callReportTo)+'" aria-label="Belactiviteit tot en met"></label>'+btn('Wis filters','reset-call-report','ghost small')+'</section>'+(data.error?'<div class="auth-error" role="alert" data-call-report-error>'+esc(data.error)+'</div>':'<div class="stats-grid compact-stats call-report-summary"><div data-call-report-stat="calls">'+stat('Telefoontjes',data.totals.calls,'Geregistreerde belmomenten','phone','green')+'</div><div data-call-report-stat="users">'+stat('Gebruikers met belmomenten',data.totals.users,'Binnen de gekozen periode','users','blue')+'</div><div data-call-report-stat="companies">'+stat('Bedrijven met belmomenten',data.totals.companies,'Binnen de gekozen selectie','building','blue')+'</div></div><section class="panel"><div class="panel-head"><h2>Aantallen per gebruiker</h2><span class="badge blue">'+data.totals.calls+' telefoontjes</span></div>'+(data.periods.length>4?'<p class="call-report-scroll-hint">Schuif de tabel opzij om alle perioden te bekijken.</p>':'')+'<div class="table-wrap"><table class="call-report-table"><thead><tr><th>Gebruiker</th><th>Bedrijven</th>'+data.periods.map(period=>'<th data-call-report-period="'+esc(period.key)+'" title="'+esc(period.start)+' t/m '+esc(period.end)+'">'+esc(period.label)+'</th>').join('')+'<th>Totaal</th></tr></thead><tbody>'+data.rows.map(row=>'<tr data-call-report-seller="'+esc(row.sellerId)+'"><td><strong>'+esc(row.sellerName)+'</strong></td><td>'+esc(row.companyNames.join(', ')||'Geen bedrijf')+'</td>'+data.periods.map(period=>'<td data-call-report-count="'+esc(period.key)+'">'+row.periods[period.key]+'</td>').join('')+'<td data-call-report-total><strong>'+row.total+'</strong></td></tr>').join('')+(data.rows.length?'':'<tr><td colspan="'+(data.periods.length+3)+'" class="call-report-empty">Geen gebruikers of belmomenten in deze selectie.</td></tr>')+'</tbody><tfoot><tr><th colspan="2">Totaal</th>'+data.periods.map(period=>'<td>'+data.totals.byPeriod[period.key]+'</td>').join('')+'<td><strong>'+data.totals.calls+'</strong></td></tr></tfoot></table></div></section>')+'<div class="call-report-definition"><strong>Zo tellen we</strong><p>Elke belregistratie telt één keer. Meerdere belmomenten bij dezelfde lead tellen apart. Een uitkomst bijwerken voegt geen extra telefoontje toe. De dagen volgen de Nederlandse tijd; een week begint op maandag. Gebruikers zonder belmomenten krijgen nul.</p></div></div>';
}
function exportCallReport(){
 if(!canOpenRoute('reports'))throw Error('Deze rapportage is niet ingeschakeld voor jouw account.');
 const data=callReportData();if(data.error)throw Error(data.error);
 csv('bouwberichten-belactiviteit.csv',[['Gebruiker','Bedrijven',...data.periods.map(period=>period.label),'Totaal'],...data.rows.map(row=>[row.sellerName,row.companyNames.join(', '),...data.periods.map(period=>row.periods[period.key]),row.total]),['Totaal','',...data.periods.map(period=>data.totals.byPeriod[period.key]),data.totals.calls]]);
}
function reportSourceRows(rows){const sources=new Map();for(const row of rows){const ids=ui.reportSource==='all'?leadSourceIds(row):[row.source];for(const id of ids){const total=sources.get(id)||{name:sourceName(id),total:0,commitments:0,calculations:0};total.total+=row.total;total.commitments+=row.commitments;total.calculations+=row.calculations;sources.set(id,total);}}return [...sources.values()];}
function reportSourceIds(row){return ui.reportSource==='all'?leadSourceIds(row):[row.source];}
function reportSourceBadges(row){return '<span class="lead-source-badges">'+reportSourceIds(row).map(sourceBadge).join('')+'</span>';}
function reportSourceLabel(row){return reportSourceIds(row).map(sourceName).join(' · ');}

function conversionReportsPage(){const cid=combinedWorkspace()&&!isChief()?'all':isChief()?(ui.reportCompany==='current'?company().id:ui.reportCompany):company().id;const rows=reportRows(state,{companyId:cid,sellerId:ui.reportSeller,source:ui.reportSource,from:ui.reportFrom,to:ui.reportTo});const sum=k=>rows.reduce((n,r)=>n+r[k],0),total=sum('total'),comm=sum('commitments'),calc=sum('calculations'),contacted=sum('contacted');const aggregate=(key,name)=>{const m=new Map();rows.forEach(r=>{const id=r[key];const a=m.get(id)||{name:name(r),total:0,commitments:0,calculations:0};a.total+=r.total;a.commitments+=r.commitments;a.calculations+=r.calculations;m.set(id,a);});return [...m.values()];};return `${heading('Van activiteit naar resultaat','Bekijk conversie per bedrijf, verkoper en bron. De cijfers volgen de opgeslagen opvolging van jouw selectie.',btn(`${icon('download')} Rapport exporteren`,'export-report'))}<section class="panel report-filters"><div class="toolbar">${isChief()?`<label class="field"><span>Bedrijf</span><select data-field="reportCompany"><option value="current" ${ui.reportCompany==='current'?'selected':''}>Actief bedrijf</option><option value="all" ${ui.reportCompany==='all'?'selected':''}>Alle bedrijven</option>${reportingCompanyOptions().map(([id,name])=>`<option value="${esc(id)}" ${ui.reportCompany===id?'selected':''}>${esc(name)}</option>`).join('')}</select></label>`:''}<label class="field"><span>Verkoper</span><select data-field="reportSeller"><option value="all">Alle verkopers</option>${state.users.filter(u=>cid==='all'||u.companyId===cid||Object.values(state.workspaces[cid]||{}).some(w=>w.ownerId===u.id)).map(u=>`<option value="${u.id}" ${ui.reportSeller===u.id?'selected':''}>${esc(u.name)}</option>`).join('')}</select></label><label class="field"><span>Bron</span><select data-field="reportSource">${[['all','Alle bronnen'],...leadSourceOptions()].map(([v,l])=>`<option value="${v}" ${ui.reportSource===v?'selected':''}>${esc(l)}</option>`).join('')}</select></label><label class="field"><span>Lead aangemaakt vanaf</span><input type="date" value="${ui.reportFrom}" data-field="reportFrom"></label><label class="field"><span>Tot en met</span><input type="date" value="${ui.reportTo}" data-field="reportTo"></label>${btn('Wis filters','reset-report','ghost small')}</div></section><div class="stats-grid">${stat('Toegewezen leads',total,'Selectie op aanmaakdatum lead','layers','blue')}${stat('Gesproken / gebeld',contacted,'Leads met een belregistratie','phone','green')}${stat('Toezeggingen',comm,`${total?Math.round(comm/total*100):0}% van toegewezen leads`,'check','green')}${stat('Klaar voor calculatie',calc,`${total?Math.round(calc/total*100):0}% van toegewezen leads`,'chart','blue')}</div><div class="report-grid"><section class="panel"><div class="panel-head"><h2>Conversie per bron</h2><span class="badge blue">Toezeggingen</span></div><div class="panel-body">${reportSourceRows(rows).map(r=>chartRow(r)).join('')||'<p class="muted">Geen gegevens in deze selectie.</p>'}${ui.reportSource==='all'?'<p class="report-membership-note">Bronfilters kunnen overlappen. Binnen een bedrijf telt een project één keer mee in het totaal.</p>':''}</div></section><section class="panel"><div class="panel-head"><h2>${cid==='all'?'Conversie per bedrijf':'Conversie per verkoper'}</h2></div><div class="panel-body">${aggregate(cid==='all'?'companyId':'sellerId',r=>cid==='all'?r.companyName:r.sellerName).map(r=>chartRow(r)).join('')||'<p class="muted">Geen gegevens in deze selectie.</p>'}</div></section></div><section class="panel"><div class="panel-head"><h2>Resultaten in detail</h2><span class="muted">${rows.length} combinaties</span></div><div class="table-wrap"><table><thead><tr><th>Bedrijf</th><th>Verkoper</th><th>Bron</th><th>Leads</th><th>Gebeld</th><th>Toezegging</th><th>Calculatie</th><th>Conversie</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.companyName)}</td><td>${esc(r.sellerName)}</td><td>${reportSourceBadges(r)}</td><td>${r.total}</td><td>${r.contacted}</td><td>${r.commitments}</td><td>${r.calculations}</td><td><strong>${Math.round(r.conversion)}%</strong></td></tr>`).join('')||'<tr><td colspan="8">Geen resultaten.</td></tr>'}</tbody></table></div></section><div class="report-definition"><strong>Zo rekenen we</strong><p>Conversie = leads met toezegging ÷ toegewezen leads. Calculatie heeft een eigen percentage en is een apart vinkje. De periode selecteert de aanmaakdatum van de centrale lead; de vinkjes tonen de huidige stand. Niet toegewezen leads tellen niet mee. Bij overplaatsing blijven resultaten bij het oorspronkelijke bedrijf en de vastgelegde verkoper.</p></div>`;}
function chartRow(r){const n=r.total?Math.round(r.commitments/r.total*100):0;return `<div class="chart-row"><div class="chart-label"><strong>${esc(r.name)}</strong><span>${r.commitments} van ${r.total} leads</span></div><div class="chart-track"><div class="chart-fill" style="width:${n}%"></div></div><span class="chart-value">${n}%</span></div>`;}
function sourcesPage(){
 const sources=activeSources();
 return heading('Een centrale plek voor je bronnen','Maak voor elke Bouwfilterselectie een eigen bron. Overlappende projecten delen dezelfde opvolging.',canManageSources()?btn(icon('plus')+' Bron toevoegen','new-source','primary'):'')+'<div class="integration-grid">'+(sources.map(s=>{
  const mail=s.id==='outlook'||s.kind==='mail',bouw=sourceProvider(s)==='bouwberichten',status=sourceImportStatus(s);
  return '<section class="integration-card"><div class="integration-card-top"><span class="integration-icon '+(mail?'blue':'')+'">'+icon(mail?'mail':s.id==='hotels'?'building':s.id==='vve'?'users':'layers')+'</span><span class="badge '+status.tone+'">'+status.label+'</span></div><h2>'+esc(s.name)+'</h2><p>'+(bouw?'Projectkansen uit jouw Bouwberichten-selectie, centraal beschikbaar voor ieder bedrijf.':s.id==='hotels'?'Hotelprojecten, renovaties en contactgegevens op één plek.':s.id==='vve'?'Onderhouds- en renovatiekansen bij verenigingen van eigenaars.':mail?'Later: e-mails matchen op contact, organisatie en project. Alleen na toestemming.':'Een eigen bron voor centrale leads. Voeg leads handmatig toe of laat je connector projecten importeren.')+'</p>'+sourceFilterHTML(s)+'<div class="integration-meta"><strong>'+(mail?'0 gekoppelde mailboxen':state.leads.filter(l=>leadMatchesSource(l,s.id)).length+' leads')+'</strong>'+(mail?'<span>Nog geen e-mailtoegang</span>':sourceImportSummary(s))+'</div>'+sourceScraperCardHTML(s)+(s.url?'<div class="configured-url">Ingestelde URL: '+esc(s.url)+'</div>':'')+(canManageSources()?'<div class="source-actions">'+(!mail?(bouw?sourceManualRunButton(s)+btn('Automatisch ophalen','source-scraper','secondary','data-id="'+esc(s.id)+'"'):'')+btn('Import instellen','source-import',bouw?'secondary':'primary','data-id="'+esc(s.id)+'"'):'')+btn(mail?'Bekijk koppelplan':'Bron configureren','source-config','secondary','data-id="'+esc(s.id)+'"')+(bouw?btn('Filter als nieuwe bron','new-source-filter','secondary','data-id="'+esc(s.id)+'"'):'')+btn('Verwijderen','delete-source','danger','data-id="'+esc(s.id)+'" aria-label="Verwijder bron '+esc(s.name)+'"')+'</div>':'<p class="muted">De hoofdbeheerder beheert deze bron.</p>')+'</section>';
 }).join('')||'<section class="panel source-empty"><div class="empty-state">'+icon('layers')+'<h2>Nog geen bronnen</h2><p>'+(canManageSources()?'Voeg een bron toe om nieuwe leads aan te koppelen.':'Vraag de hoofdbeheerder om een bron toe te voegen.')+'</p>'+(canManageSources()?btn('Bron toevoegen','new-source','primary'):'')+'</div></section>')+'</div><section class="panel security-panel"><div class="panel-body split">'+icon('shield')+'<div><h2>Veilige import per bron</h2><p>Iedere bron heeft een eigen importadres en token. Een scraper levert daar projecten aan; het dashboard logt niet zelf in op bronsites. De opgeslagen Bouwfilterlink bepaalt welke selectie bij die bron hoort. Na de eerste geslaagde aanlevering zie je de importdatum en aantallen. Outlook krijgt later een afzonderlijke toestemmingsstap.</p></div></div></section>';
}

function inviteStatus(i){if(i.status==='revoked')return 'Ingetrokken';if(i.status==='accepted'||i.status==='used')return 'Geaccepteerd';if(i.status==='expired'||new Date(i.expiresAt)<=Date.now())return 'Verlopen';return 'Openstaand';}
function inviteOpen(i){return !['revoked','accepted','used'].includes(i.status);}
const canManageInvitation=i=>currentUser().rbac?can(currentUser(),'admin.invite',i.companyId)&&!!state.roleAdmin?.roles.find(r=>r.id===i.role)?.inviteCompanies?.includes(i.companyId):canManage()&&(isChief()||i.companyId===currentUser().companyId&&i.role!=='hoofdbeheerder');
const companyUsers=id=>state.users.filter(user=>user.companyId===id);
function companyManagementCard(c){
 const users=companyUsers(c.id),canDelete=isChief()&&!users.length;
 return `<section class="company-card ${c.id===company().id?'selected':''}" data-company-card="${esc(c.id)}">${companyLogoMarkup(c)}<div><h2>${esc(c.name)}</h2><p>${users.length} gebruikers · ${c.columns.length} Kanban-kolommen</p></div><div class="company-card-actions">${isChief()?btn(c.id===company().id?'Actieve werkplek':'Open werkplek','switch-company','ghost small',`data-id="${esc(c.id)}"`):'<span class="badge blue">Jouw bedrijf</span>'}${canManage()?btn(`${icon('edit')} Bewerken`,'edit-company','secondary small',`data-id="${esc(c.id)}" aria-label="Bewerk ${esc(c.name)}"`)+btn(companyLogoSource(c)?'Logo wijzigen':'Logo toevoegen','edit-company','secondary small',`data-id="${esc(c.id)}" data-logo-shortcut aria-label="${companyLogoSource(c)?'Wijzig':'Voeg'} logo ${esc(c.name)}"`):''}${isChief()&&canSee('leads')?btn('Bedrijf verwijderen','delete-company','danger small',`data-id="${esc(c.id)}" ${canDelete?'':`disabled aria-describedby="company-delete-help-${esc(c.id)}"`}`):''}</div>${isChief()&&users.length?`<p class="company-delete-help" id="company-delete-help-${esc(c.id)}">Verwijderen kan zodra alle gebruikers aan een ander bedrijf zijn gekoppeld.</p>`:''}</section>`;
}
function invitationActions(i){if(!canManageAccounts()||!canManageInvitation(i))return '—';return '<div class="invitation-actions">'+(inviteOpen(i)?btn('Nieuwe link','rotate-invite','secondary small','data-id="'+esc(i.id)+'"')+' '+btn('Intrekken','revoke-invite','ghost small','data-id="'+esc(i.id)+'"'):'')+' '+btn('Verwijderen','delete-invite','danger small','data-id="'+esc(i.id)+'" aria-label="Verwijder uitnodiging voor '+esc(i.email)+'"')+'</div>';}
function canDeleteUser(user){return !!user&&(currentUser().rbac?can(currentUser(),'admin.deleteUsers',user.companyId)&&!['hoofdbeheerder','bedrijfsbeheerder'].includes(user.role):isChief()&&canManageAccounts())&&user.id!==ui.userId&&user.id!=='u-admin';}
let rolesViewer=null;
const roleRequest=body=>api('/api/roles',{method:'POST',body});
const openRolePreview=id=>showRolePreview(id,roleRequest).catch(error=>toast(error.message,'red'));
const rolesEditor=createRolesPage({request:roleRequest,openPreview:openRolePreview,notify:message=>toast(message),
 refresh:async updated=>{
  if(updated)await refreshState(ui.companyId,{force:true,renderPage:false});
  if(ui.route==='roles'&&session?.authenticated)render();
 }});
const usersEditor=createUsersPage({
 getContext:()=>({viewer:currentUser(),roleAdmin:state.roleAdmin,users:state.users.filter(u=>u.status!=='historisch'&&(currentUser().rbac?can(currentUser(),'menu.users',u.companyId):isChief()||u.companyId===company().id)),companies:state.companies,settings:state.settings,admin:isNavigationAdmin(currentUser()),canInvite:canManageAccounts(),documentSummaries:state.documentSummaries,
 canManageRole:u=>!u.rbac&&u.id!==ui.userId&&isChief()&&canManageAccounts()&&(!isAccessOwner(u)||isAccessOwner(currentUser())),
 canManageMenu:u=>!u.rbac&&isNavigationAdmin(currentUser())&&!isAccessOwner(u),
 canDossier:u=>u.id===ui.userId||isNavigationAdmin(currentUser())||u.role!=='hoofdbeheerder'&&(currentUser().rbac?
   can(currentUser(),'admin.readDossiers',u.companyId)||can(currentUser(),'admin.editDossiers',u.companyId):
   currentUser().role==='bedrijfsbeheerder'&&canManageAccounts()&&u.companyId===currentUser().companyId),
 canReset:u=>canResetPassword(u),canDelete:u=>canDeleteUser(u)}),
 mutate,render
});
function usersPage(){return usersEditor.html();}
document.addEventListener('input',e=>usersEditor.onInput(e));
document.addEventListener('change',e=>usersEditor.onChange(e));
document.addEventListener('click',e=>usersEditor.onClick(e));
function teamPage(){
 const cs=isChief()?state.companies:state.companies.filter(c=>c.id===company().id),invs=state.invitations.filter(i=>isChief()||cs.some(c=>c.id===i.companyId));
 return heading('Bedrijven','Beheer bedrijven en uitnodigingslinks.',(isChief()?btn(icon('plus')+' Nieuw bedrijf','new-company','primary'):'')+(canManageAccounts()?btn(icon('link')+' Uitnodigingslink maken','invite','secondary'):''))+
 companyInstallationSummary(state.companyInstallation)+
 '<div class="company-grid">'+(cs.map(companyManagementCard).join('')||'<section class="panel empty-state"><h2>Nog geen bedrijven</h2><p>Voeg een bedrijf toe en kies daarna een eigen logo.</p>'+btn('Bedrijf toevoegen','new-company','primary')+'</section>')+'</div>'+
 '<section class="panel"><div class="panel-head"><div><h2>Uitnodigingslinks</h2><p>Deel de link zelf met de bedoelde ontvanger. Er wordt geen e-mail verzonden.</p></div><span class="badge blue">Eenmalig · 7 dagen geldig</span></div><div class="table-wrap"><table><thead><tr><th>E-mailadres</th><th>Bedrijf</th><th>Rol</th><th>Status en verloopdatum</th><th>Actie</th></tr></thead><tbody>'+invs.map(i=>'<tr><td><strong>'+esc(i.name)+'</strong><div>'+esc(i.email)+'</div></td><td>'+esc(accountCompanyName(i))+'</td><td>'+esc(roleLabel(i.role))+'</td><td><span class="badge '+(inviteStatus(i)==='Openstaand'?'blue':'neutral')+'">'+inviteStatus(i)+'</span><div class="lead-meta">'+fmt(i.expiresAt)+'</div></td><td>'+invitationActions(i)+'</td></tr>').join('')+(invs.length?'':'<tr><td colspan="5" class="muted">Nog geen uitnodigingen. Maak een link om een collega uit te nodigen.</td></tr>')+'</tbody></table></div></section>'+
 '<div class="report-definition"><strong>Rollen en toegang</strong><p>Beheerders hebben toegang tot alle of hun eigen bedrijf. De werkrollen bepalen de standaardtoegang; aanvullende rechten worden per gebruiker ingesteld. De server controleert de toegang; notities en opvolging blijven bij het oorspronkelijke bedrijf.</p></div>';
}
function navigationOrderValue(settings){return {sections:orderedNavigation(settings).map(group=>group.key),items:Object.fromEntries(orderedNavigation(settings).map(group=>[group.key,group.items.map(([id])=>id)]))};}
function getNavigationDraft(){
 if(!navigationDraft||navigationDraft.viewerId!==ui.userId||!navigationDraft.dirty)navigationDraft={viewerId:ui.userId,order:navigationOrderValue(state.settings),dirty:false,error:''};
 return navigationDraft;
}
function getMenuAccessDraft(){
 const users=state.users.filter(user=>!isAccessOwner(user)&&!user.rbac),chosen=users.find(user=>user.id===ui.menuAccessUser)||users[0];
 if(!chosen){menuAccessDraft=null;return null;}
 ui.menuAccessUser=chosen.id;
 if(!menuAccessDraft||menuAccessDraft.viewerId!==ui.userId||menuAccessDraft.userId!==chosen.id||!menuAccessDraft.dirty)menuAccessDraft={viewerId:ui.userId,userId:chosen.id,permissions:Object.fromEntries(routes.map(([id])=>[id,hasRouteAccess(chosen,id)])),dirty:false,error:''};
 return menuAccessDraft;
}
function navigationMoveButtons(kind,id,label,index,total,section=''){
 return ['up','down'].map((direction,i)=>`<button type="button" class="button secondary small" id="nav-${kind}-${id}-${direction}" data-action="navigation-move-${kind}" data-id="${esc(id)}" data-value="${direction}" ${section?`data-section="${esc(section)}"`:''} aria-label="${esc(label)} ${i?'omlaag':'omhoog'} verplaatsen" ${navigationBusy||(!i?index===0:index===total-1)?'disabled':''}>${i?'Omlaag':'Omhoog'}</button>`).join('');
}
const navGroupKey=(mode,key)=>`${ui.userId}:${mode}:${key}`;
const navGroupPanel=(mode,key)=>`nav-group-${mode}-${key}`;
const navGroupHidden=(mode,key)=>collapsedMenuGroups.has(navGroupKey(mode,key))?'hidden':'';
function navigationGroupTitle(group,mode){
 const title=(mode==='order'?icon(group.shape):'')+esc(group.title);
 if(group.items.length<2)return title;
 return `<button type="button" class="navigation-disclosure" data-action="toggle-nav-group" data-id="${group.key}" data-value="${mode}"
  aria-controls="${navGroupPanel(mode,group.key)}" aria-expanded="${!navGroupHidden(mode,group.key)}" aria-label="Subsecties van ${esc(group.title)}">${title}<span class="navigation-chevron">${icon('chevron')}</span></button>`;
}
function toggleNavigationGroup(button){
 if(!isNavigationAdmin(currentUser()))return;
 const {id,value}=button.dataset, panel=document.getElementById(navGroupPanel(value,id));
 if(!panel)return;
 const key=navGroupKey(value,id), wasCollapsed=collapsedMenuGroups.delete(key);
 if(!wasCollapsed)collapsedMenuGroups.add(key);
 panel.hidden=!wasCollapsed;
 button.setAttribute('aria-expanded',String(wasCollapsed));
}
function navigationSettingsHTML(){
 if(!isNavigationAdmin(currentUser()))return '';
 const draft=getNavigationDraft(),groups=orderedNavigation({navigationOrder:draft.order}),access=getMenuAccessDraft(),users=state.users.filter(user=>!isAccessOwner(user)&&!user.rbac);
 return `<div id="navigation-settings-root" class="navigation-settings">
 <section class="panel"><div class="panel-head"><div><h2>Menuvolgorde</h2><p>Controlekamer staat bovenaan. De volgorde van de overige onderdelen geldt voor alle gebruikers.</p></div>${icon('menu')}</div>
 <form id="navigation-order-form" class="panel-body"><ol class="navigation-order-list">${groups.map((group,index)=>`<li class="navigation-order-section" data-nav-order-section="${group.key}"><div class="navigation-order-heading"><h3>${navigationGroupTitle(group,'order')}</h3>${group.key==='home'?'':`<div class="navigation-move-actions">${navigationMoveButtons('section',group.key,group.title,index-1,groups.length-1)}</div>`}</div>${group.key==='home'?'':`<ol id="${navGroupPanel('order',group.key)}" ${navGroupHidden('order',group.key)}>${group.items.map(([id,label],position)=>`<li class="navigation-order-item" data-nav-order-item="${id}"><span>${esc(label)}</span><div class="navigation-move-actions">${navigationMoveButtons('item',id,label,position,group.items.length,group.key)}</div></li>`).join('')}</ol>`}</li>`).join('')}</ol>
 <div class="navigation-settings-actions"><button type="submit" class="button primary" ${navigationBusy?'disabled':''}>${navigationBusy?'Opslaan…':'Menuvolgorde opslaan'}</button><button type="button" class="button secondary" data-action="navigation-defaults" ${navigationBusy?'disabled':''}>Standaardvolgorde</button><span class="muted" role="status">${draft.dirty?'Nog niet opgeslagen':'Opgeslagen volgorde'}</span></div><p class="auth-error" role="alert" ${draft.error?'':'hidden'}>${esc(draft.error)}</p></form></section>
 <section class="panel"><div class="panel-head"><div><h2>Toegang per gebruiker</h2><p>Voor gebruikers met centraal toegewezen rollen beheer je de uitzonderingen onder Gebruikersrollen. Hier staan de overige accounts.</p></div>${icon('users')}</div><div class="panel-body">
 ${access?`<form id="navigation-access-form"><label class="field"><span>Gebruiker</span><select name="userId" data-menu-user ${menuAccessBusy?'disabled':''}>${users.map(user=>`<option value="${esc(user.id)}" ${user.id===access.userId?'selected':''}>${esc(user.name)} · ${esc(accountCompanyName(user))} · ${esc(user.role)}</option>`).join('')}</select></label>
 <div class="navigation-permission-groups">${groups.map(group=>`<fieldset><legend>${navigationGroupTitle(group,'access')}</legend><div class="navigation-permission-content" id="${navGroupPanel('access',group.key)}" ${navGroupHidden('access',group.key)}>${group.items.length>1?`<div class="navigation-settings-actions"><button type="button" class="button ghost small" data-action="menu-group" data-value="on" aria-label="Alle onderdelen van ${esc(group.title)} tonen" ${menuAccessBusy?'disabled':''}>Alles tonen</button><button type="button" class="button ghost small" data-action="menu-group" data-value="off" aria-label="Alle onderdelen van ${esc(group.title)} verbergen" ${menuAccessBusy?'disabled':''}>Alles verbergen</button></div>`:''}${group.items.map(([id,label])=>`<label class="navigation-permission"><input type="checkbox" name="${id}" data-menu-permission ${access.permissions[id]?'checked':''} ${menuAccessBusy?'disabled':''}><span>${esc(label)}</span></label>`).join('')}</div></fieldset>`).join('')}</div>
 <p class="muted help-text">Werkrollen bepalen welke acties iemand mag uitvoeren. Voor Uren is een urenrol nodig. In de Calculator gelden de toegewezen calculatiebedrijven. Het oorspronkelijke beheeraccount houdt volledige toegang.</p><div class="navigation-settings-actions"><button type="submit" class="button primary" ${menuAccessBusy?'disabled':''}>${menuAccessBusy?'Opslaan…':'Toegang opslaan'}</button><span class="muted" role="status">${access.dirty?'Nog niet opgeslagen':'Opgeslagen toegang'}</span></div><p class="auth-error" role="alert" ${access.error?'':'hidden'}>${esc(access.error)}</p></form>`:'<p>Maak eerst een gebruikersaccount aan om de toegang per gebruiker in te stellen. Het oorspronkelijke beheeraccount houdt altijd toegang.</p>'}
 </div></section></div>`;
}
function renderNavigationSettings(focusId){
 const root=$('#navigation-settings-root');if(root)root.outerHTML=navigationSettingsHTML();
 if(focusId)document.getElementById(focusId)?.focus({preventScroll:true});
}
function captureMenuPermissions(){
 const form=$('#navigation-access-form');if(!form||!menuAccessDraft||menuAccessBusy)return;
 menuAccessDraft.permissions=Object.fromEntries([...form.querySelectorAll('[data-menu-permission]')].map(input=>[input.name,input.checked]));
 const user=state.users.find(user=>user.id===menuAccessDraft.userId);
 menuAccessDraft.dirty=!!user&&routes.some(([id])=>menuAccessDraft.permissions[id]!==hasRouteAccess(user,id));
 menuAccessDraft.error='';const status=form.querySelector('[role="status"]');if(status)status.textContent=menuAccessDraft.dirty?'Nog niet opgeslagen':'Opgeslagen toegang';
}
function handleNavigationAction(target){
 if(!state||!isNavigationAdmin(currentUser())||navigationBusy)return;
 captureMenuPermissions();const draft=getNavigationDraft(),id=target.dataset.id,action=target.dataset.action;
 if(action==='navigation-defaults')draft.order=navigationOrderValue({});
 else{
  const list=action==='navigation-move-section'?draft.order.sections:action==='navigation-move-item'?draft.order.items[target.dataset.section]:null;
  if(!list||!['up','down'].includes(target.dataset.value))return;
  const first=action==='navigation-move-section'?1:0;
  const index=list.indexOf(id),next=index+(target.dataset.value==='up'?-1:1);if(index<first||next<first||next>=list.length)return;
  [list[index],list[next]]=[list[next],list[index]];
 }
 draft.dirty=true;draft.error='';renderNavigationSettings(target.id);
}
async function saveNavigationSettings(form){
 if(!state||!isNavigationAdmin(currentUser()))return;
 const ordering=form.id==='navigation-order-form';if(ordering?navigationBusy:menuAccessBusy)return;
 if(!ordering)captureMenuPermissions();
 const draft=ordering?getNavigationDraft():getMenuAccessDraft();if(!draft)return;
 if(ordering)navigationBusy=true;else menuAccessBusy=true;
 draft.error='';renderNavigationSettings();
 const actorSession=session,viewer=ui.userId;
 try{
  await mutate(ordering?'navigation.update':'user.menu-access',ordering?{order:structuredClone(draft.order)}:{userId:draft.userId,permissions:{...draft.permissions}});
  if(loggingOut||session!==actorSession||ui.userId!==viewer)return;
  if(ordering)navigationDraft=null;else menuAccessDraft=null;
  if(ordering)navigationBusy=false;else menuAccessBusy=false;
  render();toast(ordering?'Menuvolgorde opgeslagen voor alle gebruikers.':'Toegang voor deze gebruiker opgeslagen.');
 }catch(error){
  if(loggingOut||session!==actorSession||!state)return;draft.error=error.message||'Opslaan is niet gelukt. Probeer het opnieuw.';
  if(ordering)navigationBusy=false;else menuAccessBusy=false;
  renderNavigationSettings();
 }finally{if(ordering)navigationBusy=false;else menuAccessBusy=false;}
}
function settingsPage(){
 const unit=state.settings.cooldownUnit==='days'?'days':'hours',amount=state.settings.cooldownHours/(unit==='days'?24:1),disabled=!isChief()&&!can(currentUser(),'admin.settings')?'disabled':'';
 return heading('Instellingen','Beheer de menuvolgorde, toegang en afspraken voor het dashboard.',companyTermsButton())+navigationSettingsHTML()+documentRulesHTML(state.documentRules,state.companies,state.roleAdmin?.roles)+(isNavigationAdmin(currentUser())||state.companies.some(c=>can(currentUser(),'menu.settings',c.id)&&can(currentUser(),'admin.email',c.id))?'<section data-email-settings data-viewer="'+esc(ui.userId)+'"></section>':'')+(isNavigationAdmin(currentUser())?(canOpenRoute('maintenance')?'<section data-maintenance-settings data-viewer="'+esc(ui.userId)+'"></section>':'')+'<section data-preparation-attention-settings data-viewer="'+esc(ui.userId)+'"></section><section data-call-list-settings data-viewer="'+esc(ui.userId)+'"></section>'+steelPanel('settings'):'')+'<div class="settings-grid"><section class="panel"><div class="panel-head"><h2>Belwachttijd tussen bedrijven</h2>'+icon('clock')+'</div><form id="cooldown-form" class="panel-body"><p>Na een belregistratie op een centrale lead wacht een ander bedrijf de ingestelde periode. Dit geldt alleen voor die lead.</p><div class="cooldown-duration"><label class="field"><span id="cooldown-amount-label">Aantal '+(unit==='days'?'dagen':'uren')+'</span><input name="duration" type="number" min="0" max="'+(unit==='days'?365:8760)+'" step="'+(unit==='days'?'any':'1')+'" required value="'+amount+'" aria-describedby="cooldown-help" '+disabled+'></label><label class="field"><span>Eenheid</span><select name="unit" data-duration-unit="'+unit+'" '+disabled+'><option value="hours" '+(unit==='hours'?'selected':'')+'>Uren</option><option value="days" '+(unit==='days'?'selected':'')+'>Dagen</option></select></label></div><p class="muted help-text" id="cooldown-help">1 dag = 24 uur. Maximaal 365 dagen.</p><div class="info-box"><strong>Uitzondering: eigen terugbelafspraak</strong><p>Is een open terugbelafspraak aan jou toegewezen en is het tijdstip bereikt? Dan kun je die lead bellen, ook als een ander bedrijf recent heeft gebeld.</p></div>'+(isChief()?'<button class="button primary" type="submit">Instelling opslaan</button>':'<p class="muted">Alleen de hoofdbeheerder kan dit wijzigen.</p>')+'</form></section><section class="panel"><div class="panel-head"><h2>Jouw werkplek</h2>'+icon('shield')+'</div><div class="panel-body"><p><strong>'+esc(company().name)+'</strong><br>'+esc(currentUser().name)+' · '+esc(roleLabel(currentUser().role))+'</p><p>Je wijzigingen worden op de server opgeslagen en gedeeld met je collega’s. De importinstellingen en de laatste aanlevering vind je bij Bronnen. Outlook is nog niet gekoppeld.</p>'+btn('Mijn account','account')+'<p class="muted help-text">Meldingen verschijnen in het geopende dashboard. Wijzigingen van collega’s worden iedere 30 seconden opgehaald.</p></div></section></div>';
}
function changeCooldownUnit(select){
 const input=select.closest('form').querySelector('[name="duration"]'),previous=select.dataset.durationUnit,next=select.value;
 if(!['hours','days'].includes(next))return;
 if(input.value!==''&&Number.isFinite(Number(input.value)))input.value=String(Number(input.value)*(previous==='days'?24:1)/(next==='days'?24:1));
 input.max=String(next==='days'?365:8760);input.step=next==='days'?'any':'1';select.dataset.durationUnit=next;
 $('#cooldown-amount-label').textContent='Aantal '+(next==='days'?'dagen':'uren');
}
function renderOverlay(){
 if(loggingOut)return;
 const root=$('#overlay-root'),existing=root.querySelector('.modal');
 if(ui.modal?.type==='source-scraper'&&existing?.dataset.scraperSourceId===ui.modal.id){const source=leadSources().find(s=>s.id===ui.modal.id&&sourceProvider(s)==='bouwberichten');if(source&&canManageSources()){updateScraperModal(existing,source,ui.modal);return;}}
 const oldBody=root.querySelector('.detail-body');if(oldBody&&oldBody.closest('[data-drawer-id]')?.dataset.drawerId===ui.drawer)drawerScroll=oldBody.scrollTop;
 if(ui.modal){root.innerHTML=modalHTML();if(ui.modal.type==='source-scraper'){const modal=root.querySelector('.modal[data-scraper-source-id]'),source=leadSources().find(s=>s.id===ui.modal.id);if(modal&&source)updateScraperModal(modal,source,ui.modal);}if(ui.modal.type==='delete-lead'&&ui.modal.busy)root.querySelectorAll('button,input,select,textarea').forEach(control=>control.disabled=true);updateCompanyLogoPreview();requestAnimationFrame(()=>root.querySelector('input:not([type=hidden]):not([disabled]),select:not([disabled]),button:not([disabled])')?.focus());}
 else if(ui.drawer){root.innerHTML=drawerHTML();const body=root.querySelector('.detail-body');if(body)body.scrollTop=drawerScroll;}else root.innerHTML='';
 if(state)applyRoleControls(root);
 document.body.classList.toggle('overlay-open',!!(ui.modal||ui.drawer));
 syncToastLayer();
 if(ui.drawer&&!ui.modal)updateLeadSaveUI();
}

function leadValues(w){return Object.fromEntries(leadFields.map(field=>[field,['commitment','calculation'].includes(field)?!!w[field]:field==='ownerId'?w[field]||null:leadContactFields.includes(field)?String(w[field]??''):w[field]]));}
function getLeadDraft(leadId=ui.drawer,w=work(leadId)){
 if(!leadDraft||leadDraft.leadId!==leadId||leadDraft.companyId!==ui.companyId||leadDraft.userId!==ui.userId)leadDraft={leadId,companyId:ui.companyId,userId:ui.userId,base:leadValues(w),changes:{},note:'',noteId:null,saving:false,error:''};
 return leadDraft;
}
function draftLeadField(draft,field,value){if(value===draft.base[field])delete draft.changes[field];else draft.changes[field]=value;}
function draftLeadNote(draft,value){if(draft.note.trim()!==value.trim())draft.noteId=null;draft.note=value;}
function captureLeadDraft(){
 const root=$('.workbook-drawer');if(!state||!ui.drawer||root?.dataset.drawerId!==ui.drawer)return null;
 const draft=getLeadDraft();if(draft.saving)return draft;
 root.querySelectorAll('[data-work]').forEach(control=>{const field=control.dataset.work;if(leadFields.includes(field))draftLeadField(draft,field,control.type==='checkbox'?control.checked:field==='ownerId'?control.value||null:control.value);});
 const note=root.querySelector('#note-form textarea[name="text"]');if(note)draftLeadNote(draft,note.value);
 const parties=root.querySelector('[data-lead-parties]');if(parties)draft.partiesOpen=parties.open;
 return draft;
}
function openLeadDrawer(id,target){
 if(!workspaceLeadAvailable(id)){toast('Deze lead is tijdelijk niet beschikbaar voor dit bedrijf.','amber');return false;}
 if(leadDraft?.saving||leadDraft?.contactSelectionSaving)return;
 if(!ui.drawer||!leadReturn||leadReturn.route!==ui.route||leadReturn.companyId!==ui.companyId){const main=$('#main'),board=target?.dataset.companyId&&isAllKanban()?`[data-kanban-board="${CSS.escape(target.dataset.companyId)}"]`:'.kanban';leadReturn={route:ui.route,companyId:ui.companyId,target,leadId:id,x:window.scrollX,y:window.scrollY,scrolls:['#main','.table-wrap',board].map(selector=>{const element=selector==='#main'?main:main?.querySelector(selector);return{selector,left:element?.scrollLeft||0,top:element?.scrollTop||0};})};}
 ui.modal=null;if(ui.drawer!==id){drawerScroll=0;leadDraft=null;}ui.drawer=id;getLeadDraft(id);lastFocus=target;renderOverlay();$('#detail-title')?.focus();
}
function closeLeadDrawer({saved=false}={}){
 if(leadDraft?.saving||leadDraft?.contactSelectionSaving)return;
 const back=leadReturn;ui.drawer=null;leadDraft=null;leadReturn=null;drawerScroll=0;
 if(saved)render();else renderOverlay();
 if(!back||back.route!==ui.route||back.companyId!==ui.companyId)return;
 requestAnimationFrame(()=>{
  const main=$('#main'),target=back.target?.isConnected?back.target:[...main?.querySelectorAll('[data-action="open-lead"]')??[]].find(element=>element.dataset.id===back.leadId&&(!element.dataset.companyId||element.dataset.companyId===back.companyId));
  (target||main)?.focus({preventScroll:true});
  for(const position of back.scrolls){const element=position.selector==='#main'?main:main?.querySelector(position.selector);if(element){element.scrollLeft=position.left;element.scrollTop=position.top;}}
  window.scrollTo(back.x,back.y);
 });
}
function leadDeleteHTML(m){
 const lead=state.leads.find(item=>item.id===m.id);if(!lead||!mayDeleteLead())return modalShell('Lead niet beschikbaar','<p>Deze lead is verwijderd of je hebt geen toegang tot deze beheeractie.</p>',btn('Sluiten','close-modal'));
 const records=Object.values(state.workspaces).map(workspace=>workspace?.[lead.id]).filter(Boolean),notes=records.reduce((n,w)=>n+(w.notes?.length||0),0),callbacks=records.reduce((n,w)=>n+(w.callbacks||[]).filter(cb=>!cb.done).length,0);
 const changed=leadDraft&&(Object.keys(leadDraft.changes).length||leadDraft.note.trim()),external=lead.importExternalId||lead.projectDetails?.projectNumber,externalLabel=state.sources.some(source=>leadSourceIds(lead).includes(source.id)&&sourceProvider(source)==='bouwberichten')?'Bouwberichten-ID':'Bron-ID';
 return modalShell('Lead voor alle bedrijven verwijderen?',`<p>Je verwijdert <strong>${esc(lead.title)}</strong>${external?` (${externalLabel}: <strong>${esc(external)}</strong>)`:''} uit de werkvoorraad van <strong>alle bedrijven</strong>.</p><div class="info-box lead-delete-consequences"><strong>Dit gebeurt na bevestigen</strong><ul><li>De lead verdwijnt uit overzichten, Kanban en bellijsten.</li><li>Open terugbelafspraken en meldingen voor deze lead stoppen.</li><li>Eerdere telefoontjes, notities en resultaten blijven bewaard; rapportages blijven meetellen.</li><li>Volgende imports slaan deze lead over, ook via een ander Bouwberichten-filter.</li></ul></div>${notes||callbacks?`<p class="muted">Opgeslagen bij deze lead: ${notes} notitie${notes===1?'':'s'} en ${callbacks} open terugbelafspraak${callbacks===1?'':'en'}.</p>`:''}${changed?'<p class="lead-delete-draft-warning"><strong>Je hebt nog niet opgeslagen wijzigingen.</strong> Deze conceptwijzigingen worden bij verwijderen niet opgeslagen. Kies Annuleren om terug te gaan.</p>':''}<label class="field"><span>Reden (optioneel)</span><textarea data-lead-delete-reason maxlength="1000" rows="2" placeholder="Bijvoorbeeld: geen werkzaamheden voor onze groep">${esc(m.reason||'')}</textarea></label><p class="auth-error" data-lead-delete-error role="alert" ${m.error?'':'hidden'}>${esc(m.error||'')}</p>`,btn('Annuleren','close-modal','secondary',m.busy?'disabled':'')+btn(m.busy?'Lead verwijderen…':'Verwijder lead compleet','confirm-delete-lead','danger',`data-id="${esc(m.id)}" ${m.busy?'disabled':''}`),false,'data-lead-delete-confirm');
}
async function deleteLeadCompletely(context){
 if(!mayDeleteLead()||ui.modal!==context||context.type!=='delete-lead'||context.busy||ui.drawer!==context.id)return;
 context.reason=$('[data-lead-delete-reason]')?.value||context.reason||'';context.error='';context.busy=true;renderOverlay();
 try{await mutate('lead.delete',{leadId:context.id,confirmed:true,reason:context.reason},context.companyId);if(ui.modal!==context||!state)return;context.busy=false;ui.modal=null;closeLeadDrawer({saved:true});toast('Lead voor alle bedrijven verwijderd. Rapportages blijven bewaard.');}
 catch(error){context.busy=false;if(state&&ui.modal===context){context.error=error.message||'Verwijderen is niet gelukt. Probeer het opnieuw.';renderOverlay();}}
}
function updateLeadSaveUI(){
 const root=$('.workbook-drawer');if(!root||!leadDraft||root.dataset.drawerId!==leadDraft.leadId)return;
 const focused=document.activeElement;
 const busy=leadDraft.saving||leadDraft.contactSelectionSaving;
 root.querySelectorAll('button,input,select,textarea').forEach(control=>{if(busy){if(!control.hasAttribute('data-lead-save-disabled'))control.dataset.leadSaveDisabled=String(control.disabled);control.disabled=true;}else if(control.hasAttribute('data-lead-save-disabled')){control.disabled=control.dataset.leadSaveDisabled==='true';control.removeAttribute('data-lead-save-disabled');}});
 const button=root.querySelector('[data-action="save-close-lead"]'),error=root.querySelector('.workbook-save-error');
 if(button){button.textContent=leadDraft.contactSelectionSaving?'Contact opslaan…':leadDraft.saving?'Opslaan…':'Opslaan en sluiten';button.setAttribute('aria-busy',String(!!busy));}
 if(error){error.textContent=leadDraft.error;error.hidden=!leadDraft.error;}
 updateLeadContactUI();
 if(leadDraft.saving&&root.contains(focused))root.querySelector('#detail-title')?.focus({preventScroll:true});
}
async function saveLeadDraft({close=false}={}){
 const draft=captureLeadDraft();if(!draft||draft.saving||draft.contactSelectionSaving)return;
 updateLeadContactUI();
 const invalidContact=[...$('.workbook-contact-person')?.querySelectorAll('input')??[]].find(input=>!input.checkValidity());
 if(invalidContact){draft.error=invalidContact.dataset.work==='contactName'?'Vul de naam van de contactpersoon in.':invalidContact.dataset.work==='contactEmail'?'Vul een geldig e-mailadres in of laat het veld leeg.':'Controleer het rechtstreekse telefoonnummer.';updateLeadSaveUI();invalidContact.focus();invalidContact.reportValidity();return;}
 const note=draft.note.trim();if(!close&&!note){draft.error='Schrijf eerst een notitie.';updateLeadSaveUI();return;}
 if(note&&!draft.noteId)draft.noteId='note-'+crypto.randomUUID();
 const payload={leadId:draft.leadId,changes:{...draft.changes},...(note?{note:{id:draft.noteId,text:note}}:{})};
 draft.saving=true;draft.error='';updateLeadSaveUI();
 try{
  await mutate('workspace.save',payload,draft.companyId);
  draft.saving=false;draft.changes={};draft.note='';draft.noteId=null;draft.error='';
  if(ui.drawer!==draft.leadId||ui.companyId!==draft.companyId)return;
  if(close)closeLeadDrawer({saved:true});else{draft.base=leadValues(work(draft.leadId));render();$('#note-form textarea[name="text"]')?.focus();}
  toast(close?'Opgeslagen.':'Notitie opgeslagen en gedeeld met je bedrijf.');
 }catch(error){draft.saving=false;draft.error=error.message||'Opslaan is niet gelukt. Probeer het opnieuw.';if(state&&ui.drawer===draft.leadId)updateLeadSaveUI();}
}

function leadPhone(l){const phone=String(l.phone||'').replace(/[^+\d]/g,'');return /\d/.test(phone)?phone:'';}
function leadSourceLink(l){try{const url=new URL(l.sourceUrl);return ['https:','http:'].includes(url.protocol)?'<p class="lead-source-link"><a href="'+esc(url.href)+'" target="_blank" rel="noopener noreferrer">Project bij de bron '+icon('link')+'</a></p>':'';}catch{return '';}}
function safeLeadLink(value){
 try{const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return '';}
}
function leadImageURL(l){return /^\/api\/lead-images\/lead-[0-9a-f-]{36}\?v=[0-9a-f]{64}$/.test(l.projectImageUrl??'')?l.projectImageUrl:'';}
const projectDay=value=>isProjectDate(value)?fmt(value,{year:'numeric',hour:undefined,minute:undefined}):'';

function workbookProjectHTML(l){
 const d=l.projectDetails??{},photo=leadImageURL(l),website=safeLeadLink(d.website);
 const metrics=[['Omvang',d.scope],['Raming',l.budget],['Start bouw',projectDay(d.scheduleStart)],['Oplevering',projectDay(d.scheduleEnd)]].filter(([,value])=>value);
 const facts=[['Plan',d.plan],['Deelplan',d.subplan],['Locatie',d.address||l.city],['Oppervlakte',d.surface],['Bouwlagen',d.layers],['Duurzame eigenschappen',d.sustainability]].filter(([,value])=>value);
 return `<section class="workbook-column" aria-labelledby="workbook-project">
  <h3 id="workbook-project">Project</h3>
  ${photo?`<button type="button" class="workbook-photo" data-action="lead-photo" data-id="${esc(l.id)}" aria-label="Vergroot projectimpressie"><img src="${esc(photo)}" alt="Projectimpressie ${esc(l.title)}"><span>Vergroot beeld</span></button>`:''}
  ${metrics.length?`<dl class="workbook-metrics">${metrics.map(([key,value])=>`<div><dt>${key}</dt><dd>${esc(value)}</dd></div>`).join('')}</dl>`:''}
  ${l.description?`<p class="workbook-description">${esc(l.description)}</p>`:''}
  ${facts.length||website?`<details class="workbook-details" open><summary>Projectdetails</summary><dl class="project-facts">${facts.map(([key,value])=>`<dt>${key}</dt><dd>${esc(value)}</dd>`).join('')}${website?`<dt>Projectwebsite</dt><dd><a href="${esc(website)}" target="_blank" rel="noopener noreferrer">Open projectwebsite</a></dd>`:''}</dl></details>`:''}
  ${leadSourceLink(l)}
  ${state.canSteelRequest?'<button type="button" class="button secondary small" data-action="steel-request" data-id="'+esc(l.id)+'">Naar Nieuw · wachten op stukken</button>':''}
 </section>`;
}

function selectedContactContext(leadId,partyIndex,partyFingerprint,expectedContact){
 const lead=state?.leads.find(item=>item.id===leadId),workspace=lead?work(lead):null,party=lead?partyContact(lead,partyIndex):null,current=lead?effectiveLeadContact(lead,workspace):null;
 if(!lead||ui.drawer!==leadId||!party||!hasLeadContact(party))throw Error('Deze betrokken partij is niet beschikbaar als contact.');
 if(contactFingerprint(party)!==partyFingerprint||contactFingerprint(current)!==expectedContact)throw Error('De contactgegevens zijn inmiddels gewijzigd. Open de lead opnieuw en controleer je keuze.');
 return{id:leadId,companyId:ui.companyId,userId:ui.userId,partyIndex,partyFingerprint,expectedContact,party,current,currentEqual:partyFingerprint===expectedContact,alreadySelected:!!workspace.selectedContact,selectionBusy:false,selectionError:''};
}
async function selectPartyContact(leadId,partyIndex,partyFingerprint,expectedContact){
 if(leadDraft?.saving||leadDraft?.contactSelectionSaving)return;
 const context=selectedContactContext(leadId,partyIndex,partyFingerprint,expectedContact);
 if(context.alreadySelected&&context.currentEqual)return;
 captureLeadDraft();
 if(hasLeadContact(context.current)){openModal('select-party-contact',leadId,context);return;}
 await saveSelectedPartyContact(context,false);
}
async function saveSelectedPartyContact(context,confirmed){
 if(context.selectionBusy||leadDraft?.saving||leadDraft?.contactSelectionSaving||!state||ui.drawer!==context.id||ui.companyId!==context.companyId||ui.userId!==context.userId)return;
 const draft=captureLeadDraft()||getLeadDraft(context.id);if(!draft)return;
 context.selectionBusy=true;context.selectionError='';draft.contactSelectionSaving=true;draft.error='';
 if(ui.modal===context)renderOverlay();else updateLeadSaveUI();
 try{
  await mutate('workspace.contact.select',{leadId:context.id,partyIndex:context.partyIndex,partyFingerprint:context.partyFingerprint,expectedContact:context.expectedContact,confirmed},context.companyId);
  if(!state||ui.drawer!==context.id||ui.companyId!==context.companyId||ui.userId!==context.userId)return;
  if(ui.modal===context)ui.modal=null;
  toast('Contact voor deze lead bijgewerkt.');
 }catch(error){
  context.selectionError=error.message||'Het contact kon niet worden opgeslagen. Probeer het opnieuw.';
  if(ui.modal!==context)draft.error=context.selectionError;
 }finally{
  context.selectionBusy=false;draft.contactSelectionSaving=false;
  if(state&&ui.drawer===context.id&&ui.companyId===context.companyId&&ui.userId===context.userId){renderOverlay();updateLeadSaveUI();}
 }
}
function contactPersonDisplayName(value){
 const name=String(value??'').trim(),match=name.match(/^([\p{L}])(?:\.\s*|\s+)([\p{L}\p{M}][\p{L}\p{M}'’\-]+)\s+(.+)$/u);
 if(!match)return name;
 const normalize=part=>part.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('nl-NL');
 if(['de','den','der','van','von','te','ten','ter','het','op','in','la','le','du','des','di','da'].includes(normalize(match[2]))||normalize(match[1])!==normalize(Array.from(match[2])[0]))return name;
 return name.slice(name.indexOf(match[2],match[1].length));
}
function workbookContactHTML(l,w,e){
 const d=l.projectDetails??{},chosen=effectiveLeadContact(l,w),selected=!!w.selectedContact,phone=leadPhone(chosen),email=String(chosen.email||'').trim(),website=safeLeadLink(chosen.website),canCall=!!phone&&e.allowed;
 const actorId=currentUser().id;
 const latestOwn=[...w.calls].reverse().find(call=>call.userId===actorId);
 const pending=latestOwn&&!latestOwn.outcome&&Date.now()-Date.parse(latestOwn.at)<8*3600000?latestOwn:null;
 const people=contactPersonDisplayName(chosen.contact);
 return `<section class="workbook-column" aria-labelledby="workbook-contact">
  <h3 id="workbook-contact">Contact</h3>
  <div class="workbook-contact" data-selected-contact-card>
   <span class="workbook-role">${esc(selected?'Contact voor deze lead':chosen.role||'Contact voor deze lead')}</span>
   <strong class="workbook-org">${esc(chosen.name||'Organisatie nog niet bekend')}</strong>
   ${selected&&chosen.role?`<p class="muted">${esc(chosen.role)}</p>`:''}
   ${canCall?`<a class="button primary workbook-call" href="tel:${esc(phone)}" data-action="call-link" data-id="${esc(l.id)}">${icon('phone')} Bel ${esc(chosen.phone)}</a>`:phone?`<span class="button disabled workbook-call" aria-disabled="true">${icon('clock')} Tijdelijk niet belbaar</span>`:'<p class="muted">Geen telefoonnummer beschikbaar</p>'}
   ${people?`<div class="workbook-contact-name"><span>${!selected&&w.lastContactPerson?'Gesproken met':'Contactpersoon'}</span><strong>${esc(people)}</strong></div>`:'<p class="muted">Contactpersoon nog niet bekend</p>'}
   ${!selected&&chosen.role==='Hoofdaannemer'&&phone?'<p class="workbook-number-hint">Algemeen nummer</p>':''}
   <div class="workbook-contact-links">${email?`<a href="mailto:${esc(encodeURIComponent(email).replace(/%40/g,'@'))}">E-mail</a>`:''}${website?`<a href="${esc(website)}" target="_blank" rel="noopener noreferrer">Website</a>`:''}${canCall?btn('Kopieer nummer','copy-lead-phone','ghost small',`data-id="${esc(l.id)}"`):''}</div>
   ${phone&&e.reason==='cooldown'?`<div class="call-notice amber"><strong>Wachttijd tot ${fmt(e.until)}</strong><p>Een ander bedrijf heeft deze lead recent gebeld.</p></div>`:phone&&e.reason==='callback'?'<div class="call-notice green">Je eigen terugbelmoment is bereikt.</div>':''}
  </div>
  ${canCall||pending?btn(pending?'Beluitkomst vastleggen':'Gesprek registreren','call-outcome','secondary workbook-register',`data-id="${esc(l.id)}" ${pending?`data-call-id="${esc(pending.id)}"`:''}`):''}
  ${Array.isArray(d.parties)&&d.parties.length?`<details class="workbook-details" data-lead-parties ${getLeadDraft(l.id,w).partiesOpen?'open':''}><summary>Overige betrokken partijen (${d.parties.length})</summary>
    ${d.parties.map((p,index)=>{const number=leadPhone(p),candidate=partyContact(l,index),chosenAlready=selected&&candidate&&contactFingerprint(candidate)===contactFingerprint(chosen);return `<div class="workbook-party" data-party-index="${index}"><small>${esc(p.role)}</small><strong>${esc(p.name)}</strong><div>${number&&e.allowed?`<a href="tel:${esc(number)}" data-action="call-link" data-id="${esc(l.id)}" aria-label="Bel ${esc(p.name)} op ${esc(p.phone)}">${esc(p.phone)}</a>`:`<span${number?' title="Tijdelijk niet belbaar door de belwachttijd"':''}>${esc(p.phone)}</span>`} ${p.email?`<a href="mailto:${esc(encodeURIComponent(p.email).replace(/%40/g,'@'))}">E-mail</a>`:''}${safeLeadLink(p.website)?` <a href="${esc(safeLeadLink(p.website))}" target="_blank" rel="noopener noreferrer">Website</a>`:''}</div>${candidate&&hasLeadContact(candidate)?btn(chosenAlready?'Actieve contact':'Selecteren als contact','select-party-contact','secondary small',`data-id="${esc(l.id)}" data-party-index="${index}" data-party-fingerprint="${esc(contactFingerprint(candidate))}" data-expected-contact="${esc(contactFingerprint(chosen))}" ${chosenAlready||getLeadDraft(l.id,w).contactSelectionSaving?'disabled':''}`):''}</div>`;}).join('')}</details>`:''}
 </section>`;
}

function contactPhoneNumber(w){const value=String(w.contactPhone||'').trim();return leadPhone({phone:/^(?:\+|00)/.test(value)?value.replace(/\(0\)/,''):value});}
function contactPersonLinksHTML(l,values){
 const saved=work(l),normalize=(field,value)=>field==='contactEmail'?String(value??'').trim().toLowerCase():String(value??'').trim();
 const pending=leadContactFields.some(field=>normalize(field,values[field])!==normalize(field,saved[field]));
 if(pending)return leadContactFields.some(field=>String(values[field]??'').trim())?'<span class="muted">Beschikbaar na opslaan.</span>':'';
 const phone=contactPhoneNumber(saved),email=String(saved.contactEmail||'').trim(),name=String(saved.contactName||'').trim();
 if(!name)return '';
 const e=eligible(l);
 return (email?'<a class="button secondary" href="mailto:'+esc(encodeURIComponent(email).replace(/%40/g,'@'))+'" aria-label="E-mail '+esc(name)+'">'+icon('mail')+' '+esc(email)+'</a>':'')+(phone?(e.allowed?'<a class="button secondary" href="tel:'+esc(phone)+'" data-action="call-link" data-id="'+esc(l.id)+'" aria-label="Bel '+esc(name)+' rechtstreeks op '+esc(saved.contactPhone)+'">'+icon('phone')+' '+esc(saved.contactPhone)+'</a>':'<span class="muted" title="'+(e.reason==='cooldown'?'Belwachttijd tot '+esc(fmt(e.until)):'Bellen is momenteel niet beschikbaar')+'">'+esc(saved.contactPhone)+' · tijdelijk niet belbaar</span>'):'');
}
function workbookContactPersonHTML(l,w){
 const required=!!(String(w.contactEmail||'').trim()||String(w.contactPhone||'').trim());
 return '<fieldset class="workbook-contact-person"><legend>Contactpersoon</legend><label class="field"><span>Naam contactpersoon</span><input type="text" data-work="contactName" data-id="'+esc(l.id)+'" value="'+esc(w.contactName)+'" maxlength="120" autocomplete="off" '+(required?'required':'')+'></label><label class="field"><span>E-mailadres (optioneel)</span><input type="email" data-work="contactEmail" data-id="'+esc(l.id)+'" value="'+esc(w.contactEmail)+'" maxlength="254" autocomplete="off" inputmode="email"></label><label class="field"><span>Rechtstreeks telefoonnummer (optioneel)</span><input type="tel" data-work="contactPhone" data-id="'+esc(l.id)+'" value="'+esc(w.contactPhone)+'" maxlength="60" autocomplete="off" inputmode="tel"></label><div class="workbook-contact-person-links" data-contact-person-links>'+contactPersonLinksHTML(l,w)+'</div></fieldset>';
}
function updateLeadContactUI(){
 const root=$('.workbook-contact-person');if(!state||!ui.drawer||!root||!leadDraft||leadDraft.leadId!==ui.drawer)return;
 const values={...leadDraft.base,...leadDraft.changes},name=root.querySelector('[data-work="contactName"]');
 if(name)name.required=!!(String(values.contactEmail||'').trim()||String(values.contactPhone||'').trim());
 const lead=state.leads.find(l=>l.id===ui.drawer),links=root.querySelector('[data-contact-person-links]');if(lead&&links){const html=contactPersonLinksHTML(lead,values);if(links.innerHTML!==html)links.innerHTML=html;}
}
function workbookFollowupHTML(l,w){
 const draft=getLeadDraft(l.id,w);for(const [field,value]of Object.entries(leadValues(w)))if(!Object.hasOwn(draft.changes,field))draft.base[field]=value;w={...w,...draft.changes};
 const members=activeUsers(),historic=w.ownerId&&!members.some(u=>u.id===w.ownerId);
 const conversion=[['commitment','Toezegging ontvangen'],['calculation','Klaar voor calculatie']];
 const activity=buildLeadActivity(w,{userName});
 return `<section class="workbook-column workbook-followup" aria-labelledby="workbook-followup">
  <h3 id="workbook-followup">Opvolging bij ${esc(company().name)}</h3>
  <div class="form-grid">
   <label class="field"><span>Kanban-status</span><select data-work="status" data-id="${esc(l.id)}">${company().columns.map(c=>`<option value="${esc(c.id)}" ${w.status===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></label>
   <label class="field"><span>Prioriteit</span><select data-work="priority" data-id="${esc(l.id)}">${Object.entries(priorityNames).map(([v,n])=>`<option value="${v}" ${w.priority===v?'selected':''}>${n}</option>`).join('')}</select></label>
   <label class="field full"><span>Verantwoordelijke verkoper</span><select data-work="ownerId" data-id="${esc(l.id)}"><option value="">Niet toegewezen</option>${historic?`<option value="${esc(w.ownerId)}" selected>${esc(userName(w.ownerId))} (historisch)</option>`:''}${members.map(u=>`<option value="${esc(u.id)}" ${w.ownerId===u.id?'selected':''}>${esc(u.name)}</option>`).join('')}</select></label>
  </div>
  ${workbookContactPersonHTML(l,w)}
  <div class="workbook-next">
   <div class="section-heading"><h4>Volgende actie</h4>${btn('Terugbellen plannen','callback','ghost small',`data-id="${esc(l.id)}"`)}</div>
   ${w.callbacks.filter(c=>!c.done).sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt)).map(c=>callbackCard({...c,lead:l},true)).join('')||'<p class="muted">Geen terugbelafspraak gepland.</p>'}
  </div>
  <form id="note-form" class="workbook-note"><input type="hidden" name="leadId" value="${esc(l.id)}"><label class="field"><span>Gespreksnotitie</span><textarea name="text" placeholder="Wat is besproken? Wat is de volgende stap?" maxlength="4000" required rows="3">${esc(draft.note)}</textarea></label><button class="button primary small" type="submit">Notitie toevoegen</button></form>
  <div class="workbook-checks">${conversion.map(([key,label])=>`<label><input type="checkbox" data-work="${key}" data-id="${esc(l.id)}" ${w[key]?'checked':''}> ${label}</label>`).join('')}</div>
  <div class="workbook-activity"><h4>Activiteit <span class="badge neutral">${activity.length}</span></h4>
   ${activity.map(item=>`<article class="note"><div class="note-meta"><strong>${esc(item.title)} · ${esc(item.author)}</strong><time>${fmt(item.at)}</time></div>${item.detail?`<p>${esc(item.detail).replace(/\n/g,'<br>')}</p>`:''}</article>`).join('')||'<p class="muted">Nog geen gesprekken of notities.</p>'}
  </div>
 </section>`;
}

function drawerHTML(){
 const l=state.leads.find(x=>x.id===ui.drawer);if(!l||!workspaceLeadAvailable(l.id))return '';
 const w=work(l),d=l.projectDetails??{};
 const context=[d.plan,d.subplan,l.city].filter(Boolean).map(esc).join(' · ');
 return `<div class="detail-overlay" data-action="close-drawer"></div><aside class="detail-drawer workbook-drawer" data-drawer-id="${esc(l.id)}" role="dialog" aria-modal="true" aria-labelledby="detail-title">
  <div class="detail-header workbook-header"><div class="workbook-heading"><div class="workbook-badges">${isAllKanban()||isAllCallbacks()?`<span class="badge neutral">${esc(company().name)}</span>`:''}${leadSourceBadges(l)}${l.phase?`<span class="badge neutral">${esc(l.phase)}</span>`:''}${l.demo?'<span class="badge neutral">Demolead</span>':''}</div><h2 id="detail-title" tabindex="-1">${esc(l.title)}</h2>${context?`<p class="muted">${context}</p>`:''}</div><button class="button icon" data-action="close-drawer" aria-label="Lead sluiten">${icon('close')}</button></div>
  <div class="detail-body workbook-columns">${workbookProjectHTML(l)}${workbookContactHTML(l,w,eligible(l))}${workbookFollowupHTML(l,w)}</div>
  <footer class="workbook-footer"><p class="workbook-save-error" role="alert" hidden></p>${mayDeleteLead()?`<button type="button" class="button danger workbook-delete-lead" data-action="delete-lead" data-id="${esc(l.id)}">Verwijder lead compleet</button>`:''}<button type="button" class="button primary" data-action="save-close-lead">Opslaan en sluiten</button></footer>
 </aside>`;
}
function modalShell(title,body,footer='',wide=false,attributes=''){return `<div class="modal-backdrop" data-action="close-modal"></div><section class="modal ${wide?'wide':''}" ${attributes} role="dialog" aria-modal="true" aria-labelledby="modal-title"><div class="modal-header"><h2 id="modal-title">${title}</h2><button class="button icon" data-action="close-modal" aria-label="Venster sluiten">${icon('close')}</button></div><div class="modal-body">${body}</div>${footer?`<div class="modal-footer">${footer}</div>`:''}</section>`;}
function formButtons(label='Opslaan'){return `<div class="modal-form-actions">${btn('Annuleren','close-modal')}<button type="submit" class="button primary">${label}</button></div>`;}
function accountAccessFields(role,companyId){
 const options=state.roleAdmin?.roles.filter(r=>r.invite)??dashboardRoles.filter(r=>isChief()||r!=='hoofdbeheerder').map(id=>({id,name:roleName(id)}));
 const ids=options.map(r=>r.id),companies=state.companies.filter(c=>isChief()||options.some(r=>r.inviteCompanies?.includes(c.id))||c.id===company().id&&!currentUser().rbac);
 const selected=companies.some(c=>c.id===companyId)?companyId:companies[0]?.id;
 const allowedHere=options.filter(r=>!r.inviteCompanies||r.inviteCompanies.includes(selected));
 if(!ids.length)return '<p role="alert">Je kunt geen actieve rollen toewijzen. Vraag hoofdbeheer om toegang.</p>';
 return invitationAccessFields(ids,companies,allowedHere.find(r=>r.id===role)?.id||allowedHere[0]?.id||ids[0],selected,Object.fromEntries(options.map(r=>[r.id,r.name])),Object.fromEntries(options.filter(r=>r.inviteCompanies).map(r=>[r.id,r.inviteCompanies])),
  options.filter(r=>r.inviteAll).map(r=>r.id));
}
const canResetPassword=u=>isNavigationAdmin(currentUser())&&canOpenRoute('users')&&u.status==='actief'&&u.id!==ui.userId&&(!isAccessOwner(u)||isAccessOwner(currentUser()));
function modalHTML(){const m=ui.modal;switch(m.type){
case'user-dossier':return modalShell('Gebruikersdossier',dossierBody(m,m.data?.warningDays??30),btn('Sluiten','close-modal'),true);
case'document-alerts':return modalShell('Documentmeldingen',documentAlertsBody(state.documentAlerts||[]),btn('Sluiten','close-modal'),true);

case'temporary-password':{
 const u=state.users.find(u=>u.id===m.id);if(!u)return '';
 return modalShell('Tijdelijk wachtwoord',m.password?'<p>Deel dit wachtwoord zelf met <strong>'+esc(u.name)+'</strong> ('+esc(u.email)+'). Het wordt alleen hier getoond.</p><label class="field"><span>Tijdelijk wachtwoord</span><input id="temporary-password-value" type="text" readonly autocomplete="off" spellcheck="false" value="'+esc(m.password)+'"></label><p>Geldig tot '+fmt(m.expiresAt)+'. De gebruiker moet na het inloggen een eigen wachtwoord kiezen.</p><p class="muted">Er wordt geen e-mail verstuurd.</p>':'<p>Genereer een tijdelijk wachtwoord voor <strong>'+esc(u.name)+'</strong> ('+esc(u.email)+').</p><p>Het huidige wachtwoord en bestaande sessies worden direct ongeldig. Het tijdelijke wachtwoord is 24 uur geldig.</p>',m.password?btn('Kopiëren','copy-temporary-password','secondary')+btn('Sluiten','close-modal','primary'):btn('Annuleren','close-modal')+btn(m.busy?'Genereren…':'Wachtwoord genereren','generate-temporary-password','primary',m.busy?'disabled':''));
}


case'delete-lead':return leadDeleteHTML(m);
case'select-party-contact':return modalShell(m.currentEqual?'Contact voor deze lead bevestigen?':'Contact voor deze lead vervangen?',(m.currentEqual?'<p>Wil je <strong>'+esc(m.party.name)+'</strong> als vaste contact voor deze lead selecteren?</p>':'<p>Vervang <strong>'+esc(m.current.name||m.current.contact||'het huidige contact')+'</strong> door <strong>'+esc(m.party.name)+'</strong>?</p>')+'<p>Deze keuze geldt voor '+esc(companyName(m.companyId))+'.</p><p class="muted">'+[m.party.role,m.party.contact,m.party.phone,m.party.email].filter(Boolean).map(esc).join(' · ')+'</p><p class="auth-error" data-selected-contact-error role="alert" '+(m.selectionError?'':'hidden')+'>'+esc(m.selectionError||'')+'</p>',btn('Annuleren','close-modal','secondary',m.selectionBusy?'disabled':'')+btn(m.selectionBusy?'Contact opslaan…':m.currentEqual?'Contact selecteren':'Contact vervangen','confirm-select-party-contact','primary','data-id="'+esc(m.id)+'" '+(m.selectionBusy?'disabled':'')),false,'data-selected-contact-confirm');
case'new-source':return sourceEditorHTML(null,m.sourceDraft||{});
case'delete-source':{const s=activeSources().find(s=>s.id===m.id);return s?modalShell('Bron verwijderen?','<p>Verwijder <strong>'+esc(s.name)+'</strong> uit het bronnenoverzicht?</p><p>Bestaande leads, notities en rapportages blijven bewaard onder de oorspronkelijke bronnaam. Je kunt geen nieuwe leads meer aan deze bron toevoegen.</p>',btn('Annuleren','close-modal')+btn('Verwijderen','confirm-delete-source','danger','data-id="'+esc(s.id)+'"')):modalShell('Bron niet gevonden','<p>Deze bron is al verwijderd.</p>',btn('Sluiten','close-modal'));}
case'delete-user':{
 const user=state.users.find(u=>u.id===m.id);
 if(!canDeleteUser(user))return modalShell('Gebruiker niet beschikbaar','',btn('Sluiten','close-modal'));
 return modalShell('Gebruiker verwijderen?','<p>Wil je <strong>'+esc(user.name)+'</strong> ('+esc(user.email)+') uit MSGroup System verwijderen?</p><p>De toegang stopt direct. Eerdere gesprekken, notities en uren blijven bewaard. Openstaande leads en terugbelafspraken kun je opnieuw toewijzen. Het gebruikersdossier met alle documenten wordt definitief verwijderd.</p>',btn('Annuleren','close-modal')+btn('Gebruiker verwijderen','confirm-delete-user','danger','data-id="'+esc(user.id)+'"'));
}
case'delete-invite':{const invitation=state.invitations.find(i=>i.id===m.id);return invitation?modalShell('Uitnodigingslink verwijderen?','<p>Verwijder de uitnodiging voor <strong>'+esc(invitation.name)+'</strong> ('+esc(invitation.email)+') uit de lijst.</p><p>De link werkt daarna niet meer. Een bestaand gebruikersaccount en de bijbehorende geschiedenis blijven behouden.</p>',btn('Annuleren','close-modal')+btn('Verwijderen','confirm-delete-invite','danger','data-id="'+esc(invitation.id)+'"')):modalShell('Uitnodiging niet gevonden','<p>Deze uitnodiging is al verwijderd. Sluit dit venster om verder te gaan.</p>',btn('Sluiten','close-modal'));}
case'edit-company':{const c=state.companies.find(item=>item.id===m.id);return c?companyEditorHTML(c):modalShell('Bedrijf niet gevonden','<p>Sluit dit venster en vernieuw de pagina.</p>',btn('Sluiten','close-modal'));}
case'delete-company':{const c=state.companies.find(item=>item.id===m.id);if(!c)return modalShell('Bedrijf niet gevonden','<p>Dit bedrijf is al verwijderd.</p>',btn('Sluiten','close-modal'));const count=companyUsers(c.id).length,pending=state.invitations.filter(invitation=>(invitation.companyId===c.id||invitation.companyIds?.includes(c.id))&&inviteStatus(invitation)==='Openstaand').length;return modalShell('Bedrijf verwijderen?',`<p>Wil je <strong>${esc(c.name)}</strong> uit het bedrijvenoverzicht verwijderen?</p><p>De werkplek en het logo verdwijnen uit het dashboard. Eerdere telefoontjes, notities en resultaten blijven bewaard voor de rapportages.</p>${pending?`<p><strong>${pending} openstaande uitnodigingslink${pending===1?' wordt':'s worden'} ingetrokken.</strong></p>`:''}${count?'<p class="auth-error" role="alert">Dit bedrijf heeft nog gebruikers. Koppel hen eerst aan een ander bedrijf.</p>':''}`,btn('Annuleren','close-modal')+(count?'':btn('Bedrijf verwijderen','confirm-delete-company','danger',`data-id="${esc(c.id)}"`)));}
case'demo-info':return modalShell('Je gedeelde werkplek','<p>Accounts, uitnodigingslinks, notities, Kanban, belregistraties en terugbelafspraken werken met gedeelde opslag op de server.</p><div class="info-box"><strong>Bronnen en gegevens</strong><p>Zelf toegevoegde leads en jullie opvolging worden gedeeld opgeslagen. Een importtoken staat klaar voor je connector; pas na een geslaagde aanlevering zijn leads geïmporteerd. Outlook is nog niet aangesloten.</p></div><p>Uitnodigingslinks geven echte toegang aan de bedoelde gebruiker. Deel ze zelf; het dashboard verstuurt geen e-mails. Meldingen verschijnen wanneer het dashboard geopend is.</p>',btn('Begrepen','close-modal','primary'));
case'account':return modalShell('Mijn account','<div class="account-summary"><span class="avatar">'+esc(currentUser().name.split(' ').map(s=>s[0]).slice(0,2).join(''))+'</span><div><strong>'+esc(currentUser().name)+'</strong><p>'+esc(currentUser().email)+'</p></div></div><dl class="project-facts"><dt>Bedrijf</dt><dd>'+esc(accountCompanyName(currentUser()))+'</dd><dt>Rol</dt><dd>'+esc(roleLabel(currentUser().role))+'</dd></dl><p class="muted">'+(isChief()?'Je hebt toegang tot alle bedrijven. Kies bovenaan welke werkplek je wilt openen.':'Je toegang hoort bij één bedrijf. De hoofdbeheerder kan je koppeling aanpassen.')+'</p><p class="auth-error" data-logout-error role="alert" '+(m.logoutError?'':'hidden')+'>'+esc(m.logoutError||'')+'</p>',btn('Mijn dossier','user-dossier','secondary','data-id=+esc(currentUser().id)+')+btn('Sluiten','close-modal')+btn('Uitloggen','logout','primary'));
case'invite-link':return modalShell('Je uitnodigingslink is klaar','<p>Deel deze persoonlijke link met <strong>'+esc(m.invitation?.name||m.invitation?.email||'de ontvanger')+'</strong>. De link werkt één keer en vervalt na zeven dagen.</p><label class="field"><span>Persoonlijke uitnodigingslink</span><input id="invite-link" type="text" readonly value="'+esc(m.inviteUrl)+'" autocomplete="off"></label><p class="muted help-text">De volledige link wordt alleen nu getoond. Later kun je een nieuwe link maken; de vorige werkt dan niet meer.</p><div class="info-box"><strong>Geen e-mail verzonden</strong><p>Kopieer de link en stuur hem zelf naar het ingevulde e-mailadres.</p></div>',btn(icon('link')+' Link kopiëren','copy-invite','primary')+btn('Gereed','close-modal'));

case'new-lead':if(!leadSources().length)return modalShell('Voeg eerst een bron toe','<p>Voeg een bron toe voordat je een nieuwe lead maakt. De hoofdbeheerder beheert de bronnen.</p>',isChief()?btn('Bron toevoegen','new-source','primary'):btn('Sluiten','close-modal'));return modalShell('Een nieuwe kans toevoegen',`<form id="lead-form"><div class="form-grid"><label class="field full"><span>Projectnaam</span><input name="title" required maxlength="150" placeholder="Bijv. Renovatie Stationskwartier"></label><label class="field"><span>Organisatie</span><input name="organization" required maxlength="120"></label><label class="field"><span>Plaats</span><input name="city" required maxlength="100"></label><label class="field"><span>Broncategorie</span><select name="source">${leadSources().map(source=>source.id).map(s=>`<option value="${s}">${esc(sourceName(s))}</option>`).join('')}</select></label><label class="field"><span>Contactpersoon</span><input name="contact" required maxlength="100"></label><label class="field"><span>Telefoon</span><input name="phone" type="tel" required maxlength="30" pattern="[+0-9 ()-]{6,30}"></label><label class="field"><span>E-mailadres</span><input name="email" type="email" required maxlength="160"></label><label class="field full"><span>Projectomschrijving</span><textarea name="description" required maxlength="3000" rows="3"></textarea></label></div><p class="muted">De lead wordt centraal zichtbaar voor alle bedrijven. Opvolging blijft per bedrijf.</p>${formButtons('Lead toevoegen')}</form>`, '',true);
case'callback':{
 if(!state.leads.length)return modalShell('Nog geen leads','<p>Voeg eerst een lead toe om een terugbelafspraak te plannen.</p>',btn('Lead toevoegen','new-lead','primary'));
 const id=m.id||ui.drawer||state.leads[0].id;
 const targetCompany=state.companies.find(c=>c.id===m.companyId)||company();
 const lead=state.leads.find(l=>l.id===id),callback=lead&&m.callbackId?state.workspaces[targetCompany.id]?.[id]?.callbacks?.find(c=>c.id===m.callbackId&&!c.done):null;
 if(m.callbackId&&!callback)return modalShell('Afspraak niet beschikbaar','<p>Deze open terugbelafspraak bestaat niet meer.</p>',btn('Sluiten','close-modal'));
 const local=value=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',dateStyle:'short',timeStyle:'short'}).format(value).replace(' ','T');
 const when=callback?local(new Date(callback.dueAt)):local(new Date(Date.now()+86400000)).slice(0,10)+'T09:00';
 const assignee=callback?.assigneeId??currentUser().id,chooseCompany=isAllCallbacks()&&!m.id;
 return modalShell(callback?'Terugbelafspraak wijzigen':'Terugbellen plannen',`<form id="callback-form">
  ${chooseCompany?`<label class="field"><span>Bedrijf</span><select name="companyId" required><option value="">Kies een bedrijf</option>${state.companies.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select></label>`:m.companyId?`<p class="muted">${esc(targetCompany.name)}</p>`:''}
  ${callback?`<input type="hidden" name="leadId" value="${esc(id)}"><input type="hidden" name="callbackId" value="${esc(callback.id)}"><p>${esc(lead.title)}</p>`:`<label class="field"><span>Lead</span><select name="leadId">${workspaceLeads().map(l=>`<option value="${esc(l.id)}" ${l.id===id?'selected':''}>${esc(l.title)}</option>`).join('')}</select></label>`}
  <div class="form-grid"><label class="field"><span>Datum en tijd (Amsterdam)</span><input type="datetime-local" name="dueAt" required value="${when}"></label><label class="field"><span>Voor wie?</span><select name="assigneeId" required>${callbackAssigneeOptions(chooseCompany?null:targetCompany.id,assignee)}</select></label></div>
  <label class="field"><span>Waarover?</span><input name="description" maxlength="160" value="${esc(callback?.description)}" placeholder="Bijv. bouwplanning navragen"></label>
  ${formButtons('Afspraak opslaan')}</form>`);
}
case'call-outcome':{
 const l=state.leads.find(record=>record.id===m.id);if(!l)return '';
 return modalShell(m.callId?'Beluitkomst vastleggen':'Gesprek registreren',`<form id="call-outcome-form"><input type="hidden" name="leadId" value="${esc(l.id)}">${m.callId?`<input type="hidden" name="callId" value="${esc(m.callId)}">`:''}
  <p>${esc(effectiveLeadContact(l,work(l)).name||l.title)}</p>
  <label class="field"><span>Uitkomst</span><select name="outcome" required><option value="">Kies een uitkomst</option>${Object.entries(callOutcomeNames).map(([key,name])=>`<option value="${key}">${name}</option>`).join('')}</select></label>
  <label class="field"><span>Gesproken met</span><input name="person" maxlength="100" placeholder="Naam contactpersoon (optioneel)"></label>
  <label class="field"><span>Korte toelichting</span><textarea name="detail" maxlength="1000" rows="3"></textarea></label>${formButtons('Gesprek opslaan')}</form>`);
}
case'lead-photo':{
 const l=state.leads.find(record=>record.id===m.id),photo=l&&leadImageURL(l);if(!photo)return '';
 return modalShell('Projectimpressie',`<img class="workbook-photo-large" src="${esc(photo)}" alt="Projectimpressie ${esc(l.title)}">`,'',true);
}
case'columns':return modalShell('Kolommen van jouw bedrijf',`<p>Hernoemen wijzigt de bestaande kaarten niet. Kolommen van andere bedrijven blijven behouden.</p><form id="columns-form">${company().columns.map(c=>`<label class="field"><span>Kolomnaam</span><input name="col-${c.id}" value="${esc(c.name)}" maxlength="35" required></label>`).join('')}<label class="field"><span>Nieuwe kolom (optioneel)</span><input name="newColumn" maxlength="35" placeholder="Bijv. Wachten op informatie"></label>${formButtons('Kolommen opslaan')}</form>`);
case'new-company':return modalShell('Bedrijf toevoegen',`<form id="company-form"><label class="field"><span>Bedrijfsnaam</span><input name="name" required maxlength="120" placeholder="Naam van het bedrijf"></label><p>Het bedrijf krijgt een eigen Kanban-bord en eigen opvolging voor alle centrale leads. De globale belwachttijd geldt automatisch.</p>${formButtons('Bedrijf toevoegen')}</form>`);
case'invite':return modalShell('Een gebruiker uitnodigen',`<p>De ontvanger activeert het account via een persoonlijke link.</p><form id="invite-form">
<label class="field"><span>Volledige naam</span><input name="name" required maxlength="100" autocomplete="name"></label>
<label class="field"><span>E-mailadres</span><input name="email" type="email" required maxlength="160" autocomplete="email"></label>
${accountAccessFields('verkoper',company().id)}
<p class="muted help-text">De link is zeven dagen geldig. Je deelt de link zelf.</p>${formButtons('Uitnodigingslink maken')}</form>`,'',true);

case'edit-access':{
 const user=state.users.find(item=>item.id===m.id);
 if(!user||!isAccessOwner(currentUser())||isAccessOwner(user))return '';
 return modalShell('Toegang aanpassen',`<p><strong>${esc(user.name)}</strong></p><form id="user-access-form">
  <input type="hidden" name="userId" value="${esc(user.id)}">
  <fieldset class="field"><legend>Toegestane onderdelen</legend>
   ${accessAreas.filter(area=>!area.chiefOnly||user.role==='hoofdbeheerder').map(area=>`<div class="field"><label class="check-row"><input type="checkbox" name="section" value="${esc(area.key)}" ${hasSectionAccess(user,area.key)?'checked':''}> ${esc(area.title)}</label>${area.description?`<small>${esc(area.description)}</small>`:''}</div>`).join('')}
  </fieldset><p class="muted">De rol bepaalt welke handelingen deze gebruiker mag uitvoeren. Uitgevinkte onderdelen worden afgeschermd.</p>
  ${formButtons('Toegang opslaan')}</form>`);
}
case'source-scraper':{const s=leadSources().find(s=>s.id===m.id&&sourceProvider(s)==='bouwberichten');return s&&canManageSources()?sourceScraperHTML(s,m):modalShell('Automatisch ophalen niet beschikbaar','<p>Deze bron is verwijderd of je hebt geen toegang tot deze instellingen.</p>',btn('Sluiten','close-modal'));}
case'source-scraper-disconnect':{const s=leadSources().find(s=>s.id===m.id);return s&&canManageSources()?modalShell('Bronlogin verwijderen?','<p>Verwijder de opgeslagen bronlogin van <strong>'+esc(s.name)+'</strong>?</p><p>De dagelijkse planning stopt en ophaalopdrachten worden geannuleerd. Het opgeslagen wachtwoord wordt verwijderd. Bestaande leads, notities en afspraken blijven behouden.</p>','<div class="source-import-footer">'+btn('Annuleren','source-scraper','secondary','data-id="'+esc(s.id)+'"')+btn('Bronlogin verwijderen','confirm-disconnect-source-scraper','danger','data-id="'+esc(s.id)+'"')+'</div>'):modalShell('Bron niet gevonden','<p>Sluit dit venster om verder te gaan.</p>',btn('Sluiten','close-modal'));}
case'source-import':{const s=leadSources().find(s=>s.id===m.id);return s&&canManageSources()?sourceImportHTML(s,m):modalShell('Import niet beschikbaar','<p>Deze bron is verwijderd of je hebt geen toegang tot de importinstellingen.</p>',btn('Sluiten','close-modal'));}
case'source-import-revoke':{const s=leadSources().find(s=>s.id===m.id);return s&&canManageSources()?modalShell('Importtoken intrekken?','<p>Trek het importtoken van <strong>'+esc(s.name)+'</strong> in?</p><p>De connector kan daarna geen leads meer aanleveren met dit token. Bestaande leads, notities en afspraken blijven behouden. Om later weer te importeren moet je een nieuw token maken.</p>','<div class="source-import-footer">'+btn('Annuleren','source-import','secondary','data-id="'+esc(s.id)+'"')+btn('Token intrekken','confirm-revoke-source-import','danger','data-id="'+esc(s.id)+'"')+'</div>'):modalShell('Bron niet gevonden','<p>Sluit dit venster om verder te gaan.</p>',btn('Sluiten','close-modal'));}
case'source-config':{const s=activeSources().find(s=>s.id===m.id);if(!s)return modalShell('Bron niet gevonden','<p>Deze bron is verwijderd. Sluit dit venster en vernieuw het overzicht.</p>',btn('Sluiten','close-modal'));if(s.id==='outlook')return modalShell('Outlook: het koppelplan','<p>De toekomstige Outlook-connector matcht e-mails met leads via het e-mailadres van het contact, de organisatie en een projectkenmerk.</p><ol><li>De gebruiker geeft zelf toestemming via Microsoft OAuth.</li><li>De connector zoekt binnen de toegestane mailbox en bewaart geheimen op de server.</li><li>Voorgestelde matches worden zichtbaar ter controle; twijfelgevallen vragen een handmatige keuze.</li><li>E-mails en matches blijven bij het eigen bedrijf.</li></ol><span class="badge amber">Nog niet aangesloten · geen toegang tot je mailbox</span>',btn('Begrepen','close-modal','primary'));return sourceEditorHTML(s);}

default:return '';}}
function closeModal(){if(loggingOut||ui.modal?.type==='user-dossier'&&ui.modal.busy||ui.modal?.type==='temporary-password'&&ui.modal.busy||ui.modal?.type==='select-party-contact'&&ui.modal.selectionBusy||ui.modal?.type==='delete-lead'&&ui.modal.busy)return;const scraper=ui.modal?.type==='source-scraper'||ui.modal?.type==='source-scraper-disconnect';ui.modal=null;if(scraper&&state)render();else renderOverlay();if(lastFocus?.isConnected)lastFocus.focus();else if(ui.drawer)$('#detail-title')?.focus({preventScroll:true});}
function openModal(type,id=null,extra={}){captureLeadDraft();lastFocus=document.activeElement;const draft=type==='edit-company'?{logoDraft:companyLogoSource(state.companies.find(c=>c.id===id)),logoDirty:false,logoBusy:false,logoError:''}:{};ui.modal={type,id,...draft,...extra};renderOverlay();}
// Een modaal <dialog> staat boven alle z-indexen en blokkeert klikken erbuiten.
// Zet de meldingen daar tijdelijk in een eigen popover, ook bij geneste dialogen.
const toastRoot=document.getElementById?.('toast-root');
const toastObserver=toastRoot&&new MutationObserver(syncToastLayer);
let toastDialog=null;
function syncToastLayer(){
 if(!toastRoot)return;
 toastObserver.disconnect();
 let dialog=null;
 if(toastRoot.childElementCount){
  let active=document.activeElement;
  while(active?.shadowRoot?.activeElement)active=active.shadowRoot.activeElement;
  dialog=active?.closest('dialog:modal');
  if(!dialog&&toastDialog?.isConnected&&toastDialog.matches(':modal'))dialog=toastDialog;
  // Het openen en sluiten van dialogen in steel-workspace blijft binnen de shadow DOM.
  const scopes=[document,...Array.from(document.querySelectorAll('steel-workspace'),panel=>panel.shadowRoot)];
  for(const scope of scopes){
   if(!scope)continue;
   toastObserver.observe(scope,{subtree:true,attributes:true,attributeFilter:['open']});
   dialog??=scope.querySelector('dialog:modal');
  }
 }
 toastDialog=dialog;
 const host=dialog||document.body;
 if(toastRoot.parentNode!==host){
  host.append(toastRoot);
  if(dialog&&toastRoot.showPopover){
   toastRoot.popover='manual';
   toastRoot.showPopover();
  }else toastRoot.removeAttribute('popover');
 }
 // Een dialoog kan zijn inhoud na het laden volledig vervangen.
 if(dialog)toastObserver.observe(dialog,{childList:true});
 // Een andere lead openen zou de invoer in het huidige venster wissen.
 const busy=!!(dialog||ui.modal||ui.drawer);
 for(const link of toastRoot.querySelectorAll('[data-action="open-lead"]'))link.disabled=busy;
}
document.addEventListener('focusin',event=>{
 if(toastRoot?.childElementCount&&(event.target.shadowRoot||!toastRoot.isConnected))syncToastLayer();
},true);
toastRoot?.addEventListener('click',event=>{
 const button=event.target.closest('.toast-close');
 if(!button||!state||loggingOut)return;
 event.stopPropagation();
 const {action,id}=button.dataset;
 if(action==='dismiss-toast')transient=transient.filter(t=>t.id!==id);
 if(action==='dismiss-callback'){ui.dismissed.push(currentUser().id+':'+id);save();}
 renderToasts();
});
function renderToasts(){
 if(!toastRoot||!state)return;
 const due=callbacks().filter(c=>new Date(c.dueAt)<=Date.now()&&!ui.dismissed.includes(currentUser().id+':'+c.id)).slice(0,2);
 toastRoot.innerHTML=[...transient.slice().reverse().map(t=>`<div class="toast ${t.tone}"><span class="toast-icon">${icon(t.tone==='amber'?'clock':'check')}</span><div><strong>${t.tone==='amber'?'Let op':'Opgeslagen'}</strong><p>${esc(t.text)}</p></div><button type="button" class="toast-close" data-action="dismiss-toast" data-id="${t.id}" aria-label="Melding sluiten">${icon('close')}</button></div>`),
  ...due.map(c=>`<div class="toast callback-toast"><span class="toast-icon">${icon('bell')}</span><div><strong>Terugbelmoment voor ${esc(userName(c.assigneeId).split(' ')[0])}</strong><button type="button" class="text-link" data-action="open-lead" data-id="${c.lead.id}">${esc(c.lead.title)}</button><p>${fmt(c.dueAt)} · Gemaakt door ${esc(c.creatorName)}</p></div><button type="button" class="toast-close" data-action="dismiss-callback" data-id="${c.id}" aria-label="Terugbelmelding sluiten">${icon('close')}</button></div>`)].join('');
 syncToastLayer();
}

document.addEventListener('click',async e=>{
 if(!e.target.closest('.rail-sidebar')||e.target.closest('.profile-button'))closeRailPanel();
 const pager=e.target.closest('[data-page-to]');
 if(pager&&!pager.disabled&&!loggingOut&&state&&!pager.closest('[data-call-list]')){
  const key=pager.dataset.pageKey;
  if(!listNumbers.has(key))return;
  listNumbers.set(key,Number(pager.dataset.pageTo));
  if(ui.route==='leads')renderLeadSearchResults();else render();
  const top=Array.from(document.querySelectorAll('[data-page-key]')).find(el=>el.dataset.pageKey===key);
  focusPage(top?.closest('.list-pages')?.parentElement);
  return;
 }
 const target=e.target.closest('[data-action],[data-route]');if(!target||target.disabled||loggingOut)return;
 const a=target.dataset.action,id=target.dataset.id;
 if(a?.startsWith('navigation-')){e.preventDefault();handleNavigationAction(target);return;}if(target.matches('.kanban-card')&&Date.now()<suppressCardClickUntil){e.preventDefault();return;}
 if((leadDraft?.saving||leadDraft?.contactSelectionSaving)&&(target.closest('.workbook-drawer')||a==='open-lead'||a==='close-drawer'||target.dataset.route)){e.preventDefault();return;}
 if(target.dataset.route){e.preventDefault();if(!state)return;const fromMenu=!!target.closest('.nav-panel,.rail-project-links,.rail-trigger[data-route]');if(['leads','calls','kanban'].includes(target.dataset.route))resetFilters();navTo(target.dataset.route);if(fromMenu)$('#main')?.focus({preventScroll:true});return;}
 e.preventDefault();
 try{
  if(a==='reset-logout'){await api('/api/auth/logout',{method:'POST',body:{}});session=null;state=null;authError='';renderAuth();return;}
  if(a==='show-login'){activationToken=null;activation=null;activationInvalid=false;authError='';await initialize();return;}
  if(a==='toggle-password'){const input=document.getElementById(target.getAttribute('aria-controls'));if(!input||!target.closest('.password-field')?.contains(input))return;const visible=input.type==='password';input.type=visible?'text':'password';target.textContent=visible?'Verbergen':'Tonen';target.setAttribute('aria-pressed',String(visible));target.setAttribute('aria-label',document.querySelector(`label[for="${input.id}"]`).textContent+(visible?' verbergen':' tonen'));return;}
  if(!state)return;
  switch(a){
   case'open-notification-center':noticeCenter.showList();break;
   case'project-links':{
    const panel=document.getElementById(target.getAttribute('aria-controls'));
    panel.hidden=!panel.hidden;
    target.setAttribute('aria-expanded',String(!panel.hidden));
    break;
   }
   case'rail-panel':{
    const expanded=target.getAttribute('aria-expanded')==='true';
    closeRailPanel(expanded);
    if(!expanded)openRailPanel(target);
    break;
   }
   case'temporary-password':{const u=state.users.find(u=>u.id===id);if(!u||!canResetPassword(u))throw Error('Je kunt voor deze gebruiker geen tijdelijk wachtwoord genereren.');openModal(a,id);break;}
   case'generate-temporary-password':{
    const m=ui.modal;if(m?.type!=='temporary-password'||m.busy||m.password)break;m.busy=true;target.disabled=true;
    try{const result=await api('/api/users/temporary-password',{method:'POST',body:{userId:m.id}});if(ui.modal===m){Object.assign(m,{password:result.password,expiresAt:result.expiresAt});renderOverlay();}}
    finally{m.busy=false;if(ui.modal===m)renderOverlay();}break;
   }
   case'copy-temporary-password':{const m=ui.modal;if(m?.type!=='temporary-password'||!m.password)break;try{await navigator.clipboard.writeText(m.password);toast('Tijdelijk wachtwoord gekopieerd.');}catch{const input=$('#temporary-password-value');input?.focus();input?.select();toast('Kopieer het geselecteerde wachtwoord handmatig.','amber');}break;}
   case'toggle-nav-group':toggleNavigationGroup(target);break;
   case'menu-group':{
    if(!isNavigationAdmin(currentUser())||menuAccessBusy)break;
    const group=target.closest('#navigation-access-form fieldset');
    for(const input of group?.querySelectorAll('[data-menu-permission]')||[])input.checked=target.dataset.value==='on';
    captureMenuPermissions();break;
   }
   case'ck-company':if(isControlekamer()&&(target.dataset.companyId==='all'||controlekamerState.data?.companies.some(c=>c.id===target.dataset.companyId))){
    const companyId=target.hasAttribute('data-toggle-company')&&controlekamerState.companyId===target.dataset.companyId?'all':target.dataset.companyId;
    if(companyId!==controlekamerState.companyId){
     controlekamerState.companyId=companyId;controlekamerState.showAll=false;controlekamerState.showAllNotes=false;
     await refreshControlekamer({force:true,replay:true,target});
    }
   }break;
   case'ck-view-as':if(isControlekamer()&&!controlekamerState.saving&&controlekamerState.data?.users?.some(user=>user.id===target.dataset.userId)&&controlekamerState.userId!==target.dataset.userId){
    Object.assign(controlekamerState,{userId:target.dataset.userId,companyId:'all',section:'',type:'all',showAll:false,noteType:'all',showAllNotes:false});
    await refreshControlekamer({force:true,replay:true,target});
   }break;
   case'ck-edit-sections':if(isControlekamer()&&controlekamerState.data?.users){
    controlekamerState.editing=!controlekamerState.editing;renderControlekamerContent(target);
   }break;
   case'ck-toggle-section':if(isControlekamer())await toggleControlekamerSection(target.dataset.section,target);break;
   case'ck-save-sections':if(isControlekamer())await saveControlekamerSections(target);break;
   case'ck-section':if(isControlekamer())showControlekamerSection(target.dataset.section,target);break;
   case'ck-previous':if(isControlekamer())stepControlekamer(-1,target);break;
   case'ck-next':if(isControlekamer())stepControlekamer(1,target);break;
   case'ck-play':if(isControlekamer()&&!controlekamerMotion.matches){
    controlekamerState.playing=!controlekamerState.playing;restartControlekamerSlides();renderControlekamerContent(target);
   }break;
   case'ck-offer-tab':if(isControlekamer()&&['company','steel'].includes(target.dataset.tab)&&target.dataset.tab!==controlekamerState.offerTab){
    controlekamerState.offerTab=target.dataset.tab;
    if(controlekamerState.userId!==ui.userId&&target.dataset.tab==='steel')await refreshControlekamer({force:true,target});
    else renderControlekamerContent(target);
   }break;
   case'ck-offer-type':if(isControlekamer()&&['all','ST','DV'].includes(target.dataset.type)&&target.dataset.type!==controlekamerState.offerType){
    controlekamerState.offerType=target.dataset.type;renderControlekamerContent(target);
   }break;
   case'ck-type':if(isControlekamer()&&['all','note','status'].includes(target.dataset.type)){controlekamerState.type=target.dataset.type;controlekamerState.showAll=false;renderControlekamerContent(target);}break;
   case'ck-more':if(isControlekamer()){controlekamerState.showAll=!controlekamerState.showAll;renderControlekamerContent(target);}break;
   case'ck-note-type':if(isControlekamer()&&['all','contact','log'].includes(target.dataset.type)){controlekamerState.noteType=target.dataset.type;controlekamerState.showAllNotes=false;renderControlekamerContent(target);}break;
   case'ck-note-more':if(isControlekamer()){controlekamerState.showAllNotes=!controlekamerState.showAllNotes;renderControlekamerContent(target);}break;
   case'ck-open-offer':if(isControlekamer())openControlekamerOffer(target);break;
   case'ck-preparation':if(isControlekamer()&&canOpenRoute('nieuw')){linkedPreparation=target.dataset.id;navTo('nieuw');}break;
   case'ck-refresh':await refreshControlekamer({manual:true,target});break;
   case'ck-action':await controlekamerAction(target);break;
   case'report-view':if(!canOpenRoute('reports'))throw Error('Deze rapportage is niet ingeschakeld voor jouw account.');if(['calls','conversion'].includes(target.dataset.value)){ui.reportView=target.dataset.value;render();}break;
   case'export-call-report':exportCallReport();break;
   case'admin-open-call-report':openAdminCallReport(target.dataset.companyId||'all',target.dataset.userId||'all');break;
   case'reset-call-report':{const dates=defaultCallReportDates();Object.assign(ui,{callReportCompany:'all',callReportSeller:'all',callReportGroupBy:'day',callReportFrom:dates.from,callReportTo:dates.to});render();break;}
   case'admin-refresh':target.disabled=true;await refreshState(ui.companyId,{force:true,preserveEditing:true});break;
   case'admin-open-company':await openAdminCompany(target.dataset.companyId,target.dataset.value);break;
   case'admin-open-lead':await openAdminLead(target.dataset.companyId,id,target);break;
   case'admin-return-overview':returnAdminOverview();break;
   case'deleted-leads-reset':if(canOpenRoute('deleted-leads')){ui.deletedLeadQuery='';render();$('#deleted-lead-search')?.focus();}break;
   case'admin-reset-filters':Object.assign(ui,{adminCompany:'all',adminPeriod:'7d',adminType:'notes-status',adminActivityLimit:30,adminAttentionLimit:6});render();break;
   case'admin-more-activity':ui.adminActivityLimit=Math.min(500,ui.adminActivityLimit+30);render();break;
   case'admin-more-attention':ui.adminAttentionLimit=Math.min(500,ui.adminAttentionLimit+6);render();break;
   case'menu':setMobileMenu(!ui.mobile);break;
   case'open-lead':if((combinedWorkspace()||isAllKanban()||isAllCallbacks())&&target.dataset.companyId)await openAdminLead(target.dataset.companyId,id,target);else openLeadDrawer(id,target);break;
    case'kanban-more':showMoreKanbanCards(target);break;
   case'close-drawer':closeLeadDrawer();break;
   case'delete-lead':{if(!mayDeleteLead()||ui.drawer!==id||!state.leads.some(lead=>lead.id===id))throw Error('Alleen de hoofdbeheerder kan deze lead voor alle bedrijven verwijderen.');openModal('delete-lead',id,{companyId:ui.companyId,reason:'',error:'',busy:false});break;}
   case'confirm-delete-lead':if(ui.modal?.type==='delete-lead'&&ui.modal.id===id)await deleteLeadCompletely(ui.modal);break;
   case'select-party-contact':await selectPartyContact(id,Number(target.dataset.partyIndex),target.dataset.partyFingerprint,target.dataset.expectedContact);break;
   case'confirm-select-party-contact':if(ui.modal?.type==='select-party-contact'&&ui.modal.id===id)await saveSelectedPartyContact(ui.modal,true);break;
   case'steel-request':{if(target.disabled)break;target.disabled=true;try{const result=await api('/api/steel/action',{method:'POST',body:{company:ui.companyId,action:'request',lead:id}});toast(result.existingOffer?'Voor deze lead bestaat al een offertedossier.':'Toegevoegd aan Nieuw met de status Wachten op stukken.');}finally{target.disabled=false;}break;}
   case'save-close-lead':await saveLeadDraft({close:true});break;
   case'user-dossier':{
    openModal('user-dossier',id||ui.userId,{loading:true});const m=ui.modal;
    try{m.data=await api('/api/user-dossiers?userId='+encodeURIComponent(m.id));}catch(error){m.error=error.message;}finally{m.loading=false;if(ui.modal===m)renderOverlay();}break;
   }
   case'document-alerts':openModal('document-alerts');break;
   case'document-add':case'document-edit':case'document-cancel':case'document-delete':case'document-cancel-delete':{
    const m=ui.modal;if(m?.type!=='user-dossier'||!m.data?.canEdit||m.busy)break;
    if(a==='document-delete')m.deleteId=id;else if(a==='document-cancel-delete')m.deleteId=null;else{m.deleteId=null;m.editId=a==='document-add'?'new':a==='document-edit'?id:null;}
    m.error='';renderOverlay();break;
   }
   case'document-confirm-delete':{
    const m=ui.modal;if(m?.type!=='user-dossier'||!m.data?.canEdit||m.busy||m.deleteId!==id)break;
    m.busy=true;target.disabled=true;
    try{m.data=await api('/api/user-dossiers',{method:'POST',body:{action:'delete',id,confirmed:true}});m.deleteId=null;m.error='';await refreshState(ui.companyId,{preserveEditing:true});toast('Document verwijderd.');}
    catch(error){m.error=error.message;}finally{m.busy=false;if(ui.modal===m)render();}break;
   }
   case'close-modal':closeModal();break;
   case'role-assign':case'role-assign-all':{
    if(!canOpenRoute('roles'))break;
    navTo('roles');await rolesEditor.load();
    if(ui.route==='roles')rolesEditor.editUser(id,{allCompanies:a==='role-assign-all'});break;
   }
   case'role-preview':await openRolePreview(id);break;
   case'edit-access':if(isNavigationAdmin(currentUser())){menuAccessDraft=null;ui.menuAccessUser=id;navTo('settings');requestAnimationFrame(()=>$('#navigation-access-form')?.scrollIntoView({block:'start'}));}break;
   case'new-company':case'company-install':{
    if(!isChief()||!isNavigationAdmin(currentUser()))throw Error('Alleen de hoofdbeheerder kan bedrijven inrichten.');
    await openCompanyInstallation({id:a==='company-install'?id:null,api,refresh:()=>refreshState(ui.companyId,{force:true}),notify:toast});break;
   }
   case'demo-info':case'account':case'columns':case'invite':case'new-source':case'source-config':
    if(['new-source','source-config'].includes(a)&&!canManageSources())throw Error('Je hebt geen toegang tot deze beheeractie.');
    if(a==='columns'&&!canManage()||a==='invite'&&!canManageAccounts())throw Error('Je hebt geen beheerrol.');openModal(a,id);break;
   case'refresh-source-logbook':await refreshSourceLogbook();break;
   case'more-source-logbook':await refreshSourceLogbook({append:true});break;
   case'retry-source-import':await retrySourceImport(id,target.dataset.jobId);break;
   case'source-scraper':{if(!canManageSources())throw Error('Alleen de hoofdbeheerder kan automatisch ophalen instellen.');if(!leadSources().some(s=>s.id===id&&sourceProvider(s)==='bouwberichten'))throw Error('Automatisch ophalen is alleen beschikbaar voor Bouwberichten-bronnen.');openModal('source-scraper',id);break;}
   case'test-source-scraper':await scraperAction('source.scraper.test',id);toast('Proef met 5 projecten ingepland.');break;
   case'save-source-scraper-time':{const source=leadSources().find(source=>source.id===id);await saveScraperSchedule(id,!!source?.scraper?.scheduleEnabled,{timeOnly:true});break;}
   case'run-source-scraper':{
    const source=leadSources().find(s=>s.id===id&&sourceProvider(s)==='bouwberichten');
    if(!canManageSources()||!source)throw Error('Deze bron kan niet handmatig worden opgehaald.');
    if(ui.modal?.type==='source-scraper'&&ui.modal.id===id&&ui.modal.scraperBusy)return;
    const reason=manualScrapeBlock(source);if(reason)throw Error(reason);
    if(ui.modal?.type!=='source-scraper'||ui.modal.id!==id)openModal('source-scraper',id);
    await scraperAction('source.scraper.run',id);
    toast('De volledige filterselectie staat klaar om opgehaald te worden.');break;
   }
   case'disconnect-source-scraper':{if(!canManageSources()||!leadSources().find(s=>s.id===id)?.scraper?.configured)throw Error('Er is geen opgeslagen bronlogin om te verwijderen.');openModal('source-scraper-disconnect',id);break;}
   case'confirm-disconnect-source-scraper':{if(!canManageSources()||ui.modal?.type!=='source-scraper-disconnect'||ui.modal.id!==id)return;target.disabled=true;await mutate('source.scraper.disconnect',{id});ui.modal={type:'source-scraper',id};render();toast('Bronlogin verwijderd. Automatisch ophalen is gestopt.');break;}
   case'source-import':{if(!canManageSources())throw Error('Alleen de hoofdbeheerder kan imports instellen.');if(!leadSources().some(s=>s.id===id))throw Error('Deze bron kan geen leads importeren.');openModal('source-import',id);break;}
   case'rotate-source-import':{if(!canManageSources()||ui.modal?.type!=='source-import'||ui.modal.id!==id)return;target.disabled=true;target.setAttribute('aria-busy','true');const response=await mutate('source.import.rotate',{id}),details=response.result||{};if(!details.importToken)throw Error('Het token is gemaakt, maar kon niet worden getoond. Maak een nieuw token.');ui.modal={type:'source-import',id,importToken:details.importToken,importUrl:details.importUrl};render();toast('Importtoken gemaakt. Kopieer en bewaar het nu bij je connector.');break;}
   case'toggle-source-import':{if(!canManageSources()||ui.modal?.type!=='source-import'||ui.modal.id!==id)return;const source=leadSources().find(s=>s.id===id);if(!source?.importConfigured)throw Error('Maak eerst een importtoken.');target.disabled=true;const enabled=!source.importEnabled;await mutate('source.import.toggle',{id,enabled});render();toast(enabled?'Import hervat. Je connector kan weer leads aanleveren.':'Import gepauzeerd. Bestaande leads blijven behouden.');break;}
   case'revoke-source-import':{if(!canManageSources())throw Error('Alleen de hoofdbeheerder kan importtokens intrekken.');if(!leadSources().find(s=>s.id===id)?.importConfigured)throw Error('Er is geen importtoken om in te trekken.');openModal('source-import-revoke',id);break;}
   case'confirm-revoke-source-import':{if(!canManageSources()||ui.modal?.type!=='source-import-revoke'||ui.modal.id!==id)return;target.disabled=true;await mutate('source.import.revoke',{id});ui.modal={type:'source-import',id};render();toast('Importtoken ingetrokken. De connector kan niet meer importeren.');break;}
   case'copy-import-url':case'copy-import-token':{if(!canManageSources()||ui.modal?.type!=='source-import')return;const field=$(a==='copy-import-token'?'#source-import-token':'#source-import-url');if(!field?.value)return;field.focus();field.select();try{await navigator.clipboard.writeText(field.value);toast(a==='copy-import-token'?'Importtoken gekopieerd. Bewaar het veilig bij je connector.':'Importadres gekopieerd.');}catch{toast('Het veld is geselecteerd. Kopieer de tekst met Ctrl+C.','amber');}break;}
   case'new-source-filter':{if(!canManageSources())throw Error('Alleen de hoofdbeheerder kan bronnen toevoegen.');const source=leadSources().find(s=>s.id===id&&sourceProvider(s)==='bouwberichten');if(!source)throw Error('Deze Bouwbron is niet beschikbaar.');openModal('new-source',null,{sourceDraft:{provider:'bouwberichten',name:'',filterUrl:source.filterUrl||'',url:source.url||'https://portal.bouwberichten.nl/projecten'}});break;}
   case'delete-source':{if(!canManageSources())throw Error('Alleen de hoofdbeheerder kan bronnen verwijderen.');if(!activeSources().some(s=>s.id===id))throw Error('Deze bron is al verwijderd.');openModal('delete-source',id);break;}
   case'confirm-delete-source':{if(!canManageSources()||ui.modal?.type!=='delete-source'||ui.modal.id!==id)return;target.disabled=true;await mutate('source.delete',{id});if(!state.leads.some(l=>leadMatchesSource(l,id))){if(ui.source===id)ui.source='all';if(ui.reportSource===id)ui.reportSource='all';}ui.modal=null;render();toast('Bron verwijderd. Bestaande leads en opvolging blijven behouden.');break;}
   case'edit-company':{const c=state.companies.find(item=>item.id===id);if(!c||!canManage()||!isChief()&&c.id!==currentUser().companyId&&!can(currentUser(),'admin.companies',c.id))throw Error('Je kunt dit bedrijf niet bewerken.');if(isChief()&&isNavigationAdmin(currentUser()))await openCompanyInstallation({id,api,refresh:()=>refreshState(ui.companyId,{force:true}),notify:toast});else openModal(a,id);break;}
   case'delete-company':{if(!isChief())throw Error('Alleen de hoofdbeheerder kan bedrijven verwijderen.');if(!state.companies.some(c=>c.id===id))throw Error('Dit bedrijf is al verwijderd.');if(companyUsers(id).length)throw Error('Koppel eerst alle gebruikers aan een ander bedrijf.');openModal(a,id);break;}
   case'confirm-delete-company':{if(!isChief()||ui.modal?.type!=='delete-company'||ui.modal.id!==id)return;const wasActive=ui.companyId===id;target.disabled=true;target.setAttribute('aria-busy','true');await mutate('company.delete',{companyId:id,confirmed:true});ui.modal=null;ui.drawer=null;leadDraft=null;leadReturn=null;if(wasActive)resetFilters();if(ui.adminCompany===id)ui.adminCompany='all';ui.adminReturn=null;render();toast('Bedrijf verwijderd. Eerdere activiteit en rapportages blijven bewaard.');break;}
   case'company-terms':void openCompanyTerms();break;case'remove-company-logo':if(ui.modal?.type==='edit-company'){ui.modal.logoDraft=null;ui.modal.logoDirty=true;ui.modal.logoError='';const fileInput=$('[data-company-logo]');if(fileInput)fileInput.value='';updateCompanyLogoPreview();}break;case'new-lead':openModal(a,null,{status:target.dataset.status});break;
   case'callback':openModal('callback',id);break;
   case'edit-callback':openModal('callback',target.dataset.leadId,{callbackId:id,companyId:target.dataset.companyId});break;
   case'lead-photo':openModal('lead-photo',id);break;
   case'call-outcome':openModal('call-outcome',id,{callId:target.dataset.callId});break;
   case'copy-lead-phone':{
    const lead=state.leads.find(l=>l.id===id),chosen=lead?effectiveLeadContact(lead,work(lead)):null;if(!chosen||!leadPhone(chosen)||!eligible(lead).allowed)return;
    await navigator.clipboard.writeText(chosen.phone);toast('Telefoonnummer gekopieerd.');break;
   }
   case'switch-company':await switchCompany(id);break;
   case'reset-filters':resetFilters();render();break;
   case'sort-project-date':{
    const direction=target.dataset.value;
    if(!Object.hasOwn(leadSortColumns,id)||!['asc','desc'].includes(direction))return;
    listNumbers.clear();ui.projectDateSort={field:id,direction};
    const table=$('[data-lead-search-results] .table-wrap'),left=table?.scrollLeft||0;
    const x=scrollX,y=scrollY;
    renderLeadSearchResults();
    const refreshed=$('[data-lead-search-results] .table-wrap');if(refreshed)refreshed.scrollLeft=left;
    document.getElementById('sort-'+id+'-'+direction)?.focus({preventScroll:true});
    window.scrollTo(x,y);break;
   }
   case'dash-filter':resetFilters();if(target.dataset.value==='available')ui.availability='available';if(target.dataset.value==='me')ui.owner='me';render();break;
   case'feed-filter':listNumbers.delete('feed');ui.feedFilter=target.dataset.value;render();break;
   case'go-settings':navTo('settings');break;
   case'complete-callback':await mutate('callback.complete',{leadId:target.dataset.leadId,callbackId:id},target.dataset.companyId);render();toast('Terugbelafspraak afgehandeld.');break;
   case'register-call':case'call-link':{
    const lead=state.leads.find(l=>l.id===id),phone=target.getAttribute('href'),numbers=lead?[lead,effectiveLeadContact(lead,work(lead)),{phone:contactPhoneNumber(work(lead))},...(Array.isArray(lead.projectDetails?.parties)?lead.projectDetails.parties:[])].map(leadPhone).filter(Boolean):[];
    if(!numbers.length||a==='call-link'&&!numbers.some(number=>phone==='tel:'+number))throw Error('Er is geen geldig telefoonnummer beschikbaar voor deze lead.');
    if(target.getAttribute('aria-busy')==='true')return;target.setAttribute('aria-busy','true');await mutate('call.record',{leadId:id});render();toast('Belmoment geregistreerd.');if(a==='call-link')location.href=phone;break;
   }
   case'rotate-invite':{target.disabled=true;const response=await mutate('invitation.rotate',{invitationId:id});render();showInviteLink(response);break;}
   case'delete-invite':{const invitation=state.invitations.find(i=>i.id===id);if(!invitation||!canManageInvitation(invitation))throw Error('Je kunt deze uitnodiging niet verwijderen.');openModal('delete-invite',id);break;}
   case'delete-user':if(canDeleteUser(state.users.find(u=>u.id===id)))openModal('delete-user',id);break;
   case'confirm-delete-user':{
    if(ui.modal?.type!=='delete-user'||ui.modal.id!==id)return;
    target.disabled=true;
    try{await mutate('user.delete',{userId:id,confirmed:true});ui.modal=null;render();toast('Gebruiker verwijderd.');}
    finally{target.disabled=false;}
    break;
   }
   case'confirm-delete-invite':{if(ui.modal?.type!=='delete-invite'||ui.modal.id!==id)return;target.disabled=true;await mutate('invitation.delete',{invitationId:id});ui.modal=null;render();toast('Uitnodiging verwijderd. Bestaande gebruikersaccounts blijven behouden.');break;}
   case'revoke-invite':target.disabled=true;await mutate('invitation.revoke',{invitationId:id});render();toast('Uitnodiging ingetrokken. De link werkt niet meer.');break;
   case'copy-invite':{
    const field=$('#invite-link');field?.focus();field?.select();
    try{await navigator.clipboard.writeText(ui.modal.inviteUrl);toast('Uitnodigingslink gekopieerd. Deel hem met de ontvanger.');}catch{toast('Selecteer de link en kopieer hem met Ctrl+C.','amber');}break;
   }
   case'logout':await logout();break;
   case'export':exportLeads();break;
   case'export-report':exportReport();break;
   case'reset-report':Object.assign(ui,{reportCompany:'current',reportSeller:'all',reportSource:'all',reportFrom:'',reportTo:''});render();break;
  }
 }catch(error){if(loggingOut)return;if(target.isConnected){target.disabled=false;target.removeAttribute('aria-busy');}if(state)toast(error.message||'De actie is niet gelukt.','amber');else{authError=error.message;renderAuth();}}
});
document.addEventListener('change',async e=>{
 if(loggingOut)return;const el=e.target;const activationForm=el.closest('#activation-form,#password-change-form');if(activationForm){updateActivationPasswordFeedback(activationForm,{editedField:el.name});return;}if(!state)return;
 if(el.name?.startsWith('recipient-')&&el.form?.id==='document-rules-form'){
  const group=el.closest('details');
  if(group)group.querySelector('summary').textContent=[...group.querySelectorAll('input:checked')].map(i=>i.parentElement.textContent.trim()).join(', ')||'Geen ontvangers';
  return;
 }
 if(el.hasAttribute('data-menu-user')){if(!isNavigationAdmin(currentUser()))return;captureMenuPermissions();if(menuAccessDraft?.dirty&&!confirm('Je hebt niet-opgeslagen toegangsinstellingen. Wil je deze verlaten?')){el.value=menuAccessDraft.userId;return;}ui.menuAccessUser=el.value;menuAccessDraft=null;renderNavigationSettings();return;}
 if(el.hasAttribute('data-menu-permission')){captureMenuPermissions();return;}
 if(el.hasAttribute('data-callback-company')){if(!isChief()||!isAllCallbacks())return;if(el.value==='all'||state.companies.some(c=>c.id===el.value)){listNumbers.delete('callbacks');ui.callbackCompany=el.value;render();$('[data-callback-company]')?.focus();}return;}
 if(el.hasAttribute('data-admin-filter')){if(!canOpenRoute('all-companies'))return;const key=el.dataset.adminFilter,field={company:'adminCompany',period:'adminPeriod',type:'adminType'}[key];if(field){ui[field]=el.value;ui.adminActivityLimit=30;render();$('[data-admin-filter="'+key+'"]')?.focus();}return;}
 if(el.hasAttribute('data-admin-calls-period')){if(!canOpenRoute('all-companies'))return;if(['today','week'].includes(el.value)){ui.adminCallsPeriod=el.value;render();$('[data-admin-calls-period]')?.focus();}return;}
 if(el.hasAttribute('data-call-report-filter')){if(!canOpenRoute('reports'))return;const key=el.dataset.callReportFilter,field={company:'callReportCompany',seller:'callReportSeller',groupBy:'callReportGroupBy',from:'callReportFrom',to:'callReportTo'}[key];if(field){ui[field]=el.value;if(key==='company')ui.callReportSeller='all';render();$('[data-call-report-filter="'+key+'"]')?.focus();}return;}
 if(el.dataset.field==='query')return;
 if(isAllCallbacks()&&ui.modal?.type==='callback'&&el.matches('#callback-form [name="companyId"]')){
  const assignee=el.form.elements.assigneeId;
  assignee.innerHTML=callbackAssigneeOptions(el.value,assignee.value);return;
 }
 if(el.hasAttribute('data-logbook-filter')){if(!canOpenRoute('logbook'))return;const key=el.dataset.logbookFilter;if(['status','source'].includes(key)){sourceLogbook[key]=el.value;sourceLogbook.entries=[];sourceLogbook.total=0;sourceLogbook.hasMore=false;await refreshSourceLogbook();}return;}
 if(el.hasAttribute('data-scraper-schedule')){await saveScraperSchedule(el.dataset.scraperSchedule,el.checked);return;}
 if(el.hasAttribute('data-scraper-time')){editScraperScheduleTime(el);return;}
 if(el.hasAttribute('data-source-provider')){const form=el.closest('form'),bouw=el.value==='bouwberichten',fields=form.querySelector('[data-bouw-filter-fields]'),filter=form.querySelector('[name="filterUrl"]'),name=form.querySelector('[name="name"]'),url=form.querySelector('[name="url"]');fields.hidden=!bouw;filter.disabled=!bouw;name.placeholder=bouw?'Bouwberichten – Gegund vanaf 01-01-2026':'Bijv. Woningcorporaties';if(bouw&&!url.value.trim())url.value='https://portal.bouwberichten.nl/projecten';return;}
 if(el.hasAttribute('data-duration-unit')){changeCooldownUnit(el);return;}

 if(el.hasAttribute('data-company-logo')){
  const m=ui.modal,file=el.files?.[0];if(m?.type!=='edit-company'||!file)return;
  m.logoBusy=true;m.logoError='';updateCompanyLogoPreview();
  try{const logo=await prepareCompanyLogo(file);if(ui.modal===m){m.logoDraft=logo;m.logoDirty=true;}}
  catch(error){if(ui.modal===m)m.logoError=error.message||'Het logo kon niet worden voorbereid.';}
  finally{if(ui.modal===m){m.logoBusy=false;updateCompanyLogoPreview();}}
  return;
 }
 try{
  if(el.dataset.field){listNumbers.clear();const f=el.dataset.field;if(f==='company'){if(isAdminOverview())await openAdminCompany(el.value,'kanban');else await switchCompany(el.value);return;}else if(f==='available-check')ui.availability=el.checked?'available':'all';else if(f!=='query')ui[f]=el.value;if(f==='reportCompany')ui.reportSeller='all';render();if(['constructionFrom','constructionTo','deliveryFrom','deliveryTo'].includes(f))document.getElementById(el.id)?.focus();}
  if(el.dataset.work){const field=el.dataset.work;if(el.closest('.workbook-drawer')&&ui.drawer===el.dataset.id){if(el.isConnected&&!leadDraft?.saving){const draft=getLeadDraft();draftLeadField(draft,field,el.type==='checkbox'?el.checked:field==='ownerId'?el.value||null:el.value);draft.error='';updateLeadSaveUI();}return;}el.disabled=true;await mutate('workspace.update',{leadId:el.dataset.id,field,value:el.type==='checkbox'?el.checked:el.value||null});render();$('[data-work="'+field+'"]')?.focus();}
 }catch(error){if(state){render();toast(error.message,'amber');}}
});
let searchTimer;
function updateLeadSearch(e){
 const input=e.target;if(!state||input.dataset.field!=='query')return;
 listNumbers.clear();ui.query=input.value;clearTimeout(searchTimer);if(e.isComposing)return;
 searchTimer=setTimeout(()=>{if(input.isConnected&&input===$('#lead-search')&&!ui.modal&&!ui.drawer)renderLeadSearchResults();},180);
}
document.addEventListener('input',e=>{if(loggingOut)return;const activationForm=e.target.closest('#activation-form,#password-change-form');if(activationForm)updateActivationPasswordFeedback(activationForm,{editedField:e.target.name});updateLeadSearch(e);updateDeletedLeadSearch(e);if(state&&ui.drawer&&e.target.isConnected&&leadContactFields.includes(e.target.dataset.work)&&e.target.closest('.workbook-drawer')?.dataset.drawerId===ui.drawer&&!leadDraft?.saving){const draft=getLeadDraft();draftLeadField(draft,e.target.dataset.work,e.target.value);draft.error='';updateLeadSaveUI();}if(e.target.hasAttribute('data-scraper-time'))editScraperScheduleTime(e.target);if(state&&ui.drawer&&e.target.isConnected&&e.target.matches('#note-form textarea[name="text"]')&&!leadDraft?.saving)draftLeadNote(getLeadDraft(),e.target.value);});
document.addEventListener('compositionend',updateLeadSearch);
document.addEventListener('compositionend',updateDeletedLeadSearch);
document.addEventListener('toggle',event=>{
 const target=event.target;if(!state||!target.isConnected)return;
 if(isAdminOverview()&&target.matches?.('.admin-company-details'))ui.adminCompanyDetails=target.open;
},true);
document.addEventListener('keydown',event=>{
 const panel=event.target.closest?.('.nav-panel:popover-open');
 if(panel&&['ArrowUp','ArrowDown'].includes(event.key)){
  event.preventDefault();
  const links=[...panel.querySelectorAll('.nav-item')];
  const index=links.indexOf(document.activeElement);
  const step=event.key==='ArrowDown'?1:-1;
  links[(index+step+links.length)%links.length]?.focus();
  return;
 }
 const tab=event.target.closest?.('[data-action="ck-offer-tab"]');
 if(!tab||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
 event.preventDefault();
 const tabs=[...tab.parentElement.querySelectorAll('button')];
 const destination=event.key==='Home'?tabs[0]:event.key==='End'?tabs.at(-1):tabs.find(button=>button!==tab);
 destination?.focus();
 destination?.click();
});
document.addEventListener('paste',e=>{
 const input=e.target,form=input.closest('#activation-form,#password-change-form');if(!form||!['password','passwordConfirm'].includes(input.name)||!e.clipboardData||authBusy)return;
 const text=e.clipboardData.getData('text'),start=input.selectionStart??input.value.length,end=input.selectionEnd??start,value=input.value.slice(0,start)+text+input.value.slice(end);
 // Keep an oversized paste visible for correction instead of silently changing the chosen password.
 if(value.length>256){e.preventDefault();input.value=value;input.setSelectionRange(start+text.length,start+text.length);updateActivationPasswordFeedback(form,{editedField:input.name});}
});
document.addEventListener('invalid',e=>{const form=e.target.closest('#activation-form,#password-change-form');if(form)updateActivationPasswordFeedback(form,{submitted:true});},true);
document.addEventListener('submit',async e=>{
 if(e.target.closest?.('[data-notification-rules]'))return;
 e.preventDefault();if(loggingOut)return;const form=e.target;
 if(['navigation-order-form','navigation-access-form'].includes(form.id)){await saveNavigationSettings(form);return;}
 if(form.id==='user-document-form'){
  const m=ui.modal;if(m?.type!=='user-dossier'||!m.data?.canEdit||m.busy)return;
  const data=new FormData(form),submit=form.querySelector('[type="submit"]');
  m.busy=true;submit.disabled=true;
  try{const file=data.get('file'),payload={action:m.editId==='new'?'add':'update',userId:m.id,id:m.editId,label:data.get('label'),expiresOn:data.get('expiresOn')};if(file?.size)Object.assign(payload,await encodeDocument(file));
   m.data=await api('/api/user-dossiers',{method:'POST',body:payload});m.editId=null;m.error='';
   await refreshState(ui.companyId,{preserveEditing:true});toast('Document opgeslagen.');if(ui.modal===m)render();
  }catch(error){if(ui.modal===m)toast(error.message,'amber');}finally{m.busy=false;if(submit.isConnected)submit.disabled=false;}return;
 }
 if(form.id==='document-rules-form'){
  const data=new FormData(form),rules=Object.fromEntries(Object.keys(state.documentRules).map(role=>[role,{days:Number(data.get('days-'+role)),recipients:data.getAll('recipient-'+role)}]));
  rules.beheerder.companyId=data.get('globalCompanyId')||null;
  const submit=form.querySelector('[type="submit"]');if(submit.disabled)return;submit.disabled=true;
  try{await api('/api/user-dossier-settings',{method:'POST',body:{rules}});await refreshState(ui.companyId,{force:true});toast('Meldingsinstellingen opgeslagen.');}catch(error){toast(error.message,'amber');}finally{if(submit.isConnected)submit.disabled=false;}return;
 }
 const data=Object.fromEntries(new FormData(form));
 if(form.getAttribute('id')==='password-change-form'){
  if(authBusy)return;
  if(!updateActivationPasswordFeedback(form,{submitted:true}))return;
  authBusy=true;const submit=form.querySelector('[type="submit"]');submit.disabled=true;
  try{session=await api('/api/auth/change-password',{method:'POST',body:{password:data.password,passwordConfirm:data.passwordConfirm}});authError='';authBusy=false;ui.companyId=session.user.companyId;await refreshState(ui.companyId,{force:true});}
  catch(error){authError=error.message;authBusy=false;renderAuth();}
  finally{delete data.password;delete data.passwordConfirm;}return;
 }
 if(form.getAttribute('id')==='login-form'||form.getAttribute('id')==='activation-form'){try{await authenticate(form,data);}catch(error){authError=error.message;renderAuth();}return;}
 if(!state)return;
 if(form.getAttribute('id')==='note-form'&&ui.drawer){await saveLeadDraft();return;}
 if(form.getAttribute('id')==='source-scraper-form'){try{await connectSourceScraper(form,data);}catch(error){if(state)toast(error.message||'Verbinden is niet gelukt.','amber');}return;}
 const submit=form.querySelector('[type="submit"]');if(submit?.disabled)return;if(submit)submit.disabled=true;
 const modalType=ui.modal?.type;
 try{
  let response;
  switch(form.getAttribute('id')){
   case'note-form':if(!data.text.trim())throw Error('Schrijf eerst een notitie.');response=await mutate('note.add',{leadId:data.leadId,text:data.text.trim()});break;
   case'lead-form':{
    const oldIds=new Set(state.leads.map(l=>l.id));response=await mutate('lead.create',{...data,status:ui.modal?.status});ui.drawer=response.result?.leadId||response.result?.lead?.id||state.leads.find(l=>!oldIds.has(l.id))?.id||null;break;
   }
   case'callback-form':response=await mutate(data.callbackId?'callback.update':'callback.add',{leadId:data.leadId,dueAt:amsterdamToISO(data.dueAt),assigneeId:data.assigneeId,description:data.description||'',...data.callbackId&&{callbackId:data.callbackId}},data.companyId||ui.modal?.companyId);break;
   case'call-outcome-form':response=await mutate('call.record',{leadId:data.leadId,outcome:data.outcome,person:data.person,detail:data.detail,...data.callId&&{callId:data.callId}});break;
   case'columns-form':response=await mutate('columns.update',{columns:company().columns.map(c=>({id:c.id,name:data['col-'+c.id].trim()})),newColumn:data.newColumn.trim()});break;
   case'company-form':response=await mutate('company.create',{name:data.name.trim()});break;case'company-edit-form':{const m=ui.modal;if(m?.logoBusy)throw Error('Wacht tot het logo is voorbereid.');const payload={companyId:data.companyId,name:data.name.trim()};if(m?.logoDirty)payload.logoDataUrl=m.logoDraft;response=await mutate('company.update',payload);break;}
   case'invite-form':response=await mutate('invitation.create',{...data,allCompanies:data.allCompanies==='true',central:true});break;
   case'user-access-form':{
    const sections=Object.fromEntries([...form.querySelectorAll('input[name="section"]')].map(input=>[input.value,input.checked]));
    response=await mutate('user.access',{userId:data.userId,sections});break;
   }
   case'source-form':response=await mutate(data.id?'source.update':'source.create',{...(data.id?{id:data.id}:{}),name:data.name.trim(),provider:data.provider==='bouwberichten'?'bouwberichten':'generic',filterUrl:data.provider==='bouwberichten'?String(data.filterUrl||'').trim():'',url:data.url.trim(),username:data.username.trim()});break;
   case'cooldown-form':{const hours=Number(data.duration)*(data.unit==='days'?24:1),wholeHours=Math.round(hours);if(!['hours','days'].includes(data.unit)||data.duration.trim()===''||!Number.isFinite(hours)||hours<0||hours>8760||Math.abs(hours-wholeHours)>1e-8)throw Error('Kies een wachttijd van 0 tot 365 dagen, die overeenkomt met een heel aantal uren.');response=await mutate('settings.update',{cooldownHours:wholeHours,cooldownUnit:data.unit});break;}
   default:return;
  }
  ui.modal=null;render();
  if(modalType==='invite')showInviteLink(response);else toast(['source-config','new-source'].includes(modalType)?'Bron opgeslagen. De importinstellingen blijven per bron gescheiden.':form.getAttribute('id')==='note-form'?'Notitie opgeslagen en gedeeld met je bedrijf.':'Je wijziging is opgeslagen.');
 }catch(error){if(submit?.isConnected)submit.disabled=false;if(state)toast(error.message||'Opslaan is niet gelukt.','amber');}
});

// Interpret datetime-local explicitly in Amsterdam, independent of the browser timezone.
function amsterdamToISO(value){const [date,time]=value.split('T'),[y,m,d]=date.split('-').map(Number),[h,minute]=time.split(':').map(Number);const wall=Date.UTC(y,m-1,d,h,minute);let target=wall;for(let i=0;i<3;i++){const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(target));const actual=Date.parse(parts.replace(' ','T')+'Z');target+=wall-actual;}const result=new Date(target).toISOString();const verify=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(target)).replace(' ','T');if(verify!==value)throw Error('Dit tijdstip bestaat niet door de overgang naar zomertijd. Kies een ander tijdstip.');return result;}
let dragged=null,suppressCardClickUntil=0;
document.addEventListener('dragstart',e=>{
 const card=e.target.closest('.kanban-card[data-lead]');if(!card)return;
 suppressCardClickUntil=Infinity;
 dragged={leadId:card.dataset.lead,companyId:card.dataset.companyId||ui.companyId};
 e.dataTransfer.setData('text/plain',dragged.leadId);e.dataTransfer.effectAllowed='move';
});
document.addEventListener('dragover',e=>{
 const col=e.target.closest('[data-column]');if(col&&dragged&&col.dataset.companyId===dragged.companyId){e.preventDefault();col.dataset.dragOver='true';}
});
document.addEventListener('dragleave',e=>{
 const col=e.target.closest('[data-column]');if(col&&!col.contains(e.relatedTarget))delete col.dataset.dragOver;
});
document.addEventListener('drop',async e=>{
 const col=e.target.closest('[data-column]');if(!col||!dragged||col.dataset.companyId!==dragged.companyId)return;
 e.preventDefault();
 const {leadId,companyId}=dragged;suppressCardClickUntil=Date.now()+250;dragged=null;
 try{await mutate('workspace.update',{leadId,field:'status',value:col.dataset.column},companyId);render();}
 catch(error){if(state){render();toast(error.message,'amber');}}
});
document.addEventListener('dragend',()=>{suppressCardClickUntil=Date.now()+250;dragged=null;document.querySelectorAll('[data-drag-over]').forEach(e=>delete e.dataset.dragOver);});
document.addEventListener('keydown',e=>{const card=e.target.closest('.kanban-card[role=button]');if(card&&e.target===card&&(e.key==='Enter'||e.key===' ')){e.preventDefault();card.click();return;}if(e.key==='Escape'){if(closeRailPanel(true)){e.preventDefault();return;}if(ui.modal)closeModal();else if(ui.drawer)closeLeadDrawer();else if(ui.mobile)setMobileMenu(false);}if(e.key==='Tab'&&(ui.modal||ui.drawer)){const root=$('.modal')||$('.detail-drawer'),items=[...root.querySelectorAll('a[href],button:not([disabled]),input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea'),...document.querySelectorAll('#toast-root .toast-close')].filter(x=>x.offsetParent!==null),first=items[0],last=items.at(-1);if(!items.length){e.preventDefault();return;}if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});
window.addEventListener('hashchange',()=>{if(loggingOut)return;const route=requestedRoute();if(!route||route!==ui.route){if(ui.route==='notifications'&&!notificationRules.mayLeave()){location.hash=ui.route;return;}closeRailPanel();adminNavigationVersion++;ui.route=route??'dashboard';ui.kanbanScoped=false;ui.drawer=null;ui.modal=null;ui.mobile=false;render();}});
window.addEventListener('pageshow',event=>{
 if(!event.persisted)return;
 loggingOut=false;authGeneration++;refreshVersion++;session=null;state=null;ui.modal=null;ui.drawer=null;leadDraft=null;leadReturn=null;transient=[];
 renderAuth();void initialize();
});

function csv(name,rows){if(!may('leads.export',company().id))throw Error('Je mag deze gegevens niet exporteren.');const cell=v=>{let value=String(v??'');if(/^[=+\-@\t\r]/.test(value))value="'"+value;return '"'+value.replace(/"/g,'""')+'"';};const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);toast('Je export is klaargezet als CSV-bestand.');}
function exportLeads(){csv(`bouwberichten-${ui.route==='calls'?'bellijst':'leads'}.csv`,[['Project','Organisatie','Plaats','Start bouw','Oplevering','Bron','Contact','Telefoon','E-mail','Status','Prioriteit','Verkoper','Toezegging','Klaar voor calculatie','Nu belbaar'],...filteredLeads().map(l=>{const w=work(l);return[l.title,l.organization,l.city,l.projectDetails?.scheduleStart||'',l.projectDetails?.scheduleEnd||'',leadSourceIds(l).map(sourceName).join(' · '),l.contact,l.phone,l.email,statusName(w.status),priorityNames[w.priority],userName(w.ownerId),w.commitment?'Ja':'Nee',w.calculation?'Ja':'Nee',eligible(l).allowed?'Ja':'Nee'];})]);}
function exportReport(){const cid=isChief()?(ui.reportCompany==='current'?company().id:ui.reportCompany):company().id;const rows=reportRows(state,{companyId:cid,sellerId:ui.reportSeller,source:ui.reportSource,from:ui.reportFrom,to:ui.reportTo});csv('bouwberichten-conversierapport.csv',[['Bedrijf','Verkoper','Bron','Toegewezen leads','Gebeld','Toezeggingen','Calculaties','Conversie (%)'],...rows.map(r=>[r.companyName,r.sellerName,reportSourceLabel(r),r.total,r.contacted,r.commitments,r.calculations,Math.round(r.conversion)])]);}
initialize();
setInterval(tickControlekamer,1000);
// Herlees de rechten van actieve sessies. Een geopend concept blijft staan
// zolang de gebruiker toegang heeft en de rechten niet zijn gewijzigd.
let checkingWorkspace=false;
async function updateOpenSession(fast){
 if(document.hidden||loggingOut||!session?.authenticated||!state||session.passwordChangeRequired||isControlekamer())return;
 if(fast&&ui.modal?.type!=='source-scraper')return;
 const checkWorkspace=!fast&&['projects','uren'].includes(ui.route);
 if(checkWorkspace&&checkingWorkspace)return;
 if(checkWorkspace)checkingWorkspace=true;
 try{
  const revision=state.roleAdmin?.revision;
  await refreshState(ui.companyId,{preserveEditing:true,renderPage:!fast&&ui.route!=='roles',checkWorkspace});
  if(ui.route==='roles'&&revision!==state?.roleAdmin?.revision&&!rolesEditor.isEditing()&&canOpenRoute('roles'))await rolesEditor.load();
 }catch(error){if(error.status===401)return;}
 finally{if(checkWorkspace)checkingWorkspace=false;}
}
setInterval(()=>updateOpenSession(false),30000);
setInterval(()=>updateOpenSession(true),10000);


document.addEventListener('click',async event=>{
 const open=event.target.closest('[data-attention-open]'),ack=event.target.closest('[data-attention-ack]');
 if(open){linkedPreparation=open.dataset.attentionOpen;navTo('nieuw');return;}
 if(!ack||ack.disabled)return;ack.disabled=true;
 try{
  await api('/api/steel/action',{method:'POST',body:{action:'preparationAcknowledge',id:ack.dataset.attentionId,actionType:ack.dataset.attentionAck}});
  const section=ack.closest('[data-attention-dialog]');
  if(section){section.querySelector('[data-attention-status]').textContent=ack.dataset.attentionAck==='seen'?'Aanvraag als gezien gemarkeerd.':'Controle vastgelegd. Over zeven dagen volgt de volgende controle zolang de stukken ontbreken.';ack.remove();}
  if(isControlekamer())await refreshControlekamer({force:true});
  else await refreshState(ui.companyId,{force:true});
 }
 catch(error){const status=document.querySelector('[data-attention-status]');if(status)status.textContent=error.message;ack.disabled=false;}
});
