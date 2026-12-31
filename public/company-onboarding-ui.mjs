import {offerMailHtml,reminderKinds} from './offer-mail.mjs';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clone=v=>JSON.parse(JSON.stringify(v));
const steps=['Bedrijfsgegevens','Huisstijl & logo','Onderdelen','Calculator','Prijzen & planning','Offertenummers','Documenten & teksten','E-mail & opvolging','Gebruikerstoegang','Eindcontrole'];
const modules={ST:'Staal (ST)',DV:'Doorvoeringen (DV)',maintenance:'Onderhoud',sales:'Bellijst & verkoop',planning:'Planning',hours:'Urenregistratie'};
const checkLabels={gegevens:'Bedrijfsgegevens',logo:'Logo',calculator:'Calculator',nummering:'Nummering',voorwaarden:'Voorwaarden',email:'E-mail',herinneringen:'Herinneringen',gebruikers:'Gebruikers'};
const labels={weergavenaam:'Officiële bedrijfsnaam',straatHuisnummer:'Straat en huisnummer',postcode:'Postcode',plaats:'Plaats',telefoon:'Telefoonnummer',email:'Algemeen e-mailadres',website:'Website',kvk:'KvK-nummer',btwNummer:'Btw-nummer',iban:'IBAN'};
const priceLabels={dayRateEur:'Dagtarief timmeren (€)',coatenDayRateEur:'Dagtarief coaten (€)',aflakkenDayRateEur:'Dagtarief aflakken (€)',afplakkenDayRateEur:'Dagtarief afplakken (€)',primerDayRateEur:'Dagtarief primer (€)',profitPct:'Winstmarge (%)',generalCostsPct:'Algemene kosten (%)',metersPerDay:'Meters timmeren per dag',coatenMetersPerDay:'Meters coaten per dag',aflakkenMetersPerDay:'Meters aflakken per dag',afplakkenMetersPerDay:'Meters afplakken per dag',primerMetersPerDay:'Meters primer per dag',snijverliesPercentage:'Snijverlies (%)',spuitverliesPercentage:'Spuitverlies (%)',primerPricePerUnit:'Primerprijs per eenheid',topcoatPricePerUnit:'Aflakprijs per eenheid',hoistDayRate:'Hoogwerker dagtarief',transportPrijs:'Transportprijs',measurementPrice:'Inmeetprijs',plafondM2PerDay:'Plafond m² per dag',plafondDayRateEur:'Dagtarief plafond (€)',vlamM2PerDay:'Vlamscherm m² per dag',vlamDayRateEur:'Dagtarief vlamscherm (€)'};
const pretty=k=>priceLabels[k]||k.replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
const selected=(a,b)=>a===b?' selected':'';
const checked=v=>v?' checked':'';
const field=(label,control)=>`<label class="field"><span>${esc(label)}</span>${control}</label>`;
const input=(label,path,value,type='text',extra='')=>field(label,`<input data-bind="${esc(path)}" type="${type}" value="${esc(value)}" ${extra}>`);
const area=(label,path,value,extra='')=>field(label,`<textarea data-bind="${esc(path)}" rows="4" ${extra}>${esc(value)}</textarea>`);
const select=(label,path,value,options,extra='')=>field(label,`<select aria-label="${esc(label)}" data-bind="${esc(path)}" ${extra}>${options.map(([id,text])=>`<option value="${esc(id)}"${selected(String(id),String(value))}>${esc(text)}</option>`).join('')}</select>`);
const checkbox=(label,path,value,extra='')=>`<label class="setup-check"><input type="checkbox" data-bind="${esc(path)}"${checked(value)} ${extra}><span>${esc(label)}</span></label>`;
const btn=(label,action,style='secondary',extra='')=>`<button type="button" class="button ${style}" data-setup="${action}" ${extra}>${esc(label)}</button>`;
const block=(title,body,description='')=>`<section class="setup-block"><h3>${esc(title)}</h3>${description?`<p class="muted">${esc(description)}</p>`:''}${body}</section>`;
const bind=(obj,path,value)=>{const keys=path.split('.');let current=obj;for(const key of keys.slice(0,-1)){if(current[key]==null)current[key]={};current=current[key];}current[keys.at(-1)]=value;};
const readFile=file=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Het bestand kon niet worden gelezen.'));reader.readAsDataURL(file);});
async function imageData(file,max=190000){
  if(file.size>10*1024*1024)throw Error('Kies een afbeelding van maximaal 10 MB.');
  const data=typeof file==='string'?file:await readFile(file),img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=()=>reject(Error('Gebruik een geldige afbeelding.'));i.src=data;});
  if(!img.width||!img.height||img.width>12000||img.height>12000)throw Error('Kies een kleinere afbeelding.');
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  for(let size=512;size>=64;size=Math.floor(size*.72)){
    const ratio=Math.min(1,size/Math.max(img.width,img.height));canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const png=canvas.toDataURL('image/png');if(png.length<max*4/3)return png;
  }
  throw Error('De afbeelding blijft te groot.');
}
async function smallImage(data){return imageData(data,44000);}
const fmtNumber=(f,n,k)=>f.replace(/\{(0{1,9}|jaar|type)\}/g,(_,v)=>v==='jaar'?String(new Date().getFullYear()):v==='type'?k:String(n).padStart(v.length,'0'));

