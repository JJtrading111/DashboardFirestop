import {buildLeadActivity} from './model.mjs';
import {callDay} from './call-list-rules.mjs';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={reached:'Gesproken',unanswered:'Niet opgenomen',voicemail:'Voicemail ingesproken',callback:'Terugbellen',email:'Mail gestuurd','no-interest':'Geen interesse','do-not-call':'Niet meer bellen',commitment:'Toezegging voor offerte',offer:'Offerte maken'};
const icons={reached:'☎',unanswered:'☎×',callback:'▦',email:'✉','no-interest':'⊗','do-not-call':'⊗',commitment:'✓'};
const timestamp=value=>typeof value==='number'?value:Date.parse(value);
export function distance(value,now=Date.now()){
 const days=Math.round((Date.parse(callDay(timestamp(value)))-Date.parse(callDay(now)))/86400000);
 return days===0?'Vandaag':days===1?'Morgen':days===-1?'gisteren':days<0?Math.abs(days)+' dagen te laat':'Over '+days+' dagen';
}
export function popupDate(value,withTime=true,now=Date.now()){
 const at=timestamp(value);if(!Number.isFinite(at))return '';
 return new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',weekday:'short',day:'numeric',month:'short',...(callDay(at).slice(0,4)!==callDay(now).slice(0,4)?{year:'numeric'}:{}),...(withTime?{hour:'2-digit',minute:'2-digit'}:{})}).format(new Date(at));
}
export function leadTimeline(detail,history=[]){
 const workspace=detail?.workspace||{},calls=workspace.calls||[],used=new Set();
 const enriched=calls.map(call=>{
  const index=history.findIndex((h,i)=>!used.has(i)&&timestamp(h.at)===timestamp(call.at)&&h.name===call.userName&&(!call.detail||h.note===call.detail));
  if(index>=0)used.add(index);
  const h=history[index];return {...call,detail:call.detail||h?.note||'',recordedOutcome:call.recordedOutcome||h?.outcome||call.outcome};
 });
 const byId=new Map(enriched.map(c=>[c.id,c]));
 const activity=buildLeadActivity({...workspace,calls:enriched}).map(row=>row.kind==='call'?{...row,id:'call:'+row.callId,type:'call',outcome:byId.get(row.callId)?.recordedOutcome||'reached',text:row.detail}:{...row,id:'note:'+row.noteId,type:'log',text:'Notitie: '+row.detail});
 history.forEach((h,i)=>{if(!used.has(i))activity.push({id:'history:'+h.id,type:'call',at:h.at,author:h.name,outcome:h.outcome,text:h.note});});
 const events=(detail?.events||[]).map(e=>({...e,type:'log'}));
 return [...activity,...events].filter(e=>Number.isFinite(timestamp(e.at))).sort((a,b)=>timestamp(b.at)-timestamp(a.at)||Number(b.type==='call')-Number(a.type==='call')||String(a.id).localeCompare(String(b.id)));
}
export function timelinePanel(){return '<section class="lc-history" aria-labelledby="lc-history-title"><div class="lc-history-head"><div class="lc-history-heading"><h3 id="lc-history-title">Belacties</h3><div role="group" aria-label="Belacties filteren"><button type="button" data-lc-filter="all" aria-pressed="true">Alles <span data-lc-count-all></span></button><button type="button" data-lc-filter="calls" aria-pressed="false">Belacties <span data-lc-count-calls></span></button></div></div><div class="lc-stats" data-lc-stats></div></div><div class="lc-timeline-scroll" tabindex="0" role="region" aria-label="Alle belacties en logregels van deze lead"><ol data-lc-timeline></ol></div></section>';}
export function bindTimeline(dialog,view){
 let filter='all';
 function paint(){
  const rows=leadTimeline(view.leadDetails,view.history),calls=rows.filter(r=>r.type==='call'),attempts=calls.filter(r=>r.outcome!=='email'),missed=attempts.filter(r=>r.outcome==='unanswered');
  const next=(view.leadDetails?.workspace.callbacks||[]).filter(c=>!c.done&&Number.isFinite(timestamp(c.dueAt))).sort((a,b)=>timestamp(a.dueAt)-timestamp(b.dueAt))[0],last=calls[0];
  dialog.querySelector('[data-lc-count-all]').textContent=rows.length;dialog.querySelector('[data-lc-count-calls]').textContent=calls.length;
  dialog.querySelector('[data-lc-stats]').innerHTML='<div><strong>'+esc(next?popupDate(next.dueAt):'Niet gepland')+'</strong><span>Volgende belafspraak</span><small class="'+(next&&timestamp(next.dueAt)<Date.now()?'lc-late':next&&distance(next.dueAt)==='Vandaag'?'lc-today':'')+'">'+esc(next?distance(next.dueAt):'Plan hem bij het vastleggen')+'</small></div><div><strong>'+esc(last?popupDate(last.at,false):'Nog niet gebeld')+'</strong><span>Laatste belactie</span><small>'+esc(last?(distance(last.at).replace('te laat','geleden')+' · '+(labels[last.outcome]||last.outcome)):'Dit is de eerste belactie')+'</small></div><div><strong>'+attempts.length+' keer</strong><span>Gebeld</span><small>'+esc(attempts.length?'waarvan '+missed.length+' niet opgenomen':'Nog geen belpoging')+'</small></div>';
  const list=filter==='calls'?calls:rows;
  dialog.querySelector('[data-lc-timeline]').innerHTML=list.map(r=>{
   if(r.type==='log')return '<li class="lc-log"><span class="lc-dot" aria-hidden="true"></span><p>'+esc(popupDate(r.at)+' · '+(r.author||'Systeem')+' · '+r.text)+'</p></li>';
   const fresh=Date.now()-timestamp(r.at)<60000&&timestamp(r.at)<=Date.now();
   return '<li class="lc-call lc-'+esc(r.outcome)+(fresh?' lc-new':'')+'"><span class="lc-call-icon" aria-hidden="true">'+esc(icons[r.outcome]||'•')+'</span><article><div><strong>'+esc(labels[r.outcome]||r.outcome||'Belactie')+'</strong><span>'+esc(r.author||'Voormalige gebruiker')+'</span><time>'+esc(popupDate(r.at)+' · '+distance(r.at).replace('te laat','geleden'))+'</time></div><p>'+esc(r.text)+'</p>'+(fresh?'<small>Zojuist vastgelegd</small>':'')+'</article></li>';
  }).join('')||'<li class="lc-empty">Nog geen belacties vastgelegd.</li>';
  dialog.querySelectorAll('[data-lc-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.lcFilter===filter)));
 }
 dialog.addEventListener('click',e=>{const button=e.target.closest('[data-lc-filter]');if(button){filter=button.dataset.lcFilter;paint();}});
 paint();return {update(next){view=next;paint();}};
}
const facts=rows=>'<dl class="lc-facts">'+rows.map(([label,value])=>'<div><dt>'+esc(label)+'</dt><dd>'+esc(value||'—')+'</dd></div>').join('')+'</dl>';
const safe=value=>{try{const u=new URL(value);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}};
export function leadFacts(detail){
 const {lead,workspace:w}=detail,d=lead.projectDetails||{};
 const images=[lead.projectImageUrl,...(lead.projectImages||[]).map(i=>typeof i==='string'?i:i.url)].filter((url,i,all)=>/^\/api\/lead-images\/lead-[0-9a-f-]{36}\?v=[0-9a-f]{64}$/.test(url||'')&&all.indexOf(url)===i);
 return '<section class="lc-lead-data" data-cl-lead aria-labelledby="cl-lead-title"><h3 id="cl-lead-title">Leadgegevens</h3>'+(images.length?'<div class="lc-photo" data-lc-images="'+esc(JSON.stringify(images))+'"><img src="'+esc(images[0])+'" alt="Projectafbeelding '+esc(lead.title)+'">'+(images.length>1?'<span data-lc-image-count>1/'+images.length+'</span><button type="button" data-lc-image="-1" aria-label="Vorige afbeelding">‹</button><button type="button" data-lc-image="1" aria-label="Volgende afbeelding">›</button>':'')+'</div>':'')+
 facts([['Project',lead.title],['Organisatie',lead.organization],['Plaats',lead.city],['Bron',detail.sourceNames.join(', ')||lead.source],['Fase',lead.phase],['Status',detail.statusName],['Prioriteit',{high:'Hoog',medium:'Normaal',low:'Laag'}[w.priority]||w.priority],['Verantwoordelijke verkoper',detail.ownerName]])+
 '<div class="lc-description"><h4>Projectomschrijving</h4><p>'+esc(lead.description||'Geen projectomschrijving beschikbaar.')+'</p></div>'+
 facts([['Plan',d.plan],['Adres',d.address],['Deelplan',d.subplan],['Projectnummer',d.projectNumber],['Omvang',d.scope],['Raming',lead.budget],['Start bouw',d.scheduleStart],['Oplevering',d.scheduleEnd],['Oppervlakte',d.surface],['Bouwlagen',d.layers],['Duurzame eigenschappen',d.sustainability]])+
 ((safe(d.website)||safe(lead.sourceUrl))?'<div class="lc-sources">'+(safe(d.website)?'<a href="'+esc(safe(d.website))+'" target="_blank" rel="noopener noreferrer">Projectwebsite</a>':'')+(safe(lead.sourceUrl)?'<a href="'+esc(safe(lead.sourceUrl))+'" target="_blank" rel="noopener noreferrer">Project bij de bron</a>':'')+'</div>':'')+
 ((d.parties||[]).length?'<details><summary>Contact en betrokken partijen</summary>'+(d.parties||[]).map(p=>'<p><strong>'+esc(p.name)+'</strong><br>'+esc([p.role,p.contact,p.phone,p.email].filter(Boolean).join(' · '))+'</p>').join('')+'</details>':'')+'</section>';
}
export function bindImages(dialog){let index=0;dialog.addEventListener('click',e=>{const button=e.target.closest('[data-lc-image]');if(!button)return;const box=button.closest('[data-lc-images]'),images=JSON.parse(box.dataset.lcImages);index=(index+Number(button.dataset.lcImage)+images.length)%images.length;box.querySelector('img').src=images[index];box.querySelector('[data-lc-image-count]').textContent=(index+1)+'/'+images.length;});}
export function leadHeader(item,detail,category){
 const color={flameguard:'#6A4CE2',flamestop:'#E0570F',flameseal:'#00A383',firestop:'#257DE0'}[item.companyName?.toLowerCase().replace(/\s+b\.?v\.?$/,'')]||(/^#[0-9a-f]{6}$/i.test(detail.companyColor||'')?detail.companyColor:'#56606E');
 return '<header><div><div class="lc-header-line"><span>'+esc(category)+'</span><span class="lc-status '+(detail.workspace.commitment?'lc-committed':'')+'" data-lc-status>'+esc(detail.statusName)+'</span></div><h2>'+esc(item.title)+'</h2><p><span class="lc-company-dot" style="background:'+color+'"></span>'+esc([item.companyName,item.organization,item.city].filter(Boolean).join(' · '))+'</p>'+(item.originAssigneeName?'<small>Opvolging van '+esc(item.originAssigneeName)+'</small>':'')+'</div><button type="button" class="button ghost lc-close" data-cl-close aria-label="Belactie sluiten">×</button></header>';
}
export function outcomeButtons(outcomes){return '<fieldset class="lc-outcomes"><legend>Uitkomst</legend><input type="hidden" name="outcome" value="unanswered"><div>'+Object.entries(outcomes).filter(([key])=>!['offer','commitment'].includes(key)).map(([key,label])=>'<button type="button" data-lc-outcome="'+esc(key)+'" aria-pressed="'+(key==='unanswered')+'"><span aria-hidden="true">'+esc(icons[key]||'•')+'</span>'+esc(label)+'</button>').join('')+'</div></fieldset>';}
