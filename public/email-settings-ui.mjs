const esc=value=>String(value??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const providerNames={graph:'Microsoft 365',service:'Resend',smtp:'Eigen mailserver (SMTP)'};
const timestamp=new Intl.DateTimeFormat('nl-NL',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Amsterdam'});
const endpoint='/api/email-settings';
const option=(id,label,picked)=>`<option value="${esc(id)}" ${id===picked?'selected':''}>${esc(label)}</option>`;
const textField=(label,name,value,{type='text',required=false,max=254}={})=>
  `<label class="field"><span>${label}</span><input name="${name}" type="${type}" maxlength="${max}" value="${esc(value)}" ${required?'required':''}></label>`;

export function mountEmailSettings(root,{api,companyId}){
  let data,company=companyId,routes={},recipient='',message='',error='',busy=false,dirty=false,editor=null,destroyed=false;
  const current=()=>data?.companies.find(item=>item.id===company);
  const ownSender=id=>current()?.senders.find(item=>item.id===id);
  function paintFeedback(){
    const alert=root.querySelector('[data-email-error]');
    const status=root.querySelector('[data-email-message]');
    if(alert){alert.textContent=error;alert.hidden=!error;}
    if(status)status.textContent=message;
  }
  function draw(){
    if(destroyed)return;
    const c=current();
    const types=[{id:'default',label:'Standaard voor dit bedrijf'},...(data?.types??[])];
    const picked=types.filter(({id})=>routes[id]).map(({id})=>ownSender(routes[id]));
    const canActivate=picked.length>0&&picked.every(sender=>sender?.ready&&sender.tested);
    const canChoose=!!c?.senders.length||Object.values(routes).some(Boolean);
    const body=c?`
      <div class="email-settings-toolbar">
        <label class="field"><span>Bedrijf</span><select name="company" ${dirty||busy?'disabled':''}>
          ${data.companies.map(entry=>option(entry.id,entry.name,c.id)).join('')}
        </select></label>
        <span class="badge ${c.enabled?'green':c.legacy?'amber':''}">${c.enabled?'Verzending aan':c.legacy?'Bestaande verzending':'Verzending uit'}</span>
      </div>
      ${c.legacy?'<p class="muted">De huidige afzender blijft in gebruik tot je de nieuwe instellingen inschakelt of de verzending uitzet.</p>':''}
      <form data-email-routes>
        <h3>Afzender per trajectsoort</h3>
        <div class="email-settings-rows">
        ${types.map(({id,label})=>`<label class="email-settings-route"><span>${esc(label)}</span><select name="${id}" aria-label="${esc(label)}" ${busy||!canChoose?'disabled':''}>
          ${option('',id==='default'?'Geen standaardafzender':'Standaardafzender gebruiken',routes[id]??'')}
          ${routes[id]&&!ownSender(routes[id])?option(routes[id],'Afzender niet meer beschikbaar',routes[id]):''}
          ${c.senders.map(sender=>option(sender.id,sender.email,routes[id])).join('')}
        </select></label>`).join('')}
        </div>
        <p class="muted">Voor een traject zonder eigen afzender gebruikt het dashboard de standaard van dit bedrijf.</p>
        <div class="email-settings-actions">
          <button type="submit" class="button secondary" ${!dirty||busy?'disabled':''}>Afzenders opslaan</button>
          <button type="button" class="button ghost" data-email-discard ${dirty?'':'hidden'}>Annuleren</button>
        </div>
      </form>
      <section class="email-settings-addresses">
        <div class="email-settings-toolbar"><h3>Afzenderadressen</h3>
          <button type="button" class="button secondary" data-email-edit="" ${busy?'disabled':''}>Afzender toevoegen</button></div>
        ${c.senders.length?`<form data-email-test>
          ${textField('Testmail sturen naar','to',recipient,{type:'email',required:true})}
          <div class="email-settings-rows">
          ${c.senders.map(sender=>`<div class="email-settings-sender">
            <div><strong>${esc(sender.email)}</strong><small>${esc(providerNames[sender.route])}
              ${sender.replyTo?' · Antwoorden naar '+esc(sender.replyTo):''}</small>
              <small>${!sender.ready?'Verzendkoppeling ontbreekt':sender.tested?'Test aangeboden op '+timestamp.format(sender.tested):'Nog niet getest'}</small>
              ${sender.error?`<small class="auth-error">${esc(sender.error)}</small>`:''}</div>
            <div class="email-settings-actions">
              <button type="button" class="button secondary small" data-email-edit="${esc(sender.id)}" ${busy?'disabled':''}>Wijzigen</button>
              <button type="submit" class="button secondary small" name="sender" value="${esc(sender.id)}" aria-label="Testmail sturen vanaf ${esc(sender.email)}" ${busy||!sender.ready?'disabled':''}>Testmail sturen</button>
            </div>
          </div>`).join('')}
          </div></form>`:'<p class="muted">Voeg een afzenderadres toe om te kunnen testen en per traject een adres te kiezen.</p>'}
      </section>
      <div class="email-settings-activation">
        <div><h3>E-mailverzending</h3><p class="muted">${c.enabled?'E-mails voor dit bedrijf kunnen via het systeem worden verstuurd.':
          canActivate?'Alle gekozen afzenders zijn getest. Controleer of de testmail is aangekomen.':'Sla de afzenders op en verstuur voor ieder gekozen adres een testmail.'}</p></div>
        <div class="email-settings-actions">
          ${c.enabled||c.legacy?`<button type="button" class="button secondary" data-email-toggle="deactivate" ${busy||dirty?'disabled':''}>Verzending uitzetten</button>`:''}
          ${!c.enabled?`<button type="button" class="button primary" data-email-toggle="activate" ${!canActivate||busy||dirty?'disabled':''}>Verzending aanzetten</button>`:''}
        </div>
      </div>
    `:data?'<p class="muted">Er zijn geen bedrijven beschikbaar.</p>':
      `<p class="muted">${error?'<button type="button" class="button secondary" data-email-reload>Opnieuw laden</button>':'E-mailinstellingen laden…'}</p>`;
    root.innerHTML=`<section class="panel email-settings"><div class="panel-head"><h2>E-mail</h2></div>
      <div class="panel-body">${body}
        <p class="auth-error" role="alert" data-email-error hidden></p>
        <p class="muted" role="status" data-email-message></p>
      </div></section>`;
    paintFeedback();
    if(editor)showEditor();
  }
  function showEditor(){
    const {id,route}=editor;
    const smtp=route==='smtp';
    const dialog=document.createElement('dialog');
    dialog.className='email-settings-dialog';
    dialog.setAttribute('aria-labelledby','email-sender-title');
    dialog.innerHTML=`<form class="panel-body" data-email-profile>
      <h3 id="email-sender-title">${id?'Afzender wijzigen':'Afzender toevoegen'}</h3>
      ${textField('Naam die de klant ziet','name',editor.name,{max:120})}
      ${textField('Afzenderadres','email',editor.email,{type:'email',required:true})}
      ${textField('Antwoorden naar (optioneel)','replyTo',editor.replyTo,{type:'email'})}
      <label class="field"><span>Verzendmethode</span><select name="route">${Object.entries(providerNames).map(([key,label])=>option(key,label,route)).join('')}</select></label>
      ${smtp?`<div class="email-settings-toolbar">${textField('SMTP-server','host',editor.host,{required:true,max:200})}
        ${textField('SMTP-poort','port',editor.port,{type:'number',required:true})}</div>
        <label class="field"><span>Verbindingsbeveiliging</span><select name="security">${option('starttls','STARTTLS',editor.security)}${option('tls','TLS',editor.security)}</select></label>
        ${textField('SMTP-gebruikersnaam','username',editor.username,{required:true,max:200})}
        ${textField(ownSender(id)?.hasSecret?'Nieuw SMTP-wachtwoord (optioneel)':'SMTP-wachtwoord','password','',{type:'password',required:!ownSender(id)?.hasSecret})}`:''}
      ${route==='graph'?'<p class="muted">Microsoft 365 gebruikt de weergavenaam van de postbus.</p>':''}
      ${!data.providers[route]?'<p class="muted">Deze verzendmethode is nog niet aangesloten op de server.</p>':''}
      ${ownSender(id)?.companies.length>1?'<p class="muted">Dit afzenderadres is gekoppeld aan meerdere bedrijven. Test het na een wijziging opnieuw per bedrijf.</p>':''}
      <p class="auth-error" role="alert" data-email-editor-error hidden></p>
      <div class="email-settings-actions">
        <button type="button" class="button secondary" data-email-close>Annuleren</button>
        <button type="submit" class="button primary">Afzender opslaan</button>
      </div></form>`;
    root.append(dialog);
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)closeEditor();});
    dialog.showModal();
  }
  function closeEditor(){
    const id=editor?.id??'';
    const dialog=root.querySelector('dialog');
    dialog?.close();dialog?.remove();editor=null;
    [...root.querySelectorAll('[data-email-edit]')].find(button=>button.dataset.emailEdit===id)?.focus();
  }
  function select(id){
    company=id;routes={...current()?.routes};dirty=false;message='';error='';
  }
  async function refresh(){
    if(destroyed||busy||dirty||editor||root.contains(document.activeElement))return;
    try{
      data=await api(endpoint);
      if(!current())select(data.companies[0]?.id);
      else routes={...current().routes};
      recipient||=data.testTo??'';
      error='';
    }catch(e){error=e.message;}
    draw();
  }
  async function perform(action,values={}){
    const c=current();
    if(!c||busy)return;
    busy=true;message='';error='';
    const form=root.querySelector('[data-email-profile]');
    if(form)form.inert=true;
    else draw();
    try{
      const answer=await api(endpoint,{method:'POST',body:{...values,action,company:c.id,version:c.version}});
      Object.assign(c,answer.view);
      if(action==='save'){dirty=false;routes={...c.routes};}
      if(action==='sender'){editor=null;}
      message=action==='test'?`Testmail aangeboden aan ${answer.to}. Controleer of deze is aangekomen.`:
        action==='activate'?'E-mailverzending staat aan.':action==='deactivate'?'E-mailverzending staat uit.':'Afzenders opgeslagen.';
    }catch(e){
      error=e.message;
      if(action==='test'){
        try{
          const latest=(await api(endpoint)).companies.find(item=>item.id===company);
          if(latest)c.senders=latest.senders;
        }catch{/* De fout van de test blijft zichtbaar. */}
      }
      if(form){
        const feedback=form.querySelector('[data-email-editor-error]');
        feedback.textContent=error;feedback.hidden=false;
      }
    }finally{
      busy=false;
      if(form&&editor)form.inert=false;
      else draw();
    }
  }
  root.addEventListener('input',event=>{
    if(event.target.name==='to'&&event.target.closest('[data-email-test]'))recipient=event.target.value;
  });
  root.addEventListener('change',event=>{
    const field=event.target;
    if(field.name==='company'){select(field.value);draw();}
    if(field.closest('[data-email-routes]')){
      routes[field.name]=field.value;
      dirty=true;
      root.querySelector('[data-email-routes] button[type=submit]').disabled=false;
      root.querySelector('[data-email-discard]').hidden=false;
      root.querySelector('[name=company]').disabled=true;
      root.querySelectorAll('[data-email-toggle]').forEach(button=>button.disabled=true);
    }
    if(field.name==='route'&&editor){
      const values=Object.fromEntries(new FormData(field.form));
      delete values.password;
      editor={...editor,...values,route:field.value};
      root.querySelector('dialog').remove();
      showEditor();
      root.querySelector('dialog [name=route]').focus();
    }
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button||busy)return;
    if(button.hasAttribute('data-email-close'))closeEditor();
    if(button.hasAttribute('data-email-reload')){button.blur();void refresh();}
    if(button.hasAttribute('data-email-discard')){select(company);draw();}
    if(button.hasAttribute('data-email-edit')){
      const id=button.dataset.emailEdit;
      const defaultRoute=Object.keys(providerNames).find(key=>data.providers[key])??'graph';
      editor={id,route:defaultRoute,port:587,security:'starttls',...ownSender(id)};
      showEditor();
    }
    if(button.dataset.emailToggle)void perform(button.dataset.emailToggle);
  });
  root.addEventListener('submit',event=>{
    event.preventDefault();
    event.stopPropagation();
    if(busy)return;
    if(event.target.matches('[data-email-routes]'))void perform('save',{routes});
    if(event.target.matches('[data-email-test]')&&event.submitter?.value)void perform('test',{sender:event.submitter.value,to:recipient});
    if(event.target.matches('[data-email-profile]'))void perform('sender',{...Object.fromEntries(new FormData(event.target)),sender:editor.id});
  });
  draw();void refresh();
  return {refresh,isEditing:()=>dirty||busy||!!editor||root.contains(document.activeElement),destroy(){destroyed=true;}};
}
