let button,dialog,activeUser,ctx,loader;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const makeButton=(text,action,cls='button secondary')=>{const b=el('button',text,cls);b.type='button';b.addEventListener('click',action);return b;};
function loadCapture(){if(window.html2canvas)return Promise.resolve(window.html2canvas);if(!loader)loader=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='/html2canvas.mjs';s.onload=()=>window.html2canvas?resolve(window.html2canvas):reject(Error('Snapshot niet beschikbaar'));s.onerror=()=>reject(Error('Snapshot niet beschikbaar'));document.head.append(s);}).catch(e=>{loader=null;throw e;});return loader;}
async function capture(){
 const captureFn=await loadCapture();
 const w=window.innerWidth,h=window.innerHeight;
 const canvas=await captureFn(document.body,{x:window.scrollX,y:window.scrollY,width:w,height:h,scale:Math.min(1,1800/Math.max(w,h)),useCORS:false,logging:false,ignoreElements:e=>e.id==='bug-report-button'||e.id==='bug-report-dialog'||e.tagName==='IFRAME',onclone:doc=>{doc.querySelectorAll('input[type=password], [data-bug-private]').forEach(x=>{x.style.visibility='hidden';});}});
 const output=canvas.toDataURL('image/png');if(output.length>2800000)throw Error('Snapshot is te groot');return output;
}
function clearDialog(){if(dialog){dialog.close();dialog.remove();dialog=null;}}
export function syncBugReporter(next){
 ctx=next;if(!next?.user){clearDialog();button?.remove();button=null;activeUser=null;return;}
 if(activeUser!==next.user.id){clearDialog();activeUser=next.user.id;}
 if(!button){button=makeButton('⚑ Bug melden',()=>void openReporter(),'button bug-report-button');button.id='bug-report-button';}
 const slot=document.querySelector('[data-bug-report-slot]');
 if(slot&&button.parentNode!==slot)slot.append(button);
}
async function openReporter(){
 if(dialog||!ctx?.user||button.disabled)return;
 const start=ctx,route=start.route;button.disabled=true;let snapshot='',captureError='';
 try{snapshot=await capture();}catch{captureError='Automatische snapshot niet beschikbaar. Voeg eventueel zelf een screenshot toe.';}finally{if(button)button.disabled=false;}
 if(ctx?.user?.id!==start.user.id)return;
 const d=el('dialog',null,'bug-report-dialog');dialog=d;d.id='bug-report-dialog';const form=el('form');d.append(form);
 const title=el('h2','Bugmelding maken');title.id='bug-dialog-title';d.setAttribute('aria-labelledby',title.id);form.append(title,el('p','Pagina: '+route));
 const preview=el('img');preview.alt='Voorbeeld van de snapshot';preview.hidden=!snapshot;if(snapshot)preview.src=snapshot;
 const info=el('p',captureError||'Controleer de snapshot op vertrouwelijke gegevens. Je kunt deze verwijderen of vervangen.');
 const remove=makeButton('Snapshot verwijderen',()=>{snapshot='';preview.hidden=true;preview.removeAttribute('src');});
 const upload=el('input');upload.type='file';upload.accept='image/png';upload.setAttribute('aria-label','PNG-screenshot toevoegen');upload.addEventListener('change',()=>{const f=upload.files[0];if(!f)return;if(f.size>2*1024*1024||f.type!=='image/png'){info.textContent='Kies een PNG van maximaal 2 MB.';return;}const r=new FileReader();r.onload=()=>{snapshot=String(r.result);preview.src=snapshot;preview.hidden=false;};r.readAsDataURL(f);});
 const label=el('label','Wat gaat er mis?');const note=el('textarea');note.required=true;note.maxLength=4000;note.rows=5;label.append(note);
 const priority=el('select');for(const [v,t] of [['laag','Klein probleem'],['normaal','Functie werkt niet goed'],['urgent','Ik kan niet verder werken']]){const o=el('option',t);o.value=v;priority.append(o);}priority.value='normaal';const pl=el('label','Ernst');pl.append(priority);
 const warning=el('p','Vermeld geen wachtwoorden, klantgegevens of andere vertrouwelijke informatie. Screenshots blijven in het dashboard.');
 const status=el('p');status.setAttribute('role','status');
 const submit=el('button','Bugmelding verzenden','button primary');submit.type='submit';const controls=el('div',null,'bug-actions');controls.append(makeButton('Annuleren',clearDialog),submit);
 form.append(preview,info,remove,upload,label,pl,warning,status,controls);
 form.addEventListener('submit',async e=>{e.preventDefault();e.stopPropagation();if(!note.value.trim())return;submit.disabled=true;try{await start.api('/api/bug-reports',{method:'POST',body:{route,description:note.value.trim(),priority:priority.value,snapshot}});form.replaceChildren(el('h2','Bugmelding verzonden'),el('p','Bedankt. De melding staat in Beheer.'),makeButton('Klaar',clearDialog));}catch(e){status.textContent=e.message;submit.disabled=false;}});
 d.addEventListener('cancel',e=>{e.preventDefault();clearDialog();});document.body.append(d);d.showModal();note.focus();
}
export function mountBugAdmin(root,api){
 if(!root||root.dataset.mounted)return;root.dataset.mounted='1';const filters=el('div',null,'bug-actions'),query=el('input');query.placeholder='Zoek melding, pagina of melder';query.setAttribute('aria-label','Zoek bugmeldingen');const filter=el('select');for(const [v,t] of [['','Alle statussen'],['nieuw','Nieuw'],['in-behandeling','In behandeling'],['controle-nodig','Controle nodig'],['opgelost','Opgelost'],['gesloten','Gesloten']]){const o=el('option',t);o.value=v;filter.append(o);}filter.setAttribute('aria-label','Filter status');
 const summary=el('p'),list=el('div'),detail=el('section',null,'panel bug-detail'),settings=el('section',null,'panel bug-detail'),error=el('p');error.setAttribute('role','status');let reports=[];
 filters.append(query,filter,makeButton('Vernieuwen',()=>void load()));root.append(summary,filters,error,list,detail,settings);
 const redraw=()=>{list.replaceChildren();const table=el('table',null,'bug-table');const head=el('tr');for(const h of ['Datum','Melder','Pagina','Melding','Prioriteit','Status'])head.append(el('th',h));table.append(head);for(const r of reports.filter(r=>(!filter.value||r.status===filter.value)&&[r.description,r.route,r.userName].join(' ').toLowerCase().includes(query.value.toLowerCase()))){const tr=el('tr');tr.append(el('td',new Date(r.createdAt).toLocaleString('nl-NL')),el('td',r.userName),el('td',r.route));const cell=el('td');cell.append(makeButton(r.description.slice(0,100),()=>show(r),'button ghost'));tr.append(cell,el('td',r.priority),el('td',r.status));table.append(tr);}list.append(table);summary.textContent=reports.length+' meldingen · '+reports.filter(r=>r.status==='nieuw').length+' nieuw · '+reports.filter(r=>r.status==='controle-nodig').length+' controle nodig · '+reports.filter(r=>r.status==='opgelost').length+' opgelost';};
 function show(r){detail.replaceChildren(el('h2','Bugmelding '+r.id.slice(0,8)),el('p',r.description),el('p',r.userName+' · '+(r.companyId||'Alle bedrijven')+' · '+r.route));if(r.hasImage){const image=el('img');image.alt='Snapshot bij bugmelding';image.src='/api/bug-reports/'+r.id+'/image';detail.append(image);}const state=filter.cloneNode(true);state.options[0].remove();state.value=r.status;const pr=el('select');for(const v of ['laag','normaal','urgent']){const o=el('option',v);o.value=v;pr.append(o);}pr.value=r.priority;const statusLabel=el('label','Status');statusLabel.append(state);const priorityLabel=el('label','Prioriteit');priorityLabel.append(pr);detail.append(statusLabel,priorityLabel,makeButton('Opslaan',async()=>{try{await api('/api/bug-reports/'+r.id,{method:'POST',body:{status:state.value,priority:pr.value}});await load();const updated=reports.find(x=>x.id===r.id);if(updated)show(updated);}catch(e){error.textContent=e.message;}},'button primary'),el('h3','AI-analyse'),el('p',r.agentSummary||'Nog geen analyse.'),el('h3','Logboek'));for(const l of r.log)detail.append(el('p',new Date(l.at).toLocaleString('nl-NL')+' · '+l.actor+' · '+l.message));detail.append(makeButton('Codevoorstel bekijken',async()=>{try{const data=await api('/api/bug-reports/'+r.id+'/repair');const block=el('section');if(!data.repair){block.append(el('p','Nog geen codevoorstel.'));}else{block.append(el('h3',data.repair.passed?'Tests geslaagd – goedkeuring vereist':'Tests niet geslaagd'),el('p',data.repair.note),el('p','Basiscommit: '+data.repair.base_sha),el('pre',data.repair.patch));}detail.append(block);}catch(e){error.textContent=e.message;}}));}
 function showSettings(s){settings.replaceChildren(el('h2','AI-instellingen'),el('p',s.configured?'AI-analyse beschikbaar; reparatierunner vereist afzonderlijke configuratie.':'AI niet verbonden: OpenAI API-sleutel ontbreekt.'));const enabled=el('input');enabled.type='checkbox';enabled.checked=s.enabled;enabled.disabled=!s.configured;const time=el('input');time.type='time';time.value=s.runTime;const max=el('input');max.type='number';max.min='1';max.max='20';max.value=s.maxReports;for(const [label,input]of [['Nachtelijke AI-analyse',enabled],['Starttijd (Nederlandse tijd)',time],['Maximaal aantal per nacht',max]]){const l=el('label',label);l.append(input);settings.append(l);}settings.append(el('p','Laatste geplande uitvoering: '+(s.lastRun||'nog niet uitgevoerd')),makeButton('Instellingen opslaan',async()=>{try{showSettings(await api('/api/bug-reports/settings',{method:'POST',body:{enabled:enabled.checked,runTime:time.value,maxReports:Number(max.value)}}));}catch(e){error.textContent=e.message;}},'button primary'));}
 async function load(){try{const data=await api('/api/bug-reports');reports=data.reports;redraw();showSettings(data.settings);error.textContent='';}catch(e){error.textContent=e.message;}}
 query.addEventListener('input',redraw);filter.addEventListener('change',redraw);void load();
}

globalThis.MSGroupBugs={syncBugReporter,mountBugAdmin};