export function companyInstallationSummary(info){
  if(!info)return '';
  return `<section class="panel setup-overview"><div class="panel-head"><div><h2>Bedrijfsinrichting</h2><p>Bekijk de volledigheid en werk verder aan een concept.</p></div></div><div class="table-wrap"><table><thead><tr><th>Bedrijf</th>${Object.values(checkLabels).map(label=>`<th>${esc(label)}</th>`).join('')}<th>Inrichting</th></tr></thead><tbody>${(info.companies||[]).map(c=>`<tr><td><strong>${esc(c.name)}</strong></td>${Object.keys(checkLabels).map(key=>`<td><span class="setup-status ${c.checks[key]?'ok':'missing'}" title="${c.checks[key]?'Ingesteld':'Nog te controleren'}" aria-label="${c.checks[key]?'Ingesteld':'Nog te controleren'}">${c.checks[key]?'✓':'–'}</span></td>`).join('')}<td><button class="button secondary small" data-action="company-install" data-id="${esc(c.id)}">${c.draft?'Concept hervatten':'Inrichting openen'}</button></td></tr>`).join('')}${(info.drafts||[]).map(d=>`<tr class="setup-draft"><td><strong>${esc(d.name)}</strong><div class="muted">Concept · niet actief</div></td><td colspan="8">Nog niet beschikbaar voor offertes of calculaties.</td><td><button class="button secondary small" data-action="company-install" data-id="${esc(d.id)}">Concept hervatten</button></td></tr>`).join('')}</tbody></table></div></section>`;
}

// Deze dialoog staat buiten de dashboardweergave en blijft bij een gewone verversing open.
let installation=null;
export function reconcileCompanyInstallation(companies){
  if(!installation)return;
  const {existingId,dismiss}=installation;
  if(!companies||(existingId&&!companies.some(company=>company.id===existingId)))dismiss();
}

