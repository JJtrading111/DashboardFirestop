import {listPage,pageControls,focusPage} from './list-pages.mjs';
import {timelinePanel,bindTimeline,leadFacts,leadHeader,outcomeButtons,bindImages,popupDate,distance} from './lead-call-popup.mjs';
import {chooseCommitmentCustomer} from './call-list-commitment.mjs';
import {callCategories,defaultCallOrder} from './call-list-rules.mjs';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const outcomes={'unanswered':'Niet opgenomen',reached:'Gesproken',offer:'Offerte maken',commitment:'Toezegging voor offerte','no-interest':'Geen interesse','do-not-call':'Niet meer bellen'};
const date=(value,dateOnly=false)=>value?new Intl.DateTimeFormat('nl-NL',{timeZone:dateOnly?'UTC':'Europe/Amsterdam',day:'numeric',month:'short',year:'numeric',...(!dateOnly?{hour:'2-digit',minute:'2-digit'}:{})}).format(new Date(dateOnly?value+'T12:00:00Z':value)):'Zelf uitzoeken';
function stylesheet(){if(!document.querySelector('link[data-call-list-style]')){const link=document.createElement('link');link.rel='stylesheet';link.href='/call-list.css';link.dataset.callListStyle='';document.head.append(link);}}
const matrix=(companies,values,config=null)=>`<div class="cl-scroll"><table class="cl-matrix"><thead><tr><th>Bedrijf</th>${defaultCallOrder.map(k=>'<th>'+esc(callCategories[k])+'</th>').join('')}</tr></thead><tbody>${companies.map(c=>`<tr><th scope="row">${esc(c.name)}<br><button type="button" class="cl-text" data-cl-company="${esc(c.id)}">Alles aan / uit</button></th>${defaultCallOrder.map(k=>`<td><input type="checkbox" name="${esc(c.id)}:${k}" data-company="${esc(c.id)}" data-category="${k}" aria-label="${esc(c.name+' — '+callCategories[k])}" ${values?.[c.id]?.[k]!==false?'checked':''} ${config&&(config.enabled[k]===false||config.companies?.[c.id]?.[k]===false)?'disabled':''}></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
function readMatrix(form){const result={};for(const input of form.querySelectorAll('input[data-company]')){(result[input.dataset.company]??={})[input.dataset.category]=input.checked;}return result;}
function toggleCompany(event,root){const button=event.target.closest('[data-cl-company]');if(!button)return;const inputs=[...root.querySelectorAll('input[data-company]')].filter(i=>i.dataset.company===button.dataset.clCompany&&!i.disabled),checked=!inputs.every(i=>i.checked);for(const input of inputs)input.checked=checked;}
const safeWebsite=value=>{try{const url=new URL(value);return ['http:','https:'].includes(url.protocol)&&!url.username&&!url.password?url.href:'';}catch{return '';}};
const leadDate=value=>value&&Number.isFinite(Date.parse(value))?date(value,/^\d{4}-\d{2}-\d{2}$/.test(value)):'';
const factsHTML=rows=>'<dl class="cl-lead-facts">'+rows.filter(([,value])=>value!==undefined&&value!==null&&value!=='').map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>';
function contactHTML(contact){
  const phone=String(contact.phone||'').replace(/[^+\d]/g,''),website=safeWebsite(contact.website);
  return '<article class="cl-lead-contact">'+(contact.role?'<small>'+esc(contact.role)+'</small>':'')+'<strong>'+esc(contact.name||'Contactpersoon')+'</strong>'+(contact.contact?'<p>'+esc(contact.contact)+'</p>':'')+'<div class="cl-contact">'+(phone?'<a href="tel:'+esc(phone)+'">'+esc(contact.phone)+'</a>':'')+(contact.email?'<a href="mailto:'+esc(encodeURIComponent(contact.email).replace(/%40/g,'@'))+'">'+esc(contact.email)+'</a>':'')+(website?'<a href="'+esc(website)+'" target="_blank" rel="noopener noreferrer">Website</a>':'')+'</div></article>';
}
const contactFromItem=item=>({companyName:item.contactCompany??item.organization??'',name:item.contactName||'',email:item.email||'',phone:item.phone||''});
const contactLinksHTML=item=>(item.phone?'<a class="button secondary" href="tel:'+esc(item.phone.replace(/[^+\d]/g,''))+'">'+(item.kind==='lead'?'☎ Bel ':'')+esc(item.phone)+'</a>':'<span>Geen telefoonnummer ingevuld</span>')+(item.email?'<a href="mailto:'+esc(encodeURIComponent(item.email).replace(/%40/g,'@'))+'">'+esc(item.email)+'</a>':'');
function contactEditorHTML(item){const contact=contactFromItem(item);return `<fieldset class="cl-contact-editor" data-cl-contact-editor><legend>Contactpersoon <span role="status" data-cl-contact-status></span></legend>
  <div class="cl-contact" data-cl-contact-links>${contactLinksHTML(item)}</div><div class="cl-contact-fields">
  <label class="field"><span>Bedrijfsnaam</span><input name="contactCompany" maxlength="120" autocomplete="organization" value="${esc(contact.companyName)}"></label>
  <label class="field"><span>Naam</span><input name="contactName" maxlength="120" autocomplete="name" value="${esc(contact.name)}"></label>
  <label class="field"><span>E-mailadres</span><input name="contactEmail" type="email" maxlength="254" autocomplete="email" value="${esc(contact.email)}"></label>
  <label class="field"><span>Telefoonnummer</span><input name="contactPhone" type="tel" maxlength="60" autocomplete="tel" value="${esc(contact.phone)}"></label></div>
  <div class="cl-contact-save"><button type="button" class="button secondary small" data-cl-save-contact disabled>Contactgegevens opslaan</button></div>
  ${item.jobId?'<button type="button" class="button secondary small" data-cl-offer>Bekijk offerte</button>':''}</fieldset>`;}
function callLeadHTML(detail){
  if(!detail)return '';
  const {lead,workspace:w,contact}=detail,d=lead.projectDetails||{},website=safeWebsite(d.website),source=safeWebsite(lead.sourceUrl);
  const separateContact=[[w.contactName,contact.contact],[w.contactPhone,contact.phone],[w.contactEmail,contact.email]].some(([custom,main])=>custom&&custom!==main);
  const image=/^\/api\/lead-images\/lead-[0-9a-f-]{36}\?v=[0-9a-f]{64}$/.test(lead.projectImageUrl||'')?lead.projectImageUrl:'';
  const notes=[...w.notes].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)),callbacks=w.callbacks.filter(cb=>!cb.done).sort((a,b)=>Date.parse(a.dueAt)-Date.parse(b.dueAt));
  return `<section class="cl-lead-panel" aria-labelledby="cl-lead-title" data-cl-lead>
    <h3 id="cl-lead-title">Leadgegevens</h3>
    ${image?'<a class="cl-lead-photo" href="'+esc(image)+'" target="_blank" rel="noopener"><img src="'+esc(image)+'" alt="Projectimpressie '+esc(lead.title)+'"></a>':''}
    ${factsHTML([['Project',lead.title],['Organisatie',lead.organization],['Plaats',lead.city],['Bron',detail.sourceNames.join(', ')||lead.source],['Fase',lead.phase],['Status',detail.statusName],['Prioriteit',{high:'Hoog',medium:'Normaal',low:'Laag'}[w.priority]||w.priority],['Verantwoordelijke verkoper',detail.ownerName]])}
    <h4>Projectomschrijving</h4><p class="cl-lead-description">${esc(lead.description||'Geen projectomschrijving beschikbaar.')}</p>
    ${factsHTML([['Projectnummer',d.projectNumber],['Plan',d.plan],['Deelplan',d.subplan],['Adres',d.address],['Omvang',d.scope],['Raming',lead.budget],['Start bouw',leadDate(d.scheduleStart)],['Oplevering',leadDate(d.scheduleEnd)],['Oppervlakte',d.surface],['Bouwlagen',d.layers],['Duurzame eigenschappen',d.sustainability]])}
    ${(website||source)?'<div class="cl-contact">'+(website?'<a href="'+esc(website)+'" target="_blank" rel="noopener noreferrer">Projectwebsite</a>':'')+(source?'<a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">Project bij de bron</a>':'')+'</div>':''}
    <h4>Contact en betrokken partijen</h4>${contactHTML(contact)}
    ${separateContact?contactHTML({role:'Eigen contactpersoon bij '+detail.companyName,name:w.contactName,phone:w.contactPhone,email:w.contactEmail}):''}
    ${(Array.isArray(d.parties)?d.parties:[]).map(contactHTML).join('')}
    <h4>Opvolging bij ${esc(detail.companyName)}</h4>
    ${w.commitment||w.calculation?'<p>'+[w.commitment?'Toezegging ontvangen':'',w.calculation?'Klaar voor calculatie':''].filter(Boolean).join(' · ')+'</p>':''}
    ${callbacks.map(cb=>'<article class="cl-lead-appointment"><strong>'+esc(leadDate(cb.dueAt))+'</strong><p>'+esc(cb.assigneeName)+(cb.description?' — '+esc(cb.description):'')+'</p></article>').join('')||'<p class="muted">Geen open terugbelafspraken.</p>'}
    <h4>Eerdere notities <span class="badge">${notes.length}</span></h4>
    ${notes.map(note=>'<article class="cl-history"><strong>'+esc(note.authorName||'Voormalige gebruiker')+'</strong><time>'+esc(leadDate(note.createdAt))+'</time><p>'+esc(note.text)+'</p></article>').join('')||'<p class="muted">Nog geen notities bij deze lead.</p>'}
    <details class="cl-lead-calls"><summary>Belhistorie (${w.calls.length})</summary>${[...w.calls].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)).map(call=>'<article class="cl-history"><strong>'+esc(call.userName)+'</strong><time>'+esc(leadDate(call.at))+'</time><p>'+esc(({reached:'Gesproken',unanswered:'Niet opgenomen',voicemail:'Voicemail ingesproken'})[call.outcome]||'Belmoment')+(call.detail?' — '+esc(call.detail):'')+'</p></article>').join('')||'<p>Nog geen belmomenten vastgelegd.</p>'}</details>
  </section>`;
}
const originHTML=item=>item.originAssigneeName?'<span class="cl-origin">Opvolging van <strong>'+esc(item.originAssigneeName)+'</strong></span>':'';
const searchText=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLocaleLowerCase('nl-NL');
export function filterCallItems(items,query=''){
  const terms=searchText(query).trim().split(/\s+/).filter(Boolean);
  if(!terms.length)return items;
  return items.filter(item=>{const text=searchText([item.title,item.organization,item.contactCompany,item.contactName,item.city,item.address,item.projectNumber,item.offerNumber,item.offerType,item.phone,item.email,item.companyName,item.assigneeName,item.originAssigneeName,item.subject,item.note,item.description,callCategories[item.category]].filter(Boolean).join(' '));return terms.every(term=>text.includes(term));});
}

export function mountCallList(root,{api,onChanged=()=>{},onCounts=()=>{},onOffer=()=>{},onTrajectory=()=>{},upcoming=false}){
  stylesheet();let data=null,stopped=false,loading=false,dialog=null,warning=null,deleteDialog=null,timer=null,current=null,filterDirty=false,opening=false;
  const skipped=new Map(),tab=crypto.randomUUID();
  let offerPanel=null;
  let query='',pageNumber=0,expanding=null;
  // Page while browsing. Search and skipped actions need the original complete ordering.
  const listUrl=page=>page==null?'/api/call-list':'/api/call-list?page='+page;
  async function loadRows(page){
    if(!data?.partial)return true;
    if(expanding)return expanding;
    const previous=data;
    status('Overige belacties laden…');
    expanding=api(listUrl(page)).then(result=>{
      if(stopped||data!==previous)return false;
      data=result;onCounts(result.counts);status('');
      return true;
    }).catch(error=>{if(!stopped)status(error.message,true);return false;}).finally(()=>{expanding=null;});
    return expanding;
  }
  const request=(path,body)=>api('/api/call-list'+path,{method:'POST',body});
  const identity=item=>item.companyId+'|'+item.key;
  function status(message,error=false){const node=root.querySelector('[data-cl-status]');if(node){node.textContent=message;node.classList.toggle('cl-error',error);}}
  function ordered(){return filterCallItems([...(data?.items||[])].sort((a,b)=>(skipped.get(identity(a))||0)-(skipped.get(identity(b))||0)),query);}
  function paint(){
    root.innerHTML=`<div class="cl-header"><div><h1>${upcoming?'Aankomende acties':'Mijn bellijst'}</h1><p>${upcoming?'Je toekomstige belacties op datum en tijd, met de eerstvolgende bovenaan.':'Werk van boven naar beneden. Je kunt een actie overslaan.'}</p></div><button type="button" class="button secondary" data-cl-refresh>Vernieuwen</button></div><p data-cl-status role="status"></p>`;
    if(!data)return;
    if(upcoming){
      root.insertAdjacentHTML('beforeend',`<section class="panel cl-summary"><div><strong>${data.counts.total}</strong><span>Aankomende belacties</span></div><p>${data.companyOverview?'Alle toekomstige belacties van de verkopers bij de geselecteerde bedrijven, inclusief offertes en DV-upsells.':'Offertes, DV-upsells en eigen of gedeelde terugbelafspraken voor je selectie.'} Zodra de datum en eventuele tijd bereikt zijn, staat de actie in Mijn bellijst. Offertes zonder tijdstip zijn vanaf die dag aan de beurt.</p></section>
        <details class="panel cl-filters"><summary>Bedrijven en belacties kiezen</summary><form data-cl-preferences><p>Deze selectie geldt ook voor Mijn bellijst en de teller in de controlekamer. Uitgeschakelde vakjes zijn door Beheer verborgen.</p>${matrix(data.companies,data.preferences.companies,data.config)}<button type="submit" class="button secondary">Selectie opslaan</button></form></details><div data-cl-rows></div>`);
      paintRows();return;
    }
    root.insertAdjacentHTML('beforeend',`<section class="panel cl-summary"><div><strong>${data.counts.total}</strong><span>Nu te behandelen</span></div><div><strong>${data.counts.overdue}</strong><span>Achterstallig</span></div><div><strong>${data.counts.new}</strong><span>Nieuwe leads beschikbaar</span></div><p>${data.counts.scheduled?'Nieuwe leads verschijnen zodra de vervallen acties in je selectie zijn afgehandeld. Overgeslagen acties tellen nog mee; aankomende afspraken houden nieuwe leads niet tegen.':'Geen vervallen acties in je selectie. Kies zelf een nieuwe lead.'}</p></section>
      <details class="panel cl-filters"><summary>Bedrijven en belacties kiezen</summary><form data-cl-preferences><p>Deze selectie geldt voor jouw bellijst en teller. Uitgeschakelde vakjes zijn door Beheer verborgen.</p>${matrix(data.companies,data.preferences.companies,data.config)}<button type="submit" class="button secondary">Selectie opslaan</button></form></details><div data-cl-rows></div>`);
    paintRows();
  }
  function paintRows(){
    const list=root.querySelector('[data-cl-rows]');if(!list)return;
    if(!root.querySelector('[data-cl-search]'))list.insertAdjacentHTML('beforebegin',`<section class="panel cl-search"><label class="field"><span>Zoek in de beschikbare lijst</span><input type="search" data-cl-search value="${esc(query)}" placeholder="Project, bouwbedrijf, contactpersoon, plaats of offertenummer" autocomplete="off" aria-label="Zoek in de bellijst"></label><button type="button" class="button secondary" data-cl-clear-search>Wis zoekopdracht</button><span data-cl-search-count role="status" aria-live="polite"></span></section>`);
    if(data.partial&&(query||skipped.size||pageNumber!==data.page)){
      void loadRows(query||skipped.size?null:pageNumber).then(ok=>{
        if(!ok||stopped)return;
        if(data.partial&&!query&&!skipped.size)pageNumber=data.page;
        paintRows();
      });
      return;
    }
    const items=ordered(),total=data.partial?data.counts.total:data.items.length;
    root.querySelector('[data-cl-search-count]').textContent=(data.partial?total:items.length)+' van '+total+' belacties';
    root.querySelector('[data-cl-clear-search]').hidden=!query;
    if(query.trim()&&!items.length){list.innerHTML='<section class="panel cl-empty"><h2>Geen zoekresultaten</h2><p>Geen belacties gevonden voor deze zoekopdracht binnen je huidige selectie.</p></section>';return;}
    const page=listPage(items,pageNumber,20,data.partial?total:items.length);
    pageNumber=page.number;
    const controls=pageControls(page,'calls','Belacties');
    if(upcoming){
      list.innerHTML=controls+page.rows.map((item,index)=>`<article class="panel cl-row cl-trajectory" data-cl-row="${esc(identity(item))}" data-cl-trajectory="${esc(identity(item))}" role="button" tabindex="0" aria-label="Open traject van ${esc(item.title)}"><span class="cl-number">${page.offset+index+1}</span><div class="cl-row-body"><div class="cl-tags"><span class="badge">${esc(callCategories[item.category])}</span><span>${esc(item.companyName)}</span>${item.shared?'<span class="badge">Gedeelde actie</span>':''}${item.assigneeName?'<span class="cl-origin">Verkoper: <strong>'+esc(item.assigneeName)+'</strong></span>':''}${!item.assigneeName||item.originAssigneeName!==item.assigneeName?originHTML(item):''}</div><h2>${esc(item.title)}</h2><p>${esc([item.organization,item.contactName,item.offerNumber].filter(Boolean).join(' · '))}</p><p class="cl-due"><time datetime="${esc(item.dueAt)}">${esc(date(item.dueAt,item.dateOnly))}</time>${item.subject?' · '+esc(item.subject):''}</p></div></article>`).join('')+controls||'<section class="panel cl-empty"><h2>Geen aankomende acties</h2><p>Er zijn geen toekomstige belacties voor je selectie. Acties die al aan de beurt zijn vind je in Mijn bellijst.</p></section>';
      return;
    }
    list.innerHTML=controls+page.rows.map((item,index)=>`<article class="panel cl-row ${item.overdue?'cl-overdue':''}" data-cl-row="${esc(identity(item))}"><span class="cl-number">${page.offset+index+1}</span><div class="cl-row-body"><div class="cl-tags"><span class="badge">${esc(callCategories[item.category])}</span><span>${esc(item.companyName)}</span>${item.shared?'<span class="badge">Gedeelde actie</span>':''}${originHTML(item)}${skipped.has(identity(item))?'<span class="muted">Overgeslagen</span>':''}</div><h2>${esc(item.title)}</h2><p>${esc([item.organization,item.contactName,item.offerNumber].filter(Boolean).join(' · '))}</p><p class="cl-due">${item.overdue?'Achterstallig · ':''}${esc(date(item.dueAt,item.dateOnly))}${item.subject?' · '+esc(item.subject):''}</p>${item.relatedCount>1?'<p class="muted">'+item.relatedCount+' belacties voor deze lead in je lijst. Stem de opvolging op elkaar af.</p>':''}</div><div class="cl-row-actions"><button type="button" class="button primary" data-cl-open="${esc(identity(item))}">${page.offset+index===0?'Begin met deze actie':'Open belactie'}</button><button type="button" class="button ghost" data-cl-skip="${esc(identity(item))}">Overslaan</button></div></article>`).join('')+controls||'<section class="panel cl-empty"><h2>Je bellijst is bijgewerkt</h2><p>Er staan geen belacties klaar voor je selectie. Nieuwe scraperleads verschijnen hier automatisch.</p></section>';
  }
  async function refresh(){
    if(stopped||loading||expanding||dialog||opening||filterDirty||root.contains(document.activeElement)&&document.activeElement?.matches('input,select,textarea'))return;
    loading=true;
    try{
      const preview=!query&&!skipped.size;
      const result=await api(upcoming?'/api/call-list/upcoming':listUrl(preview?pageNumber:null));if(stopped)return;data=result;if(data.partial)pageNumber=data.page;if(!upcoming)onCounts(result.counts);paint();}
    catch(error){if(!stopped)status(error.message,true);}finally{loading=false;}
  }
  function cleanup(){
    clearInterval(timer);timer=null;
    const panel=offerPanel;offerPanel=null;panel?.remove();
    if(current)void request('/close',{tab}).catch(()=>{});
    current=null;warning?.remove();warning=null;deleteDialog?.remove();deleteDialog=null;
  }
  function closeDialog(){if(!dialog)return;const old=dialog;dialog=null;old.close();old.remove();cleanup();}
  function confirmDelete(){
    if(!current||current.category!=='new'||deleteDialog)return;
    const selected=current,confirmation=document.createElement('dialog');deleteDialog=confirmation;confirmation.className='cl-delete-dialog';
    confirmation.innerHTML=`<form data-cl-delete-form><h2>Lead voor alle bedrijven verwijderen?</h2><p>Je verwijdert <strong>${esc(selected.title)}</strong> uit de werkvoorraad van <strong>alle bedrijven</strong>.</p><ul><li>De lead verdwijnt uit overzichten, Kanban en bellijsten.</li><li>Open terugbelafspraken en meldingen stoppen.</li><li>Eerdere telefoontjes, notities en resultaten blijven bewaard voor de rapportages.</li><li>Volgende imports slaan deze lead over, ook via andere Bouwberichten-filters.</li></ul><p>Eventuele conceptinvoer in het belvenster wordt niet opgeslagen.</p><label class="field"><span>Reden voor verwijdering (verplicht)</span><textarea name="reason" rows="3" maxlength="1000" required placeholder="Waarom is deze lead niet geschikt?"></textarea></label><p class="cl-error" data-cl-delete-error role="alert"></p><div class="cl-delete-actions"><button type="button" class="button secondary" data-cl-delete-cancel>Annuleren</button><button type="submit" class="button danger">Verwijder deze lead</button></div></form>`;
    root.append(confirmation);confirmation.showModal();let busy=false;
    const cancel=()=>{if(busy)return;confirmation.close();confirmation.remove();deleteDialog=null;dialog?.querySelector('[data-cl-delete]')?.focus({preventScroll:true});};
    confirmation.addEventListener('cancel',e=>{e.preventDefault();cancel();});
    confirmation.querySelector('[data-cl-delete-cancel]').onclick=cancel;
    confirmation.addEventListener('submit',async e=>{
      e.preventDefault();e.stopPropagation();if(busy)return;
      const reason=confirmation.querySelector('[name=reason]').value.trim(),error=confirmation.querySelector('[data-cl-delete-error]');
      if(!reason){error.textContent='Geef een reden voor de verwijdering op.';return;}
      busy=true;confirmation.querySelectorAll('button,textarea').forEach(el=>{el.disabled=true;});error.textContent='';
      try{
        await request('/delete',{key:selected.key,companyId:selected.companyId,revision:selected.revision,tab,confirmed:true,reason});
        if(stopped)return;confirmation.close();confirmation.remove();deleteDialog=null;closeDialog();await onChanged();await refresh();status('Lead voor alle bedrijven verwijderd. De reden en historie zijn bewaard.');
        const next=ordered()[0];if(next)await open(next);
      }catch(e){if(!stopped){error.textContent=e.message;busy=false;confirmation.querySelectorAll('button,textarea').forEach(el=>{el.disabled=false;});}}
    });
  }
  function localInput(value){const d=new Date(value),pad=v=>String(v).padStart(2,'0');return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+'T'+pad(d.getHours())+':'+pad(d.getMinutes());}
  function standardOfferPopup(item,peers){
    return new Promise((resolve,reject)=>{
      const panel=document.createElement('steel-workspace');offerPanel=panel;
      panel.setAttribute('view','offers');panel.setAttribute('popup-only','');panel.setAttribute('viewer',root.dataset.viewer);panel.setAttribute('company',item.companyId);panel.offerDialogId=item.jobId;
      let settled=false;
      const finish=error=>{if(settled)return;settled=true;if(offerPanel===panel)offerPanel=null;panel.remove();warning?.close();warning?.remove();warning=null;error?reject(error):resolve();};
      panel.addEventListener('offer-popup-closed',()=>finish());
      panel.addEventListener('offer-popup-error',e=>finish(e.detail));
      panel.addEventListener('offer-popup-opened',()=>{
        if(!peers.length||warning||stopped)return;
        warning=document.createElement('dialog');warning.className='cl-warning';warning.innerHTML='<h2>Belactie ook geopend</h2>'+peers.map(name=>'<p>'+esc(name)+' heeft deze belactie ook openstaan.</p>').join('')+'<button type="button" class="button primary">Doorgaan</button>';
        const dismiss=()=>{warning?.close();warning?.remove();warning=null;panel.shadowRoot.querySelector('[data-offer-close]')?.focus();};warning.querySelector('button').onclick=dismiss;warning.oncancel=e=>{e.preventDefault();dismiss();};root.append(warning);warning.showModal();
      },{once:true});
      root.append(panel);
    });
  }
  async function open(item){
    if(opening||dialog)return;opening=true;status('Belactie openen…');
    try{
      const result=await request('/open',{key:item.key,companyId:item.companyId,tab});
      if(stopped){void request('/close',{tab});return;}
      current=result.item;
      if(current.kind==='offer'){
        timer=setInterval(()=>{if(!current||stopped)return;void request('/open',{key:current.key,companyId:current.companyId,tab,heartbeat:true}).catch(()=>{clearInterval(timer);timer=null;});},25000);
        try{await standardOfferPopup(current,result.peers);}finally{cleanup();}
        if(stopped)return;await onChanged();opening=false;await refresh();return;
      }
      dialog=document.createElement('dialog');dialog.className='cl-dialog'+(result.leadDetails?' cl-dialog-with-lead':'');
      const leadPopup=current.kind==='lead'&&!!result.leadDetails;
      if(leadPopup)dialog.classList.add('lc-dialog');
      const legacyHTML=`<form data-cl-outcome><header><div><span class="badge">${esc(callCategories[current.category])}</span><h2>${esc(current.title)}</h2><p>${esc(current.companyName)} · ${esc(current.organization)}${current.city?' · '+esc(current.city):''}</p>${originHTML(current)}</div><div class="cl-dialog-tools"><button type="button" class="button ghost" data-cl-close aria-label="Belactie sluiten">Sluiten</button></div></header>
        <div class="cl-call-layout">${callLeadHTML(result.leadDetails)}<section class="cl-dialog-body" aria-labelledby="cl-outcome-title"><h3 id="cl-outcome-title">Belactie afwerken</h3>${contactEditorHTML(current)}
        ${!result.leadDetails&&current.description?'<details><summary>Projectomschrijving</summary><p class="cl-description">'+esc(current.description)+'</p></details>':''}${current.subject?'<p>'+esc(current.subject)+'</p>':''}${current.note?'<div class="cl-last-note"><strong>Laatste notitie</strong><p>'+esc(current.note)+'</p></div>':''}
        <label class="field"><span>Uitkomst</span><select name="outcome">${Object.entries(outcomes).filter(([key])=>!['offer','commitment'].includes(key)).map(([key,label])=>'<option value="'+key+'">'+esc(label)+'</option>').join('')}</select></label>
        <label class="field" data-cl-next><span>Volgende beldatum en tijd</span><input type="datetime-local" name="dueAt" required><small>Het tijdstip volgt de tijdzone van je apparaat.</small></label>
        <label class="field"><span>Notitie (verplicht)</span><textarea name="note" maxlength="4000" rows="4" required placeholder="Wie heb je gesproken en wat is afgesproken?"></textarea></label>
        <p data-cl-dialog-error role="alert" class="cl-error"></p>
        <details><summary>Eerdere belacties</summary>${result.history.map(h=>'<div class="cl-history"><strong>'+esc(h.name)+' · '+esc(date(h.at))+'</strong><p>'+esc(outcomes[h.outcome]||h.outcome)+' — '+esc(h.note)+'</p></div>').join('')||'<p>Nog geen eerdere belacties vastgelegd.</p>'}</details></section></div>
        <footer><div class="cl-footer-secondary">${current.category==='new'?'<button type="button" class="button danger" data-cl-delete>Verwijder deze lead</button>':''}<button type="button" class="button secondary" data-cl-skip-dialog>Overslaan</button></div>${current.kind==='lead'&&current.canOffer?'<button type="button" class="button primary" data-cl-commitment>Toezegging voor offerte</button>':''}<button type="submit" class="button primary">Opslaan en volgende</button></footer></form>`;
      dialog.innerHTML=leadPopup?`<form data-cl-outcome novalidate>${leadHeader(current,result.leadDetails,callCategories[current.category])}<div class="lc-content">${timelinePanel()}<section class="lc-middle">${contactEditorHTML(current)}<section class="lc-editor"><h3 id="cl-outcome-title">Belactie vastleggen</h3>${outcomeButtons(outcomes)}<label class="field"><span>Notitie (verplicht)</span><textarea name="note" maxlength="4000" rows="4" required placeholder="Wie heb je gesproken en wat is afgesproken?" aria-describedby="lc-note-error"></textarea><small id="lc-note-error" role="alert"></small></label><label class="field" data-cl-next><span>Volgende beldatum en tijd</span><input type="datetime-local" name="dueAt"><small data-lc-date-hint>Het tijdstip volgt de tijdzone van je apparaat.</small></label><p data-cl-dialog-error role="alert" class="cl-error"></p></section></section><aside class="lc-right">${leadFacts(result.leadDetails)}</aside></div><footer><div class="cl-footer-secondary">${current.category==='new'?'<button type="button" class="button danger" data-cl-delete>Verwijder deze lead</button>':''}</div><span class="lc-footer-message" data-lc-footer-status role="status"></span><button type="button" class="button secondary" data-cl-skip-dialog>Overslaan</button>${current.canOffer?'<button type="button" class="button secondary lc-commitment" data-cl-commitment>Toezegging voor offerte</button>':''}<button type="submit" class="button primary">Opslaan en volgende <span aria-hidden="true">→</span></button></footer></form>`:legacyHTML;
      root.append(dialog);dialog.showModal();status('');
      const activeDialog=dialog;const timeline=leadPopup?bindTimeline(activeDialog,result):null;if(leadPopup)bindImages(activeDialog);let contactSaving=false,actionSaving=false,unavailable=false,savedContact=contactFromItem(current);
      const readContact=()=>Object.fromEntries([['companyName','contactCompany'],['name','contactName'],['email','contactEmail'],['phone','contactPhone']].map(([key,name])=>[key,activeDialog.querySelector('[name='+name+']').value.trim()]));
      const contactChanged=()=>JSON.stringify(readContact())!==JSON.stringify(savedContact);
      const busy=()=>{if(dialog!==activeDialog)return;activeDialog.querySelectorAll('[data-cl-contact-editor] input,[data-cl-save-contact],[data-cl-commitment],[type=submit]').forEach(control=>{control.disabled=contactSaving||actionSaving||unavailable;});const save=activeDialog.querySelector('[data-cl-save-contact]');if(save)save.disabled=save.disabled||!contactChanged();};
      async function saveContactDetails(){
        if(contactSaving||actionSaving||unavailable||!contactChanged())return;
        const inputs=[...activeDialog.querySelectorAll('[data-cl-contact-editor] input')];for(const input of inputs)if(!input.checkValidity()){input.reportValidity();return;}
        const draft=readContact(),message=activeDialog.querySelector('[data-cl-contact-status]');contactSaving=true;message.classList.remove('cl-error');message.textContent='Contactgegevens opslaan...';busy();
        try{
          const updated=await request('/contact',{key:current.key,companyId:current.companyId,revision:current.revision,contact:draft});
          if(stopped||dialog!==activeDialog)return;current=updated.item;savedContact=contactFromItem(current);
          for(const [key,name]of [['companyName','contactCompany'],['name','contactName'],['email','contactEmail'],['phone','contactPhone']])activeDialog.querySelector('[name='+name+']').value=savedContact[key];
          activeDialog.querySelector('[data-cl-contact-links]').innerHTML=contactLinksHTML(current);
          if(current.kind==='lead'&&result.leadDetails){const details=result.leadDetails;details.contact=updated.leadContact;Object.assign(details.workspace,{contactName:savedContact.name,contactEmail:savedContact.email,contactPhone:savedContact.phone});activeDialog.querySelector('[data-cl-lead]').outerHTML=leadPopup?leadFacts(details):callLeadHTML(details);}
          message.textContent='Opgeslagen';message.classList.add('lc-saved');if(updated.leadView){Object.assign(result,updated.leadView);timeline?.update(result);}await onChanged();
        }catch(error){if(!stopped&&dialog===activeDialog){message.textContent=error.message;message.classList.add('cl-error');}}
        finally{contactSaving=false;busy();}
      }
      activeDialog.addEventListener('input',event=>{if(!event.target.closest('[data-cl-contact-editor]'))return;const draft=readContact();activeDialog.querySelector('[data-cl-contact-links]').innerHTML=contactLinksHTML({kind:current.kind,phone:draft.phone,email:draft.email});const message=activeDialog.querySelector('[data-cl-contact-status]');message.classList.remove('cl-error');message.classList.remove('lc-saved');message.textContent=contactChanged()?'Nog niet opgeslagen':'';busy();});
      busy();
      activeDialog.addEventListener('input',event=>{
        if(event.target.name==='note'){event.target.removeAttribute('aria-invalid');const error=activeDialog.querySelector('#lc-note-error');if(error)error.textContent='';}
        if(event.target.name==='dueAt'&&leadPopup){const hint=activeDialog.querySelector('[data-lc-date-hint]');hint.textContent=event.target.value?popupDate(new Date(event.target.value).toISOString())+' · '+distance(new Date(event.target.value).toISOString()):'Het tijdstip volgt de tijdzone van je apparaat.';}
      });
      activeDialog.addEventListener('click',event=>{const button=event.target.closest('[data-lc-outcome]');if(!button||unavailable||actionSaving)return;activeDialog.querySelector('[name=outcome]').value=button.dataset.lcOutcome;activeDialog.querySelectorAll('[data-lc-outcome]').forEach(b=>b.setAttribute('aria-pressed',String(b===button)));});
      dialog.querySelector('[name=dueAt]').min=localInput(Date.now()+60000);
      dialog.addEventListener('cancel',e=>{e.preventDefault();if(!contactSaving&&!actionSaving)closeDialog();});
      dialog.addEventListener('change',e=>{if(e.target.name==='outcome'){const next=leadPopup||['unanswered','reached'].includes(e.target.value);dialog.querySelector('[data-cl-next]').hidden=!next;dialog.querySelector('[name=dueAt]').required=next&&!leadPopup;}});
      dialog.addEventListener('click',e=>{
        if(contactSaving||actionSaving)return;
        if(e.target.closest('[data-cl-save-contact]')){void saveContactDetails();}
        else if(e.target.closest('[data-cl-close]')){closeDialog();void refresh();}
        else if(e.target.closest('[data-cl-delete]'))confirmDelete();
        else if(e.target.closest('[data-cl-skip-dialog]')){const previous=current;skip(previous);closeDialog();void refresh().then(()=>{const next=ordered().find(item=>identity(item)!==identity(previous));if(next)void open(next);});}
        else if(e.target.closest('[data-cl-offer]')){window.open('/?belactieOfferte='+encodeURIComponent(current.jobId)+'#offers','_blank','noopener');}
      });
      activeDialog.querySelector('[data-cl-commitment]')?.addEventListener('click',async()=>{
        if(contactSaving||actionSaving||unavailable)return;
        const note=activeDialog.querySelector('[name=note]'),error=activeDialog.querySelector('[data-cl-dialog-error]');
        if(!note.value.trim()){error.textContent='Vul een notitie in bij de toezegging.';note.focus();return;}
        const changedContact=contactChanged()?readContact():null,selected=current;
        for(const input of activeDialog.querySelectorAll('[data-cl-contact-editor] input'))if(!input.checkValidity()){input.reportValidity();return;}
        actionSaving=true;busy();error.textContent='';
        try{
          const selection=await chooseCommitmentCustomer(activeDialog,{api,item:{...selected,...(changedContact?{contactCompany:changedContact.companyName,contactName:changedContact.name,email:changedContact.email}:{})}});
          if(!selection||stopped||dialog!==activeDialog)return;
          const committed=await request('/process',{key:selected.key,companyId:selected.companyId,revision:selected.revision,tab,outcome:'commitment',note:note.value,...selection,...(changedContact?{contact:changedContact}:{})});
          if(stopped)return;
          if(leadPopup){clearInterval(timer);timer=null;current=null;unavailable=true;Object.assign(result,committed.leadView||{});timeline.update(result);activeDialog.querySelector('[data-cl-lead]').outerHTML=leadFacts(result.leadDetails);const status=activeDialog.querySelector('[data-lc-status]');status.textContent='Toezegging voor offerte';status.classList.add('lc-committed');activeDialog.querySelector('[data-lc-footer-status]').textContent='Toezegging voor offerte vastgelegd';activeDialog.querySelector('[name=note]').value='';activeDialog.querySelectorAll('input,textarea,select,button:not([data-cl-close])').forEach(el=>{el.disabled=true;});await onChanged();return;}
          closeDialog();await onChanged();await refresh();status('Toezegging opgeslagen onder Nieuw → Wachten op stukken.');
        }catch(e){if(dialog===activeDialog)error.textContent=e.message;}finally{actionSaving=false;busy();}
      });
      let pressedBackdrop=false;
      const outside=e=>{const r=activeDialog.getBoundingClientRect();return e.target===activeDialog&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom);};
      activeDialog.addEventListener('pointerdown',e=>{pressedBackdrop=e.button===0&&outside(e);});
      activeDialog.addEventListener('pointercancel',()=>{pressedBackdrop=false;});
      activeDialog.addEventListener('click',e=>{if(pressedBackdrop&&outside(e)&&!contactSaving&&!actionSaving&&!deleteDialog&&!warning){closeDialog();void refresh();}pressedBackdrop=false;});
      dialog.addEventListener('submit',async e=>{
        e.preventDefault();e.stopPropagation();const form=e.target,submit=form.querySelector('[type=submit]');if(submit.disabled||contactSaving||actionSaving)return;
        const values=Object.fromEntries(new FormData(form)),selected=current;
        if(!values.note.trim()){const note=form.querySelector('[name=note]');note.setAttribute('aria-invalid','true');(form.querySelector('#lc-note-error')||form.querySelector('[data-cl-dialog-error]')).textContent='Vul een notitie in voordat je opslaat.';note.focus();return;}
        actionSaving=true;const changedContact=contactChanged()?readContact():null;busy();form.querySelector('[data-cl-dialog-error]').textContent='';
        try{
          const result=await request('/process',{key:selected.key,companyId:selected.companyId,revision:selected.revision,tab,outcome:values.outcome,note:values.note,dueAt:values.dueAt?new Date(values.dueAt).toISOString():null,...(changedContact?{contact:changedContact}:{})});
          if(stopped)return;
          closeDialog();await onChanged();await refresh();
          if(result.offerId){onOffer({...selected,jobId:result.offerId});return;}
          const next=ordered()[0];if(next)await open(next);
        }catch(error){if(dialog===activeDialog){form.querySelector('[data-cl-dialog-error]').textContent=error.message;}}finally{actionSaving=false;busy();}
      });
      timer=setInterval(()=>{if(!current||stopped)return;void request('/open',{key:current.key,companyId:current.companyId,tab,heartbeat:true}).catch(error=>{if(dialog===activeDialog){unavailable=true;dialog.querySelector('[data-cl-dialog-error]').textContent=error.message;busy();}clearInterval(timer);});},25000);
      if(result.peers.length){
        warning=document.createElement('dialog');warning.className='cl-warning';warning.innerHTML='<h2>Belactie ook geopend</h2>'+result.peers.map(name=>'<p>'+esc(name)+' heeft deze belactie ook openstaan.</p>').join('')+'<button type="button" class="button primary">Doorgaan</button>';
        root.append(warning);warning.showModal();const dismiss=()=>{warning?.close();warning?.remove();warning=null;dialog?.querySelector('[data-cl-close]')?.focus({preventScroll:true});};warning.querySelector('button').onclick=dismiss;warning.oncancel=e=>{e.preventDefault();dismiss();};
      }
    }catch(error){status(error.message,true);}
    finally{opening=false;}
  }
  function skip(item){if(!item)return;skipped.set(identity(item),Date.now());if(!data.partial||!dialog)paintRows();status('Actie onderaan gezet. De opvolgdatum blijft staan.');}
  async function trajectory(target){const item=data?.items.find(i=>identity(i)===target.dataset.clTrajectory);if(!item)return;try{await onTrajectory(item,target);}catch(error){status(error.message,true);}}
  root.addEventListener('keydown',event=>{const target=event.target.closest('[data-cl-trajectory]');if(target&&['Enter',' '].includes(event.key)){event.preventDefault();void trajectory(target);}});
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-page-key="calls"]');
    if(button){
      const number=Number(button.dataset.pageTo),term=query;
      if(loading||expanding)return;
      void loadRows(number).then(ok=>{
        if(!ok||stopped||query!==term)return;
        pageNumber=data.partial?data.page:number;paintRows();focusPage(root);
      });
      return;
    }
    if(event.target.closest('[data-cl-clear-search]')){pageNumber=0;query='';root.querySelector('[data-cl-search]').value='';paintRows();root.querySelector('[data-cl-search]').focus();return;}
    const target=event.target.closest('[data-cl-trajectory]');if(target){event.stopPropagation();void trajectory(target);return;}
    const openButton=event.target.closest('[data-cl-open]'),skipButton=event.target.closest('[data-cl-skip]');
    if(openButton)void open(data.items.find(i=>identity(i)===openButton.dataset.clOpen));
    else if(skipButton)skip(data.items.find(i=>identity(i)===skipButton.dataset.clSkip));
    else if(event.target.closest('[data-cl-refresh]')){if(filterDirty){status('Sla eerst je gewijzigde selectie op.',true);return;}void refresh();}
    toggleCompany(event,root);if(event.target.closest('[data-cl-company]'))filterDirty=true;
  });
  root.addEventListener('change',event=>{if(event.target.closest('[data-cl-preferences]'))filterDirty=true;});
  root.addEventListener('input',event=>{if(event.target.matches('[data-cl-search]')){pageNumber=0;query=event.target.value;paintRows();}});
  root.addEventListener('submit',async event=>{
    const form=event.target;if(!form.matches('[data-cl-preferences]'))return;event.preventDefault();event.stopPropagation();const button=form.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;
    try{const result=await request('/preferences',{companies:readMatrix(form)});if(stopped)return;onCounts(result.counts);data=upcoming?await api('/api/call-list/upcoming'):result;if(stopped)return;filterDirty=false;pageNumber=0;paint();await onChanged();status('Selectie opgeslagen.');}catch(error){status(error.message,true);button.disabled=false;}
  });
  paint();void refresh();
  return {refresh,isEditing:()=>!!dialog||opening||filterDirty,destroy(){stopped=true;closeDialog();cleanup();}};
}

export function mountCallListSettings(root,{api,onChanged=()=>{}}){
  stylesheet();let data=null,draft=null,dirty=false,stopped=false,loading=false;
  function paint(){
    root.innerHTML='<section class="panel cl-settings"><div class="panel-head"><h2>Mijn bellijst — beheer</h2></div><div class="panel-body"><p data-cl-settings-status role="status"></p><div data-cl-settings-body></div></div></section>';
    if(!data)return;
    root.querySelector('[data-cl-settings-body]').innerHTML=`<form data-cl-settings><label class="field"><span>Opvolging delen na (werkdagen)</span><input name="waitDays" type="number" min="0" max="260" step="1" required value="${draft.waitDays}"></label><p>Maandag tot en met vrijdag. Na deze wachttijd zien alle bevoegde collega’s de achterstallige opvolging. Een gedeelde opvolging blijft bij een nieuwe datum zichtbaar voor beide verkopers.</p><h3>Volgorde en zichtbaarheid</h3><p>Versleep de categorieën of gebruik de pijlen. Nieuwe leads verschijnen pas zodra er geen vervallen acties in de persoonlijke selectie over zijn.</p><div data-cl-order>${orderHTML()}</div><h3>Belacties per bedrijf</h3>${matrix(data.companies,draft.companies)}<button type="submit" class="button primary">Bellijstinstellingen opslaan</button></form><h3>Werkvoorraad per gebruiker</h3><p>Nu te behandelen volgens de eigen selectie. Gedeelde acties kunnen bij meerdere gebruikers meetellen. Aankomende afspraken staan hier niet bij.</p><div class="cl-scroll"><table class="cl-matrix"><thead><tr><th>Gebruiker</th><th>Nu te behandelen</th><th>Achterstallig</th><th>Nieuwe leads beschikbaar</th></tr></thead><tbody>${data.users.map(u=>'<tr><th scope="row">'+esc(u.name)+'</th><td>'+u.total+'</td><td>'+u.overdue+'</td><td>'+u.new+'</td></tr>').join('')}</tbody></table></div>`;
  }
  function orderHTML(){return draft.order.map((key,index)=>`<div class="cl-order-row" draggable="true" data-cl-order-key="${key}"><span aria-hidden="true">⠿</span><label><input type="checkbox" data-cl-enabled="${key}" ${draft.enabled[key]?'checked':''}> ${esc(callCategories[key])}</label><button type="button" class="button ghost small" data-cl-move="${key}" data-direction="-1" aria-label="${esc(callCategories[key])} omhoog" ${index===0?'disabled':''}>↑</button><button type="button" class="button ghost small" data-cl-move="${key}" data-direction="1" aria-label="${esc(callCategories[key])} omlaag" ${index===draft.order.length-1?'disabled':''}>↓</button></div>`).join('');}
  const status=(message,error=false)=>{const node=root.querySelector('[data-cl-settings-status]');if(node){node.textContent=message;node.classList.toggle('cl-error',error);}};
  async function refresh(){if(stopped||loading||dirty)return;loading=true;try{const result=await api('/api/call-list/settings');if(stopped)return;data=result;draft=structuredClone(data.config);paint();}catch(e){status(e.message,true);}finally{loading=false;}}
  root.addEventListener('input',()=>{dirty=true;});root.addEventListener('change',e=>{dirty=true;if(e.target.dataset.clEnabled)draft.enabled[e.target.dataset.clEnabled]=e.target.checked;});
  root.addEventListener('click',e=>{toggleCompany(e,root);if(e.target.closest('[data-cl-company]'))dirty=true;const button=e.target.closest('[data-cl-move]');if(!button||button.disabled)return;const from=draft.order.indexOf(button.dataset.clMove),to=from+Number(button.dataset.direction);[draft.order[from],draft.order[to]]=[draft.order[to],draft.order[from]];dirty=true;root.querySelector('[data-cl-order]').innerHTML=orderHTML();});
  let dragged=null;
  root.addEventListener('dragstart',e=>{const row=e.target.closest('[data-cl-order-key]');if(row){dragged=row.dataset.clOrderKey;e.dataTransfer.setData('text/plain',dragged);e.dataTransfer.effectAllowed='move';e.stopPropagation();}});
  root.addEventListener('dragover',e=>{if(dragged&&e.target.closest('[data-cl-order-key]')){e.preventDefault();e.stopPropagation();}});
  root.addEventListener('drop',e=>{const row=e.target.closest('[data-cl-order-key]');if(!row||!dragged)return;e.preventDefault();e.stopPropagation();const target=draft.order.indexOf(row.dataset.clOrderKey);draft.order.splice(draft.order.indexOf(dragged),1);draft.order.splice(target,0,dragged);dragged=null;dirty=true;root.querySelector('[data-cl-order]').innerHTML=orderHTML();});
  root.addEventListener('dragend',()=>{dragged=null;});
  root.addEventListener('submit',async e=>{if(!e.target.matches('[data-cl-settings]'))return;e.preventDefault();e.stopPropagation();const form=e.target,button=form.querySelector('[type=submit]');if(button.disabled)return;button.disabled=true;
    try{const input={...draft,waitDays:Number(form.elements.waitDays.value),companies:readMatrix(form),before:data.config};await api('/api/call-list/settings',{method:'POST',body:input});dirty=false;await onChanged();await refresh();status('Bellijstinstellingen opgeslagen.');}catch(error){status(error.message,true);button.disabled=false;}
  });
  paint();void refresh();return {refresh,isEditing:()=>dirty,destroy(){stopped=true;}};
}
