import {randomUUID} from 'node:crypto';
import {withinCompanyScope,hasCompanyScope,isNavigationAdmin,hasRouteAccess} from './public/model.mjs';
import {validOfferFormat} from './steel/offer-number-format.mjs';
import {validEmail} from './steel/senders.mjs';

const moduleKeys=['ST','DV','maintenance','sales','planning','hours'];
const legalKeys=['weergavenaam','straatHuisnummer','postcode','plaats','telefoon','email','website','kvk','btwNummer','iban'];
const defaultModules=Object.fromEntries(moduleKeys.map(k=>[k,true]));
const defaultColumns=[['nieuw','Nieuw'],['contact','In contact'],['opvolgen','Opvolgen'],['offerte','Offerte'],['afgerond','Afgerond']].map(([id,name])=>({id,name}));
const copy=value=>JSON.parse(JSON.stringify(value));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);

export function companyOnboarding({db,readState,writeState,transaction,fail,steel,senders,decodeImage,addFeed}){
  db.exec(`CREATE TABLE IF NOT EXISTS company_installations(id TEXT PRIMARY KEY, existing INTEGER NOT NULL, revision INTEGER NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, baseline TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS company_install_documents(id TEXT PRIMARY KEY, company TEXT NOT NULL, label TEXT NOT NULL, filename TEXT NOT NULL, bytes BLOB NOT NULL, created INTEGER NOT NULL);`);
  const one=(sql,...args)=>db.prepare(sql).get(...args),all=(sql,...args)=>db.prepare(sql).all(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
  const locks=new Set();
  function authorize(actor){if(!isNavigationAdmin(actor)||actor.role!=='hoofdbeheerder'||!hasRouteAccess(actor,'team'))fail(403,'Alleen hoofdbeheer kan bedrijven inrichten.');}
  const row=id=>one('SELECT * FROM company_installations WHERE id=?',id);
  const names=s=>s.companies.map(c=>({id:c.id,name:c.name,nativeId:steel.settings(c.id).nativeId}));
  const inScope=(u,cid)=>hasCompanyScope(u)?withinCompanyScope(u,cid):u.role==='hoofdbeheerder'||u.companyId===cid||steel.calcCompanies(u).includes(cid);
  const docs=id=>all('SELECT id,label,filename,length(bytes) AS size,created FROM company_install_documents WHERE company=? ORDER BY created',id);
  function initial(id,c,s){
    const local=steel.installation.read(id),meta=c?.installation||{};
    return {name:c?.name||'',details:meta.details||Object.fromEntries(legalKeys.map(k=>[k,''])),color:c?.color||'#164c73',
      logo:null,logoFromCalculator:false,mailImages:{},modules:{...defaultModules,...c?.modules},calculator:{mode:local.config.nativeId?'link':'new',profileId:local.config.nativeId,version:'',loaded:false},
      pricingMode:c?'keep':'central',pricing:null,terms:null,dvTexts:null,extraTexts:meta.extraTexts||{},
      series:local.series,profile:local.profile,templates:local.templates,planning:{threshold:local.config.threshold,hoursPerDay:local.config.hoursPerDay,planningPercent:local.config.planningPercent},
      emailMode:c?'keep':'off',emailRoutes:local.email.routes,users:s.users.filter(u=>u.role!=='hoofdbeheerder'&&u.status==='actief'&&!!c&&inScope(u,id)).map(u=>u.id),
      calculators:s.users.filter(u=>u.role!=='hoofdbeheerder'&&u.status==='actief'&&!!c&&steel.calcCompanies(u).includes(id)).map(u=>u.id),reviewed:false,step:0};
  }
  function status(s,c){
    const local=steel.installation.read(c.id),meta=c.installation||{},modules={...defaultModules,...c.modules};
    const details=meta.details||{};
    return {id:c.id,name:c.name,existing:true,configured:!!meta.completedAt,checks:{gegevens:!!details.weergavenaam&&!!details.email&&!!details.straatHuisnummer&&!!details.kvk,
      logo:!!c.logoUrl,calculator:!modules.ST&&!modules.DV||!!local.config.nativeId,nummering:!!local.series.joint.formats?.length,
      voorwaarden:!!meta.termsChecked,email:local.email.enabled||meta.mailReviewed===true,herinneringen:local.profile.configured||!!meta.completedAt,gebruikers:!!meta.completedAt},draft:!!row(c.id)};
  }
  function list(actor){authorize(actor);const s=readState();return {companies:s.companies.map(c=>status(s,c)),drafts:all('SELECT id,data,updated FROM company_installations WHERE existing=0 ORDER BY updated DESC').map(r=>({id:r.id,name:JSON.parse(r.data).name||'Nieuw bedrijf',updated:r.updated}))};}
  function details(actor,r){
    authorize(actor);const s=readState(),c=s.companies.find(c=>c.id===r.id),data=JSON.parse(r.data),local=steel.installation.read(r.id);
    return {id:r.id,existing:!!r.existing,revision:r.revision,data,documents:docs(r.id),logoUrl:c?.logoUrl||null,hasMailImages:local.images,
      companies:names(s),users:s.users.filter(u=>u.status==='actief').map(u=>({id:u.id,name:u.name,role:u.role,home:u.companyId===r.id,email:u.email})),
      senders:local.email.senders,providers:steel.emailSettings.providers(),testTo:actor.email};
  }
  function start(actor,id){
    authorize(actor);const s=readState(),c=id&&s.companies.find(c=>c.id===id);
    if(id&&!c&&!row(id))fail(404,'Bedrijf of concept niet gevonden.');
    if(!id)id='company-'+randomUUID();
    let r=row(id);if(!r){const data=initial(id,c,s);run('INSERT INTO company_installations VALUES(?,?,?,?,?,?)',id,Number(!!c),1,JSON.stringify(data),Date.now(),JSON.stringify(data));r=row(id);}
    return details(actor,r);
  }
  function clean(input){
    if(!input||typeof input!=='object'||Array.isArray(input))fail(400,'Ongeldige inrichting.');
    const data={};
    for(const key of ['name','details','color','logo','logoFromCalculator','mailImages','modules','calculator','pricingMode','pricing','terms','dvTexts','extraTexts','series','profile','templates','planning','emailMode','emailRoutes','users','calculators','reviewed','step'])if(Object.hasOwn(input,key))data[key]=input[key];
    if(typeof data.name!=='string'||data.name.length>120||!/^#[a-f0-9]{6}$/i.test(data.color)||!data.modules||moduleKeys.some(k=>typeof data.modules[k]!=='boolean'))fail(400,'Controleer de bedrijfsnaam, kleur en onderdelen.');
    data.name=data.name.trim();data.modules=Object.fromEntries(moduleKeys.map(k=>[k,data.modules[k]]));
    if(!data.details||legalKeys.some(k=>typeof (data.details[k]??'')!=='string'||(data.details[k]??'').length>500))fail(400,'Controleer de bedrijfsgegevens.');
    data.details=Object.fromEntries(legalKeys.map(k=>[k,(data.details[k]||'').trim()]));
    if(data.details.email&&!validEmail(data.details.email))fail(400,'Vul een geldig bedrijfsadres voor e-mail in.');
    if(data.logo){const im=decodeImage(data.logo);if(!['image/png','image/jpeg'].includes(im.mime)||data.logo.length>300000)fail(400,'Gebruik een PNG- of JPG-logo.');}
    if(!data.mailImages||Object.keys(data.mailImages).some(k=>!['logo','handtekening'].includes(k)))fail(400,'Ongeldige e-mailafbeeldingen.');
    for(const value of Object.values(data.mailImages))if(value&&(!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)||value.length>61000))fail(400,'Gebruik een kleinere PNG- of JPG-afbeelding voor e-mail.');
    if(!['new','link','none'].includes(data.calculator?.mode)||data.calculator.profileId!=null&&(!Number.isSafeInteger(data.calculator.profileId)||data.calculator.profileId<1))fail(400,'Kies een geldige Calculator-koppeling.');
    if(!['keep','central','copy','own'].includes(data.pricingMode)||data.pricing&&typeof data.pricing!=='object')fail(400,'Kies een geldige prijsinstelling.');
    if(data.terms&&['standard','dv'].some(k=>typeof data.terms[k]!=='string'||data.terms[k].length>1000000))fail(400,'Controleer de offertevoorwaarden.');
    if(data.dvTexts&&(!Array.isArray(data.dvTexts)||data.dvTexts.length>40||data.dvTexts.some(t=>typeof t!=='string'||t.length>2000||!t.trim())))fail(400,'Controleer de DV-teksten.');
    if(!data.extraTexts||Object.keys(data.extraTexts).some(k=>!['ST','maintenance','general','maintenanceTerms'].includes(k)||typeof data.extraTexts[k]!=='string'||data.extraTexts[k].length>500000))fail(400,'Controleer de overige teksten.');
    if(!['joint','split'].includes(data.series?.mode))fail(400,'Kies een nummerreeks.');
    if(!['keep','on','off'].includes(data.emailMode)||!data.emailRoutes||Object.keys(data.emailRoutes).some(k=>!['default','ST','DV','maintenance'].includes(k)||typeof data.emailRoutes[k]!=='string'))fail(400,'Controleer de e-mailinstellingen.');
    if(!Array.isArray(data.users)||!Array.isArray(data.calculators)||data.users.some(k=>typeof k!=='string')||data.calculators.some(k=>!data.users.includes(k)))fail(400,'Controleer de gekozen gebruikers.');
    if(JSON.stringify(data).length>3500000)fail(413,'De bedrijfsinrichting is te groot.');
    return data;
  }
  function save(actor,r,input){
    if(input.revision!==r.revision)fail(409,'Dit concept is gewijzigd. Open de laatste versie.');
    const data=clean(input.data);
    if(readState().companies.some(c=>c.id!==r.id&&c.name.toLowerCase()===data.name.toLowerCase()))fail(409,'Dit bedrijf bestaat al.');
    if(!same(data,JSON.parse(r.data)))run('UPDATE company_installations SET data=?,revision=revision+1,updated=? WHERE id=?',JSON.stringify(data),Date.now(),r.id);
    return details(actor,row(r.id));
  }
  function validateComplete(r,d,s){
    if(!d.name||!d.details.weergavenaam||!d.details.email||!d.details.straatHuisnummer||!d.details.postcode||!d.details.plaats||!d.details.kvk)fail(400,'Vul bedrijfsnaam, officiële naam, adres, KvK en e-mailadres in.');
    if(!Object.values(d.modules).some(Boolean))fail(400,'Schakel minstens één onderdeel in.');
    const c=s.companies.find(c=>c.id===r.id);
    if(!d.logo&&!c?.logoUrl)fail(400,'Upload of importeer eerst een bedrijfslogo.');
    if((d.modules.ST||d.modules.DV)&&(d.calculator.mode==='none'||d.calculator.mode==='link'&&(!d.calculator.profileId||!d.calculator.loaded)))fail(400,'Kies en laad eerst het Calculator-bedrijf.');
    if((d.modules.ST||d.modules.DV)&&d.calculator.mode==='new'&&!d.calculator.loaded)fail(400,'Haal eerst de centrale Calculator-startwaarden op.');
    if((d.modules.ST||d.modules.DV)&&!d.terms?.standard?.trim()&&!(d.modules.DV&&!d.modules.ST&&d.terms?.dv?.trim()))fail(400,'Vul de toepasselijke offertevoorwaarden in voordat je dit bedrijf activeert.');
    if((d.modules.ST||d.modules.DV)&&['copy','own'].includes(d.pricingMode)&&!d.pricing)fail(400,'Haal eerst de prijswaarden op.');
    if(!d.reviewed)fail(400,'Bevestig de eindcontrole voordat je opslaat.');
    for(const kind of d.series.mode==='split'?['ST','DV']:['joint']){
      const item=d.series[kind];if(!item||!Number.isSafeInteger(Number(item.next))||Number(item.next)<1||!Array.isArray(item.formats)||!item.formats.length||!item.formats.every(validOfferFormat))fail(400,'Controleer de offertenummers en nummerformaten.');
    }
    for(const id of [...d.users,...d.calculators])if(!s.users.some(u=>u.id===id&&u.status==='actief'&&u.role!=='hoofdbeheerder'))fail(409,'Een gekozen gebruiker is niet meer actief. Ververs de inrichting.');
    if(d.emailMode==='on'){
      const email=steel.emailSettings.view(r.id);
      for(const key of ['ST','DV','maintenance'].filter(key=>d.modules[key])){
        const sender=email.senders.find(s=>s.id===(d.emailRoutes[key]||d.emailRoutes.default));
        if(!sender?.ready||!sender.tested)fail(409,'Kies en test een afzender voor '+key+'.');
      }
    }
  }
  function localApply(r,d,actor,nativeId,trial=false){
    const s=readState();validateComplete(r,d,s);
    let c=s.companies.find(c=>c.id===r.id);
    if(r.existing&&!c)fail(409,'Dit bedrijf is verwijderd.');
    if(!r.existing&&c)fail(409,'Dit bedrijf is al geactiveerd.');
    if(s.companies.some(c=>c.id!==r.id&&c.name.toLowerCase()===d.name.toLowerCase()))fail(409,'Dit bedrijf bestaat al.');
    const baseline=JSON.parse(r.baseline),changed=key=>!r.existing||!same(d[key],baseline[key]);
    const current=steel.installation.read(r.id);
    for(const key of ['profile','templates'])if(changed(key)&&r.existing&&!same(current[key],baseline[key]))fail(409,'De '+(key==='profile'?'herinneringsinstellingen':'templates')+' zijn elders gewijzigd. Open een nieuw concept.');
    const updateUsers=changed('users')||changed('calculators');
    const beforeUsers=updateUsers?new Map(s.users.map(u=>[u.id,{visible:s.companies.filter(c=>inScope(u,c.id)).map(c=>c.id),calc:steel.calcCompanies(u)}])):null;
    if(!c){c={id:r.id,columns:copy(defaultColumns)};s.companies.push(c);s.workspaces[r.id]={};}
    Object.assign(c,{name:d.name,initials:d.name.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase(),color:d.color,modules:d.modules,
      installation:{details:d.details,extraTexts:d.extraTexts,completedAt:new Date().toISOString(),termsChecked:true,mailReviewed:true}});
    if(d.logo){const image=decodeImage(d.logo),version=randomUUID();run('INSERT INTO company_logos VALUES(?,?,?,?) ON CONFLICT(company_id) DO UPDATE SET mime=excluded.mime,bytes=excluded.bytes,version=excluded.version',c.id,image.mime,image.bytes,version);Object.assign(c,{logoVersion:version,logoUrl:'/api/company-logos/'+encodeURIComponent(c.id)+'?v='+version});}
    run('INSERT INTO company_module_flags VALUES(?,?) ON CONFLICT(company) DO UPDATE SET json=excluded.json',c.id,JSON.stringify(d.modules));
    if(updateUsers)for(const u of s.users.filter(u=>u.status==='actief'&&u.role!=='hoofdbeheerder')){
      const before=beforeUsers.get(u.id),allowed=d.users.includes(u.id);
      if(u.companyId===c.id&&!allowed)fail(400,'Gebruikers met dit thuisbedrijf moeten toegang houden.');
      u.visibleCompanyIds=[...new Set([...before.visible.filter(id=>id!==c.id),...(allowed?[c.id]:[])])];
    }
    writeState(s);
    if(updateUsers)for(const u of s.users.filter(u=>u.status==='actief'&&u.role!=='hoofdbeheerder')){
      const next=[...beforeUsers.get(u.id).calc.filter(id=>id!==c.id),...(d.calculators.includes(u.id)?[c.id]:[])];
      steel.setCalcCompanies(u,next);
      if(next.length&&u.menuAccess?.calculator===undefined)u.menuAccess={...u.menuAccess,calculator:true};
    }
    const changes={emailMode:d.emailMode,emailRoutes:d.emailRoutes,mailImages:d.mailImages};
    for(const key of ['series','profile','templates','planning'])if(changed(key))changes[key]=d[key];
    steel.installation.save(c.id,changes,nativeId);
    if(!trial)addFeed(s,actor,c.id,r.existing?'Bedrijfsinrichting bijgewerkt: '+c.name:'Bedrijf geactiveerd: '+c.name);
    writeState(s);
    return c;
  }
  async function apply(session,r,input){
    if(input.revision!==r.revision)fail(409,'Dit concept is gewijzigd.');
    if(locks.has(r.id))fail(409,'Dit bedrijf wordt al opgeslagen.');
    locks.add(r.id);
    try{
      const d=clean(JSON.parse(r.data)),s=readState();validateComplete(r,d,s);
      const native=d.calculator.mode==='link'?d.calculator.profileId:null;
      // Validate every local write before calling the remote service; roll back the preflight completely.
      db.exec('SAVEPOINT installation_check');try{localApply(r,d,session.user,native,true);}finally{db.exec('ROLLBACK TO installation_check; RELEASE installation_check');}
      let nativeId=native;
      if(d.calculator.mode!=='none'&&(d.modules.ST||d.modules.DV||native)){
        const result=await steel.installation.remote(session,{action:'apply',installation:r.id+'-'+r.revision,profileId:native,version:d.calculator.version,name:d.name,details:d.details,color:d.color,standardText:d.extraTexts.ST||'',
          ...(d.terms?{terms:d.terms}:{}),...(d.dvTexts?{dvTexts:d.dvTexts}:{}),...(d.pricingMode!=='keep'&&d.pricing?{pricing:d.pricing}:{}),...(d.logo&&!d.logoFromCalculator?{logo:d.logo}:{})});
        if(!Number.isSafeInteger(result?.id)||result.id<1)fail(503,'Geen geldig Calculator-profiel ontvangen.');nativeId=result.id;
      }
      const company=transaction(()=>{
        const fresh=row(r.id);if(!fresh||fresh.revision!==r.revision)fail(409,'Concept gewijzigd tijdens activering.');
        const current=readState().users.find(u=>u.id===session.user.id&&u.status==='actief');authorize(current);
        const result=localApply(r,d,current,nativeId);run('DELETE FROM company_installations WHERE id=?',r.id);return result;
      });
      return {company};
    }finally{locks.delete(r.id);}
  }
  async function action(session,input){
    const actor=session.user;authorize(actor);
    if(input.action==='start')return start(actor,input.id);
    const r=row(input.id);if(!r)fail(404,'Geen bedrijf in inrichting gevonden.');
    if(locks.has(r.id))fail(409,'De inrichting wordt opgeslagen.');
    if(input.action==='save')return save(actor,r,input);
    if(input.action==='apply')return apply(session,r,input);
    if(input.action==='calculator'){
      const id=input.profileId??null;
      if(id!=null&&(!Number.isSafeInteger(id)||id<1))fail(400,'Kies een Calculator-bedrijf.');
      if(id&&names(readState()).some(c=>c.id!==r.id&&c.nativeId===id)&&!input.copy)fail(409,'Dit Calculator-bedrijf is al in gebruik.');
      return steel.installation.remote(session,{action:'read',profileId:id});
    }
    if(input.action==='copy'){
      const s=readState(),c=s.companies.find(c=>c.id===input.source&&c.id!==r.id);if(!c)fail(404,'Bronbedrijf niet gevonden.');
      return {settings:steel.installation.read(c.id)};
    }
    if(input.action==='sender'){
      const sender=senders.save({name:input.name,email:input.email,replyTo:input.replyTo,route:input.route,host:input.host,port:input.port,security:input.security,username:input.username,password:input.password,defaultFor:[]},{companyIds:[r.id],userIds:[]});
      return {id:sender.id,senders:steel.emailSettings.view(r.id).senders};
    }
    if(input.action==='test'){
      if(!readState().users.some(u=>u.status==='actief'&&u.email.toLowerCase()===String(input.to).trim().toLowerCase()))fail(400,'Kies voor de test een intern gebruikersadres.');
      return steel.emailSettings.test(r.id,input.sender,input.to);
    }
    if(input.action==='document'){
      const filename=typeof input.filename==='string'?input.filename.replace(/[\x00-\x1f\\/]/g,'').slice(0,180):'',label=typeof input.label==='string'?input.label.trim().slice(0,100):'';
      if(!filename.toLowerCase().endsWith('.pdf')||!label||typeof input.data!=='string'||!/^data:application\/pdf;base64,[A-Za-z0-9+/]+={0,2}$/.test(input.data))fail(400,'Upload een PDF en geef het document een naam.');
      const bytes=Buffer.from(input.data.split(',')[1],'base64');if(bytes.length>5*1024*1024||bytes.subarray(0,5).toString()!=='%PDF-')fail(400,'Gebruik een geldig PDF-bestand van maximaal 5 MB.');
      if(docs(r.id).length>=30)fail(400,'Gebruik maximaal 30 documenten per bedrijf.');
      run('INSERT INTO company_install_documents VALUES(?,?,?,?,?,?)',randomUUID(),r.id,label,filename,bytes,Date.now());return {documents:docs(r.id)};
    }
    if(input.action==='deleteDocument'){run('DELETE FROM company_install_documents WHERE company=? AND id=?',r.id,input.document);return {documents:docs(r.id)};}
    if(input.action==='discard'){
      if(r.existing)run('DELETE FROM company_installations WHERE id=?',r.id);
      else transaction(()=>{run('DELETE FROM company_installations WHERE id=?',r.id);run('DELETE FROM company_install_documents WHERE company=?',r.id);senders.forget('company',r.id);steel.emailSettings.forget(r.id);});
      return {ok:true};
    }
    fail(400,'Onbekende installatieactie.');
  }
  function document(actor,id){authorize(actor);const r=one('SELECT filename,bytes FROM company_install_documents WHERE id=?',id);if(!r)fail(404,'Document niet gevonden.');return r;}
  return {list,action,document};
}
