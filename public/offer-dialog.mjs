import {openNewCustomerDialog} from './customers-ui.mjs';
import {offerRow} from './offers-overview.mjs';
import {bindOfferHistory, contactEditor, historyColumn} from './offer-contact-history.mjs';

const esc = value => String(value ?? '').replace(/[<>&"']/g, c => ({'<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&#39;'}[c]));
const currency = new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
const option = (value,label) => `<option value="${esc(value)}">${esc(label)}</option>`;
const personName = p => [p.firstName,p.lastName].filter(Boolean).join(' ');
function choices(label,name,items,selected) {
  return `<fieldset class="offer-choices"><legend>${label}</legend>${items.map(([value,label],i)=>`<label><input type="radio" name="${name}" value="${value}" ${value===selected?'checked':''}><span>${name==='priority'?`<b aria-hidden="true">${'▮'.repeat(i+1)}</b> `:''}${label}</span></label>`).join('')}</fieldset>`;
}
function noteLinks(value){
  const text=String(value??'');
  let html='', end=0;
  for(const match of text.matchAll(/\bhttps?:\/\/[^\s<>"\x60]+/gi)){
    const raw=match[0];
    let link=raw.replace(/[.,;:!?]+$/,'');
    while(link.endsWith(')')&&link.split(')').length>link.split('(').length)link=link.slice(0,-1);
    let url;
    try{url=new URL(link);}catch{continue;}
    if(!['http:','https:'].includes(url.protocol))continue;
    html+=esc(text.slice(end,match.index))+'<a href="'+esc(url.href)+'" target="_blank" rel="noopener noreferrer">'+esc(link)+'</a>';
    end=match.index+link.length;
  }
  return html+esc(text.slice(end));
}

function documentLink(label,caption,url) {
  const content=`<strong>${label} ↗</strong><small>${caption}</small>`;
  return url?`<a class="offer-document" href="${esc(url)}" target="_blank" rel="noopener">${content}</a>`:`<span class="offer-document" aria-disabled="true">${content}</span>`;
}
function status(job){
  if(job.lossReason)return 'Niet gekregen · '+(job.lossReason==='Andere reden'?job.lossDetail:job.lossReason);
  return job.won?'Opdracht gegund':job.closed?'Offerte afgewezen':job.upsellProject?'DV-upsell · doorvoeringen aanbieden':'Offerte verzonden · opvolgen';
}
export function offerFooter(job,company,canEdit,view){
  const rights=job.offerRights;
  const active=!job.closed&&!job.won;
  const canChangePrice=canEdit&&active&&job.canEditAmount;
  return `<footer class="offer-wide-footer"><div class="offer-footer-actions">
      <button type="button" data-loss ${(rights?.status??canEdit)&&active?'':'hidden'}>Offerte niet gekregen</button>
      ${(rights?.archive??canEdit)&&job.lossReason&&!job.won&&view==='archive'?'<button type="button" class="offers-primary" data-restore>Terugzetten naar Offertes</button>':''}
      ${(rights?.convert??canEdit)&&(job.sentCalc||job.canAcceptManual)&&active?'<button type="button" data-accept>Offerte akkoord</button>':''}
      ${(rights?.edit??canEdit)&&job.calc&&active&&company.allowed.includes('calculeren')?'<button type="button" data-edit-offer>Offerte wijzigen</button>':''}
      ${canChangePrice?'<button type="button" data-change-price>Prijs wijzigen</button>':''}
      ${(rights?.send??canEdit)&&job.issued&&job.version&&active?'<button type="button" data-manual-reminder>Herinnering versturen</button>':''}
    </div><div class="offer-footer-save"><span data-offers-message role="status"></span><button type="button" data-offer-close>Sluiten</button>
      ${canEdit?'<button class="offers-primary" name="action" value="updateOffer">Opslaan</button>':''}</div></footer>`;
}
export function showOfferDetail(host,dialog,job,canEdit){
  const row=offerRow(job), company=host.data.companies.find(c=>c.id===job.company);
  const general=job.offerRights?.edit??canEdit;
  const pdf=job.offerRights?.download===false?null:job.uploadedOffer?'/api/steel/pdf?job='+encodeURIComponent(job.id)+'&open=1&uploaded=1':job.version?'/api/steel/pdf?job='+encodeURIComponent(job.id)+'&open=1&version='+job.version:null;
  const rights=job.offerRights;
  const active=!job.closed&&!job.won;
  const canChangePrice=canEdit&&active&&job.canEditAmount;
  const pdfButton=url=>rights?.download===false?'':documentLink('Offerte openen',job.uploadedOffer?'Geüploade PDF':url?'PDF · versie '+job.version:'Nog geen PDF toegevoegd',url);
  const amountValue=cents=>cents==null?'':(cents/100).toFixed(2).replace('.',',');
  const money=cents=>cents==null?'—':currency.format(cents/100);
  dialog.innerHTML=`<header class="offer-wide-header">
    <div><div class="offer-identity"><span class="offer-kind offer-kind-${esc(row.type)}">${esc(row.type)}</span><strong>${esc(row.number)}</strong><span data-status></span></div>
    <h2 id="offer-dialog-title">${esc(job.name)}</h2><p data-company-title></p><p class="offer-calculator">Calculator <strong>${esc(job.calculatorName||'Niet vastgelegd')}</strong></p></div>
    <div class="offer-header-actions"><div class="offer-price"><small>Offertebedrag</small><div><strong class="offer-total">${money(row.amount)}</strong><span>excl. btw</span></div></div>
    <nav class="offer-documents" aria-label="Documenten"><span data-pdf>${pdfButton(pdf)}</span><span data-drawing-slot hidden></span></nav>
    <button type="button" data-offer-close aria-label="Pop-up sluiten">×</button></div></header>
    <form data-detail><input type="hidden" name="company" value="${esc(job.company)}"><input type="hidden" name="job" value="${esc(job.id)}">
    <div class="offer-wide-columns">
      ${historyColumn()}
      <div class="offer-wide-middle">${contactEditor()}
        <fieldset class="offer-controls offer-features" ${canEdit?'':'disabled'}><h3>Kenmerken</h3>
        ${choices('Aanbesteding / opdracht','requestType',[['aanbesteding','Aanbesteding'],['opdracht','Opdracht']],job.requestType)}
        ${choices('Kans','priority',[['laag','Laag'],['gemiddeld','Gemiddeld'],['hoog','Hoog']],job.offerPriority)}
        <label>Verwachte uitvoerweek<input type="week" name="executionWeek" value="${esc(job.executionWeek)}"></label></fieldset>
      </div>
      <div class="offer-wide-right"><section class="offer-client-card">
        <div class="offer-section-heading"><h3>Klant</h3><div data-directory></div></div>
        <label>Bedrijf<input name="customer" value="${esc(row.company)}" maxlength="180" readonly></label>
        <div class="offer-contact-pair" data-company-contact></div><div data-person></div></section>
        ${job.canManageOffer?`<section class="offer-management">
          <button type="button" data-management-toggle aria-expanded="false" aria-controls="offer-management-fields"><span aria-hidden="true">▸</span>
            <span><strong>Offertebeheer</strong><small data-management-summary></small></span></button>
          <fieldset id="offer-management-fields" class="offer-controls" hidden>
          ${job.canMoveOffer?`<label>Eigen bedrijf<select name="targetCompany">${host.data.companies.map(c=>option(c.id,c.name)).join('')}</select></label>`:`<p><small>Eigen bedrijf</small>${esc(company.name)}</p>`}
          ${canChangePrice?`<label>Offertebedrag (€ excl. btw)<input name="manualAmount" inputmode="decimal" placeholder="0,00" maxlength="16" value="${amountValue(job.manualAmountCents)}"></label>`:`<p><small>Offertebedrag (€ excl. btw)</small>${money(row.amount)}</p>`}
          ${pdf?'':`<label data-pdf-upload>Offerte-PDF toevoegen<input type="file" name="offerFile" accept=".pdf,application/pdf"><small>Maximaal 2,6 MB</small></label>`}
          </fieldset></section>`:''}
      </div>
    </div>
    ${offerFooter(job,company,canEdit,host.view)}</form>
    <dialog class="offer-customer-picker" aria-labelledby="offer-picker-title">
      <h2 id="offer-picker-title">Klantenbestand</h2>
      <label>Zoek een klant<input type="search" data-customer-search placeholder="Bedrijfsnaam, plaats of postcode"></label>
      <div data-customer-results></div>
      <footer><button type="button" data-create-customer>Nieuwe klant</button><button type="button" data-manual>Handmatig invullen</button><button type="button" data-picker-cancel>Annuleren</button></footer>
    </dialog>
    <dialog class="offer-loss" aria-labelledby="loss-title"><h2 id="loss-title">Offerte niet gekregen</h2><p>${esc(row.number)} · ${esc(job.name)}</p>
    ${job.calc?'<p>Na bevestiging gaat de gekoppelde offerte ook naar Archief in de Calculator.</p>':''}
    <label>Reden<select data-reason aria-label="Reden">${option('','Kies een reden')}${[...company.lossReasons,'Andere reden'].map(r=>option(r,r)).join('')}</select></label><small>De redenen in deze lijst stel je in via Beheer.</small>
    <label>Andere reden of toelichting<textarea rows="3" maxlength="2000" data-explanation></textarea></label><small data-required></small><p data-loss-error role="alert"></p><footer><button type="button" data-cancel>Annuleren</button><button type="button" data-report disabled>Melden als niet gekregen</button></footer></dialog>
    ${canChangePrice?`<dialog class="offer-loss" data-price-dialog aria-labelledby="offer-price-title">
      <h2 id="offer-price-title">Prijs wijzigen</h2>
      <form data-price-form>
        <label>Offertebedrag excl. btw (€)<input required name="amount" inputmode="decimal" maxlength="16" placeholder="0,00"></label>
        <p data-price-error role="alert"></p>
        <footer><button type="button" data-price-cancel>Annuleren</button><button class="offers-primary">Opslaan</button></footer>
      </form>
    </dialog>`:''}`;
  const q=s=>dialog.querySelector(s),form=q('[data-detail]'),el=form.elements;
  if(rights){
    for(const input of form.querySelectorAll('[name="priority"]'))input.disabled=!rights.chance;
    for(const input of form.querySelectorAll('[name="executionWeek"],[name="requestType"]'))input.disabled=!general;
  }
  if(job.calc&&rights?.drawing!==false){
    const slot=q('[data-drawing-slot]');
    host.api('steel/action',{action:'checkDrawing',company:job.company,job:job.id}).then(result=>{
      if(slot.isConnected&&result.available)slot.outerHTML=documentLink('Tekening openen',result.current?'Huidige Calculator-PDF':'Verzonden PDF',
        '/api/steel/sent-drawing?job='+encodeURIComponent(job.id)+(result.current?'&current=1':''));
    }).catch(()=>{ /* Toon de knop alleen bij een bevestigde tekening. */ });
  }
  const paintStatus=()=>{q('[data-status]').textContent=status(job);q('[data-status]').classList.toggle('is-lost',!!job.lossReason||!!job.closed);};
  paintStatus();
  const title=()=>{q('[data-company-title]').textContent=el.customer.value||'—';};
  title();el.customer.oninput=title;
  const message=q('[data-offers-message]');
  const fields={requestType:'requestType',priority:'offerPriority',executionWeek:'executionWeek',contactDate:'contactDate',
    customer:'customer',customerId:'customerRef',contactName:'contactName',phone:'phone',email:'email',contactRole:'contactRole'};
  if(el.targetCompany)el.targetCompany.value=job.company;
  function changedValues(data){
    return Object.entries(fields).some(([field,key])=>String(data.get(field)??'')!==String(job[key]??'')&&
      (field!=='customerId'||data.has(field)));
  }
  function updateMessage(){
    const data=new FormData(form);
    if(rights?.callback===false)data.set('contactDate',job.contactDate||'');
    if(rights?.chance===false)data.set('priority',job.offerPriority||'');
    if(!general){data.set('executionWeek',job.executionWeek||'');data.set('requestType',job.requestType||'');}
    const changed=history.dirty()||changedValues(data)||Boolean(el.offerFile?.files.length)||
      Boolean(el.targetCompany&&el.targetCompany.value!==job.company)||
      Boolean(el.manualAmount&&el.manualAmount.value.trim()!==el.manualAmount.defaultValue);
    message.textContent=!canEdit||!changed?'':history.dirty()?'Nog niet opgeslagen · wordt ook bij sluiten bewaard':'Nog niet opgeslagen · kies Opslaan';
    message.classList.remove('is-saved');
  }
  const history=bindOfferHistory(dialog,{job,canEdit,esc,noteLinks,onChange:updateMessage});
  function route(action,payload={}){
    return host.api('steel/action',{action,job:job.id,company:job.company,...payload});
  }
  function paintAmount(){
    const input=el.manualAmount?.value.trim();
    const clean=input?.replace(/\.(?=.*[,])/g,'').replace(',','.');
    const value=el.manualAmount?(clean===''?null:/^\d{1,9}(?:\.\d{1,2})?$/.test(clean)?Math.round(Number(clean)*100):job.manualAmountCents):offerRow(job).amount;
    q('.offer-total').textContent=money(value);
    const summary=q('[data-management-summary]');
    if(summary)summary.textContent=[el.targetCompany?.selectedOptions[0]?.textContent||company.name,money(value),
      job.uploadedOffer||job.version?'PDF toegevoegd':'nog geen PDF'].join(' · ');
  }
  paintAmount();
  const management=q('[data-management-toggle]');
  if(management)management.onclick=()=>{
    const fields=q('#offer-management-fields');fields.hidden=!fields.hidden;
    management.setAttribute('aria-expanded',String(!fields.hidden));management.firstElementChild.textContent=fields.hidden?'▸':'▾';
  };
  form.addEventListener('input',()=>{paintAmount();updateMessage();});
  form.addEventListener('change',()=>{paintAmount();updateMessage();});
  for(const radio of form.querySelectorAll('input[name="priority"]')){
    let checked;
    radio.addEventListener('pointerdown',()=>{checked=radio.checked;});
    radio.addEventListener('keydown',e=>{if(e.key===' ')checked=radio.checked;});
    radio.closest('label').addEventListener('pointerdown',()=>{checked=radio.checked;});
    radio.addEventListener('click',()=>{
      if(checked){radio.checked=false;updateMessage();}
      checked=false;
    });
  }
  let contact={contactName:job.contactName||'',contactRole:job.contactRole||'',phone:job.phone||'',email:job.email||''},people=[],request=0,editing=false;
  let roleOptions=[['werkvoorbereider','Werkvoorbereider'],['calculator','Calculator'],['projectleider','Projectleider']];
  const save=q('[value="updateOffer"]');
  function renderPerson(){
    editing=false;if(save)save.disabled=!history.ready();
    q('[data-person]').innerHTML=`<div class="offer-person"><div><small>Contactpersoon</small><strong>${esc(contact.contactName)||'—'}</strong>${contact.contactRole?'<small>'+esc(roleOptions.find(([value])=>value===contact.contactRole)?.[1]||contact.contactRole)+'</small>':''}</div>${general?'<button type="button" data-edit>Wijzigen</button>':''}</div>`+
      '<div class="offer-contact-pair">'+[['phone','Telefoon','tel:'],['email','E-mail','mailto:']].map(([key,label,scheme])=>`<p><small>${label}</small>${contact[key]?`<a href="${scheme}${esc(contact[key])}">${esc(contact[key])}</a>`:'—'}</p>`).join('')+'</div>'+
      Object.entries(contact).map(([key,value])=>`<input type="hidden" name="${key}" value="${esc(value)}">`).join('');
    if(general)q('[data-edit]').onclick=editPerson;
  }
  function editPerson(){
    editing=true;save.disabled=true;
    q('[data-person]').innerHTML=`<label>Contactpersoon<select data-people aria-label="Contactpersoon">${option('','Kies een contactpersoon')}${people.map(p=>option(p.id,personName(p.values))).join('')}${option('new','Nieuwe contactpersoon')}</select></label>`+
      [['contactName','Naam','text',180],['phone','Telefoon','tel',80],['email','E-mail','email',254]].map(([key,label,type,max])=>`<label>${label}<input data-field="${key}" type="${type}" maxlength="${max}" value="${esc(contact[key])}"></label>`).join('')+
      '<label>Functie<select data-field="contactRole" aria-label="Functie">'+option('','Kies een functie')+
      roleOptions.filter(([value,,hidden])=>!hidden||value===contact.contactRole).map(([value,label])=>option(value,label)).join('')+
      '</select></label><button type="button" data-apply>Toepassen</button> <button type="button" data-discard>Annuleren</button>';
    q('[data-field="contactRole"]').value=contact.contactRole;
    q('[data-people]').onchange=e=>{const v=people.find(p=>p.id===e.target.value)?.values||{};
      for(const [key,value] of Object.entries({contactName:personName(v),contactRole:v.role,phone:v.phone,email:v.email}))q('[data-field="'+key+'"]').value=value||'';};
    q('[data-discard]').onclick=()=>{renderPerson();q('[data-edit]').focus();};
    q('[data-apply]').onclick=()=>{if(!q('[data-field="email"]').reportValidity())return;
      contact=Object.fromEntries([...dialog.querySelectorAll('[data-field]')].map(input=>[input.dataset.field,input.value.trim()]));renderPerson();updateMessage();q('[data-edit]').focus();};
    q('[data-people]').focus();
  }
  renderPerson();
  const normalizedName=value=>String(value||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('nl-NL');
  async function loadPeople(id,autofill,imported=false){
    const token=++request;people=[];
    if(!id)return;
    try{const data=await host.api('customers/'+encodeURIComponent(id));
      if(token!==request||!form.isConnected)return;
      people=data.contacts;
      if(!editing&&contact.contactName&&!contact.contactRole){
        const matches=people.filter(p=>normalizedName(personName(p.values))===normalizedName(contact.contactName)&&(!contact.email||normalizedName(p.values.email)===normalizedName(contact.email)));
        if(matches.length===1&&matches[0].values.role){contact.contactRole=matches[0].values.role;renderPerson();}
      }
      if(editing){const select=q('[data-people]');select.innerHTML=option('','Kies een contactpersoon')+people.map(p=>option(p.id,personName(p.values))).join('')+option('new','Nieuwe contactpersoon');}
      else if(autofill&&!Object.values(contact).some(Boolean)){
        const matches=imported&&job.sourceContactName?people.filter(p=>normalizedName(personName(p.values))===normalizedName(job.sourceContactName)):[];
        const selected=(imported&&people.find(p=>p.id===job.sourceContactRef))||(matches.length===1?matches[0]:null)||
          (people.length===1&&!(imported&&(job.sourceContactRef||job.sourceContactName))?people[0]:null);
        if(selected){const v=selected.values;contact={contactName:personName(v),contactRole:v.role||'',email:v.email||'',phone:v.phone||''};renderPerson();}
        else if(people.length>1&&general)host.msg('Kies via Wijzigen de contactpersoon voor deze offerte.');
      }
    }catch{if(token===request&&form.isConnected)host.msg('Contactpersonen konden niet worden geladen.');}
  }
  async function directory(){
    if(rights?.customers===false)return;
    try{const data=await host.api('customers');if(!form.isConnected)return;
      roleOptions=data.definitions?.contact?.find(field=>field.key==='role')?.options||roleOptions;
      const customers=data.customers.slice().sort((a,b)=>a.values.name.localeCompare(b.values.name,'nl'));
      q('[data-directory]').innerHTML='<input type="hidden" name="customerId">'+(general?'<button type="button" data-book aria-haspopup="dialog">Boek om</button>':'');
      const select=el.customerId;select.disabled=!general;
      const matches=job.sentCalc?customers.filter(c=>normalizedName(c.values.name)===normalizedName(job.customer)):[];
      const source=customers.find(c=>c.id===job.sourceCustomerRef);
      select.value=job.customerRef||source?.id||(matches.length===1?matches[0].id:'');
      if(select.value){el.customer.value=customers.find(c=>c.id===select.value)?.values.name||el.customer.value;title();}
      el.customer.readOnly=!general||!!select.value;
      function showCompanyContact(){
        const values=customers.find(c=>c.id===select.value)?.values;
        const target=q('[data-company-contact]');
        if(!values){target.replaceChildren();return;}
        const phoneFields=(data.definitions?.customer||[]).filter(f=>f.type==='tel'&&f.key!=='phone'&&!/fax/i.test(f.label)&&values[f.key]);
        const phone=values.phone||(phoneFields.length===1?values[phoneFields[0].key]:'');
        target.innerHTML=[['Telefoon bedrijf',phone,'tel:'],['E-mail bedrijf',values.email,'mailto:']].map(([label,value,scheme])=>
          '<p><small>'+label+'</small>'+(value?'<a href="'+scheme+esc(scheme==='tel:'?value.replace(/[\s().-]/g,'').replaceAll('#','%23'):value)+'">'+esc(value)+'</a>':'—')+'</p>').join('');
      }
      showCompanyContact();
      select.onchange=()=>{showCompanyContact();el.customer.value=customers.find(c=>c.id===select.value)?.values.name||'';el.customer.readOnly=!!select.value;title();contact={contactName:'',contactRole:'',phone:'',email:''};renderPerson();updateMessage();void loadPeople(select.value,true);};
      if(general){
        const picker=q('.offer-customer-picker'),search=q('[data-customer-search]'),results=q('[data-customer-results]');
        function renderList(){
          const query=normalizedName(search.value);
          const matches=customers.filter(({values:v})=>normalizedName([v.name,v.city,v.postalCode].join(' ')).includes(query));
          results.innerHTML=matches.map(({id,values:v})=>'<button type="button" data-pick="'+esc(id)+'"><strong>'+esc(v.name)+'</strong><small>'+esc([v.streetAndNumber,v.postalCode,v.city].filter(Boolean).join(', '))+'</small></button>').join('')||'<p>Geen klanten gevonden.</p>';
        }
        function choose(id){
          if(id!==select.value){select.value=id;select.onchange();}
          picker.close();
          if(!id)el.customer.focus();
        }
        q('[data-book]').onclick=()=>{search.value='';renderList();picker.showModal();search.focus();};
        search.oninput=renderList;
        results.onclick=e=>{const button=e.target.closest('[data-pick]');if(button)choose(button.dataset.pick);};
        q('[data-create-customer]').onclick=()=>{
          picker.close();
          openNewCustomerDialog(dialog,{fields:data.definitions.customer,name:search.value.trim()||el.customer.value,
            api:host.api.bind(host),onSelect:customer=>{
              if(!customers.some(item=>item.id===customer.id))customers.push(customer);
              if(select.value!==customer.id){select.value=customer.id;select.onchange();}
            }});
        };
        q('[data-manual]').onclick=()=>choose('');
        q('[data-picker-cancel]').onclick=()=>picker.close();
      }
      await loadPeople(select.value,true,!!job.sentCalc&&(!job.customerRef||!job.sourceCustomerRef||job.customerRef===job.sourceCustomerRef));
    }catch{/* The existing customer remains linked when directory access is unavailable. */}
  }
  const loss=q('.offer-loss'),reason=q('[data-reason]'),detail=q('[data-explanation]'),report=q('[data-report]');
  function validate(){detail.required=reason.value==='Andere reden';q('[data-required]').textContent=detail.required?'Verplicht bij "Andere reden".':'Optioneel.';
    report.disabled=!reason.value||(detail.required&&!detail.value.trim());}
  reason.onchange=detail.oninput=validate;
  const editOffer=q('[data-edit-offer]');
  if(editOffer)editOffer.onclick=()=>{
    const query=new URLSearchParams({offerteCalculatie:job.id,offerteBedrijf:job.company});
    window.open('/?'+query+'#calculator','_blank','noopener');
  };
  const accept=q('[data-accept]');
  if(accept)accept.onclick=()=>{if(!host.busy)host.showAcceptance(job.sentCalc,dialog,job.id,flushContact);};
  if(canChangePrice){
    const priceDialog=q('[data-price-dialog]'),priceForm=q('[data-price-form]');
    const status=q('[data-price-error]'),cancel=q('[data-price-cancel]');
    const amount=priceForm.elements.amount,submit=priceForm.querySelector('button[type="submit"], .offers-primary');
    q('[data-change-price]').onclick=()=>{
      amount.value=job.manualAmountCents==null?'':(job.manualAmountCents/100).toFixed(2).replace('.',',');
      status.textContent='';
      priceDialog.showModal();
      amount.select();
    };
    cancel.onclick=()=>priceDialog.close();
    priceDialog.oncancel=e=>{if(submit.disabled)e.preventDefault();};
    priceForm.onsubmit=async e=>{
      e.preventDefault();
      e.stopPropagation();
      if(submit.disabled)return;
      submit.disabled=true;
      cancel.disabled=true;
      status.textContent='';
      try{
        const {cents,entry}=await host.api('steel/action',{action:'changeOfferAmount',company:job.company,job:job.id,
          manualAmount:amount.value,originalAmountCents:String(job.manualAmountCents??'')});
        job.manualAmountCents=cents;
        if(entry){
          job.events=[entry,...(job.events||[])];
          history.log(entry);
        }
        if(el.manualAmount)el.manualAmount.defaultValue=el.manualAmount.value=amountValue(cents);
        paintAmount();refreshRow();
        showSaved('Offertebedrag opgeslagen.');
        priceDialog.close();
      }catch(error){status.textContent=error.message;}
      finally{submit.disabled=false;cancel.disabled=false;}
    };
  }
  const restore=q('[data-restore]');
  if(restore)restore.onclick=async()=>{
    if(host.busy||!confirm('Offerte '+row.number+' terugzetten naar de lijst Offertes? Niet-opgeslagen wijzigingen gaan verloren.'))return;
    host.busy=true;
    form.inert=true;
    try{
      await flushContact();
      await host.api('steel/action',{action:'restoreOffer',company:job.company,job:job.id});
      Object.assign(job,{closed:false,lossReason:null,lossDetail:null});
      host.offerDialogId=null;
      host.editing=false;
      dialog.close();
      host.draw();
      host.msg('Offerte '+row.number+' is teruggezet naar Offertes.');
    }catch(error){host.msg(error.message);}
    finally{host.busy=false;form.inert=false;}
  };
  const reminder=q('[data-manual-reminder]');
  if(reminder)reminder.onclick=async()=>{
    if(job.mailBlocked){host.msg(job.mailBlocked);return;}
    if(!confirm(job.mailFrom?'Herinnering versturen vanaf '+job.mailFrom+'?':'Een herinnering versturen voor deze offerte?'))return;
    reminder.disabled=true;
    try{
      const result=await host.api('steel/action',{action:'manualReminder',job:job.id,company:job.company,version:job.version,from:job.mailFrom});
      host.msg(result.sent?'Herinnering verstuurd. Een volgende automatische termijn rekent vanaf dit verzendmoment.':'De herinnering staat in de verzendrij.');
    }catch(error){host.msg(error.message);}
    finally{reminder.disabled=false;}
  };
  q('[data-loss]').onclick=()=>{reason.value='';detail.value='';q('[data-loss-error]').textContent='';validate();loss.showModal();};
  q('[data-cancel]').onclick=()=>loss.close();
  report.onclick=async()=>{const selected=reason.value,explanation=detail.value.trim();report.disabled=true;
    reason.disabled=detail.disabled=q('[data-cancel]').disabled=true;loss.oncancel=e=>e.preventDefault();
    try{await flushContact();
      const result=await route('reportOfferLost',{reason:selected,detail:explanation});
      Object.assign(job,{closed:true,lossReason:selected,lossDetail:explanation});paintStatus();q('[data-loss]').hidden=true;
      history.update(result.history);for(const node of dialog.querySelectorAll('[data-accept],[data-change-price],[data-edit-offer],[data-manual-reminder]'))node.hidden=true;
      if(el.manualAmount){el.manualAmount.value=el.manualAmount.defaultValue;el.manualAmount.disabled=true;}
      loss.close();
    }catch(e){q('[data-loss-error]').textContent=e.message;}finally{reason.disabled=detail.disabled=q('[data-cancel]').disabled=false;loss.oncancel=null;validate();}};
  dialog.addEventListener('close',e=>{if(e.target!==dialog)return;host.offerDialogId=null;if(job.lossReason&&dialog.isConnected)host.draw();},{once:true});
  function isBackdrop(event){
    if(event.target!==dialog)return false;
    const rect=dialog.getBoundingClientRect();
    return event.clientX<rect.left||event.clientX>=rect.right||event.clientY<rect.top||event.clientY>=rect.bottom;
  }
  let pressedBackdrop=false;
  dialog.onpointerdown=event=>{pressedBackdrop=event.button===0&&isBackdrop(event);};
  dialog.onpointercancel=()=>{pressedBackdrop=false;};
  dialog.onclick=event=>{
    if(pressedBackdrop&&isBackdrop(event))void closeOffer();
    pressedBackdrop=false;
  };
  function showSaved(value){
    message.textContent=value;
    message.classList.add('is-saved');
  }
  function refreshRow(){
    host.offerRows=host.offerRows.map(item=>item.id===row.id?offerRow(job):item);
    host.drawOfferResults();
  }
  async function flushContact(){
    const contact=history.payload();
    if(!contact)return;
    const result=await route('saveOfferContact',{contact});
    history.update(result.history,result.contact);
  }
  async function closeOffer(){
    if(host.busy||q('[data-manual-reminder]')?.disabled)return;
    host.busy=true;
    try{
      const contact=history.payload();
      form.inert=true;
      if(contact){const result=await route('saveOfferContact',{contact});history.update(result.history,result.contact);}
      dialog.close();
    }
    catch(error){message.textContent=error.message;message.classList.remove('is-saved');}
    finally{host.busy=false;form.inert=false;}
  }
  for(const button of dialog.querySelectorAll('[data-offer-close]'))button.onclick=e=>{e.stopPropagation();void closeOffer();};
  dialog.oncancel=e=>{if(e.target===dialog){e.preventDefault();void closeOffer();}};
  form.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();
    if(host.busy||!canEdit||editing||!history.ready())return;
    const data=new FormData(form),payload=Object.fromEntries(data);
    if(rights?.callback===false)payload.contactDate=job.contactDate;
    if(rights?.chance===false)payload.priority=job.offerPriority;
    const file=data.get('offerFile');
    delete payload.offerFile;
    delete payload.manualAmount;
    if(el.manualAmount&&!el.manualAmount.disabled&&el.manualAmount.value.trim()!==el.manualAmount.defaultValue){
      payload.manualAmount=el.manualAmount.value;
      payload.originalAmountCents=String(job.manualAmountCents??'');
    }
    host.busy=true;
    try{
      payload.contact=history.payload();
      form.inert=true;
      if(file?.name){
        if(file.size>2600000)throw Error('Kies een PDF van maximaal 2,6 MB.');
        payload.offerPdfName=file.name;
        payload.offerPdf=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onload=()=>resolve(String(reader.result).split(',')[1]);
          reader.onerror=()=>reject(Error('De PDF kon niet worden gelezen.'));
          reader.readAsDataURL(file);
        });
      }
      const result=await route('updateOffer',payload);
      const oldCompany=job.company;
      Object.assign(job,result.offer);
      if(el.manualAmount)el.manualAmount.defaultValue=el.manualAmount.value=amountValue(job.manualAmountCents);
      if(job.uploadedOffer&&file?.name){
        q('[data-pdf]').innerHTML=pdfButton('/api/steel/pdf?job='+encodeURIComponent(job.id)+'&open=1&uploaded=1');
        q('[data-pdf-upload]')?.remove();
      }
      const parts=['Opgeslagen'];
      if(result.contact?.status)parts.push(result.contact.status==='added'?'contactmoment toegevoegd aan de geschiedenis':'contactmoment bijgewerkt');
      if(result.logged)parts.push(result.logged+(result.logged===1?' wijziging gelogd':' wijzigingen gelogd'));
      const confirmation=parts.join(' · ');
      if(oldCompany!==job.company){
        if(host.offerView.companyId)host.offerView.companyId=job.company;
        await host.load();
        const newMessage=host.shadowRoot.querySelector('[data-offers-message]');
        if(newMessage){newMessage.textContent=confirmation;newMessage.classList.add('is-saved');}
      }else{
        history.update(result.history,result.contact);
        paintAmount();refreshRow();
        showSaved(confirmation);
      }
    }catch(error){message.textContent=error.message;message.classList.remove('is-saved');}
    finally{host.busy=false;form.inert=false;}
  };
  if(!dialog.open)dialog.showModal();
  route('offerHistory').then(data=>{
    if(!form.isConnected)return;
    history.load(data);
    if(save)save.disabled=editing;
  }).catch(error=>{if(form.isConnected)history.fail(error.message);});
  void directory();
}