export async function openCompanyInstallation({id,api,refresh,notify}){
  if(installation)return;
  const call=body=>api('/api/company-onboarding',{method:'POST',body});
  let view,active=true;
  const dialog=document.createElement('dialog');
  installation={existingId:null,dismiss};
  try{view=await call({action:'start',id:id||undefined});}
  catch(error){dismiss();throw error;}
  if(!active)return;
  installation.existingId=view.existing?view.id:null;
  let d=view.data,step=Math.max(0,Math.min(steps.length-1,Number(d.step)||0)),busy=false,error='',note='',catalog=[],central=null;
  dialog.className='company-installation-dialog';
  dialog.setAttribute('aria-labelledby','installation-title');
  document.body.append(dialog);
  const request=(action,body={})=>call({action,id:view.id,...body});
  async function save(){d.step=step;view=await request('save',{revision:view.revision,data:d});d=view.data;}
  function dismiss(){
    if(!active)return;
    active=false;installation=null;
    if(dialog.open)dialog.close();
    dialog.remove();
  }
  async function close(){if(active){dismiss();await refresh();}}
  function useLogoInMail(){if(!view.existing&&d.profile.design.heading==="{bedrijf}"){d.profile.design.heading="{logo}\n{bedrijf}";d.profile.design.color=d.color;}}
  function companyFields(){return block('Bedrijf',`<div class="setup-grid">${input('Naam in het dashboard','name',d.name,'text','maxlength="120" required')}${Object.entries(labels).map(([key,label])=>input(label,'details.'+key,d.details[key],key==='email'?'email':'text','maxlength="500"')).join('')}</div>`);}
  function brandFields(){
    const logo=d.logo||view.logoUrl;
    return block('Bedrijfslogo',`<div class="setup-logo-row"><div class="setup-logo-preview">${logo?`<img alt="Huidig bedrijfslogo" src="${esc(logo)}">`:'<span class="muted">Nog geen logo</span>'}</div><div>${field('Nieuw logo uploaden','<input type="file" accept="image/png,image/jpeg,image/webp" data-file="logo">')}<p class="muted">Het logo wordt gebruikt in het dashboard, de Calculator en het e-mailsjabloon.</p>${view.logoUrl&&!d.logo?btn('Huidig logo synchroniseren','sync-logo'):''}</div></div>${input('Huisstijlkleur','color',d.color,'color')}`)+block('E-mailhandtekening',`${field('Handtekening uploaden','<input type="file" accept="image/png,image/jpeg,image/webp" data-file="handtekening">')}${d.mailImages.handtekening?`<img class="setup-signature" src="${esc(d.mailImages.handtekening)}" alt="Handtekening">`:view.hasMailImages.handtekening?'<p class="muted">Een bestaande handtekening is ingesteld.</p>':'<p class="muted">Optionele afbeelding.</p>'}`);
  }
  function moduleFields(){return block('Beschikbare bedrijfsonderdelen',`<div class="setup-module-grid">${Object.entries(modules).map(([key,label])=>checkbox(label,'modules.'+key,d.modules[key])).join('')}</div>`,'Schakel alleen de onderdelen in die voor dit bedrijf gebruikt worden. Historische dossiers blijven bewaard.');}
  function calcFields(){
    const used=new Set(view.companies.filter(c=>c.id!==view.id).map(c=>c.nativeId));
    const options=catalog.filter(c=>!used.has(c.id)).map(c=>[c.id,c.name]);
    if(d.calculator.profileId&&!options.some(c=>c[0]===d.calculator.profileId))options.push([d.calculator.profileId,'Gekoppeld Calculator-profiel #'+d.calculator.profileId]);
    return block('Calculator-bedrijf',`${select('Koppeling','calculator.mode',d.calculator.mode,[['new','Automatisch nieuw profiel aanmaken'],['link','Bestaand Calculator-profiel koppelen'],['none','Niet van toepassing']], 'data-render')}${d.calculator.mode==='link'?select('Calculator-profiel','calculator.profileId',d.calculator.profileId,[['','Selecteer een Calculator-bedrijf'],...options],'data-number data-nullable data-render'):''}<div class="setup-inline">${btn('Calculator-gegevens ophalen','catalog')}${d.calculator.loaded?'<span class="setup-pill ok">Gegevens opgehaald</span>':'<span class="setup-pill">Nog ophalen</span>'}</div>${d.calculator.mode==='link'?'<p class="muted">Bij ophalen worden lege bedrijfsvelden aangevuld en bestaande voorwaarden, prijzen en het logo beschikbaar gemaakt.</p>':''}`);
  }
  function priceFields(){
    const modes=[['central','Centrale standaardwaarden'],['copy','Kopie van een bestaand bedrijf'],['own','Eigen waarden']];if(view.existing||d.calculator.mode==='link')modes.unshift(['keep','Bestaande Calculator-prijzen behouden']);
    const source=view.companies.filter(c=>c.id!==view.id&&c.nativeId).map(c=>[c.nativeId,c.name]);
    let prices='';
    if(d.pricing&&d.pricingMode!=='keep'){
      prices=`<details class="setup-details" ${d.pricingMode==='own'?'open':''}><summary>Prijswaarden en tarieven bekijken / wijzigen</summary><div class="setup-grid">${Object.entries(d.pricing).filter(([k,v])=>k!=='materialPricingRules'&&(v===null||typeof v==='number'||typeof v==='boolean')).map(([key,value])=>typeof value==='boolean'?checkbox(pretty(key),'pricing.'+key,value):input(pretty(key),'pricing.'+key,value,'number','min="0" step="any" data-number'+(value===null?' data-nullable':''))).join('')}</div><h4>Materiaalprijsregels</h4><div class="table-wrap"><table><thead><tr><th>Behandeling</th><th>Product-ID</th><th>Dikte (mm)</th><th>Prijs / m</th><th></th></tr></thead><tbody>${(d.pricing.materialPricingRules||[]).map((r,i)=>`<tr><td>${select('Behandeling','pricing.materialPricingRules.'+i+'.treatmentType',r.treatmentType,[['bekleden','Bekleden'],['coaten','Coaten']])}</td><td>${input('Product-ID','pricing.materialPricingRules.'+i+'.productId',r.productId,'number','data-number data-nullable min="1"')}</td><td>${input('Dikte','pricing.materialPricingRules.'+i+'.thicknessMm',r.thicknessMm,'number','data-number data-nullable step="any" min="0"')}</td><td>${input('Prijs','pricing.materialPricingRules.'+i+'.pricePerMeter',r.pricePerMeter,'number','data-number min="0" step="any"')}</td><td>${btn('Verwijder','remove-price','ghost small',`data-index="${i}"`)}</td></tr>`).join('')}</tbody></table></div>${btn('Prijsregel toevoegen','add-price')}</details>`;
    }
    return block('Calculatieprijzen',`${select('Startwaarden','pricingMode',d.pricingMode,modes,'data-render')}${d.pricingMode==='copy'?`<div class="setup-inline">${field('Bronbedrijf',`<select data-source-price><option value="">Kies bedrijf</option>${source.map(([id,n])=>`<option value="${id}">${esc(n)}</option>`).join('')}</select>`)}${btn('Prijzen kopiëren','copy-pricing')}</div>`:d.pricingMode!=='keep'?btn('Centrale waarden ophalen','central-pricing'):''}${prices}`,'Bestaande projectcalculaties worden niet herberekend.')+block('Planning',`<div class="setup-grid">${input('Uren per werkdag','planning.hoursPerDay',d.planning.hoursPerDay,'number','data-number min="0.1" max="100" step="0.1"')}${input('Waarschuwing budget (%)','planning.threshold',d.planning.threshold,'number','data-number min="1" max="100"')}${input('Planningslimiet (%)','planning.planningPercent',d.planning.planningPercent,'number','data-number min="1"')}</div>`);
  }
  function numberFields(){
    const kind=d.series.mode==='split'?['ST','DV']:['joint'];
    return block('Offertenummering',`${select('Nummerreeks','series.mode',d.series.mode,[['joint','Eén gezamenlijke reeks'],['split','Aparte ST- en DV-reeksen']],'data-render')}${kind.map(k=>{const s=d.series[k],preview=(s.formats||[]).map(f=>fmtNumber(f,Number(s.next)||1,k==='joint'?'ST':k)).join(' · ');return `<div class="setup-number-card"><strong>${k==='joint'?'Gezamenlijke nummerreeks':k}</strong><div class="setup-grid">${input('Volgend nummer','series.'+k+'.next',s.next,'number','data-number min="1" max="999999999"')}${area('Nummerformaten (één per regel)','series.'+k+'.formats',s.formats.join('\n'),'data-lines')}</div><p class="muted">Voorbeeld: ${esc(preview)}</p></div>`;}).join('')}`,'Gebruik bijvoorbeeld FG-{jaar}-{0000} of FG-{type}-{jaar}-{0000}. Uitgegeven nummers worden nooit teruggezet.');
  }
  function documentFields(){
    const terms=d.terms||{standard:'',dv:''},texts=d.dvTexts||['Herstel brandwerende voorzieningen doorvoeringen volgens opnamerapport'];
    return block('Voorwaarden en standaardteksten',`<div class="setup-grid">${area('Algemene / ST-offertevoorwaarden','terms.standard',terms.standard)}${area('DV-offertevoorwaarden (leeg = algemene)','terms.dv',terms.dv)}${area('Onderhoudsvoorwaarden','extraTexts.maintenanceTerms',d.extraTexts.maintenanceTerms)}${area('ST-standaardteksten','extraTexts.ST',d.extraTexts.ST)}${area('DV-standaardteksten (één per regel)','dvTexts',texts.join('\n'),'data-lines')}${area('Onderhoud-standaardteksten','extraTexts.maintenance',d.extraTexts.maintenance)}</div>`,'De algemene/ST- en DV-voorwaarden en DV-teksten worden direct in de Calculator ingesteld. Onderhoud en ST-standaardteksten worden als dossierinformatie opgeslagen.')+block('Bedrijfsdocumenten',`<div class="setup-inline">${field('Documentnaam','<input data-doc-label placeholder="Bijv. Algemene voorwaarden / Voorbeeldofferte">')}${field('PDF-bestand','<input type="file" accept="application/pdf,.pdf" data-doc-file>')}${btn('Uploaden','upload-doc')}</div><div class="setup-docs">${view.documents.map(doc=>`<div><a href="/api/company-onboarding/documents/${esc(doc.id)}" target="_blank" rel="noopener"><strong>${esc(doc.label)}</strong> · ${esc(doc.filename)}</a>${btn('Verwijder','delete-doc','ghost small',`data-id="${esc(doc.id)}"`)}</div>`).join('')||'<p class="muted">Nog geen documenten geüpload. Voeg hier een voorbeeldofferte, algemene voorwaarden en andere bedrijfsdocumentatie toe.</p>'}</div>`,'PDF, maximaal 5 MB per document. Een voorbeeld-PDF is een referentie, geen automatisch geïmporteerd offertesjabloon.');
  }
  function templateFields(p,path){return `<div class="setup-grid">${select('Opmaak',path+'.design.layout',p.design.layout,[['plain','Eenvoudig'],['line','Kleurlijn'],['banner','Gekleurde kop']],'data-render')}${input('Kleur',path+'.design.color',p.design.color,'color')}${input('Kop',path+'.design.heading',p.design.heading)}${area('Voettekst',path+'.design.footer',p.design.footer)}${input('Onderwerp offerte',path+'.subject',p.subject)}${area('Offertetekst',path+'.message',p.message)}${input('Onderwerp herinnering',path+'.reminderSubject',p.reminderSubject)}${area('Tekst herinnering',path+'.reminder',p.reminder)}</div>`;}
  function emailFields(){
    const options=[['','Geen / standaard'],...view.senders.map(s=>[s.id,s.email+(s.tested?' ✓':' (test nodig)')])],sources=view.companies.filter(c=>c.id!==view.id);
    const pf=d.profile,example=offerMailHtml(pf.design,pf.message,'Voorbeeldproject',d.name||'Bedrijf',{}, {logo:d.mailImages.logo||d.logo||view.logoUrl,handtekening:d.mailImages.handtekening},pf.message);
    const senderRows=view.senders.map(s=>`<tr><td>${esc(s.name)}<br><span class="muted">${esc(s.email)}</span></td><td>${esc(s.route)}</td><td>${s.tested?'<span class="setup-pill ok">Getest</span>':`<span class="setup-pill">${s.ready?'Test nodig':'Niet aangesloten'}</span>`}</td><td>${btn('Testmail','test-sender','secondary small',`data-id="${esc(s.id)}" ${s.ready?'':'disabled'}`)}</td></tr>`).join('');
    return block('Afzenders',`${select('Verzending','emailMode',d.emailMode,[...(view.existing?[['keep','Bestaande instellingen behouden']]:[]),['off','Uitgeschakeld'],['on','Activeren na geslaagde test']])}<div class="setup-grid">${['default','ST','DV','maintenance'].map(k=>select(k==='default'?'Standaardafzender':modules[k]+' – afwijkende afzender','emailRoutes.'+k,d.emailRoutes[k]||'',options)).join('')}</div><div class="table-wrap"><table><thead><tr><th>Afzender</th><th>Type</th><th>Status</th><th>Controle</th></tr></thead><tbody>${senderRows||'<tr><td colspan="4" class="muted">Nog geen afzenders gekoppeld.</td></tr>'}</tbody></table></div>${field('Intern testadres',`<select data-test-to>${view.users.map(u=>u.email).filter(Boolean).map(e=>`<option ${selected(e,view.testTo)}>${esc(e)}</option>`).join('')}</select>`)}<details class="setup-details"><summary>Nieuwe afzender instellen</summary><div class="setup-grid">${field('Naam','<input data-sender="name">')}${field('Afzenderadres','<input type="email" data-sender="email">')}${field('Antwoordadres (optioneel)','<input type="email" data-sender="replyTo">')}${field('Verzendroute','<select data-sender="route"><option value="graph">Microsoft 365</option><option value="smtp">SMTP</option><option value="service">Centrale maildienst</option></select>')}${field('SMTP-server','<input data-sender="host">')}${field('SMTP-poort','<input type="number" value="587" data-sender="port">')}${field('Beveiliging','<select data-sender="security"><option value="starttls">STARTTLS</option><option value="tls">TLS</option></select>')}${field('SMTP-gebruikersnaam','<input data-sender="username">')}${field('SMTP-wachtwoord','<input type="password" autocomplete="new-password" data-sender="password">')}</div>${btn('Afzender opslaan','add-sender')}</details>`,'Er wordt pas e-mail verstuurd na een bewuste test en activering. Wachtwoorden worden niet in het concept opgeslagen.')+
    block('E-mailsjablonen',`${templateFields(pf,'profile')}<details class="setup-details"><summary>Voorbeeld e-mail</summary><div class="setup-mail-preview">${example}</div></details>${['ST','DV','maintenance'].map(k=>`<details class="setup-details"><summary>${esc(modules[k])} — afwijkende opmaak</summary>${d.templates[k]?templateFields({...pf,...d.templates[k]},'templates.'+k)+btn('Gebruik standaardtemplate','remove-template','ghost',`data-id="${k}"`):btn('Eigen sjabloon instellen','add-template','secondary',`data-id="${k}"`)}</details>`).join('')}`,'Gebruik {bedrijf}, {project}, {contactpersoon}, {offertenummer}, {logo} en {handtekening} in de tekst.')+
    block('Automatische herinneringen',`<div class="setup-inline">${field('Instellingen kopiëren',`<select data-copy-rules><option value="">Kies bedrijf</option>${sources.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>`)}${btn('Herinneringen kopiëren','copy-rules')}</div><div class="table-wrap"><table class="setup-reminder-table"><thead><tr><th>Offertesoort</th><th>1e (dagen)</th><th>2e (dagen)</th><th>3e (dagen)</th><th>Herhaal (weken)</th></tr></thead><tbody>${reminderKinds.map(k=>`<tr><th>${esc(k.replace('-',' · '))}</th>${[ ['rules.'+k,pf.rules[k]],['followups.'+k+'.second',pf.followups?.[k]?.second],['followups.'+k+'.third',pf.followups?.[k]?.third],['followups.'+k+'.weeks',pf.followups?.[k]?.weeks]].map(([path,value])=>`<td><input aria-label="${esc(k+' '+path)}" type="number" min="1" data-bind="profile.${esc(path)}" data-number data-nullable value="${esc(value)}" placeholder="Uit"></td>`).join('')}</tr>`).join('')}</tbody></table></div>`,'Laat leeg om deze herinnering uit te schakelen. De volgende termijn loopt vanaf de vorige verzending.');
  }
  function userFields(){return block('Zichtbaarheid en calculatierechten',`<div class="table-wrap"><table><thead><tr><th>Gebruiker</th><th>Rol</th><th>Bedrijf zien</th><th>Calculeren</th></tr></thead><tbody>${view.users.map(u=>`<tr><td><strong>${esc(u.name)}</strong>${u.home?'<div class="muted">Thuisbedrijf</div>':''}</td><td>${esc(u.role)}</td>${u.role==='hoofdbeheerder'?'<td colspan="2">Bestaande beheerrechten</td>':`<td><input aria-label="${esc(u.name)} mag bedrijf zien" type="checkbox" data-user="${esc(u.id)}" data-user-type="users"${checked(d.users.includes(u.id))} ${u.home?'disabled':''}></td><td><input aria-label="${esc(u.name)} mag calculeren" type="checkbox" data-user="${esc(u.id)}" data-user-type="calculators"${checked(d.calculators.includes(u.id))} ${d.users.includes(u.id)?'':'disabled'}></td>`}</tr>`).join('')}</tbody></table></div>`,'Hoofdbeheerders behouden hun bestaande rechten. Voor andere gebruikers geldt de bestaande menutoegang én de hier gekozen bedrijven.');}
  function reviewFields(){
    const required=[['Bedrijfsgegevens',!!(d.name&&d.details.weergavenaam&&d.details.email&&d.details.straatHuisnummer&&d.details.postcode&&d.details.plaats&&d.details.kvk)],['Logo',!!(d.logo||view.logoUrl)],['Onderdelen',Object.values(d.modules).some(Boolean)],['Calculator',!d.modules.ST&&!d.modules.DV||d.calculator.loaded&&d.calculator.mode!=='none'&&(d.calculator.mode!=='link'||!!d.calculator.profileId)],['Nummering',!!d.series.mode],['Voorwaarden',!d.modules.ST&&!d.modules.DV||!!d.terms?.standard?.trim()||!d.modules.ST&&!!d.terms?.dv?.trim()],['E-mail',d.emailMode!=='on'||['ST','DV','maintenance'].filter(k=>d.modules[k]).every(k=>view.senders.some(s=>s.id===(d.emailRoutes[k]||d.emailRoutes.default)&&s.tested&&s.ready))]];
    return block('Controle voor activering',`<dl class="setup-review">${required.map(([label,ok])=>`<div><dt>${esc(label)}</dt><dd class="${ok?'ok':'missing'}">${ok?'Gereed':'Nog aanvullen'}</dd></div>`).join('')}<div><dt>Onderdelen</dt><dd>${esc(Object.keys(d.modules).filter(k=>d.modules[k]).map(k=>modules[k]).join(', '))}</dd></div><div><dt>Voorwaarden / documenten</dt><dd>${d.terms?.standard?'Algemene voorwaarden ingevuld':'Geen algemene voorwaarden ingevuld'} · ${view.documents.length} PDF(s)</dd></div><div><dt>Gebruikerstoegang</dt><dd>${d.users.length} geselecteerd + hoofdbeheer</dd></div><div><dt>Automatische herinneringen</dt><dd>${reminderKinds.filter(k=>d.profile.rules[k]!=null||Object.values(d.profile.followups?.[k]||{}).some(v=>v!=null)).length} van 4 soorten ingesteld</dd></div></dl>${checkbox('Ik heb alle toepasselijke gegevens, voorwaarden, documenten en instellingen gecontroleerd. De ontbrekende optionele velden zijn bewust leeg gelaten.','reviewed',d.reviewed)}`,(view.existing?'Het huidige bedrijf blijft beschikbaar tot je de wijzigingen opslaat.':'Dit concept is nog niet zichtbaar in het dashboard of de Calculator. Activeer na controle.'));
  }
  function body(){return [companyFields,brandFields,moduleFields,calcFields,priceFields,numberFields,documentFields,emailFields,userFields,reviewFields][step]();}
  function render(){
    if(!active)return;
    const prevScroll=dialog.querySelector('.setup-main')?.scrollTop||0;
    dialog.innerHTML=`<header class="setup-header"><div><span class="setup-pill ${view.existing?'ok':''}">${view.existing?'Bestaand bedrijf':'Concept'}</span><h2 id="installation-title">${esc(d.name||'Nieuw bedrijf')}</h2><p class="muted">Bedrijfsinstallatie · ${step+1} van ${steps.length}</p></div>${btn('Sluiten','close','secondary')}</header><div class="setup-progress"><div style="width:${100*(step+1)/steps.length}%"></div></div><div class="setup-layout"><nav class="setup-nav" aria-label="Installatiestappen">${steps.map((s,i)=>`<button type="button" class="${i===step?'current':''}" data-setup="step" data-index="${i}" ${i===step?'aria-current="step"':''}><span>${i+1}</span>${esc(s)}</button>`).join('')}</nav><main class="setup-main"><h2>${esc(steps[step])}</h2><div class="setup-feedback" role="status">${error?`<p class="setup-error">${esc(error)}</p>`:note?`<p class="setup-note">${esc(note)}</p>`:''}</div>${body()}</main></div><footer class="setup-footer"><div>${btn('Concept verwijderen','discard','ghost small')}${btn('Concept opslaan','save','secondary')}</div><div>${step?btn('Vorige','previous','secondary'):''}${step<steps.length-1?btn('Volgende','next','primary'):btn(view.existing?'Wijzigingen opslaan':'Bedrijf activeren','activate','primary')}</div></footer>`;
    dialog.querySelector('.setup-main').scrollTop=(error||note)?0:prevScroll;
  }
  async function run(action){if(busy)return;busy=true;error='';note='';dialog.querySelectorAll('button').forEach(b=>b.disabled=true);try{await action();}catch(e){error=e.message||'De actie is mislukt.';}finally{busy=false;render();}}
  dialog.addEventListener('input',e=>{
    if(busy)return;
    const el=e.target,path=el.dataset.bind;if(!path)return;
    let value=el.type==='checkbox'?el.checked:el.value;
    if(el.hasAttribute('data-number'))value=value===''&&el.hasAttribute('data-nullable')?null:Number(value);
    if(el.hasAttribute('data-lines'))value=value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    if(path.startsWith('terms.')&&!d.terms)d.terms={standard:'',dv:''};
    bind(d,path,value);if(path!=='reviewed')d.reviewed=false;
    if(path==='calculator.mode'||path==='calculator.profileId'){d.calculator.loaded=false;d.calculator.version='';}
    if(path==='color'){d.profile.design.color=value;}
  });
  dialog.addEventListener('change',e=>{
    if(busy)return;const el=e.target;
    if(el.dataset.user){const key=el.dataset.userType,id=el.dataset.user;d[key]=el.checked?[...new Set([...d[key],id])]:d[key].filter(x=>x!==id);if(key==='users'&&!el.checked)d.calculators=d.calculators.filter(x=>x!==id);d.reviewed=false;render();}
    if(el.hasAttribute('data-render'))render();
    if(el.dataset.file&&el.files?.[0]){const file=el.files[0],slot=el.dataset.file;void run(async()=>{if(slot==='logo'){d.logo=await imageData(file);d.logoFromCalculator=false;d.mailImages.logo=await smallImage(d.logo);useLogoInMail();}else {d.mailImages.handtekening=await imageData(file,44000);if(!view.existing&&!d.profile.design.footer)d.profile.design.footer="{handtekening}";}d.reviewed=false;await save();note='Afbeelding opgeslagen.';});}
  });
  dialog.addEventListener('cancel',e=>{e.preventDefault();void run(async()=>{await save();await close();});});
  dialog.addEventListener('click',e=>{
    const el=e.target.closest('[data-setup]');if(!el)return;e.preventDefault();const a=el.dataset.setup;
    void run(async()=>{
      if(['step','previous','next','save','close','activate'].includes(a)){
        const old=step;if(a==='step')step=Number(el.dataset.index);if(a==='previous')step--;if(a==='next')step++;
        try{await save();}catch(e){step=old;throw e;}
        if(a==='close'){await close();return;}
        if(a==='activate'){await request('apply',{revision:view.revision});notify(view.existing?'Bedrijfsinrichting opgeslagen.':'Bedrijf geactiveerd.');await close();return;}
        note=a==='save'?'Concept opgeslagen.':'';
        if(step===3&&!catalog.length){const res=await request('calculator',{profileId:null});catalog=res.catalog;central=res.central;}
        return;
      }
      if(a==='discard'){if(!confirm(view.existing?'Conceptwijzigingen verwijderen? Bestaande bedrijfsinstellingen blijven behouden.':'Dit niet-geactiveerde bedrijfsconcept verwijderen?'))return;await request('discard');await close();return;}
      if(a==='sync-logo'){d.logo=await imageData(view.logoUrl);d.logoFromCalculator=false;d.mailImages.logo=await smallImage(d.logo);d.reviewed=false;await save();note='Logo klaar voor synchronisatie bij activering.';return;}
      if(a==='catalog'){
        if(d.calculator.mode==='link'&&!d.calculator.profileId){const res=await request('calculator',{profileId:null});catalog=res.catalog;central=res.central;note='Kies een profiel en haal de gegevens opnieuw op.';return;}
        const res=await request('calculator',{profileId:d.calculator.mode==='link'?d.calculator.profileId:null});catalog=res.catalog;central=res.central;d.calculator.loaded=true;
        if(res.profile){const p=res.profile;d.calculator.version=p.version;for(const [k,v] of Object.entries(p.details))if(!d.details[k])d.details[k]=v;if(!d.logo&&p.logo&&!view.logoUrl){d.logo=p.logo;d.logoFromCalculator=true;d.mailImages.logo=await smallImage(p.logo);useLogoInMail();}if(!d.terms)d.terms=p.terms;if(!d.dvTexts)d.dvTexts=p.dvTexts;if(!d.pricing)d.pricing=p.pricing;if(d.pricingMode==='central'&&d.calculator.mode==='link')d.pricingMode='keep';}
        else if(!d.pricing)d.pricing=clone(central);
        d.reviewed=false;await save();note='Calculator-gegevens opgehaald.';return;
      }
      if(a==='copy-pricing'||a==='central-pricing'){
        const source=dialog.querySelector('[data-source-price]')?.value;
        if(a==='copy-pricing'&&!source)throw Error('Kies een bronbedrijf.');
        const res=await request('calculator',{profileId:a==='copy-pricing'?Number(source):null,copy:true});d.pricing=clone(res.profile?.pricing||res.central);d.pricingMode=a==='copy-pricing'?'copy':'central';d.reviewed=false;await save();note='Prijswaarden zijn overgenomen.';return;
      }
      if(a==='add-price'){const rules=d.pricing.materialPricingRules??=[];rules.push({id:Math.max(0,...rules.map(r=>r.id))+1,treatmentType:'bekleden',productId:null,thicknessMm:null,pricePerMeter:0});return;}
      if(a==='remove-price'){d.pricing.materialPricingRules.splice(Number(el.dataset.index),1);return;}
      if(a==='upload-doc'){const file=dialog.querySelector('[data-doc-file]').files[0],label=dialog.querySelector('[data-doc-label]').value;if(!file||!label.trim())throw Error('Kies een PDF en geef het document een naam.');if(file.size>5*1024*1024)throw Error('Maximaal 5 MB per PDF.');await save();const data=await readFile(file);view.documents=(await request('document',{filename:file.name,label,data:data.replace(/^data:[^;]+;/,'data:application/pdf;')})).documents;note='Document toegevoegd.';return;}
      if(a==='delete-doc'){if(!confirm('Dit document verwijderen?'))return;view.documents=(await request('deleteDocument',{document:el.dataset.id})).documents;return;}
      if(a==='add-sender'){
        const payload=Object.fromEntries([...dialog.querySelectorAll('[data-sender]')].map(e=>[e.dataset.sender,e.value]));await save();const res=await request('sender',payload);view.senders=res.senders;d.emailRoutes.default||=res.id;await save();note='Afzender opgeslagen. Verstuur nu een testmail.';return;}
      if(a==='test-sender'){const to=dialog.querySelector('[data-test-to]').value;await save();const res=await request('test',{sender:el.dataset.id,to});view.senders=res.view.senders;note='Testmail verzonden naar '+to+'.';return;}
      if(a==='add-template'){const p=clone(d.profile);d.templates[el.dataset.id]=Object.fromEntries(['design','subject','message','reminderSubject','reminder','manualSubject','manualReminder'].map(k=>[k,p[k]]));return;}
      if(a==='remove-template'){delete d.templates[el.dataset.id];return;}
      if(a==='copy-rules'){const source=dialog.querySelector('[data-copy-rules]').value;if(!source)throw Error('Kies een bronbedrijf.');const res=await request('copy',{source});d.profile.rules=clone(res.settings.profile.rules);d.profile.followups=clone(res.settings.profile.followups||{});d.reviewed=false;await save();note='Herinneringstermijnen overgenomen.';return;}
    });
  });
  render();dialog.showModal();
}
