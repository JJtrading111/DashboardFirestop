import {isWaitingOrder,waitingOrdersShell,waitingOrdersRows,purchaseOrderDialog} from './purchase-orders.mjs';
import {asCents,changeControl,handleControlClick,saveControl} from './project-control-ui.mjs';
import {projectPage,invoiceForm,extraForm} from './project-page.mjs';
import {reminderKinds,offerMailHtml,mailText,mailFields} from './offer-mail.mjs';
import {openNewCustomerDialog,openNewContactDialog} from './customers-ui.mjs';
import {showOfferDetail} from './offer-dialog.mjs';
import {initialOfferView,nextOfferSort,offerRow,offersShell,archiveSections,renderOfferResults,linkOfferWidths,loadOfferPreferences,saveOfferPreferences} from './offers-overview.mjs';

const escape=s=>String(s??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const money=c=>new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}).format((c||0)/100);
const offerDate=j=>j.movedAt??j.registeredAt??j.offerCreated??j.created;
const formatDate=new Intl.DateTimeFormat('nl-NL',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Amsterdam'});
const ratio=(part,total)=>total?part+' / '+total+' ('+Math.round(part*100/total)+'%)':'—';
const hours=m=>new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format((m||0)/60);
const roles=['verkoper','calculator','projectleider','bedrijfsbeheerder','administratie','zzp','inspecteur'];
const steelRoleNames={verkoper:'Verkoper',calculator:'Calculator',projectleider:'Projectplanning (aanvullende werkrechten)',bedrijfsbeheerder:'Beheerder',administratie:'Administratie',zzp:'ZZP',inspecteur:'Inspecteur'};
const perms=['aanvragen','calculeren','verzenden','gunnen','plannen','melding'];
const option=(id,name,selected)=>'<option value="'+escape(id)+'" '+(String(id)===String(selected)?'selected':'')+'>'+escape(name)+'</option>';
const btn=(value,label)=>'<button class="button secondary small" '+(value==='catalog'?'formnovalidate':'')+' name="action" value="'+value+'">'+label+'</button>';
const hidden=(key,val)=>'<input type="hidden" name="'+key+'" value="'+escape(val)+'">';
const field=(label,key,value='',type='text',extra='required')=>'<label>'+label+'<input '+extra+' type="'+type+'" name="'+key+'" value="'+escape(value)+'"></label>';
const routeLabels={smtp:'Eigen mailserver (SMTP)',service:'Verzenddienst (geverifieerd domein)',graph:'Microsoft 365 van MS Group'};
const securityLabels={starttls:'STARTTLS (poort 587)',tls:'Directe TLS (poort 465)',geen:'Geen versleuteling'};
const checks=(key,choices,enabled)=>choices.map(([id,n])=>'<label class="tick"><input type="checkbox" name="'+escape(key)+'" value="'+escape(id)+'" '+(enabled.includes(id)?'checked':'')+'>'+escape(n)+'</label>').join('');
const stylesheet=`:host{display:block;color:#112d3c;font:14px/1.45 Inter,system-ui,sans-serif}:host([view=lead]){display:inline-block}article,section.card{padding:18px;border:1px solid #d5e0ed;background:white;border-radius:14px;margin:12px 0}article h3,h2,h3,h4,p{margin:0 0 8px}article p{color:#40566a}.grid,.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:end}.grid>*{flex:1 1 155px}.grid label{margin:0}.tick{display:inline-flex!important;align-items:center;gap:5px;margin:3px 12px 3px 0!important}.tick input{width:auto}.muted{color:#475d6f}label{display:block;font-weight:600;margin:8px 0}input,select,textarea{display:block;padding:8px;width:100%;border:1px solid #b6c8dd;border-radius:6px;color:#183346;background:#fff}button{cursor:pointer}.actions button{margin:5px 0}summary{cursor:pointer;font-weight:650}fieldset{border:1px solid #d4dfeb;margin:8px 0;border-radius:8px}.alert{background:#fff1d2;padding:12px;border-radius:9px;color:#614800}#message:empty{display:none}#message{padding:8px 12px;background:#edf3ff;border-radius:6px;margin:8px 0}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:7px}.scroll{overflow:auto}form{margin:7px 0}.stats strong{font-size:20px;display:block}details>div{padding:9px 0}.button{white-space:normal}`;
let draft=null;
const followupStyles=`
.followup{max-width:56rem}.followup ul{padding:0;list-style:none;margin:12px 0}.followup li{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 0;border-bottom:1px solid #d5e0ed}.followup li:first-child{border-top:1px solid #d5e0ed}.followup li label{margin:0}.followup p{color:#475d6f;margin:4px 0 8px}.followup .term{display:flex;align-items:center;gap:8px}.followup input{box-sizing:border-box;width:5rem}.followup button{margin-top:8px}@media(max-width:400px){.followup li{align-items:flex-start;flex-direction:column;gap:4px}}
`;
const projectStyles=`
.project-open{color:#1F4FD8;border:0;background:transparent;min-height:44px;text-align:left;padding:0;cursor:pointer;font:inherit;font-weight:650}
.projects-page .offers-header h1{margin-bottom:4px}
.projects-page .offers-tabs{flex-wrap:wrap}
.projects-page .offers-filters input{width:280px;max-width:100%}
.projects-page .projects-table{min-width:1236px;table-layout:fixed}
.projects-page .offers-scroll td{padding:14px 10px}
.projects-page .offers-scroll td:nth-child(5),.projects-page .offers-scroll td:last-child{text-align:right;white-space:nowrap}
.projects-page .offers-scroll th:nth-child(5) button{justify-content:flex-end}
.company-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:7px}
.project-progress{height:5px;border-radius:4px;background:#E1E5EB;margin-top:8px;overflow:hidden}
.project-progress span{display:block;height:100%;background:#14181F;border-radius:4px}
.project-hours{color:#56606E;font-variant-numeric:tabular-nums}
.project-hours.over{color:#B42318;font-weight:700}
.project-hours.over .project-progress span{background:#B42318}
.project-state{display:inline-block;border-radius:6px;padding:4px 8px;font-size:12px;white-space:nowrap}
.project-state.pending{background:#FFF1D6;color:#6B4400}
.project-state.planned{background:#E4F3EC;color:#0E5C41}
.project-plan-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:44px;border:1px solid #E1E5EB;border-radius:8px;background:white;padding:8px 12px;color:#14181F}
.project-footer{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;background:#F7F8FA;padding:14px 18px;color:#56606E;font-size:13px}
.project-footer strong{margin-left:16px;color:#14181F}
.project-plan-dialog{width:calc(100% - 32px);max-width:560px;border:1px solid #E1E5EB;border-radius:14px;padding:24px;color:#14181F}
.project-plan-dialog::backdrop{background:rgb(20 24 31 / 55%)}
.project-plan-dialog h2{font-family:"Space Grotesk",Inter,sans-serif}
.project-plan-dialog header{display:flex;justify-content:space-between;align-items:center}
.project-plan-dialog>p{color:#56606E}
.project-plan-dialog input,.project-plan-dialog select{height:44px;box-sizing:border-box;font:inherit;border:1px solid #CDD4DF;border-radius:8px}
.project-form-row{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.project-form-row.street{grid-template-columns:minmax(0,1fr) 120px}
.project-form-row.postcode{grid-template-columns:140px minmax(0,1fr)}
.project-plan-dialog label{min-width:0;font-size:13px}
.project-plan-dialog fieldset{margin-top:16px;border:1px solid #E1E5EB;border-radius:8px;padding:12px}
.project-form-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}
.project-form-actions button{min-height:44px;border-radius:8px;padding:8px 16px}
.project-form-actions button[data-project-cancel]{border:1px solid #E1E5EB;background:white;color:#14181F}
@media(max-width:600px){.project-form-row{grid-template-columns:minmax(0,1fr)}.project-plan-dialog{padding:18px}.projects-page .offers-filters{width:100%}.projects-page .offers-filters input{width:100%}}
`;
function cacheKey(el){return ['viewer','view','company','lead','scope'].map(k=>el.getAttribute(k)||'').join(':');}
const dashboardSteelStyles=`
  .ck-steel p {color:#56606E;margin:0 0 8px}
  .ck-steel .scroll {overflow:auto}
  .ck-steel table {width:100%;border-collapse:collapse;font:14px/1.5 Inter,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
  .ck-steel :is(th,td) {padding:9px 10px;border-bottom:1px solid #EDF0F4}
  .ck-steel :is(th,td):not(:first-child) {text-align:right;white-space:nowrap}
  .ck-steel thead th {background:#F2F4F7;color:#56606E;font-size:12px}
  .ck-steel th {text-transform:none;letter-spacing:normal}
  .ck-steel tbody th {font-weight:600}
  .ck-steel :is(button,input) {min-height:44px}
`;
const termLabels={aanbesteding:'Aanbesteding',opdracht:'Opdracht',upsellDays:'DV-upsell'};
const layoutLabels={plain:'Eenvoudig',line:'Gekleurde lijn',banner:'Gekleurde kopbalk'};
const companyColors={flameguard:'#6A4CE2',flamestop:'#E0570F',flameseal:'#00A383',firestop:'#257DE0'};
const neq=(a,b)=>JSON.stringify(a)!==JSON.stringify(b);
const osButton=(key,title,extra='')=>'<button type="button" data-os="'+key+'" '+extra+'>'+title+'</button>';
const osBadge=(on)=>'<span class="os-tag '+(on?'yes':'warn')+'">'+(on?'Gekoppeld':'Niet gekoppeld')+'</span>';
function editableProfile(p){
  return {subject:p.subject,message:p.message,reminderSubject:p.reminderSubject,reminder:p.reminder,manualSubject:p.manualSubject,manualReminder:p.manualReminder,
    design:{...p.design},rules:{...p.rules},followups:Object.fromEntries(reminderKinds.map(k=>[k,{second:null,third:null,weeks:null,...p.followups?.[k]}]))};
}
function settingsSnapshot(data){
  return {terms:{...data.firstFollowup,upsellDays:data.upsellDays},reasons:[...data.lossChoices],
    companies:Object.fromEntries(data.mailCompanies.map(c=>[c.id,{profile:editableProfile(c.profile),images:{...c.imageKeys},series:{next:String(c.series.next),formats:c.series.formats.join('\n')}}]))};
}
function reminderSummary(p,k){
  const f=p.followups[k],days=[];let day=0;
  for(const n of [p.rules[k],f.second,f.third])if(n>0){day+=n;days.push(day);}
  const repeat=Number.isInteger(f.weeks)&&f.weeks>0&&f.weeks<=520?f.weeks:0, weeks=repeat===1?'week':'weken';
  const times=new Intl.ListFormat('nl',{style:'long',type:'conjunction'}).format(days.map(String));
  const sentence=days.length?'Op dag '+times+(repeat?', daarna elke '+repeat+' '+weeks:'')+'.':repeat?'Elke '+repeat+' '+weeks+' vanaf verzending, zolang de offerte openstaat.':'Geen herinneringen voor deze soort.';
  const dot=(d,open)=>'<i class="'+(open?'repeat':'fixed')+'" style="left:'+d/112*100+'%" title="Dag '+d+'"></i>';
  let dots=days.filter(n=>n<=112).map(n=>dot(n,false)).join('');
  if(repeat)for(let n=day+repeat*7;n<=112;n+=repeat*7)dots+=dot(n,true);
  return {on:!!(repeat||days.length),html:'<span>'+sentence+'</span><div class="os-line" aria-hidden="true">'+dots+'</div>'};
}
function termExample(k,n){
  if(n===null||n==='')return k==='upsellDays'?'Vul de beltermijn voor DV-upsell in.':'Leeg: je plant de eerste contactdatum zelf.';
  const date=new Date(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(Date.now())+'T12:00:00Z');
  do{date.setUTCDate(date.getUTCDate()+1);}while([0,6].includes(date.getUTCDay()));
  const fmt=year=>new Intl.DateTimeFormat('nl-NL',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short',...(year?{year:'numeric'}:{})}).format(date).replaceAll('.','');
  const prefix=(k==='upsellDays'?'Project geworden op ':'Verzonden op ')+fmt(false);
  date.setUTCDate(date.getUTCDate()+Number(n));
  return (n%7===0?'<b>= '+n/7+' '+(n===7?'week':'weken')+'</b><br>':'')+prefix+(k==='upsellDays'?': belafspraak op ':': eerste contact op ')+fmt(true)+'.';
}
class OfferSettingsEditor{
  constructor(host){
    this.host=host;this.root=host.shadowRoot.querySelector('#body');
    this.imageCache=new Map();this.pendingImages=0;
    this.reset();this.company=host.data.mailCompanies[0]?.id;this.tab='message';
    this.root.onclick=e=>this.click(e);
    this.root.oninput=e=>this.input(e);
    this.root.onchange=e=>{if(e.target.dataset.imageSlot)void this.uploadImage(e.target);};
    this.root.addEventListener('focusin',e=>{const el=e.target;if(el.dataset.text||['heading','footer'].includes(el.dataset.design))this.insertTarget=el;});
  }
  reset(){
    this.source=structuredClone(this.host.data);
    this.base=settingsSnapshot(this.source);this.draft=structuredClone(this.base);this.reason='';this.senderChanges=new Map();this.senderOriginal=structuredClone(this.host.data.senders||[]);this.senderDraft=null;
  }
  get senders(){
    const all=new Map(this.senderOriginal.map(s=>[s.id,s]));
    for(const [id,c] of this.senderChanges){if(c.remove)all.delete(id);else all.set(id,{...all.get(id),...c,id,hasSecret:!!c.password||all.get(id)?.hasSecret});}
    return [...all.values()];
  }
  stageSender(p){
    const id=p.sender||'draft-'+crypto.randomUUID();
    if(p.action==='sender.delete'){
      if(id.startsWith('draft-'))this.senderChanges.delete(id);
      else this.senderChanges.set(id,{sender:id,remove:true});
    }else{
      if(!p.companies.length&&!p.users.length){this.host.msg('Koppel de afzender aan minstens één bedrijf of gebruiker.');return;}
      this.senderChanges.set(id,{...p,password:p.password||this.senderChanges.get(id)?.password||'',sender:id.startsWith('draft-')?'':id});
    }
    this.host.editSender='';this.host.senderRoute='';this.senderDraft=null;this.draw();
  }
  get companyInfo(){return this.host.data.mailCompanies.find(c=>c.id===this.company);}
  currentSender(){
    const c=this.companyInfo;if(!c)return {address:'',ready:false};
    const setup=this.host.data.mailSetup;
    if(c.emailRouting)return {address:'Per trajectsoort bij Instellingen → E-mail',ready:true};
    if(!this.host.data.senders)return {address:c.sender,ready:!!c.sender};
    const linked=this.senders.filter(s=>s.companies.includes(c.id));
    const sender=linked.find(s=>s.defaultFor.includes('company:'+c.id))||(linked.length===1?linked[0]:null);
    if(!sender)return {address:c.fallbackSender||'',ready:!!c.fallbackSender};
    return {address:sender.email,ready:sender.route==='smtp'||(sender.route==='service'?setup.service:setup.graph)};
  }
  get config(){return this.draft.companies[this.company];}
  get profile(){return this.config.profile;}
  bar(){return '<div class="os-bar"><span data-state role="status"></span>'+osButton('undo','Ongedaan maken')+osButton('save','Opslaan','class="main"')+'</div>';}
  draw(){
    if(!this.senderChanges.size)this.senderOriginal=structuredClone(this.host.data.senders||[]);
    const c=this.companyInfo;
    this.root.innerHTML='<article class="os"><header><div><small>Beheer / Offertes</small><h1>Offerte-instellingen</h1><p>Wanneer wij opvolgen, en wat de klant automatisch per e-mail ontvangt.</p></div>'+this.bar()+'</header>'+
      (c&&!this.currentSender().ready?'<aside class="os-alert"><div><strong>E-mail is nog niet gekoppeld</strong><p>Sjabloon en herinneringen kun je al instellen, maar er wordt pas iets verstuurd als er een afzender is.</p></div>'+osButton('jump','Afzender instellen','data-to="sender"')+'</aside>':'')+
      '<div class="os-grid"><nav aria-label="Onderdelen" data-os-nav></nav><main><h2>Opvolging door ons</h2><p>Geldt voor alle bedrijven.</p>'+
      '<section id="terms"><h3>Opvolgtermijnen</h3><p>Hoeveel kalenderdagen na verzending de eerste contactdatum wordt gepland.</p><div class="os-terms">'+Object.entries(termLabels).map(([key,title])=>'<div><label>'+title+'<small>'+(key==='upsellDays'?'Belafspraak voor doorvoeringen zodra de ST-offerte een project wordt.':'Eerste contact na verzending van de offerte.')+'</small><input type="number" min="0" max="3650" step="1" '+(key==='upsellDays'?'required':'placeholder="Zelf"')+' data-term="'+key+'" value="'+escape(this.draft.terms[key]??'')+'"> dagen</label><p data-example="'+key+'"></p></div>').join('')+'</div><p>Laat Aanbesteding of Opdracht leeg om de eerste contactdatum zelf te plannen.</p></section>'+
      '<section id="reasons"><h3>Redenen bij “Offerte niet gekregen”</h3><p>Deze keuzes verschijnen in de offerte pop-up als een offerte als niet gekregen wordt gemeld.</p><ul>'+this.draft.reasons.map((r,i)=>'<li>'+escape(r)+osButton('remove','×','data-index="'+i+'" aria-label="Verwijder '+escape(r)+'"')+'</li>').join('')+'<li><strong>Andere reden</strong><small>Altijd beschikbaar, met een tekstvak</small></li></ul><div class="os-row"><label>Nieuwe reden<input data-new-reason maxlength="120" value="'+escape(this.reason)+'"></label>'+osButton('add','Toevoegen')+'</div></section>'+
      (c?'<h2>E-mail naar de klant</h2><p>Per bedrijf in te stellen. Je bewerkt nu '+escape(c.name)+'.</p>'+this.companyPicker()+this.sender()+this.template()+this.reminders()+this.numbering():'')+
      '</main></div><footer>'+this.bar()+'</footer></article>';
    const dlg=this.root.querySelector('[data-sender-dialog]');
    if(dlg){dlg.showModal();dlg.oncancel=()=>{this.host.editSender='';this.host.senderRoute='';this.senderDraft=null;this.refresh();};}
    this.refresh();
  }
  companyPicker(){
    const others=this.host.data.mailCompanies.filter(c=>c.id!==this.company);
    return '<div class="os-tools"><div class="os-row">'+this.host.data.mailCompanies.map(c=>osButton('company','<i style="background:'+(companyColors[c.name.toLowerCase()]||'#536582')+'"></i>'+escape(c.name),'data-id="'+escape(c.id)+'" aria-pressed="'+(c.id===this.company)+'"')).join('')+'</div>'+
      (others.length?'<div class="os-row"><label>Instellingen overnemen van<select data-copy>'+others.map(c=>option(c.id,c.name,'')).join('')+'</select></label>'+osButton('copy','Overnemen')+'</div>':'')+'</div>';
  }
  sender(){
    return '<section id="sender"><div class="os-title"><h3>1. Afzender</h3>'+(this.host.data.senders?'<button type="button" data-edit-sender="nieuw">Afzender toevoegen</button>':'')+'</div><p>Beheer de gedeelde afzenderadressen. De keuze per bedrijf en trajectsoort staat bij Instellingen → E-mail. Eén afzender kan bij meerdere bedrijven en gebruikers horen; de standaard staat voorgevuld bij het verzenden.</p>'+
    '<div class="os-services">'+[['Verzenddienst','Voor automatische herinneringen',this.host.data.mailSetup.service],['Microsoft 365','Verzenden vanuit je eigen mailbox',this.host.data.mailSetup.graph]].map(([t,d,v])=>'<div><b>'+t+'</b><small>'+d+'</small>'+osBadge(v)+'</div>').join('')+'</div>'+this.host.sendersCard(this.company)+'</section>';
  }
  imageSource(slot){
    const ref=this.config.images[slot];if(!ref)return '';
    if(ref.startsWith('data:'))return ref;
    const key=this.company+':'+ref;
    if(!this.imageCache.has(key)){
      this.imageCache.set(key,'');
      this.host.api('steel/action',{action:'readMailImage',company:this.company,hash:ref}).then(({data})=>{
        this.imageCache.set(key,data);if(this.root.isConnected)this.refresh();
      }).catch(()=>{this.imageCache.delete(key);this.host.msg('De afbeelding kon niet worden geladen.');});
    }
    return this.imageCache.get(key)||'';
  }
  imageSection(){
    return '<fieldset class="os-images"><legend>Afbeeldingen van '+escape(this.companyInfo.name)+'</legend><p>Upload een logo en een handtekening als PNG of JPG. Klik in de koptekst, tekst of ondertekening en kies het gewenste veld.</p>'+
      ['logo','handtekening'].map(slot=>'<div class="os-row"><label>'+(slot==='logo'?'Logo':'Handtekening')+'<input type="file" accept="image/png,image/jpeg" data-image-slot="'+slot+'"></label><img data-image-thumb="'+slot+'" alt="'+slot+'" hidden style="max-width:140px;max-height:55px">'+(this.config.images[slot]?osButton('removeImage','Verwijderen','data-id="'+slot+'" aria-label="'+slot+' verwijderen"'):'')+'</div>').join('')+'</fieldset>';
  }
  async uploadImage(input){
    const file=input.files[0];if(!file)return;
    const config=this.config,slot=input.dataset.imageSlot;this.pendingImages++;this.refresh();
    let bitmap;
    try{
      if(!['image/jpeg','image/png'].includes(file.type)||file.size>8*1024*1024)throw Error('Kies een PNG of JPG van maximaal 8 MB.');
      bitmap=await createImageBitmap(file);
      const canvas=document.createElement('canvas');
      let scale=Math.min(1,640/bitmap.width,300/bitmap.height),data;
      do{
        canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
        canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
        data=canvas.toDataURL(file.type,0.86);scale*=0.8;
      }while(data.length>60000);
      config.images[slot]=data;this.host.msg('');
    }catch(err){this.host.msg(err.message||'De afbeelding kan niet worden gelezen.');}
    finally{bitmap?.close();this.pendingImages--;if(this.root.isConnected)this.draw();}
  }
  template(){
    const p=this.profile,d=p.design,isOffer=this.tab==='message',subject=isOffer?'subject':this.tab==='manualReminder'?'manualSubject':'reminderSubject';
    return '<section id="template"><h3>2. E-mailsjabloon</h3><p>Links pas je aan, rechts zie je direct wat de klant ontvangt.</p><div class="os-split"><div><b>Opmaak</b><div class="os-layouts">'+Object.entries(layoutLabels).map(([k,v])=>osButton('layout','<i class="sample '+k+'"></i>'+v,'data-id="'+k+'" aria-pressed="'+(k===d.layout)+'"')).join('')+'</div>'+
      '<label>Huisstijlkleur <input data-design="color" type="color" value="'+escape(d.color)+'"><output data-color></output></label>'+
      '<label>Koptekst<input required maxlength="150" data-design="heading" value="'+escape(d.heading)+'"></label><div class="os-tabs">'+[['message','Offerte'],['reminder','Automatische herinnering'],['manualReminder','Handmatige herinnering']].map(([k,v])=>osButton('tab',v,'data-id="'+k+'" aria-pressed="'+(this.tab===k)+'"')).join('')+'</div>'+
      '<label>Onderwerp<input required maxlength="180" data-text="'+subject+'" value="'+escape(p[subject])+'"></label><label>Tekst<textarea required rows="7" maxlength="4000" data-text="'+this.tab+'">'+escape(p[this.tab])+'</textarea></label><div class="os-row">Invoegen in de tekst '+Object.entries(mailFields).map(([key,label])=>osButton('insert','{'+key+'}','data-id="{'+key+'}" title="'+escape(label)+'"')).join('')+'</div>'+
      '<label>Ondertekening<textarea rows="3" maxlength="1000" data-design="footer">'+escape(d.footer)+'</textarea><small>Naam, functie en telefoonnummer, onder elke e-mail</small></label></div><div class="os-preview" data-preview-mail></div></div>'+this.imageSection()+'</section>';
  }
  reminders(){
    return '<section id="reminders"><div class="os-title"><h3>3. Automatische herinneringen</h3>'+osButton('copyrow','Bovenste regel overnemen voor alle soorten')+'</div><p>Per offertesoort tot drie herinneringen, en daarna eventueel blijven herhalen zolang de offerte openstaat. Een leeg veld slaat die stap over.</p><div class="os-scroll"><table><thead><tr><th>Offertesoort</th><th>1e herinnering<small>Dagen na verzending</small></th><th>2e herinnering<small>Dagen na de vorige</small></th><th>3e herinnering<small>Dagen na de vorige</small></th><th>Daarna herhalen<small>Elke … weken</small></th><th>Wat de klant krijgt, vanaf verzending</th></tr></thead><tbody>'+
      reminderKinds.map(k=>{const title=k.replace('-',' · ').replace('aanbesteding','Aanbesteding').replace('opdracht','Opdracht');return '<tr><th>'+title+'<br><span data-enabled="'+k+'"></span></th>'+['first','second','third','weeks'].map((v,i)=>'<td><input aria-label="'+title+' '+['eerste termijn','tweede termijn','derde termijn','herhaalweken'][i]+'" type="number" min="1" max="'+(i===3?520:3650)+'" step="1" placeholder="Uit" data-kind="'+k+'" data-step="'+v+'" value="'+escape((i===0?this.profile.rules[k]:this.profile.followups[k][v])??'')+'"></td>').join('')+'<td data-summary="'+k+'"></td></tr>';}).join('')+
      '</tbody></table></div><p class="os-legend">● vaste herinnering　○ herhaling　 De tijdlijn loopt over 16 weken.</p></section>';
  }
  numbering(){
    const s=this.config.series;
    return '<section id="series"><h3>Offertenummering</h3><label>Volgend volgnummer<input type="number" required min="1" max="999999999" data-series="next" value="'+escape(s.next)+'"></label><label>Nummerformaten (één per regel)<textarea required data-series="formats">'+escape(s.formats)+'</textarea></label><p>De eerste regel geldt voor nieuwe trajecten. Gebruik {0000} voor het volgnummer en eventueel {jaar} en {type}.</p></section>';
  }
  refresh(){
    const root=this.root,dirty=neq(this.base,this.draft)||this.senderChanges.size>0||!!this.reason.trim()||!!this.senderDraft;
    for(const node of root.querySelectorAll('[data-state]'))node.textContent=dirty?'Niet-opgeslagen wijzigingen':'Alles is opgeslagen';
    for(const b of root.querySelectorAll('[data-os="undo"]'))b.hidden=!dirty;
    for(const b of root.querySelectorAll('[data-os="save"]'))b.disabled=!dirty||this.busy||this.pendingImages>0;
    for(const n of root.querySelectorAll('[data-example]'))n.innerHTML=termExample(n.dataset.example,this.draft.terms[n.dataset.example]);
    const items=[['terms','Opvolgtermijnen',Object.values(this.draft.terms).map(v=>v??'zelf').join(' · ')+' dagen','ok'],['reasons','Redenen niet gekregen',(this.draft.reasons.length+1)+' keuzes','ok']];
    if(this.companyInfo){
      let enabled=0;
      for(const k of reminderKinds){
        const {on,html}=reminderSummary(this.profile,k);enabled+=Number(on);
        const badge=root.querySelector('[data-enabled="'+k+'"]');badge.className='os-tag '+(on?'yes':'off');badge.textContent=on?'Aan':'Uit';
        root.querySelector('[data-summary="'+k+'"]').innerHTML=html;
      }
      const c=this.companyInfo,p=this.profile,d=p.design,offer=this.tab==='message',project='Voorbeeldproject';
      const details={offertenummer:'ST-'+new Intl.DateTimeFormat('nl-NL',{year:'numeric',timeZone:'Europe/Amsterdam'}).format(Date.now())+'-0042',
        offertebedrag:'€ 12.500,00',offertesoort:'ST',projecttype:'Aanbesteding',contactpersoon:'Sam de Vries',
        email_ontvanger:'sam@example.com',email_afzender:this.currentSender().address||'offertes@example.com',
        datum:new Intl.DateTimeFormat('nl-NL',{dateStyle:'long',timeZone:'Europe/Amsterdam'}).format(Date.now())};
      const sample=v=>mailText(v,project,c.name,details);
      const media={};for(const slot of ['logo','handtekening']){
        const src=this.imageSource(slot),thumb=root.querySelector('[data-image-thumb="'+slot+'"]');
        thumb.hidden=!src;if(src){media[slot]=src;if(thumb.getAttribute('src')!==src)thumb.src=src;}else thumb.removeAttribute('src');
      }
      root.querySelector('[data-color]').textContent=d.color.toUpperCase();root.querySelector('.os-layouts').style.setProperty('--brand',d.color);
      root.querySelector('[data-preview-mail]').innerHTML='<h4>Voorbeeld: '+(offer?'de offerte-e-mail':'de herinnering')+'</h4><p><b>Van</b> '+escape(c.name)+' · '+escape(this.currentSender().address||'afzender nog niet ingesteld')+'</p><p><b>Onderwerp</b> '+escape(sample(p[offer?'subject':this.tab==='manualReminder'?'manualSubject':'reminderSubject']))+'</p><div class="os-letter">'+offerMailHtml(d,sample(p[this.tab]),project,c.name,details,media,p[this.tab])+'</div><small>Het voorbeeld gebruikt fictieve offerte- en contactgegevens.</small>';
      items.push(['sender','1. Afzender',this.currentSender().address||'Niet gekoppeld',this.currentSender().ready?'ok':'warn'],['template','2. E-mailsjabloon',layoutLabels[d.layout],'ok'],['reminders','3. Herinneringen',enabled?enabled+' van 4 soorten aan':'Uit',enabled?'ok':'off'],['series','Offertenummering','Volgend nummer '+this.config.series.next,'ok']);
    }
    root.querySelector('[data-os-nav]').innerHTML=items.map(([id,name,status,icon],i)=>(i===0?'<h4>Opvolging door ons</h4>':i===2?'<h4>E-mail naar de klant · '+escape(this.companyInfo.name)+'</h4>':'')+osButton('jump','<i class="os-icon '+icon+'">'+({ok:'✓',warn:'!',off:'–'}[icon])+'</i><span>'+name+'<small>'+escape(status)+'</small></span>','data-to="'+id+'"')).join('');
  }
  input(e){
    const el=e.target,k=el.dataset,v=el.value,n=v===''?null:Number(v);
    if(el.closest('.sender-form')){this.senderDraft=true;this.refresh();return;}
    if(k.term)this.draft.terms[k.term]=n;
    else if(k.design)this.profile.design[k.design]=v;
    else if(k.text)this.profile[k.text]=v;
    else if(k.kind){if(k.step==='first')this.profile.rules[k.kind]=n;else this.profile.followups[k.kind][k.step]=n;}
    else if(k.series)this.config.series[k.series]=v;
    else if(k.newReason!==undefined){this.reason=v;this.refresh();return;}
    else return;
    this.refresh();
  }
  click(e){
    const b=e.target.closest('[data-os]');if(!b||this.busy)return;
    const k=b.dataset.os,id=b.dataset.id;
    if(k==='jump'){this.root.querySelector('#'+b.dataset.to)?.scrollIntoView({block:'start'});return;}
    if(k==='save'){void this.save();return;}
    if(k==='undo'){this.draft=structuredClone(this.base);this.reason='';this.senderChanges.clear();this.senderDraft=null;this.host.editSender='';this.host.senderRoute='';}
    if(k==='company'){this.company=id;this.host.editSender='';this.host.senderRoute='';}
    if(k==='tab')this.tab=id;
    if(k==='layout')this.profile.design.layout=id;
    if(k==='removeImage')delete this.config.images[id];
    if(k==='insert'){
      let el=this.insertTarget;
      const image=['{logo}','{handtekening}'].includes(id);
      if(!el?.isConnected||image&&['subject','reminderSubject','manualSubject'].includes(el.dataset.text))el=this.root.querySelector('[data-text="'+this.tab+'"]');
      const at=this.insertTarget===el?el.selectionStart:el.value.length,end=this.insertTarget===el?el.selectionEnd:at;
      el.setRangeText(id,at,end,'end');this.input({target:el});el.focus();return;
    }
    if(k==='add'){const v=this.reason.trim();if(!v)return;if(v.toLowerCase()!=='andere reden'&&!this.draft.reasons.some(r=>r.toLowerCase()===v.toLowerCase()))this.draft.reasons.push(v);this.reason='';}
    if(k==='remove')this.draft.reasons.splice(Number(b.dataset.index),1);
    if(k==='copy'){const from=this.root.querySelector('[data-copy]').value;this.config.profile=structuredClone(this.draft.companies[from].profile);}
    if(k==='copyrow'){const first=reminderKinds[0];for(const key of reminderKinds.slice(1)){this.profile.rules[key]=this.profile.rules[first];this.profile.followups[key]=structuredClone(this.profile.followups[first]);}}
    this.draw();
    if(['tab','layout','company','insert'].includes(k))Array.from(this.root.querySelectorAll('[data-os]')).find(x=>x.dataset.os===k&&x.dataset.id===id)?.focus({preventScroll:true});
  }
  async save(){
    const invalid=this.root.querySelector('.os input:invalid,.os textarea:invalid');
    if(invalid&&!invalid.closest('.sender-form')){invalid.reportValidity();return;}
    if(this.reason.trim()){
      const reason=this.reason.trim();if(reason.toLowerCase()!=='andere reden'&&!this.draft.reasons.some(s=>s.toLowerCase()===reason.toLowerCase()))this.draft.reasons.push(reason);
      this.reason='';
    }
    const p={action:'offerSettings.save',companies:[]};
    if(this.senderChanges.size){p.beforeSenders=this.senderOriginal;p.senderChanges=[...this.senderChanges.values()];}
    for(const key of ['terms','reasons'])if(neq(this.base[key],this.draft[key]))p[key]={before:this.base[key],value:this.draft[key]};
    for(const c of this.source.mailCompanies){
      const b=this.base.companies[c.id],d=this.draft.companies[c.id],item={id:c.id};
      if(neq(b.profile,d.profile))item.profile={before:c.profile,value:d.profile};
      if(neq(b.series,d.series))item.series={seriesKey:c.series.key,originalNext:c.series.next,originalFormats:JSON.stringify(c.series.formats),next:d.series.next,formats:d.series.formats.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)};
      if(neq(b.images,d.images))item.images={before:b.images,value:{...d.images}};
      if(item.profile||item.series||item.images)p.companies.push(item);
    }
    this.busy=true;this.root.inert=true;
    try{
      for(const c of p.companies)if(c.images){
        for(const [slot,src] of Object.entries(c.images.value))if(src.startsWith('data:')){
          const {hash}=await this.host.api('steel/action',{action:'stageMailImage',company:c.id,data:src});
          c.images.value[slot]=hash;this.imageCache.set(c.id+':'+hash,src);
        }
      }
      await this.host.api('steel/action',p);
      const state=await this.host.api('steel/state');this.host.data=state;this.reset();this.draw();this.host.msg('');
    }catch(error){
      this.host.msg(error.message);
      const bar=this.root.querySelector('header .os-bar');
      let message=bar.querySelector('[role=alert]');if(!message){message=document.createElement('p');message.setAttribute('role','alert');bar.append(message);}
      message.textContent=error.message;message.scrollIntoView({block:'nearest'});
    }
    finally{this.busy=false;this.root.inert=false;this.refresh();}
  }
}

class SteelWorkspace extends HTMLElement{
  constructor(){super();this.attachShadow({mode:'open'});}
  connectedCallback(){
    this.key=cacheKey(this);this.view=this.getAttribute('view');this.cid=this.getAttribute('company')||'';
    this.isOfferPage=['offers','archive'].includes(this.view);
    this.preparation=JSON.parse(this.dataset.preparationOffer||'null');
    if(this.preparation)this.offerDialogId='new';
    this.offerView=initialOfferView();
    if(this.view==='offers')loadOfferPreferences(this.offerView,this.getAttribute('viewer'));
    if(this.view==='archive')Object.assign(this.offerView,{archive:true,reason:'',sort:'number',direction:'desc'});
    const projects=['projects','waiting-orders'].includes(this.view),inControlekamer=this.getAttribute('layout')==='controlekamer';
    this.projectFilters={company:'',query:'',status:'all',sort:'name',direction:'asc'};
    this.orderFilters={company:'',query:''};
    this.shadowRoot.innerHTML='<link rel="stylesheet" href="/styles.css">'+(this.isOfferPage||projects||this.view==='offer-settings'?'<link rel="stylesheet" href="/offers-overview.css">':'')+'<style>'+stylesheet+(this.view==='offer-settings'?followupStyles:'')+(projects?projectStyles:'')+(inControlekamer?dashboardSteelStyles:'')+'</style><div id="body"></div><p id="message" aria-live="polite"></p>';
    this.shadowRoot.addEventListener('submit',e=>{e.preventDefault();e.stopPropagation();if(e.target.matches('[data-control-form]')){void saveControl(this,e.target);return;}if(e.target.matches('[data-order-upload]')){void this.savePurchaseOrder(e.target);return;}if(e.target.matches('[data-extra-form]')){void this.saveProjectExtra(e.target);return;}if(e.target.matches('[data-project-file-form]')){void this.saveProjectFile(e.target);return;}if(e.target.matches('[data-invoice-form]')){void this.saveProjectInvoice(e.target);return;}if(e.target.matches('[data-project-info-form]')){void this.saveProjectInfo(e.target);return;}if(e.target.matches('[data-project-note-form]')){void this.saveProjectNote(e.target);return;}void this.submit(e.target,e.submitter);});
    this.shadowRoot.addEventListener('change',e=>{e.stopPropagation();if(e.target.closest('[data-control-form]')){changeControl(e.target,this.projectDetail);return;}if(e.target.name==='orderCompany'){this.orderFilters.company=e.target.value;this.filterWaitingOrders();return;}if(e.target.dataset.projectFilter){this.projectFilters[e.target.dataset.projectFilter]=e.target.value;this.filterProjects();return;}if(e.target.name==='chooseCompany'){this.cid=e.target.value;this.pickedUser=null;this.catalog=null;this.draw();}if(e.target.dataset.senderRoute!==undefined){
      const f=e.target.form,values=new FormData(f);this.senderRoute=e.target.value;this.draw();
      const next=this.shadowRoot.querySelector('.sender-form');if(next)for(const input of next.elements){
        if(input.type==='checkbox')input.checked=values.getAll(input.name).includes(input.value);
        else if(input.name&&input.type!=='submit'&&values.has(input.name))input.value=values.get(input.name);
      }return;}if(e.target.name==='chooseUser'){this.pickedUser=e.target.value;this.draw();const details=this.shadowRoot.querySelector('[name="chooseUser"]')?.closest('details');if(details)details.open=true;}
      const filter={offerCompanyFilter:'companyId',offerPriorityFilter:'priority',offerRequestFilter:'requestType',offerDensity:'density',offerReasonFilter:'reason',archiveFrom:'from',archiveTo:'to'}[e.target.name];
      if(this.isOfferPage&&filter){this.offerView[filter]=e.target.value;if(filter==='companyId')this.draw();else this.drawOfferResults();}
    });
    this.shadowRoot.addEventListener('input',e=>{
      if(e.target.name==='orderQuery'){this.orderFilters.query=e.target.value;this.filterWaitingOrders();return;}
      if(e.target.form?.matches('[data-project-info-form]')&&['street','houseNumber','zip','city'].includes(e.target.name)){e.target.form.elements.lat.value='';e.target.form.elements.lng.value='';}
      if(e.target.closest('.project-plan-dialog')&&['street','number','zip','city'].includes(e.target.name)){e.target.form.elements.lat.value='';e.target.form.elements.lng.value='';}
      if(e.target.name==='projectQuery'){this.projectFilters.query=e.target.value;this.filterProjects();return;}
      if(this.isOfferPage&&e.target.name==='offerQuery'){this.offerView.query=e.target.value;this.drawOfferResults();}
      else this.editing=true;
    });
    this.shadowRoot.addEventListener('click',e=>{e.stopPropagation();
    const control=e.target.closest('[data-control-action]');if(control){handleControlClick(this,control);return;}
    const orderOpen=e.target.closest('[data-order-open]');if(orderOpen){void this.openPurchaseOrder(orderOpen.dataset.orderOpen);return;}
    if(e.target.closest('[data-order-close]')){if(!this.orderBusy)this.shadowRoot.querySelector('[data-order-dialog]').close();return;}
    if(e.target.closest('[data-order-ready]')){void this.readyPurchaseOrder();return;}
    if(e.target.closest('[data-orders-refresh]')){if(!this.orderBusy)void this.load();return;}
if(e.target.closest('[data-project-info-edit]')){this.shadowRoot.querySelector('[data-project-info-dialog]').showModal();return;}
    if(e.target.closest('[data-extra-new]')){this.openExtra();return;}
    const extraEdit=e.target.closest('[data-extra-edit]');if(extraEdit){this.openExtra(extraEdit.dataset.extraEdit);return;}
    if(e.target.closest('[data-extra-close]')){this.shadowRoot.querySelector('[data-extra-dialog]').close();return;}
    const extraState=e.target.closest('[data-extra-void],[data-extra-restore]');if(extraState){void this.changeExtraState(extraState.dataset.extraVoid||extraState.dataset.extraRestore,extraState.hasAttribute('data-extra-void'));return;}
    if(e.target.closest('[data-invoice-new]')){this.openInvoice();return;}
    const invoiceEdit=e.target.closest('[data-invoice-edit]');if(invoiceEdit){this.openInvoice(invoiceEdit.dataset.invoiceEdit);return;}
    if(e.target.closest('[data-invoice-close]')){this.shadowRoot.querySelector('[data-invoice-dialog]').close();return;}
    const invoiceState=e.target.closest('[data-invoice-void],[data-invoice-restore]');if(invoiceState){void this.changeInvoiceState(invoiceState.dataset.invoiceVoid||invoiceState.dataset.invoiceRestore,invoiceState.hasAttribute('data-invoice-void'));return;}
    if(e.target.closest('[data-project-retry]')){void this.showProject(this.openProjectId,this.projectTab);return;}if(e.target.closest('[data-project-info-cancel]')){this.renderProjectDetail();return;}if(e.target.closest('[data-project-tab]')){
      this.projectTab=e.target.closest('[data-project-tab]').dataset.projectTab;
      this.renderProjectDetail();
      const tab=this.shadowRoot.querySelector('.pd-tabs [aria-current]');
      tab?.focus?.({preventScroll:true});
      if(tab?.getBoundingClientRect().top<0)tab.scrollIntoView?.({block:'start'});
      return;
    }if(e.target.closest('[data-project-open]')){void this.showProject(e.target.closest('[data-project-open]').dataset.projectOpen);return;}if(e.target.closest('[data-project-back]')){this.openProjectId=null;this.draw();return;}if(e.target.closest('[data-project-status-change]')){void this.changeProjectStatus(e.target.closest('[data-project-status-change]').dataset.projectStatusChange);return;}if(this.onSenderClick(e))return;const plan=e.target.closest('[data-project-plan]');if(plan)this.openProjectPlan(plan.dataset.projectPlan);if(e.target.closest('[data-project-cancel]'))this.shadowRoot.querySelector('.project-plan-dialog').close();const sort=e.target.closest('[data-project-sort]');if(sort){const f=this.projectFilters,key=sort.dataset.projectSort;f.direction=f.sort===key?(f.direction==='asc'?'desc':'asc'):['amount','hours'].includes(key)?'desc':'asc';f.sort=key;this.filterProjects();}const tab=e.target.closest('[data-project-status]');if(tab){this.projectFilters.status=tab.dataset.projectStatus;this.filterProjects();}if(this.isOfferPage)this.offerClick(e);});
    void this.load();
  }
  disconnectedCallback(){
    if(this.hasAttribute('popup-only')){this.shadowRoot.querySelectorAll('dialog[open]').forEach(dialog=>dialog.close());this.dispatchEvent(new CustomEvent('offer-popup-closed'));return;}
    if(this.view==='offer-settings'){
      const editor=this.offerEditor;
      if(editor)queueMicrotask(()=>{
        const next=document.querySelector('steel-workspace[view="offer-settings"]');
        if(next&&next!==this&&cacheKey(next)===this.key)next.previousSettings=this;
      });
      return;
    }
    if(!this.editing||!this.isConnected&&this.busy)return;
    const active=this.shadowRoot.activeElement;
    draft={key:this.key,values:[...this.shadowRoot.querySelectorAll('input:not([type=hidden]),textarea,select')].map(e=>[e.name,e.value,e.checked]),open:[...this.shadowRoot.querySelectorAll('details')].map(e=>e.open),focus:active?.name,cid:this.cid,user:this.pickedUser,reminderCompany:this.reminderCompany,projectFilters:this.projectFilters,at:Date.now()};
  }
  async api(path,body){
    const r=await fetch('/api/'+path,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'content-type':'application/json','x-csrf-token':this.csrf}:{},body:body?JSON.stringify(body):undefined});
    const result=await r.json();if(!r.ok)throw Object.assign(Error(result.error||'Verzoek mislukt.'),{status:r.status,details:result});return result;
  }
  msg(s){(this.shadowRoot.querySelector('dialog[open] [data-offers-message]')||this.shadowRoot.querySelector('#message')).textContent=s;}
  async load({background=false}={}){
    const projects=this.view==='projects';
    if(projects&&background&&(this.projectLoading||this.busy||this.openProjectId||this.shadowRoot.querySelector('dialog[open]')))return;
    const request=projects?Symbol():null;
    if(projects)this.projectLoading=request;
    try{
      let session,state;
      if(projects){
        const {viewer,csrfToken,...list}=await this.api('steel/projects');
        if(!this.isConnected||this.projectLoading!==request)return;
        session={authenticated:true,user:{id:viewer},csrfToken};
        state=list;
      }else [session,state]=await Promise.all([this.api('session'),this.api(this.isOfferPage?'steel/state?view=offers':'steel/state')]);
      if(!this.isConnected)return;
      if(!session.authenticated||session.user.id!==this.getAttribute('viewer'))throw Error('Meld je opnieuw aan.');
      this.csrf=session.csrfToken;
      if(projects&&background&&(this.busy||this.openProjectId||this.shadowRoot.querySelector('dialog[open]')||
        JSON.stringify(state)===JSON.stringify(this.data)))return;
      this.data=state;
      const d=!this.hasAttribute('popup-only')&&draft?.key===this.key&&Date.now()-draft.at<60000?draft:null;
      if(d){this.cid=d.cid;this.pickedUser=d.user;this.reminderCompany=d.reminderCompany;if(d.projectFilters)this.projectFilters=d.projectFilters;}
      this.draw();if(!this.isConnected)return;
      if(this.view==='projects'&&this.hasAttribute('open-project')){
        const project=this.getAttribute('open-project');
        this.removeAttribute('open-project');
        if(!this.projectRows?.some(row=>String(row.id)===project))throw Error('Dit project is voor jou niet beschikbaar.');
        await this.showProject(project,'Prognose');
        return;
      }
      if(this.hasAttribute('popup-only')&&!this.shadowRoot.querySelector('dialog[open]'))throw Error('Deze offerte is niet meer beschikbaar voor dit bedrijf.');
      if(d){const controls=[...this.shadowRoot.querySelectorAll('input:not([type=hidden]),textarea,select')];controls.forEach((c,i)=>{const a=d.values[i];if(c.name===a?.[0]){c.value=a[1];c.checked=a[2];}});this.shadowRoot.querySelectorAll('details').forEach((el,i)=>el.open=!!d.open[i]);this.editing=true;draft=null;}
    }catch(e){if(this.isConnected&&(!projects||this.projectLoading===request)){this.msg(e.message);if(this.hasAttribute('popup-only'))this.dispatchEvent(new CustomEvent('offer-popup-error',{detail:e}));}}
    finally{if(projects&&this.projectLoading===request)this.projectLoading=null;}
  }
  draw(){
    const d=this.data,view=this.view;
    const companies=view==='projects'?d.companies:d.companies.filter(c=>view==='settings'?d.admin:view==='dashboard'||view==='lead'||Object.hasOwn(c,'threshold'));
    if(!companies.some(c=>c.id===this.cid))this.cid=companies[0]?.id||'';
    const co=companies.find(c=>c.id===this.cid);
    this.co=co;let html='';
    const choose=companies.length>1?'<label>Bedrijf<select name="chooseCompany">'+companies.map(c=>option(c.id,c.name,this.cid)).join('')+'</select></label>':'';
    const jobs=d.jobs.filter(j=>j.company===this.cid);
    if(view==='lead')html=co?.allowed.includes('aanvragen')?'<form>'+btn('request','Naar Nieuw · wachten op stukken')+'</form>':'';
    if(view==='archive'&&this.archiveSection==='completed'){
      this.shadowRoot.querySelector('#body').innerHTML='<section class="offers-page"><header class="offers-header"><h1>Archief</h1></header>'+archiveSections('completed')+'<div class="offers-table-frame"><p class="offers-empty">Er zijn nog geen afgeronde projecten.</p></div></section>';
      return;
    }
    // Zonder toegewezen calculatiebedrijf is er niets te tonen; zeg dat erbij.
    if(!companies.length&&['offers','archive','projects'].includes(view)){
      this.shadowRoot.querySelector('#body').innerHTML='<section class="offers-page"><header class="offers-header"><h1>'+
        (view==='projects'?'Projecten':view==='archive'?'Archief':'Offertes')+'</h1></header><div class="offers-table-frame">'+
        '<p class="offers-empty">Je bent nog niet toegewezen aan een bedrijf om voor te calculeren. Vraag je hoofdbeheerder om toegang bij Beheer → Gebruikers.</p></div></section>';
      return;
    }
    if(this.isOfferPage){
      this.drawOffers(companies);
      return;
    }
    if(view==='waiting-orders'){this.drawWaitingOrders(companies);return;}
    if(view==='projects'){
      this.drawProjects(companies);
      return;
    }
    if(view==='offer-settings'&&d.firstFollowup){
      this.closest('main')?.classList.add('main-full-width');
      const previous=this.previousSettings;this.previousSettings=null;
      if(previous?.offerEditor&&previous.data.mailCompanies.map(c=>c.id).join('|')===d.mailCompanies.map(c=>c.id).join('|')&&Boolean(previous.data.senders)===Boolean(d.senders)){
        const editor=previous.offerEditor;
        this.shadowRoot.querySelector('#body').replaceWith(editor.root);
        editor.host=this;this.offerEditor=editor;
        this.editSender=previous.editSender;this.senderRoute=previous.senderRoute;
        const dialog=editor.root.querySelector('[data-sender-dialog]');
        if(dialog){dialog.close();dialog.showModal();}
        return;
      }
      this.offerEditor??=new OfferSettingsEditor(this);
      this.offerEditor.draw();return;
    }
    if(view==='settings'&&d.admin&&co)html='<section class="card"><h2>Staaltraject</h2>'+choose+this.settings(co)+'</section>';
    if(view==='dashboard'){
      const scope=this.getAttribute('scope')||'',list=companies.filter(c=>Object.hasOwn(c,'threshold')&&(!scope||c.id===scope));
      const alerts=d.jobs.filter(j=>j.alert&&!j.handled&&list.some(c=>c.id===j.company));
      const inControlekamer=this.getAttribute('layout')==='controlekamer';
      const intro='Staaloffertes sinds de start van het staaltraject. Iedere aanbesteding telt één keer.';
      const formatter=new Intl.NumberFormat('nl-NL');
      const number=value=>value==null?'–':formatter.format(value);
      const reportRatio=(part,total)=>inControlekamer?(total?number(part)+' / '+number(total)+' ('+number(Math.round(part*100/total))+'%)':'–'):ratio(part,total);
      const rows=(d.reports||[]).filter(r=>list.some(c=>c.id===r.company));
      const table=rows.length?'<div class="scroll" tabindex="0" aria-label="Staaltraject per bedrijf"><table>'+(inControlekamer?'':'<caption>'+intro+'</caption>')+
       '<thead><tr>'+['Bedrijf','Verzonden dossiers','Open','Open bedrag excl. btw','Offerte / opgevolgde leads','Gewonnen / beslist'].map(label=>'<th scope="col">'+label+'</th>').join('')+'</tr></thead><tbody>'+
       rows.map(r=>'<tr><th scope="row">'+escape(list.find(c=>c.id===r.company).name)+'</th><td>'+number(r.sent)+'</td><td>'+number(r.open)+'</td><td>'+
        (r.openCents==null?'–':money(r.openCents))+'</td><td>'+reportRatio(r.sentFromLeads??r.sent,r.processed)+'</td><td>'+reportRatio(r.won,r.decided)+'</td></tr>').join('')+'</tbody></table></div>':'';
      const notices=alerts.map(j=>'<div class="alert"><strong>Urenbudgetgrens bereikt · '+escape(j.name)+'</strong><p>'+hours(j.used)+' van '+hours(j.minutes)+' uur bij '+escape(companies.find(c=>c.id===j.company)?.name)+'</p><form>'+hidden('job',j.id)+hidden('company',j.company)+field('Afhandelnotitie','note')+btn('handle','Afhandelen')+'</form></div>').join('');
      html=inControlekamer?'<div class="ck-steel"><p>'+intro+'</p>'+table+notices+'</div>':'<section class="card"><h2>Staaltraject</h2>'+notices+table+'</section>';
    }
    this.shadowRoot.querySelector('#body').innerHTML=html;
    
  }
  drawOffers(companies){
    const root=this.shadowRoot, active=root.activeElement, scroll=root.querySelector('.offers-scroll')?.scrollLeft??0;
    const permitted=new Set(companies.map(company=>company.id));
    if(this.offerView.companyId&&!permitted.has(this.offerView.companyId))this.offerView.companyId='';
    this.offerJobs=this.data.jobs.filter(job=>job.canWorkOffer&&permitted.has(job.company));
    if(this.hasAttribute('popup-only')){
      this.offerJobs=this.offerJobs.filter(job=>job.company===this.getAttribute('company'));
      this.offerRows=this.offerJobs.filter(job=>!job.won&&!job.closed).map(offerRow);
      this.offerCompanies=companies.filter(company=>company.canCreateOffer??company.allowed.includes('aanvragen'));
      root.querySelector('#body').replaceChildren();
      let dialog=root.querySelector('dialog.offers-dialog');
      if(!dialog){dialog=document.createElement('dialog');dialog.className='offers-dialog';dialog.setAttribute('aria-labelledby','offer-dialog-title');root.append(dialog);
        dialog.addEventListener('close',()=>{this.offerDialogId=null;this.dispatchEvent(new CustomEvent('offer-popup-closed'));});
      }
      if(this.offerDialogId&&!this.offerJobs.some(job=>job.id===this.offerDialogId)){
        if(dialog.open){dialog.close();this.dispatchEvent(new CustomEvent('offer-popup-closed'));return;}
        throw Error('Deze offerte is niet meer beschikbaar voor dit bedrijf.');
      }
      if(this.offerDialogId)this.openOffer(this.offerDialogId);
      if(dialog.open)this.dispatchEvent(new CustomEvent('offer-popup-opened'));
      return;
    }
    const archive=this.offerView.archive;
    this.offerRows=this.offerJobs.filter(job=>archive?!!job.lossReason:!job.won&&!job.closed).map(offerRow);
    this.offerCompanies=companies.filter(company=>company.canCreateOffer??company.allowed.includes('aanvragen'));
    const pending=(this.offerView.companyId?[]:this.data.pendingOffers||[]).map(x=>'<article><h3>'+escape(x.name)+'</h3><p>'+escape(x.companyName||'Onbekend calculatorbedrijf')+' · Offerte verzonden</p><p>Koppel dit Calculator-bedrijf onder <a href="#settings">Beheer → Instellingen → Staaltraject</a> om de opvolging toe te wijzen.</p></article>').join('');
    root.querySelector('#body').innerHTML=offersShell(this.offerView,!archive&&this.offerCompanies.length>0,this.offerRows,companies)
      +(this.data.offerSyncDelayed?'<p class="offers-status" role="status">Ophalen uit de Calculator is vertraagd. De opgeslagen offertes staan in het overzicht.</p>':'')
      +(pending&&!archive?'<details class="offers-extra"><summary>Nog te koppelen offertes</summary>'+pending+'</details>':'')
      +'<dialog class="offers-dialog" aria-labelledby="offer-dialog-title"></dialog>';
    this.drawOfferResults();
    if(!archive)linkOfferWidths(root,this.offerView,()=>saveOfferPreferences(this.offerView,this.getAttribute('viewer')));
    root.querySelector('.offers-scroll').scrollLeft=scroll;
    if(active?.name){
      const next=[...root.querySelectorAll('.offers-toolbar [name]')].find(input=>input.name===active.name);
      next?.focus({preventScroll:true});
      if(active.name==='offerQuery')next?.setSelectionRange(active.selectionStart,active.selectionEnd);
    }
    if(this.offerDialogId)this.openOffer(this.offerDialogId);
    const calc=Number(new URLSearchParams(location.search).get('acceptCalc'));
    if(calc>0 && this.view==='offers' && !this.acceptanceOpened)this.showAcceptance(calc);
  }
  showAcceptance(calc,parentDialog=null,jobId=null,beforeAccept=null){
    const job=this.offerJobs.find(j=>jobId?j.id===jobId:j.sentCalc===calc);
    const manual=!!job?.canAcceptManual;
    const price=manual?job.manualAmountCents:job?.sentAmountCents;
    const dialog=parentDialog?document.createElement('dialog'):this.shadowRoot.querySelector('.offers-dialog');
    if(parentDialog){
      dialog.className='offers-dialog';
      dialog.setAttribute('aria-labelledby','acceptance-title');
      parentDialog.after(dialog);
    }
    const canAward=job?.offerRights?.convert??job?.canWorkOffer;
    const issue=!job?'Het offertedossier is nog niet gekoppeld of je hebt geen toegang.':job.won?'Deze offerte is al geaccepteerd.':job.closed?'Deze offerte is afgesloten.':!canAward?'Je hebt geen rechten om deze offerte te accepteren.':!manual&&(!job.sentVersion||price==null)?'De verzonden offerte wordt nog opgehaald. Open het venster straks opnieuw.':'';
    const pdfQuery=job?.uploadedOffer&&manual?'uploaded=1':job?.sentVersion?'version='+job.sentVersion:'';
    const pdfLink=pdfQuery&&job?.offerRights?.download!==false?'<a class="button secondary" target="_blank" rel="noopener" href="/api/steel/pdf?job='+encodeURIComponent(job.id)+'&amp;'+pdfQuery+'&amp;open=1">Offerte openen</a>':'';
    dialog.innerHTML='<h2 id="'+(parentDialog?'acceptance-title':'offer-dialog-title')+'">Offerte akkoord</h2>'+(job?'<p>'+escape(job.name)+'</p>':'')+
      (issue?'<p>'+escape(issue)+'</p>':'<form>'+pdfLink+'<label>Opdrachtbedrag excl. btw (€)<input required type="number" min="0.01" step="0.01" name="price" value="'+(price==null?'':(price/100).toFixed(2))+'"></label><button class="offers-primary">Offerte accepteren</button></form>')+
      '<p>Na akkoord staat deze offerte bij Projecten → Wachten op order. Voeg daar de inkooporder toe om door te zetten naar de planning.</p><p aria-live="polite" data-status></p><button type="button" data-finish>Sluiten</button>';
    if(!parentDialog)this.acceptanceOpened=true;
    let outcome='';
    const finish=dialog.querySelector('[data-finish]');
    finish.onclick=()=>{dialog.close();if(!parentDialog)window.close();};
    dialog.addEventListener('close',()=>{
      if(parentDialog)dialog.remove();
      if(outcome){
        this.offerDialogId=null;
        parentDialog?.close();
        this.editing=false;
        this.msg(outcome);
        void this.load();
      }
    },{once:true});
    dialog.oncancel=e=>{if(finish.disabled)e.preventDefault();};
    const form=dialog.querySelector('form');
    if(form)form.onsubmit=async e=>{
      e.preventDefault();e.stopPropagation();
      const button=form.querySelector('button');button.disabled=true;finish.disabled=true;
      const status=dialog.querySelector('[data-status]');
      try{
        const cents=Math.round(form.elements.price.valueAsNumber*100);
        const source=manual?{action:'acceptManualOffer',originalAmountCents:String(job.manualAmountCents??'')}:
          {action:'acceptSentOffer',calc,version:job.sentVersion};
        if(beforeAccept)await beforeAccept();
        const result=await this.api('steel/action',{...source,company:job.company,job:job.id,cents});
        outcome='Geaccepteerd voor '+money(result.cents)+'. De offerte staat bij Projecten → Wachten op order.';
        dialog.close();
        if(!parentDialog)window.close();
      }catch(error){
        if(['Deze offerte staat niet meer in Verzonden.','Deze offerte is al afgehandeld.'].includes(error.message)){
          outcome=error.message;
          dialog.close();
        }else{
          status.textContent=error.message;
          button.disabled=false;
        }
      }finally{finish.disabled=false;}
    };
    dialog.showModal();
  }
  drawOfferResults(){
    if(this.hasAttribute('popup-only'))return;
    renderOfferResults(this.shadowRoot,this.offerRows,this.offerView);
  }
  offerClick(event){
    const option=event.target.closest('[data-offer-group],[data-offer-collapse],[data-offer-density],[data-offer-clear]');
    if(option){
      const {offerGroup,offerCollapse,offerDensity}=option.dataset,view=this.offerView,root=this.shadowRoot;
      if(offerGroup){
        view.group=view.group===offerGroup?'':offerGroup;
        if(view.group)delete view.collapsed[view.group];
      }else if(offerCollapse){view.collapsed[offerCollapse]=!view.collapsed[offerCollapse];}
      else if(offerDensity){
        view.density=offerDensity;
        saveOfferPreferences(view,this.getAttribute('viewer'));
      }else{
        Object.assign(view,{group:'',query:'',companyId:'',priority:'',requestType:''});
        this.draw();
        root.querySelector('[name="offerQuery"]').focus({preventScroll:true});
        return;
      }
      this.drawOfferResults();
      const attribute=offerGroup?'group':offerCollapse?'collapse':'density';
      root.querySelector('[data-offer-'+attribute+'="'+(offerGroup||offerCollapse||offerDensity)+'"]')?.focus({preventScroll:true});
      return;
    }
    const section=event.target.closest('[data-archive-section]');
    if(section){
      this.archiveSection=section.dataset.archiveSection;
      this.draw();
      this.shadowRoot.querySelector('[data-archive-section="'+this.archiveSection+'"]').focus();
      return;
    }
    const control=event.target.closest('[data-offer-tab],[data-offer-sort],[data-offer-open],[data-offer-new],[data-offer-close]');
    if(!control)return;
    if(control.hasAttribute('data-offer-new')){this.openOffer('new');return;}
    if(control.hasAttribute('data-offer-close')){this.shadowRoot.querySelector('.offers-dialog').close();return;}
    if(control.dataset.offerOpen){event.preventDefault();this.openOffer(control.dataset.offerOpen);return;}
    const key=control.dataset.offerSort?'offer-sort':'offer-tab',value=control.getAttribute('data-'+key);
    if(key==='offer-sort')Object.assign(this.offerView,nextOfferSort(this.offerView,value));
    else this.offerView.type=value;
    this.drawOfferResults();
    this.shadowRoot.querySelector('[data-'+key+'="'+value+'"]').focus({preventScroll:true});
  }
  newOfferForm(){
    const prepared=this.preparation;
    const companyOptions=this.offerCompanies.filter(c=>!prepared||c.id===prepared.company).map(c=>option(c.id,c.name,prepared?.company??this.cid)).join('');
    return `<form class="new-offer-form">
      ${prepared?hidden('preparationId',prepared.id):''}
      <div class="new-offer-body"><section class="new-offer-project" aria-labelledby="new-project-heading">
        <h3 id="new-project-heading">Projectgegevens</h3>
        ${field('Projectnaam','name',prepared?.name??'','text',prepared?'readonly':'required maxlength="180" placeholder="Naam van het project" autofocus')}
        <div class="new-offer-pair"><label>Eigen bedrijf<select name="company">${companyOptions}</select></label>
        <label>Offertesoort<select name="offerType" required>${prepared?option(prepared.kind,prepared.kind,prepared.kind):'<option value="">Kies ST of DV</option><option>ST</option><option>DV</option>'}</select></label></div>
        <div class="new-offer-pair">${field('Offertenummer','offerNumber',prepared?.offerNumber??'','text',prepared?.offerNumber?'readonly':'maxlength="80" placeholder="Automatisch"')}
        <label>Offertebedrag (€)<input name="manualAmount" inputmode="decimal" placeholder="0,00" aria-describedby="new-amount-tax"></label></div>
        <small id="new-amount-tax">Bedrag exclusief btw</small>
      </section>
      <section class="new-offer-client" aria-labelledby="new-client-heading"><h3 id="new-client-heading">Klant</h3>
        ${field('Bedrijf (klant)','customer',prepared?.applicant??'','text',prepared?'readonly':'required maxlength="180" placeholder="Bedrijfsnaam"')}
        ${prepared?'':'<div data-offer-crm></div>'}
      </section>
      <section class="new-offer-follow" aria-labelledby="new-follow-heading"><h3 id="new-follow-heading">Opvolging en planning</h3>
        <div class="new-offer-pair"><label>Aanbesteding / opdracht<select name="requestType" required><option value="">Kies een optie</option><option value="aanbesteding">Aanbesteding</option><option value="opdracht">Opdracht</option></select></label>
        <label>Kans<select name="priority" aria-label="Kans"><option value="">Onbekend</option><option value="laag">Laag</option><option value="gemiddeld">Gemiddeld</option><option value="hoog">Hoog</option></select></label>
        ${field('Contactdatum','contactDate','','date','')}
        ${field('Uitvoerweek','executionWeek','','week','pattern="[0-9]{4}-W[0-9]{2}" placeholder="2027-W04"')}</div>
      </section></div>
      <footer><button type="button" class="new-offer-cancel" data-offer-close>Annuleren</button><button class="offers-primary" name="action" value="createOffer">Offerte opslaan</button></footer>
    </form>`;
  }
  async loadOfferCustomers(dialog,placeholder){
    try{
      const directory=await this.api('customers');
      if(!dialog.open||!placeholder.isConnected)return;
      const name=placeholder.closest('form').elements.namedItem('customer');
      const customers=[...directory.customers].sort((a,b)=>a.values.name.localeCompare(b.values.name,'nl'));
      const normalize=value=>String(value??'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLocaleLowerCase('nl');
      const searchable=customers.map(customer=>({customer,key:normalize(customer.values.name)}));
      placeholder.innerHTML='<input type="hidden" name="customerId"><ul class="new-offer-customer-results" aria-label="Voorgestelde bedrijven" hidden></ul><p data-customer-search-status role="status" hidden></p><div data-offer-crm-values></div><div data-offer-contacts></div><button type="button" class="button secondary" data-create-customer aria-haspopup="dialog">Nieuwe klant</button>';
      const id=placeholder.querySelector('[name="customerId"]'), list=placeholder.querySelector('ul');
      const status=placeholder.querySelector('[data-customer-search-status]'), detail=placeholder.querySelector('[data-offer-crm-values]');
      const contactBox=placeholder.querySelector('[data-offer-contacts]');
      let contactRequest=0;
      const close=()=>{list.hidden=true;status.hidden=true;};
      function suggest(){
        close();
        const query=normalize(name.value);
        if(id.value||query.length<3)return;
        const matches=searchable.filter(item=>item.key.includes(query)).slice(0,20);
        list.innerHTML=matches.map(({customer:{id,values}})=>'<li><button type="button" data-customer-result="'+escape(id)+'"><strong>'+escape(values.name)+'</strong>'+
          (values.city?'<small>'+escape(values.city)+'</small>':'')+'</button></li>').join('');
        list.hidden=!matches.length;
        status.hidden=matches.length>0;
        status.textContent=matches.length?'':'Geen bedrijven gevonden in het klantenbestand.';
      }
      name.autocomplete='off';
      name.addEventListener('focus',suggest);
      name.addEventListener('input',()=>{
        id.value='';detail.replaceChildren();contactRequest++;contactBox.replaceChildren();suggest();
      });
      const chooseCustomer=async customer=>{
        id.value=customer.id;
        name.value=customer.values.name;
        detail.innerHTML='<details><summary>Klantgegevens</summary><dl>'+directory.definitions.customer.filter(field=>field.key!=='name'&&customer.values[field.key])
          .map(field=>'<div><dt>'+escape(field.label)+'</dt><dd>'+escape(customer.values[field.key])+'</dd></div>').join('')+'</dl></details>';
        name.focus();close();
        const token=++contactRequest;
        contactBox.textContent='Contactpersonen worden geladen…';
        try{
          const current=await this.api('customers/'+encodeURIComponent(customer.id));
          const showContacts=({contacts,contactId})=>{
            if(token!==contactRequest||!contactBox.isConnected)return;
            contactBox.innerHTML='<label>Contactpersoon<select name="customerContactId" aria-label="Contactpersoon">'+option('','Kies een contactpersoon')+
              contacts.map(person=>option(person.id,[person.values.firstName,person.values.lastName].filter(Boolean).join(' '),contactId)).join('')+'</select></label>'+
              '<button type="button" class="button secondary" data-create-contact aria-haspopup="dialog">Nieuwe contactpersoon</button>';
            contactBox.querySelector('[data-create-contact]').onclick=()=>openNewContactDialog(dialog,{
              fields:current.definitions?.contact||directory.definitions.contact,customer,
              api:this.api.bind(this),onSelect:showContacts
            });
          };
          showContacts(current);
        }catch{if(token===contactRequest)contactBox.textContent='Contactpersonen konden niet worden geladen.';}
      };
      list.addEventListener('click',event=>{
        const choice=event.target.closest('[data-customer-result]');
        const customer=customers.find(item=>item.id===choice?.dataset.customerResult);
        if(customer)void chooseCustomer(customer);
      });
      placeholder.querySelector('[data-create-customer]').onclick=()=>openNewCustomerDialog(dialog,{
        fields:directory.definitions.customer,name:name.value.trim(),api:this.api.bind(this),
        onSelect:customer=>{
          if(!customers.some(item=>item.id===customer.id)){
            customers.push(customer);
            searchable.push({customer,key:normalize(customer.values.name)});
          }
          void chooseCustomer(customer);
        }
      });
      const section=placeholder.closest('.new-offer-client');
      section.addEventListener('focusout',event=>{if(!section.contains(event.relatedTarget))close();});
      section.addEventListener('keydown',event=>{
        if(list.hidden)return;
        const buttons=[...list.querySelectorAll('button')], index=buttons.indexOf(event.target);
        if(event.key==='Escape'){
          event.preventDefault();event.stopPropagation();name.focus();close();
        }else if(['ArrowDown','ArrowUp'].includes(event.key)&&(event.target===name||index>=0)){
          event.preventDefault();
          const next=event.key==='ArrowDown'?Math.min(index+1,buttons.length-1):index<0?buttons.length-1:index-1;
          (buttons[next]??name).focus();
        }
      });
      if(dialog.getRootNode().activeElement===name)suggest();
    }catch{ /* Offertes blijven beschikbaar voor gebruikers zonder klantenrechten. */ }
  }
  openOffer(id){
    const dialog=this.shadowRoot.querySelector('.offers-dialog'), job=this.offerJobs.find(j=>j.id===id);
    if(!dialog||(!job&&id!=='new')||(id==='new'&&!this.offerCompanies.length)){this.offerDialogId=null;return;}
    if(id==='new'&&this.preparation&&!this.offerCompanies.some(c=>c.id===this.preparation.company)){
      this.offerDialogId=null;this.preparation=null;this.msg('Je hebt geen toegang meer tot het bedrijf van deze aanvraag.');return;
    }
    this.offerDialogId=id;
    const canEdit=job?.offerRights?['edit','note','callback','chance'].some(key=>job.offerRights[key]):!!job?.canWorkOffer;
    dialog.classList.toggle('offer-detail',!!job);
    dialog.classList.toggle('new-offer-dialog',!job);
    if(job){showOfferDetail(this,dialog,job,canEdit);return;}
    const details=this.newOfferForm();
    dialog.innerHTML='<header><h2 id="offer-dialog-title">'+escape(job?offerRow(job).number:'Nieuwe offerte')+'</h2><button type="button" class="offers-dismiss" data-offer-close aria-label="Sluiten">×</button></header>'
      +details+'<p data-offers-message aria-live="polite"></p>';
    if(!dialog.open){
      dialog.addEventListener('close',()=>{if(this.shadowRoot.querySelector('.offers-dialog')===dialog){this.offerDialogId=null;this.preparation=null;}},{once:true});
      dialog.showModal();
    }
    const form=dialog.querySelector('.new-offer-form');
    if(form){
      const updateRights=()=>{
        const c=this.offerCompanies.find(row=>row.id===form.elements.company.value);
        for(const [field,key] of [['manualAmount','canPrice'],['contactDate','canCallback'],['priority','canChance']]){
          form.elements[field].disabled=c?.[key]===false;
        }
      };
      form.elements.company.addEventListener('change',updateRights);updateRights();
    }
    const placeholder=dialog.querySelector('[data-offer-crm]');
    if(placeholder)void this.loadOfferCustomers(dialog,placeholder);
  }
  jobCards(jobs,calc){
    const companies=new Map(this.data.companies.map(c=>[c.id,c]));
    return jobs.map(j=>{
      const company=companies.get(j.company),allowed=company?.allowed||[];
      const f=hidden('company',j.company)+hidden('job',j.id)+hidden('version',j.version);
      const date=offerDate(j);
      const context=calc?'':'<p class="muted"><strong>'+escape(company?.name)+'</strong>'+(date?' · '+(j.movedAt?'Verplaatst op ':j.registeredAt?'Geregistreerd op ':j.offerCreated?'Offerte van ':'Aangevraagd op ')+'<time datetime="'+new Date(date).toISOString()+'">'+formatDate.format(date)+'</time>':'')+'</p>'+(j.customer?'<p>Klant · '+escape(j.customer)+'</p>':'');
      const pdf=j.version?'<a class="button secondary small" href="/api/steel/pdf?job='+encodeURIComponent(j.id)+'&amp;version='+j.version+'">Offerte-pdf · versie '+j.version+'</a>':'';
      let controls='';
      if(calc&&!j.won)controls='<form>'+f+btn('createCalc','Open dossier in Calculator')+btn('list','Kies een berekening')+(this.calcJob===j.id?'<label>Berekening<select name="calc">'+(this.calcs||[]).map(x=>option(x.id,x.name,j.calc)).join('')+'</select></label>'+btn('snapshot','Offerte en uren vastleggen'):'')+ '</form>';
      if(!calc&&!j.won&&j.version&&j.sentVersion!==j.version&&allowed.includes('verzenden'))controls+=j.mailBlocked?'<p>'+escape(j.mailBlocked)+'</p>':'<form>'+f+hidden('from',j.mailFrom||'')+
        (j.mailFrom?'<p>Van '+escape(j.mailFrom)+'</p>':'')+field('Inschrijvers (e-mailadressen, gescheiden door komma’s)','to')+btn('send','Offerte verzenden')+'</form>';
      if(!calc&&j.sentCalc){
        if(!j.won&&allowed.includes('aanvragen'))controls+='<form>'+f+field('Opvolgnotitie','note','','text','required maxlength="2000"')+btn('followNote','Notitie opslaan')+'</form><details><summary>Inschrijver toevoegen</summary><form>'+f+field('E-mailadres','to','','email')+btn('followRecipient','Toevoegen voor opvolging')+'</form></details>';
        controls+=(j.events||[]).filter(e=>!e.email).map(e=>'<p>'+formatDate.format(e.at)+' · '+escape(e.actor)+' · '+escape(e.event)+'</p>').join('');
      }
      if(!calc)controls+=(j.contacts||[]).map(ct=>'<details><summary>'+escape(ct.email)+' · '+(ct.closed?'Afgewezen':ct.email===j.winner?'Akkoord':'Opvolgen')+'</summary><div>'+(!j.won&&!ct.closed?'<form>'+f+hidden('to',ct.email)+(allowed.includes('aanvragen')?field('Belnotitie of e-mailreactie','note','','text','')+btn('note','Contact vastleggen')+btn('lost','Afgewezen'):'')+(allowed.includes('verzenden')&&(j.deliveries||[]).some(m=>m.email===ct.email&&m.v===j.version&&m.kind==='offerte'&&m.status==='aangeboden')?btn('remind','Herinnering sturen'):'')+(allowed.includes('gunnen')?btn('award','Akkoord vastleggen'):'')+'</form>':'')+(j.events||[]).filter(e=>e.email===ct.email).map(e=>'<p>'+escape(e.actor)+' · '+escape(e.event)+'</p>').join('')+'</div></details>').join('')+(j.deliveries||[]).map(m=>'<p>'+escape(m.email)+' · '+escape(m.kind)+' v'+m.v+' · '+escape(m.status)+' '+escape(m.error)+'</p>'+(['onzeker','fout'].includes(m.status)&&allowed.includes('verzenden')?'<form>'+f+hidden('delivery',m.id)+hidden('status',m.status)+btn('retry','Opnieuw proberen')+'</form>':'')).join('');
      return '<article><h3>'+escape(j.name)+'</h3>'+context+'<p>'+(j.won?'Opdracht gegund':j.sentCalc?(j.closed?'Offerte afgewezen':'Offerte verzonden · opvolgen'):j.version?'Offerte v'+j.version:'Calculatie aangevraagd')+(j.cents?' · '+money(j.cents)+' excl. btw · '+hours(j.minutes)+' begrote uren':'')+'</p>'+pdf+controls+'</article>';
    }).join('')||'<p class="muted">Er zijn nog geen offertedossiers.</p>';
  }

  renderProjectDetail(){
    const data=this.projectDetail;
    const previous=this.shadowRoot.querySelector('.pd-tabs')?.scrollLeft||0;
    this.shadowRoot.querySelector('#body').innerHTML=projectPage(data,this.data.companies.find(c=>c.id===data.job.company)?.name||'',this.projectTab||'Overzicht');
    const tabs=this.shadowRoot.querySelector('.pd-tabs');
    if(tabs){
      tabs.scrollLeft=previous;
      const active=tabs.querySelector('[aria-current]');
      if(active){
        const edge=tabs.getBoundingClientRect(),tab=active.getBoundingClientRect();
        if(tab.left<edge.left||tab.right>edge.right)tabs.scrollLeft+=tab.left-edge.left-8;
      }
    }
  }

  openExtra(id){
    if(!(this.projectDetail?.projectRights?.budgetEdit??this.projectDetail?.canPlan))return;
    const row=(this.projectDetail.extras||[]).find(row=>row.id===id),dialog=this.shadowRoot.querySelector('[data-extra-dialog]');
    dialog.innerHTML=extraForm(row,crypto.randomUUID(),this.projectDetail);dialog.showModal();
  }
  async saveProjectExtra(form){
    if(this.busy||!(this.projectDetail?.projectRights?.budgetEdit??this.projectDetail?.canPlan))return;
    const job=this.projectDetail.job,button=form.querySelector('button[type=submit]'),fields=Object.fromEntries(new FormData(form));
    fields.revision=Number(fields.revision);
    fields.approved=form.elements.approved.checked;
    fields.costIncluded=form.elements.costIncluded.checked;
    this.busy=true;button.disabled=true;
    try{
      if(fields.approved&&(!fields.approval.trim()||(!fields.invoiceId&&!fields.term.trim())))throw Error('Vul het klantakkoord en de factuur of facturatietermijn in.');
      const data=await this.api('steel/action',{...fields,controlRevision:this.projectDetail.control?.revision,action:'projectExtraSave',company:job.company,job:job.id});
      form.closest('dialog')?.close();
      if(this.openProjectId===String(job.id)){this.projectDetail=data;this.renderProjectDetail();}
    }catch(error){form.querySelector('[data-extra-form-error]').textContent=error.message;}finally{this.busy=false;button.disabled=false;}
  }
  async changeExtraState(id,voided){
    if(this.busy||!(this.projectDetail?.projectRights?.budgetEdit??this.projectDetail?.canPlan))return;
    const row=this.projectDetail.extras.find(row=>row.id===id);if(!row)return;
    const job=this.projectDetail.job;this.busy=true;
    try{
      const data=await this.api('steel/action',{action:'projectExtraState',controlRevision:this.projectDetail.control?.revision,company:job.company,job:job.id,extraId:id,revision:row.revision,voided});
      if(this.openProjectId===String(job.id)){this.projectDetail=data;this.renderProjectDetail();}
    }catch(error){this.shadowRoot.querySelector('[data-extra-error]').textContent=error.message;}finally{this.busy=false;}
  }
  async saveProjectFile(form){
    if(this.busy||!(this.projectDetail?.projectRights?.edit??this.projectDetail?.canPlan))return;
    const job=this.projectDetail.job,controlRevision=this.projectDetail.control?.revision,file=form.elements.pdf.files[0],button=form.querySelector('button[type=submit]'),errorBox=form.querySelector('[data-project-file-error]');
    if(!file)return;
    if(file.size>2600000){errorBox.textContent='Kies een JPG, PNG of PDF van maximaal 2,6 MB.';return;}
    this.busy=true;button.disabled=true;
    try{
      const pdf=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('De bijlage kon niet worden gelezen.'));reader.readAsDataURL(file);});
      const key=file.name+'|'+file.size+'|'+file.lastModified;
      if(form.dataset.uploadKey!==key){form.dataset.uploadKey=key;form.dataset.fileId=crypto.randomUUID();}
      const data=await this.api('steel/action',{action:'projectFileSave',controlRevision,company:job.company,job:job.id,fileId:form.dataset.fileId,name:file.name,pdf});
      if(this.openProjectId===String(job.id)){this.projectDetail=data;this.renderProjectDetail();}
    }catch(error){errorBox.textContent=error.message;}finally{this.busy=false;button.disabled=false;}
  }

  openInvoice(id){
    if(!(this.projectDetail?.projectRights?.budgetEdit??this.projectDetail?.canPlan))return;
    const row=(this.projectDetail.invoices||[]).find(row=>row.id===id);
    const dialog=this.shadowRoot.querySelector('[data-invoice-dialog]');
    dialog.innerHTML=invoiceForm(row,crypto.randomUUID(),this.projectDetail);
    dialog.showModal();
  }
  async saveProjectInvoice(form){
    if(this.busy||!this.projectDetail)return;
    const job=this.projectDetail.job,button=form.querySelector('button[type=submit]');
    const fields=Object.fromEntries(new FormData(form));fields.revision=Number(fields.revision);
    this.busy=true;button.disabled=true;
    try{
      fields.paidCents=asCents(fields.paid,true);
      delete fields.paid;
      const data=await this.api('steel/action',{...fields,controlRevision:this.projectDetail.control?.revision,action:'projectInvoiceSave',company:job.company,job:job.id});
      form.closest('dialog')?.close();
      if(this.openProjectId===String(job.id)){this.projectDetail=data;this.renderProjectDetail();}
    }catch(error){form.querySelector('[data-invoice-form-error]').textContent=error.message;}finally{this.busy=false;button.disabled=false;}
  }
  async changeInvoiceState(id,voided){
    if(this.busy||!(this.projectDetail?.projectRights?.budgetEdit??this.projectDetail?.canPlan))return;
    const row=this.projectDetail.invoices.find(row=>row.id===id);if(!row)return;
    const job=this.projectDetail.job;this.busy=true;
    try{
      const data=await this.api('steel/action',{action:'projectInvoiceState',controlRevision:this.projectDetail.control?.revision,company:job.company,job:job.id,invoiceId:id,revision:row.revision,voided});
      if(this.openProjectId===String(job.id)){this.projectDetail=data;this.renderProjectDetail();}
    }catch(error){this.shadowRoot.querySelector('[data-invoice-error]').textContent=error.message;}finally{this.busy=false;}
  }
  async saveProjectInfo(form){
    if(this.busy||!this.projectDetail)return;
    const job=this.projectDetail.job,button=form.querySelector('button[type=submit]');
    const fields=Object.fromEntries(new FormData(form));
    fields.lat=fields.lat===''?null:Number(fields.lat);fields.lng=fields.lng===''?null:Number(fields.lng);
    this.busy=true;button.disabled=true;
    try{
      const data=await this.api('steel/action',{...fields,action:'projectInfoSave',controlRevision:this.projectDetail.control?.revision,company:job.company,job:job.id});
      const row=this.projectRows.find(row=>row.id===job.id);if(row)Object.assign(row,data.job);
      if(this.openProjectId===String(job.id)){this.projectDetail=data;this.renderProjectDetail();}
    }catch(error){form.querySelector('[data-project-info-error]').textContent=error.message;}finally{this.busy=false;button.disabled=false;}
  }
  async saveProjectNote(form){
    if(this.busy||!this.projectDetail)return;
    const job=this.projectDetail.job,button=form.querySelector('button');
    this.busy=true;button.disabled=true;
    try{
      const data=await this.api('steel/action',{action:'projectNote',company:job.company,job:job.id,note:form.elements.note.value});
      if(this.openProjectId===String(job.id)){this.projectDetail=data;this.renderProjectDetail();}
    }catch(error){form.querySelector('[data-project-note-error]').textContent=error.message;}finally{this.busy=false;button.disabled=false;}
  }
  async showProject(id,tab='Overzicht'){
    const job=this.projectRows.find(row=>String(row.id)===id);
    if(!job)return;
    const body=this.shadowRoot.querySelector('#body');
    body.innerHTML='<section class="offers-page"><p role="status">Project laden…</p></section>';
    this.openProjectId=id;this.projectTab=tab;
    try{
      const data=await this.api('steel/action',{action:'projectDetail',company:job.company,job:id});
      if(!this.isConnected||this.openProjectId!==id)return;
      this.projectDetail=data;
      this.renderProjectDetail();
    }catch(error){body.innerHTML='<section class="offers-page"><button type="button" class="project-back" data-project-back>Terug naar Projecten</button><p role="alert">'+escape(error.message)+'</p></section>';}
  }
  async changeProjectStatus(status){
    const data=this.projectDetail;if(this.busy||!(data?.projectRights?.[status==='Afgerond'?'complete':'edit']??data?.canPlan))return;
    this.busy=true;
    try{
      const updated=await this.api('steel/action',{action:'projectStatus',controlRevision:data.control?.revision,job:data.job.id,company:data.job.company,status});
      if(this.openProjectId!==String(data.job.id))return;
      this.projectDetail=updated;
      const row=this.projectRows.find(j=>j.id===data.job.id);if(row)row.projectStatus=status;
      this.renderProjectDetail();
    }catch(error){
      const notice=this.shadowRoot.querySelector('[data-control-notice]');
      if(notice){notice.setAttribute('role','alert');notice.textContent=error.message;}else this.msg(error.message);
    }finally{this.busy=false;}
  }

  drawWaitingOrders(companies){
    const allowed=new Set(companies.map(c=>c.id));
    if(!allowed.has(this.orderFilters.company))this.orderFilters.company='';
    this.orderCompanies=companies;
    this.orderRows=this.data.jobs.filter(j=>isWaitingOrder(j)&&allowed.has(j.company));
    this.shadowRoot.querySelector('#body').innerHTML=waitingOrdersShell(companies,this.orderFilters);
    this.filterWaitingOrders();
  }
  filterWaitingOrders(){
    const f=this.orderFilters,names=new Map(this.orderCompanies.map(c=>[c.id,c.name])),q=f.query.trim().toLocaleLowerCase('nl');
    const rows=this.orderRows.filter(j=>(!f.company||j.company===f.company)&&[j.name,j.customer||j.winner||'',names.get(j.company),j.offerNumber||''].some(v=>String(v).toLocaleLowerCase('nl').includes(q))).sort((a,b)=>a.name.localeCompare(b.name,'nl',{numeric:true}));
    this.shadowRoot.querySelector('[data-orders-list]').innerHTML=waitingOrdersRows(rows,this.orderCompanies);
    this.shadowRoot.querySelector('[data-orders-count]').textContent=rows.length+' '+(rows.length===1?'offerte':'offertes');
    this.shadowRoot.querySelector('[data-orders-total]').textContent=money(rows.reduce((n,j)=>n+(j.acceptedCents??j.sentAmountCents??j.cents??0),0));
  }
  async openPurchaseOrder(id){
    if(this.orderBusy)return;
    const job=this.orderRows.find(j=>j.id===id);if(!job)return;
    const dialog=this.shadowRoot.querySelector('[data-order-dialog]');
    this.orderJob=job;
    dialog.innerHTML='<p role="status">Inkooporder laden…</p><button type="button" class="button secondary" data-order-close>Sluiten</button>';
    dialog.oncancel=e=>{if(this.orderBusy)e.preventDefault();};
    dialog.showModal();
    try{
      const data=await this.api('steel/action',{action:'purchaseOrderDetail',company:job.company,job:id});
      if(!dialog.open||this.orderJob?.id!==id)return;
      this.orderDetail=data;this.renderPurchaseOrder();
    }catch(error){dialog.querySelector('[role=status]').textContent=error.message;}
  }
  renderPurchaseOrder(message=''){
    const dialog=this.shadowRoot.querySelector('[data-order-dialog]');if(!dialog?.open)return;
    dialog.innerHTML=purchaseOrderDialog(this.orderDetail,this.orderCompanies.find(c=>c.id===this.orderJob.company)?.name||'');
    dialog.querySelector('[data-order-message]').textContent=message;
  }
  async savePurchaseOrder(form){
    if(this.orderBusy||!this.orderDetail?.canManage)return;
    const job=this.orderJob,file=form.elements.file.files[0];if(!file)return;
    if(file.size===0||file.size>10000000){this.shadowRoot.querySelector('[data-order-message]').textContent='Kies een bestand van 1 byte tot maximaal 10 MB.';return;}
    const dialog=form.closest('dialog');this.orderBusy=true;
    for(const button of dialog.querySelectorAll('button:not(#toast-root *)'))button.disabled=true;
    try{
      const content=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('Het bestand kon niet worden gelezen.'));reader.readAsDataURL(file);});
      const key=file.name+'|'+file.size+'|'+file.lastModified;
      if(form.dataset.uploadKey!==key){form.dataset.uploadKey=key;form.dataset.fileId=crypto.randomUUID();}
      this.orderDetail=await this.api('steel/purchase-order',{company:job.company,job:job.id,fileId:form.dataset.fileId,name:file.name,content});
      this.renderPurchaseOrder('Inkooporder opgeslagen. Je kunt het project nu klaarzetten voor planning.');
    }catch(error){dialog.querySelector('[data-order-message]').textContent=error.message;}
    finally{
      this.orderBusy=false;
      for(const button of dialog.querySelectorAll('button:not(#toast-root *)'))button.disabled=false;
      const ready=dialog.querySelector('[data-order-ready]');if(ready)ready.disabled=!this.orderDetail?.files.length||!isWaitingOrder(this.orderDetail.job);
    }
  }
  async readyPurchaseOrder(){
    if(this.orderBusy||!this.orderDetail?.canManage||!this.orderDetail.files.length)return;
    const job=this.orderJob,dialog=this.shadowRoot.querySelector('[data-order-dialog]');
    this.orderBusy=true;for(const button of dialog.querySelectorAll('button:not(#toast-root *)'))button.disabled=true;
    try{
      await this.api('steel/action',{action:'purchaseOrderReady',company:job.company,job:job.id});
      dialog.close();this.orderDetail=null;this.orderJob=null;
      location.hash='projects';
    }catch(error){dialog.querySelector('[data-order-message]').textContent=error.message;}
    finally{this.orderBusy=false;for(const button of dialog.querySelectorAll('button:not(#toast-root *)'))button.disabled=false;}
  }

  drawProjects(companies){
    this.projectCompanies=new Map(companies.map(c=>[c.id,c]));
    const f=this.projectFilters;
    if(!this.projectCompanies.has(f.company))f.company='';
    this.projectRows=this.data.jobs.filter(j=>j.won&&j.canViewProject!==false&&!isWaitingOrder(j)&&this.projectCompanies.has(j.company));
    const tabs=[['all','Alle'],['pending','Aan te maken'],['planned','Ingepland'],['running','In uitvoering'],['finished','Technisch gereed']];
    this.shadowRoot.querySelector('#body').innerHTML='<section class="offers-page projects-page"><header class="offers-header"><div><h1>Projecten</h1><p>Alle projecten met opdrachtgever, uren, opdrachtbedrag en planning.</p></div></header>'+
      '<div class="offers-stats" data-project-stats></div><div class="offers-toolbar"><div class="offers-tabs" role="group" aria-label="Projectstatus">'+
      tabs.map(([key,label])=>'<button type="button" data-project-status="'+key+'">'+label+' <span></span></button>').join('')+
      '</div><div class="offers-filters"><label><input type="search" name="projectQuery" aria-label="Zoek project, opdrachtgever of bedrijf" placeholder="Zoek project, opdrachtgever of bedrijf" value="'+escape(f.query)+'"></label>'+
      '<label>Bedrijf<select aria-label="Bedrijf" name="projectCompany" data-project-filter="company">'+option('','Alle bedrijven',f.company)+companies.map(c=>option(c.id,c.name,f.company)).join('')+'</select></label></div></div>'+
      '<div class="offers-table-frame"><div class="offers-scroll" tabindex="0" role="region" aria-label="Projecten"><table class="projects-table"><colgroup><col><col style="width:130px"><col><col style="width:180px"><col style="width:140px"><col style="width:130px"><col style="width:140px"></colgroup><thead><tr>'+
      [['name','Projectnaam'],['company','Bedrijf'],['customer','Opdrachtgever'],['hours','Uren'],['amount','Opdrachtbedrag'],['status','Status']].map(([key,label])=>'<th scope="col" data-project-heading="'+key+'"><button type="button" data-project-sort="'+key+'">'+label+' <span></span></button></th>').join('')+
      '<th scope="col"><span class="sr-only">Actie</span></th></tr></thead><tbody data-project-list></tbody></table></div><footer class="project-footer"><span data-project-count></span><span>Totaal <strong data-project-total></strong></span></footer></div>'+
      '<dialog class="offers-dialog project-plan-dialog" aria-labelledby="project-plan-title"></dialog></section>';
    this.filterProjects();
  }
  projectHours(used=0,budget=0){
    const over=used>budget,percent=budget>0?Math.min(100,used/budget*100):over?100:0;
    return '<div class="project-hours'+(over?' over':'')+'">'+hours(used)+' van '+hours(budget)+' uur'+(over?' · '+hours(used-budget)+' over':'')+
      '<div class="project-progress" aria-hidden="true"><span style="width:'+percent+'%"></span></div></div>';
  }
  filterProjects(){
    const root=this.shadowRoot,f=this.projectFilters,q=f.query.trim().toLocaleLowerCase('nl');
    const company=j=>this.projectCompanies.get(j.company).name;
    const customer=j=>j.customer||j.winner||'';
    const scoped=this.projectRows.filter(j=>(!f.company||j.company===f.company)&&[j.name,customer(j),company(j)].some(v=>v.toLocaleLowerCase('nl').includes(q)));
    const status=j=>j.projectStatus==='Afgerond'?'finished':j.projectStatus==='In uitvoering'?'running':j.projectStatus==='Ingepland'||j.planned?'planned':'pending';
    const counts=Object.fromEntries(['all','pending','planned','running','finished'].map(key=>[key,key==='all'?scoped.length:scoped.filter(j=>status(j)===key).length]));
    const value=j=>({name:j.name,company:company(j),customer:customer(j),amount:j.acceptedCents??0,status:j.projectStatus||(j.planned?'Ingepland':'Aan te maken'),hours:j.minutes>0?(j.used||0)/j.minutes:j.used>0?Infinity:0})[f.sort];
    const rows=scoped.filter(j=>f.status==='all'||status(j)===f.status).sort((a,b)=>{
      const x=value(a),y=value(b),n=typeof x==='number'?(x===y?0:x>y?1:-1):x.localeCompare(y,'nl',{numeric:true});
      return n*(f.direction==='desc'?-1:1)||a.name.localeCompare(b.name,'nl',{numeric:true});
    });
    for(const tab of root.querySelectorAll('[data-project-status]')){
      tab.setAttribute('aria-pressed',String(tab.dataset.projectStatus===f.status));
      tab.querySelector('span').textContent=counts[tab.dataset.projectStatus];
    }
    for(const th of root.querySelectorAll('[data-project-heading]')){
      const active=th.dataset.projectHeading===f.sort;
      th.setAttribute('aria-sort',active?(f.direction==='desc'?'descending':'ascending'):'none');
      th.querySelector('span').textContent=active?(f.direction==='desc'?'↓':'↑'):'';
    }
    root.querySelector('[data-project-list]').innerHTML=rows.map(j=>this.project(j,this.projectCompanies.get(j.company))).join('')||'<tr><td colspan="7" class="offers-empty">Geen projecten gevonden met deze filters.</td></tr>';
    const total=rows.reduce((n,j)=>n+(j.acceptedCents||0),0),used=rows.reduce((n,j)=>n+(j.used||0),0),budget=rows.reduce((n,j)=>n+(j.minutes||0),0),pending=rows.filter(j=>status(j)==='pending');
    root.querySelector('[data-project-stats]').innerHTML='<div class="offers-stat"><span>Totaal opdrachtbedrag</span><strong>'+money(total)+'</strong><small>'+rows.length+' projecten in dit overzicht · excl. btw</small></div>'+
      '<div class="offers-stat"><span>Uren gemaakt</span><strong>'+hours(used)+' <small>van '+hours(budget)+' uur</small></strong>'+'<div class="project-hours'+(used>budget?' over':'')+'"><div class="project-progress" aria-hidden="true"><span style="width:'+(budget>0?Math.min(100,used/budget*100):used>0?100:0)+'%"></span></div></div>'+'</div>'+
      '<div class="offers-stat"><span>Nog aan te maken</span><strong>'+pending.length+'</strong><small>'+money(pending.reduce((n,j)=>n+(j.acceptedCents||0),0))+' aan opdrachtbedrag</small></div>';
    const labels={name:'projectnaam',company:'bedrijf',customer:'opdrachtgever',hours:'uren',amount:'opdrachtbedrag',status:'status'};
    root.querySelector('[data-project-count]').textContent=rows.length+' projecten · gesorteerd op '+labels[f.sort];
    root.querySelector('[data-project-total]').textContent=money(total);
  }
  project(j,co){
    const colors={flameguard:'#6A4CE2',flamestop:'#E0570F',flameseal:'#00A383',firestop:'#257DE0'};
    return '<tr><td><button type="button" class="project-open offers-truncate" data-project-open="'+escape(j.id)+'" title="'+escape(j.name)+'">'+escape(j.name)+'</button></td><td><span class="company-dot" style="background:'+(colors[co.name.toLowerCase()]||'#56606E')+'"></span>'+escape(co.name)+
      '</td><td><span class="offers-truncate" title="'+escape(j.customer||j.winner||'')+'">'+escape(j.customer||j.winner||'—')+'</span></td><td>'+this.projectHours(j.used,j.minutes)+'</td><td>'+ (j.acceptedCents!=null?money(j.acceptedCents):'—')+
      '</td><td><span class="project-state '+(j.planned?'planned':'pending')+'">'+(j.projectStatus==='Afgerond'?'Technisch gereed':escape(j.projectStatus)||(j.planned?'Ingepland':'Aan te maken'))+'</span></td><td>'+
      (co.allowed.includes('plannen')?'<button type="button" class="project-plan-button" data-project-plan="'+escape(j.id)+'"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 11h18"/></svg> Werkadres</button>':'')+'</td></tr>';
  }
  openProjectPlan(id){
    const j=this.projectRows.find(j=>String(j.id)===id),co=j&&this.projectCompanies.get(j.company);
    if(!co?.allowed.includes('plannen'))return;
    const dialog=this.shadowRoot.querySelector('.project-plan-dialog');
    dialog.innerHTML='<header><h2 id="project-plan-title">Project voorbereiden</h2><button type="button" class="offers-dismiss" data-project-cancel aria-label="Sluiten">×</button></header>'+
      '<p>'+escape(j.name)+' · '+escape(co.name)+' · '+escape(j.customer||j.winner||'—')+'</p><form>'+hidden('job',j.id)+hidden('company',j.company)+

      '<fieldset><legend>Werkadres</legend><div class="project-form-row street">'+field('Straat','street',j.street||'')+field('Huisnummer','number',j.number||'')+'</div><div class="project-form-row postcode">'+field('Postcode','zip',j.zip||'')+field('Plaats','city',j.city||'')+'</div>'+
      '<p>De locatie wordt op basis van het adres opgezocht. Medewerkers plan je daarna in via Uren → Planning.</p>'+
      '<details><summary>Coördinaten handmatig invullen</summary><div class="project-form-row">'+field('Breedtegraad','lat',j.lat??'','number','step="any" min="-90" max="90"')+field('Lengtegraad','lng',j.lng??'','number','step="any" min="-180" max="180"')+'</div></details></fieldset>'+
      '<p data-offers-message role="alert"></p><div class="project-form-actions"><button type="button" data-project-cancel>Annuleren</button><button class="offers-primary" name="action" value="prepareProject">Opslaan voor Uren</button></div></form>';
    dialog.showModal();
  }
  /**
   * Afzenders voor e-mail: welk adres gaat de deur uit, via welke route, en
   * voor welke bedrijven en gebruikers. Eén adres kan bij meerdere gebruikers
   * horen; per bedrijf en per gebruiker is er één standaard.
   */
  sendersCard(companyId){
    const d=this.data,lijst=this.offerEditor.senders.filter(s=>s.companies.includes(companyId)||s.users.some(id=>d.users?.some(u=>u.id===id&&u.company===companyId))),bedrijven=(d.companies||[]).map(c=>[c.id,c.name]);
    const gebruikers=(d.users||[]).map(u=>[u.id,u.name+(d.companies.find(c=>c.id===u.company)?' · '+d.companies.find(c=>c.id===u.company).name:'')]);
    const bewerkt=lijst.find(s=>s.id===this.editSender)||null;
    const nieuw=this.editSender==='nieuw';
    const naam=id=>(d.companies.find(c=>c.id===id)||{}).name||(d.users||[]).find(u=>u.id===id)?.name||id;
    const status=s=>s.lastError?'Laatste test mislukt: '+escape(s.lastError):s.tested?'Getest op '+formatDate.format(new Date(s.tested)):'Nog niet getest';
    const opzet=d.mailSetup||{};
    const rijen=lijst.map(s=>'<tr><td><strong>'+escape(s.name)+'</strong><br>'+escape(s.email)+(s.replyTo?'<br>antwoord naar '+escape(s.replyTo):'')+'</td>'+
      '<td>'+escape(routeLabels[s.route]||s.route)+(s.route==='smtp'?'<br>'+escape(s.host)+':'+s.port:'')+'</td>'+
      '<td>'+(s.companies.map(id=>escape(naam(id))+(s.defaultFor.includes('company:'+id)?' (standaard)':'')).join('<br>')||'—')+'</td>'+
      '<td>'+(s.users.map(id=>escape(naam(id))+(s.defaultFor.includes('user:'+id)?' (standaard)':'')).join('<br>')||'—')+'</td>'+
      '<td>'+status(s)+'</td>'+
      '<td><form>'+hidden('sender',s.id)+(this.offerEditor?.senderChanges.has(s.id)?'<small>Opslaan vóór testmail</small>':btn('sender.test','Testmail'))+' '+btn('sender.delete','Verwijderen')+'</form>'+
      '<button type="button" class="button secondary small" data-edit-sender="'+escape(s.id)+'">Wijzigen</button></td></tr>').join('');
    const form=(bewerkt||nieuw)?'<dialog data-sender-dialog><h3>'+ (nieuw?'Afzender toevoegen':'Afzender wijzigen')+'</h3>'+this.senderForm(bewerkt,bedrijven,gebruikers)+'</dialog>':'';
    const list=lijst.length?'<div class="scroll"><table><thead><tr><th>Afzender</th><th>Route</th><th>Bedrijven</th><th>Gebruikers</th><th>Test</th><th></th></tr></thead><tbody>'+rijen+'</tbody></table></div>':'<div class="os-empty"><strong>Nog geen afzender ingesteld</strong><p>Gebruik Beheer → Instellingen → E-mail om de verzending in te stellen. Wachtwoorden worden versleuteld opgeslagen.</p></div>';
    return list+form;
  }
  senderForm(sender,bedrijven,gebruikers){
    const s=sender||{route:'service',port:587,security:'starttls',companies:[],users:[],defaultFor:[],name:'',email:'',replyTo:'',host:'',username:'',hasSecret:false};
    const route=this.senderRoute||s.route;
    const standaard=[...bedrijven.map(([id,naam])=>['company:'+id,naam]),...gebruikers.map(([id,naam])=>['user:'+id,naam])];
    return '<form class="sender-form">'+(sender?hidden('sender',sender.id):'')+
      '<div class="grid">'+field('Naam die de klant ziet','name',s.name)+field('Afzenderadres','email',s.email,'email')+
      field('Antwoorden naar (optioneel)','replyTo',s.replyTo,'email','')+'</div>'+
      '<label>Hoe wordt er verstuurd?<select name="route" data-sender-route>'+Object.entries(routeLabels).map(([k,v])=>option(k,v,route)).join('')+'</select></label>'+
      (route==='smtp'?'<div class="grid">'+field('Mailserver','host',s.host)+field('Poort','port',s.port,'number')+
        '<label>Beveiliging<select name="security">'+Object.entries(securityLabels).map(([k,v])=>option(k,v,s.security)).join('')+'</select></label>'+
        field('Gebruikersnaam','username',s.username)+
        field(s.hasSecret?'Wachtwoord (leeg laten = ongewijzigd)':'Wachtwoord','password','','password','')+'</div>'
        :route==='service'?'<p class="muted">Het domein van dit adres moet eenmalig geverifieerd zijn bij de verzenddienst (DKIM- en SPF-records in DNS).</p>'
        :'<p class="muted">Het adres moet een postbus zijn in de Microsoft 365-omgeving van MS Group.</p>')+
      '<fieldset><legend>Bedrijven</legend>'+(checks('companies',bedrijven,s.companies)||'<p class="muted">Geen bedrijven.</p>')+'</fieldset>'+
      '<fieldset><legend>Gebruikers</legend>'+(checks('users',gebruikers,s.users)||'<p class="muted">Geen gebruikers.</p>')+'</fieldset>'+
      '<fieldset><legend>Standaardafzender voor</legend>'+checks('defaultFor',standaard,s.defaultFor)+
      '<p class="muted">Alleen wat hierboven is aangevinkt telt mee. Per bedrijf en per gebruiker geldt één standaard.</p></fieldset>'+
      btn('sender.save',sender?'Afzender opslaan':'Afzender toevoegen')+
      ' <button type="button" class="button secondary small" data-edit-sender="">Annuleren</button></form>';
  }
  settings(co){
    const g=co.config,u=this.data.users.filter(u=>u.role!=='hoofdbeheerder'),person=u.find(x=>x.id===this.pickedUser)||u[0];
    const cs=this.data.companies;
    return '<details><summary>Afzender, Calculator, urenmelding en planningsgrens</summary><form>'+btn('catalog','Calculator-bedrijven ophalen')+'<label>Gekoppeld Calculator-bedrijf<select name="nativeId"><option value="">Kies een bedrijf</option>'+(this.catalog|| (g.nativeId?[{id:g.nativeId,name:'Bedrijf '+g.nativeId}]:[])).map(x=>option(x.id,x.name,g.nativeId)).join('')+'</select></label><div class="grid">'+field('Microsoft 365-afzender','sender',g.sender,'email','')+field('Mensuren per werkdag','hoursPerDay',g.hoursPerDay,'number','step="any" required')+field('Maximaal in te plannen (% van begrote uren)','planningPercent',g.planningPercent??150,'number','min="1" step="1" required')+field('Meldgrens (%)','threshold',g.threshold,'number')+'</div><p>'+(!this.data.mailReady?'Microsoft 365 moet nog worden gekoppeld.':'Microsoft 365 is geconfigureerd.')+'</p>'+'<p>E-mailteksten, huisstijl en automatische herinneringen beheer je onder <a href="#offer-settings">Beheer → Offertes</a>.</p>'+'<p>De redenen voor niet gekregen offertes beheer je bij <a href="#offer-settings">Offerte-instellingen</a>.</p><h4>Handelingen per rol</h4>'+roles.map(r=>'<fieldset><legend>'+steelRoleNames[r]+'</legend>'+checks(r,perms.map(k=>[k,k]),g.roles[r]||[])+'</fieldset>').join('')+btn('settings','Bedrijfsinstellingen opslaan')+'</form></details>'+
    (person?'<details><summary>Werkrollen in het eigen bedrijf</summary><form><label>Gebruiker<select name="chooseUser">'+u.map(x=>option(x.id,x.name+' · '+(cs.find(c=>c.id===x.company)?.name||''),person.id)).join('')+'</select></label>'+hidden('user',person.id)+'<fieldset><legend>Werkrollen in het eigen bedrijf</legend>'+checks('roles',roles.map(r=>[r,steelRoleNames[r]]),person.roles||[person.role])+'</fieldset><p class="muted">Voor welke bedrijven iemand mag calculeren stel je in bij Beheer → Gebruikers.</p>'+btn('access','Gebruiker opslaan')+'</form></details>':'');
  }
  onSenderClick(event){
    const knop=event.target.closest('[data-edit-sender]');
    if(knop){if(this.offerEditor)this.offerEditor.senderDraft=null;this.editSender=knop.dataset.editSender;this.senderRoute='';this.draw();return true;}
    return false;
  }
  async submit(form,button){
    if(this.busy||!button)return;
    const action=button.value,fd=new FormData(form),p={...Object.fromEntries(fd),action,company:fd.get('company')||this.cid};
    if(action==='saveOfferSeries')p.formats=p.formats.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(action==='saveReminderProfile'){
      p.rules=Object.fromEntries(reminderKinds.map(key=>[key,p[key]===''?null:Number(p[key])]));
      const interval=name=>p[name]===''?null:Number(p[name]);
      p.followups=Object.fromEntries(reminderKinds.map(key=>[key,{second:interval(key+'-second'),third:interval(key+'-third'),weeks:interval(key+'-weeks')}]));
      p.design={layout:p.layout,color:p.color,heading:p.heading,footer:p.footer};
    }
    if(action==='request')p.lead=this.getAttribute('lead');
    if(action==='settings'){for(const k of ['nativeId','hoursPerDay','threshold','planningPercent'])p[k]=p[k]?Number(p[k]):null;p.roles=Object.fromEntries(roles.map(r=>[r,fd.getAll(r)]));}
    if(action==='access')p.roles=fd.getAll('roles');
    if(action.startsWith('sender.')){
      p.companies=fd.getAll('companies');p.users=fd.getAll('users');p.defaultFor=fd.getAll('defaultFor');
      p.port=p.port?Number(p.port):null;delete p.company;
      if(action==='sender.delete'&&!confirm('Deze afzender verwijderen?'))return;
    }
    if(this.offerEditor&&['sender.save','sender.delete'].includes(action)){this.offerEditor.stageSender(p);return;}
    if(action==='send'||action==='remind')p.to=String(p.to||'').split(/[,;\s]+/).filter(Boolean);
    for(const k of ['version','calc','lat','lng'])if(k in p)p[k]=p[k]===''?null:Number(p[k]);
    if(action==='retry'&&p.status==='onzeker'){if(!confirm('Gecontroleerd in Verzonden items dat deze mail niet is verstuurd?'))return;p.checked=true;}
    if(['award','lost','send','remind'].includes(action)&&!confirm({award:'Akkoord definitief vastleggen?',lost:'Deze inschrijver afsluiten?',send:'Deze offerte afzonderlijk naar de gekozen inschrijvers versturen?',remind:'Deze inschrijver een herinnering sturen?'}[action]))return;
    if(action==='createCalc')p.embedded=true;
    this.busy=true;button.disabled=true;
    try{
      const result=await this.api('steel/action',p);
      if(action==='createCalc'){document.querySelector('ms-calculator')?.open(result);return;}
      if(action==='catalog'){this.catalog=result;this.draw();this.shadowRoot.querySelector('details').open=true;return;}
      if(action==='list'){this.calcs=result;this.calcJob=p.job;this.draw();return;}
      if(action==='createOffer'){
        this.preparation=null;
        this.offerDialogId=result.id;
        Object.assign(this.offerView,initialOfferView(),{density:this.offerView.density,widths:this.offerView.widths});
      }
      if(action.startsWith('sender.')){this.editSender='';this.senderRoute='';}
      if(action==='plan'||action==='prepareProject')form.closest('dialog')?.close();
      this.editing=false;draft=null;await this.load();this.msg(action==='request'?(result.existingOffer?'Voor deze lead bestaat al een offertedossier.':'Toegevoegd aan Nieuw met de status Wachten op stukken.'):action==='send'||action==='remind'?'Bekijk de verzendstatus per inschrijver.':action==='sender.test'?'Testmail verstuurd naar '+result.to+'.':'Opgeslagen.');
    }catch(e){this.msg(e.message);}finally{this.busy=false;button.disabled=false;}
  }
}
customElements.define('steel-workspace',SteelWorkspace);

