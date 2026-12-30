import {relativeContact} from './offers-overview.mjs';

const types = {
  spoken: ['Gebeld · gesproken', '☎'],
  'no-answer': ['Gebeld · geen gehoor', '☎×'],
  email: ['E-mail', '✉'],
  note: ['Notitie', '▤'],
};
const localDay = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Amsterdam', year:'numeric', month:'2-digit', day:'2-digit'});
const plainDate = new Intl.DateTimeFormat('nl-NL', {timeZone:'UTC', weekday:'short', day:'numeric', month:'short'});
const longDate = new Intl.DateTimeFormat('nl-NL', {timeZone:'UTC', weekday:'short', day:'numeric', month:'short', year:'numeric'});
const time = new Intl.DateTimeFormat('nl-NL', {timeZone:'Europe/Amsterdam', hour:'2-digit', minute:'2-digit'});
const deadline = saved => time.format(saved+600000);
const firstUpper = value => value ? value[0].toUpperCase()+value.slice(1) : '';
const daysBetween = (day,today) => Math.round((Date.parse(day)-Date.parse(today))/86400000);
function nearDate(day,today) {
  const days=daysBetween(day,today);
  return days<0 ? (-days)+(days===-1?' dag':' dagen')+' geleden' :
    days===0 ? 'Vandaag' : firstUpper(relativeContact(day,today).text);
}
function formatDate(day,today) {
  return (day.slice(0,4)===today.slice(0,4)?plainDate:longDate).format(new Date(day+'T00:00:00Z'));
}

export function historyColumn() {
  return `<section class="offer-history" aria-labelledby="offer-history-title">
    <div class="offer-history-head"><div class="offer-section-heading"><h3 id="offer-history-title">Contactgeschiedenis</h3>
      <div class="offer-history-toggle" role="group" aria-label="Contactgeschiedenis filteren">
        <button type="button" data-history-filter="all" aria-pressed="true">Alles <span data-history-all></span></button>
        <button type="button" data-history-filter="contact" aria-pressed="false">Contactmomenten <span data-history-count></span></button>
      </div>
    </div><div class="offer-history-stats">
      <div><small>Volgend contact</small><strong data-next-date></strong><small data-next-relative></small></div>
      <div><small>Laatste contact</small><strong data-last-date></strong><small data-last-relative></small></div>
      <div><small>Gebeld</small><strong data-calls></strong><small data-call-split></small></div>
    </div></div>
    <div class="offer-history-scroll" tabindex="0" role="region" aria-label="Alle regels van de contactgeschiedenis">
      <p data-history-loading role="status">Contactgeschiedenis laden…</p>
      <p class="offer-history-empty" data-history-empty hidden>Nog geen contactmomenten vastgelegd.</p>
      <ol data-history></ol>
    </div>
  </section>`;
}
export function contactEditor() {
  return `<fieldset class="offer-contact-editor" data-contact-editor disabled>
    <div class="offer-section-heading"><h3 data-contact-heading>Contactmoment vastleggen</h3><span data-contact-state role="status"></span></div>
    <div class="offer-contact-types" role="group" aria-label="Soort contact">
      ${Object.entries(types).map(([key,[label,icon]])=>`<button type="button" data-contact-type="${key}" aria-pressed="false"><span aria-hidden="true">${icon}</span> ${label}</button>`).join('')}
    </div>
    <label>Notitie<textarea data-contact-note rows="3" maxlength="2000" placeholder="Wat is er besproken en wat is de volgende stap?"></textarea></label>
    <div class="offer-contact-dates">
      <label>Datum van dit contact<input data-contact-day type="date"><small data-contact-relative></small></label>
      <label>Volgend contactmoment<input type="date" name="contactDate"><small data-next-hint></small></label>
    </div>
    <div class="offer-edit-window" data-contact-window hidden><small data-contact-deadline></small><button type="button" data-new-contact>Nieuw contactmoment</button></div>
  </fieldset>`;
}

