import {openNewCustomerDialog,openNewContactDialog} from './customers-ui.mjs';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const name=person=>[person.values.firstName,person.values.lastName].filter(Boolean).join(' ').trim();
export async function chooseCommitmentCustomer(parent,{api,item}){
  const directory=await api('/api/customers');
  if(!parent.isConnected)return null;
  const customerName=item.contactCompany||item.organization||'',normalize=s=>s.trim().toLocaleLowerCase('nl-NL');
  let customers=directory.customers,customer=null,contacts=[],loading=false;
  const matches=customers.filter(c=>normalize(c.values.name)===normalize(customerName));
  const dialog=document.createElement('dialog');dialog.className='cl-delete-dialog cl-commitment-dialog';
  dialog.innerHTML=`<form><h2>Toezegging voor offerte</h2><p>Controleer de klant en kies een contactpersoon. Daarna komt deze lead onder Nieuw → Wachten op stukken.</p><label class="field"><span>Klant</span><select name="customer" required><option value="">Kies een klant</option></select></label><button type="button" class="button secondary" data-add-customer>Klantgegevens aanvullen / nieuwe klant</button><label class="field"><span>Contactpersoon</span><select name="contact" required><option value="">Kies eerst een klant</option></select></label><button type="button" class="button secondary" data-add-contact disabled>Contactpersoon toevoegen</button><p role="status" data-message></p><div class="cl-delete-actions"><button type="button" class="button secondary" data-cancel>Annuleren</button><button type="submit" class="button primary">Toezegging bevestigen</button></div></form>`;
  const form=dialog.querySelector('form'),customerInput=form.elements.customer,contactInput=form.elements.contact,message=dialog.querySelector('[data-message]'),addContact=dialog.querySelector('[data-add-contact]'),confirm=form.querySelector('[type=submit]');
  const directoryApi=(path,body)=>api('/api/'+path,body?{method:'POST',body}:undefined);
  function drawCustomers(selected=''){customerInput.innerHTML='<option value="">Kies een klant</option>'+customers.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.values.name)+'</option>').join('');customerInput.value=selected;}
  async function loadCustomer(id,selectedContact=''){
    customer=null;contacts=[];addContact.disabled=confirm.disabled=true;contactInput.innerHTML='<option value="">Kies een contactpersoon</option>';
    if(!id)return;loading=true;
    try{
      const details=await api('/api/customers/'+encodeURIComponent(id));if(!dialog.isConnected||customerInput.value!==id)return;
      customer=details.customer;contacts=details.contacts.filter(p=>name(p));
      contactInput.innerHTML='<option value="">Kies een contactpersoon</option>'+contacts.map(p=>'<option value="'+esc(p.id)+'">'+esc(name(p))+(p.values.email?' · '+esc(p.values.email):'')+'</option>').join('');
      const matching=contacts.filter(p=>item.email&&p.values.email?.toLowerCase()===item.email.toLowerCase()||item.contactName&&normalize(name(p))===normalize(item.contactName));
      contactInput.value=selectedContact||(matching.length===1?matching[0].id:contacts.length===1?contacts[0].id:'');
      message.textContent=contacts.length?'Controleer de contactpersoon voor deze aanvraag.':'Voeg een contactpersoon toe voordat je de toezegging bevestigt.';
      addContact.disabled=false;confirm.disabled=false;
    }catch(error){message.textContent=error.message;}finally{loading=false;}
  }
  customerInput.onchange=()=>void loadCustomer(customerInput.value);
  const createCustomer=()=>openNewCustomerDialog(dialog,{fields:directory.definitions.customer,name:customerName,api:directoryApi,onSelect:created=>{customers=[...customers.filter(c=>c.id!==created.id),created];drawCustomers(created.id);void loadCustomer(created.id);}});
  dialog.querySelector('[data-add-customer]').onclick=createCustomer;
  addContact.onclick=()=>{if(customer)openNewContactDialog(dialog,{fields:directory.definitions.contact,customer,api:directoryApi,onSelect:result=>void loadCustomer(customer.id,result.contactId)});};
  drawCustomers(matches.length===1?matches[0].id:'');
  parent.append(dialog);dialog.showModal();
  return new Promise(resolve=>{
    let selected=null;
    const close=()=>{if(dialog.open)dialog.close();};parent.addEventListener('close',close,{once:true});
    dialog.addEventListener('close',()=>{parent.removeEventListener('close',close);dialog.remove();resolve(selected);},{once:true});
    dialog.addEventListener('cancel',e=>e.stopPropagation());
    dialog.querySelector('[data-cancel]').onclick=close;
    form.onsubmit=e=>{e.preventDefault();e.stopPropagation();if(loading||!customer||customer.id!==customerInput.value||!contacts.some(p=>p.id===contactInput.value))return;selected={customerId:customer.id,contactId:contactInput.value};close();};
    if(matches.length===1)void loadCustomer(matches[0].id);else if(!matches.length){message.textContent='Deze klant is nog niet gevonden. Vul de klantgegevens aan en voeg een contactpersoon toe.';createCustomer();}
  });
}