class EmbeddedCalculator extends HTMLElement {
  onFrameMessage=event=>{
    if(event.origin==='https://firestop-calculatie-production.up.railway.app'&&event.source===this.querySelector('iframe')?.contentWindow&&event.data==='msgroup:calculator-opnieuw')this.start();
  };
  disconnectedCallback(){window.removeEventListener('message',this.onFrameMessage);}
  connectedCallback(){
    window.addEventListener('message',this.onFrameMessage);
    this.innerHTML='<p role="status">Calculator wordt geopend…</p><button type="button" class="button secondary" hidden>Opnieuw openen</button>';
    this.querySelector('button').onclick=()=>this.start();
    this.start();
  }
  async start(){
    const message=this.querySelector('p'),retry=this.querySelector('button');
    retry.hidden=true;message.hidden=false;message.textContent='Calculator wordt geopend…';
    try{
      const session=await (await fetch('/api/session',{cache:'no-store'})).json();
      if(session.user?.id!==this.getAttribute('viewer'))throw Error('Meld je opnieuw aan bij MSGroup System.');
      const params=new URLSearchParams(location.search);
      const job=params.get('offerteCalculatie'),company=params.get('offerteBedrijf');
      const action=job&&company?{action:'openOfferCalculation',job,company}:{action:'openWorkspace'};
      const response=await fetch('/api/steel/action',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':session.csrfToken},body:JSON.stringify(action),cache:'no-store'});
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Openen van de calculator is mislukt.');
      if(this.isConnected)this.open(result);
    }catch(error){if(this.isConnected){message.textContent=error.message;retry.hidden=false;}}
  }
  open(result){
    if(result.url!=='https://firestop-calculatie-production.up.railway.app/api/dashboard/embedded-open')throw Error('Onbekend calculatoradres.');
    const frame=document.createElement('iframe');
    frame.title='Staalcalculator';frame.className='embedded-calculator';
    this.querySelector('iframe')?.remove();this.append(frame);
    const target=frame.contentDocument,policy=target.createElement('meta');
    policy.name='referrer';policy.content='strict-origin';target.head.append(policy);
    const form=target.createElement('form');
    form.method='POST';form.action=result.url;form.innerHTML=hidden('code',result.code);if(this.dataset.preparation)form.insertAdjacentHTML('beforeend',hidden('preparation',this.dataset.preparation));
    target.body.append(form);
    form.submit();this.querySelector('p').hidden=true;
  }
}
customElements.define('ms-calculator',EmbeddedCalculator);