export function bindOfferHistory(dialog, {job, canEdit, esc, noteLinks, onChange}) {
  const q = selector => dialog.querySelector(selector);
  const day=q('[data-contact-day]'), note=q('[data-contact-note]'), next=q('[name="contactDate"]');
  const kindButtons=[...dialog.querySelectorAll('[data-contact-type]')], filters=[...dialog.querySelectorAll('[data-history-filter]')];
  let filter='all', kind='', edit=null, original=null, id='', entries=[];
  let today=localDay.format(Date.now());
  let loaded=false;
  if(next)next.value=job.contactDate||'';
  if(day)day.value=today;

  function draft() {return {id,kind,day:day?.value||'',note:note.value.trim(),...(edit?{token:edit.token}:{})};}
  function dirty() {
    if(!canEdit||!loaded||job.offerRights?.note===false)return false;
    const value=draft();
    return original ? value.kind!==original.kind||value.day!==original.day||value.note!==original.note : !!(value.kind||value.note);
  }
  function paint() {
    const changed=dirty();
    q('[data-contact-heading]').textContent=edit?'Contactmoment aanpassen':'Contactmoment vastleggen';
    const status=q('[data-contact-state]');
    status.textContent=edit?(changed?'Aangepast, nog niet opgeslagen':'Opgeslagen om '+time.format(edit.saved)+' · aan te passen tot '+deadline(edit.saved)):
      changed?'Wordt opgeslagen bij Opslaan of sluiten':'Nog niets ingevuld';
    status.classList.toggle('has-value',changed||!!edit);
    q('[data-contact-window]').hidden=!edit;
    if(edit)q('[data-contact-deadline]').textContent='Tot '+deadline(edit.saved)+' pas je deze notitie aan. Daarna wordt nieuwe tekst een aparte regel in de geschiedenis.';
    for(const button of kindButtons)button.setAttribute('aria-pressed',String(button.dataset.contactType===kind));
    if(day)q('[data-contact-relative]').textContent=day.value?nearDate(day.value,today):'';
    const nextDate=next?.value??job.contactDate;
    const relative=nextDate?relativeContact(nextDate,today):null;
    q('[data-next-date]').textContent=nextDate?formatDate(nextDate,today):'Niet gepland';
    for(const node of [q('[data-next-relative]'),q('[data-next-hint]')].filter(Boolean)){
      node.textContent=relative?firstUpper(relative.text):'';
      node.className=relative?'offer-contact-'+relative.tone:'';
    }
  }
  function paintList(){
    const sorted=entries.slice().sort((a,b)=>b.day.localeCompare(a.day)||b.saved-a.saved);
    const contacts=sorted.filter(row=>row.kind);
    const last=contacts.find(row=>row.kind!=='note');
    const spoken=contacts.filter(row=>row.kind==='spoken').length, missed=contacts.filter(row=>row.kind==='no-answer').length;
    q('[data-last-date]').textContent=last?formatDate(last.day,today):'Nog geen contact';
    q('[data-last-relative]').textContent=last?nearDate(last.day,today):'';
    q('[data-calls]').textContent=(spoken+missed)+' keer';
    q('[data-call-split]').textContent=spoken+' gesproken · '+missed+' geen gehoor';
    q('[data-history-all]').textContent=sorted.length;
    q('[data-history-count]').textContent=contacts.length;
    for(const button of filters)button.setAttribute('aria-pressed',String(button.dataset.historyFilter===filter));
    const visible=filter==='contact'?contacts:sorted;
    q('[data-history-empty]').hidden=!loaded||visible.length>0;
    q('[data-history]').innerHTML=visible.map(row=>{
      const date=esc(formatDate(row.day,today)+', '+time.format(row.saved));
      if(!row.kind)return `<li class="offer-history-log"><span aria-hidden="true"></span><p>${date} · ${esc(row.actor)} · ${noteLinks(row.event)}</p></li>`;
      const [label,icon]=types[row.kind];
      const editing=row.id===edit?.id;
      return `<li class="offer-history-contact"><span class="offer-history-icon" data-kind="${esc(row.kind)}" aria-hidden="true">${icon}</span>
        <div class="offer-history-entry${editing?' is-editing':''}"><div class="offer-history-meta"><div><strong>${label}</strong> <span>${esc(row.actor)}</span></div>
        <small>${date} · ${esc(nearDate(row.day,today).toLowerCase())}</small></div>
        ${row.note?`<p>${noteLinks(row.note)}</p>`:''}
        ${editing?`<small class="offer-history-editable">Aan te passen tot ${esc(deadline(edit.saved))}</small>`:''}</div></li>`;
    }).join('');
  }
  function fill(ticket){
    const row=ticket&&entries.find(row=>row.id===ticket.id);
    edit=row?ticket:null;
    id=edit?.id||crypto.randomUUID();
    kind=row?.kind||'';
    note.value=row?.note||'';
    if(day)day.value=row?.day||today;
    original=edit?draft():null;
  }
  for(const button of filters)button.onclick=()=>{filter=button.dataset.historyFilter;paintList();};
  for(const button of kindButtons)button.onclick=()=>{kind=kind===button.dataset.contactType?'':button.dataset.contactType;paint();onChange();};
  q('[data-new-contact]').onclick=()=>{fill(null);paint();paintList();onChange();note.focus();};
  for(const input of [note,day,next].filter(Boolean)) input.addEventListener('input',()=>{paint();onChange();});
  paint();
  return {
    load(data){
      entries=data.entries;today=data.today;loaded=true;
      if(canEdit&&job.offerRights?.note!==false)fill(data.edit);
      if(job.offerRights){
        if(next)next.disabled=!job.offerRights.callback;
        for(const field of [day,note,...kindButtons])if(field)field.disabled=!job.offerRights.note;
      }
      q('[data-contact-editor]').disabled=!canEdit;
      q('[data-history-loading]').hidden=true;
      paint();paintList();
    },
    fail(message){q('[data-history-loading]').textContent=message;},
    update(data,result){
      entries=data.entries;
      if(result?.edit)fill(result.edit);
      paint();paintList();
    },
    log(entry){if(entry){entries.unshift({...entry,day:localDay.format(entry.at),saved:entry.at});paintList();}},
    ready:()=>loaded,
    dirty,
    payload(){
      if(!dirty())return null;
      if(!day.value){day.required=true;day.reportValidity();throw Error('Vul de datum van dit contact in.');}
      return draft();
    },
  };
}
