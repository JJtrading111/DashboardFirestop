import {roleName} from './model.mjs';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const name=role=>role==='beheerder'?'Beheerder':roleName(role);
const displayDate=value=>value?value.split('-').reverse().join('-'):'—';
const stateLabel=(days,limit=30)=>days===null?['neutral','Geen afloopdatum']:days<0?['red','Verlopen']:days===0?['amber','Verloopt vandaag']:days<=limit?['amber',days+' dagen resterend']:['green','Geldig'];
const button=(title,action,id,style='secondary small')=>'<button type="button" class="button '+style+'" data-action="'+action+'"'+(id?' data-id="'+esc(id)+'"':'')+'>'+title+'</button>';
export function dossierBody(modal,limit=30){
 if(modal.loading)return '<p>Gebruikersdossier laden…</p>';
 if(!modal.data)return '<p class="auth-error" role="alert">'+esc(modal.error||'Dossier niet beschikbaar.')+'</p>';
 const {user,documents,canEdit}=modal.data,editing=documents.find(d=>d.id===modal.editId);
 const status=d=>{const [tone,label]=stateLabel(d.daysLeft,limit);return '<span class="badge '+tone+'">'+label+'</span>';};
 return '<div class="dossier-heading"><div><strong>'+esc(user.name)+'</strong><p class="muted">'+esc(user.roleName||roleName(user.role))+' · '+documents.length+' documenten</p></div>'+(canEdit&&!modal.editId?button('Document toevoegen','document-add',null,'primary'):'')+'</div>'+
 (modal.error?'<p class="auth-error" role="alert">'+esc(modal.error)+'</p>':'')+
 (modal.editId&&canEdit?'<form id="user-document-form" class="dossier-form"><h3>'+(editing?'Document bewerken':'Document toevoegen')+'</h3><div class="form-grid"><label class="field"><span>Benaming</span><input name="label" required maxlength="120" placeholder="Bijv. VCA" value="'+esc(editing?.label||'')+'"></label><label class="field"><span>Afloopdatum (optioneel)</span><input type="date" name="expiresOn" value="'+esc(editing?.expiresOn||'')+'"></label><label class="field full"><span>'+(editing?'Bestand vervangen (optioneel)':'Bestand')+'</span><input type="file" name="file" '+(editing?'':'required')+' accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.txt,.odt,.ods"><small>PDF, afbeelding, Office- of tekstbestand · maximaal 10 MB</small></label></div><div class="modal-form-actions">'+button('Annuleren','document-cancel',null,'secondary')+'<button type="submit" class="button primary">Document opslaan</button></div></form>':'')+
 (modal.deleteId?'<div class="info-box" role="alert"><strong>Document definitief verwijderen?</strong><p>'+esc(documents.find(d=>d.id===modal.deleteId)?.label||'')+' wordt uit het dossier verwijderd. Dit stopt ook de verloopmelding.</p><div class="dossier-actions">'+button('Annuleren','document-cancel-delete',null)+button('Verwijderen','document-confirm-delete',modal.deleteId,'danger small')+'</div></div>':'')+
 (documents.length?'<div class="table-wrap dossier-table"><table><thead><tr><th>Document</th><th>Afloopdatum</th><th>Status</th><th>Acties</th></tr></thead><tbody>'+documents.map(d=>'<tr><td><strong>'+esc(d.label)+'</strong><div class="lead-meta">'+esc(d.filename)+' · '+(d.size/1024/1024).toFixed(2)+' MB</div></td><td>'+displayDate(d.expiresOn)+'</td><td>'+status(d)+'</td><td><div class="dossier-actions"><a class="button secondary small" href="/api/user-dossiers/'+encodeURIComponent(d.id)+'/download" download>Downloaden</a>'+(canEdit?button('Bewerken','document-edit',d.id)+button('Verwijderen','document-delete',d.id,'danger small'):'')+'</div></td></tr>').join('')+'</tbody></table></div>':'<div class="empty-state"><h3>Nog geen documenten</h3><p>'+(canEdit?'Voeg bijvoorbeeld een VCA-certificaat toe.':'Je beheerder kan documenten aan jouw dossier toevoegen.')+'</p></div>');
}
export function documentAlertsBody(alerts){
 return alerts.length?'<p>Deze documenten zijn verlopen of bereiken binnenkort hun afloopdatum.</p><div class="dossier-alerts">'+alerts.map(a=>'<div class="dossier-alert"><div><strong>'+esc(a.label)+' · '+esc(a.userName)+'</strong><p class="muted">'+esc(a.company)+' · '+esc(a.roleName||name(a.role))+' · geldig tot '+displayDate(a.expiresOn)+'</p></div><span class="badge '+(a.daysLeft<0?'red':'amber')+'">'+(a.daysLeft<0?'Verlopen':a.daysLeft===0?'Verloopt vandaag':a.daysLeft+' dagen resterend')+'</span>'+(a.canOpen?button('Dossier openen','user-dossier',a.userId):'')+'</div>').join('')+'</div>':'<div class="empty-state"><h3>Geen documentmeldingen</h3><p>Er zijn geen verlopen of binnenkort verlopende documenten voor jouw rol.</p></div>';
}
export function documentRulesHTML(rules,companies=[],roles=[]){
 if(!rules)return '';
 const labels=new Map(roles.filter(r=>!r.archived).map(r=>[r.id,r.name]));
 const ids=Object.keys(rules),display=id=>esc(labels.get(id)||name(id));
 const rows=ids.map(id=>{
  const rule=rules[id];
  const options=ids.filter(other=>other!==id).map(other=>'<label class="check-row"><input type="checkbox" name="recipient-'+esc(id)+'" value="'+esc(other)+'" '+(rule.recipients.includes(other)?'checked':'')+'> '+display(other)+'</label>').join('');
  return '<tr><th scope="row">'+display(id)+'</th><td><input aria-label="Dagen vooraf voor '+display(id)+'" name="days-'+esc(id)+'" type="number" min="0" max="365" step="1" required value="'+esc(rule.days)+'"></td>'+
   '<td><details><summary>'+ (rule.recipients.map(display).join(', ')||'Geen ontvangers')+'</summary><div class="dossier-recipient-roles">'+options+'</div></details></td></tr>';
 }).join('');
 return '<section class="panel dossier-settings"><div class="panel-head"><div><h2>Gebruikersdossiers · verloopmeldingen</h2><p>Stel per rol in hoeveel dagen vooraf en bij welke andere rollen een waarschuwing verschijnt.</p></div></div><form id="document-rules-form" class="panel-body"><div class="table-wrap"><table><thead><tr><th>Rol van gebruiker</th><th>Dagen vooraf</th><th>Melding aan</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
  '<label class="field dossier-global-company"><span>Bedrijf voor meldingen over beheerders zonder bedrijf</span><select name="globalCompanyId"><option value="">Niet ingesteld</option>'+companies.map(c=>'<option value="'+esc(c.id)+'" '+(rules.beheerder?.companyId===c.id?'selected':'')+'>'+esc(c.name)+'</option>').join('')+'</select><small>Kies een bedrijf om meldingen over beheeraccounts zonder bedrijf aan de ingestelde rollen door te geven.</small></label>'+
  '<p class="muted help-text">Zonder ontvangers staat de melding uit. Bij meerdere rollen geldt elke regel binnen het bedrijf van de toewijzing. Hoofdbeheer ontvangt beheerdersmeldingen van alle bedrijven. Elke ontvanger krijgt één melding per document. Alleen met toegang tot het dossier kan de ontvanger het bestand openen.</p><button type="submit" class="button primary">Meldingsinstellingen opslaan</button></form></section>';
}
export async function encodeDocument(file){
 if(!file?.size)throw Error('Kies een bestand.');
 if(file.size>10*1024*1024)throw Error('Het bestand mag maximaal 10 MB groot zijn.');
 const bytes=new Uint8Array(await file.arrayBuffer());let binary='';
 for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
 return{filename:file.name,base64:btoa(binary)};
}
