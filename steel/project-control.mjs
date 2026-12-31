import {createHash} from 'node:crypto';
import {projectFigures,orderBalance} from '../public/project-forecast.mjs';
import {can,scopeFor} from '../public/permissions.mjs';
import {hasRouteAccess,hasCompanyScope,withinCompanyScope} from '../public/model.mjs';

export const controlActions=['projectBaselineSave','projectBaselineReview','projectPlanningApprove',
  'projectEstimateSave','projectHoursLink','projectCostSave','projectCostVoid','projectClose','projectReopen'];
export const accountingActions=['projectExtraSave','projectExtraState','projectInvoiceSave','projectInvoiceState'];
const review=['projectBaselineReview','projectPlanningApprove'];
const closure=['projectClose','projectReopen'];
const dayFmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
const dayOK=day=>typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day;
const idOK=id=>typeof id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id);
const monday=now=>{
  const date=new Date(dayFmt.format(now));
  date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);
  return date.toISOString().slice(0,10);
};
const stamp=hours=>createHash('sha256').update(JSON.stringify([hours?.minutes,hours?.laborCents,
  (hours?.records??[]).map(r=>[r.id,r.minutes,r.rate]).sort()])).digest('hex');
const snapshot=(f,at)=>({at,complete:f.complete,result:f.result,margin:f.margin,progress:f.progress,
  projectTotal:f.projectTotal,forecastCost:f.forecastCost,actualHours:f.actualHours,remainingHours:f.remainingHours});
const senior=(u,cid)=>!u?.rbac&&(u?.role==='hoofdbeheerder'||u?.role==='bedrijfsbeheerder'&&u.companyId===cid);
export function projectAccess(u,cid,legacyPlan=false){
  const yes=key=>can(u,key,cid);
  const grant=key=>!u.rbac||yes('finance.'+key);
  const purchase=grant('purchase'),sale=grant('sale'),hourly=grant('hourly'),budget=grant('budget');
  const results=grant('results'),margins=grant('margins');
  const manager=senior(u,cid);
  const right=key=>u.rbac?yes('projects.'+key):legacyPlan;
  const full=budget&&hourly&&purchase&&sale;
  return {purchase,sale,hourly,budget,results,margins,edit:right('edit'),complete:right('complete'),budgetEdit:right('editBudget'),
    hours:!u.rbac||yes('menu.uren')&&yes('hours.viewOthers')&&scopeFor(u,'hours',cid)!=='own',
    control:full&&right('editBudget'),approve:full&&(u.rbac?yes('projects.approveBudget'):manager),
    close:full&&results&&(u.rbac?yes('projects.close'):manager)};
}

function visibleStand(row,r){
  if(!row)return null;
  return {at:row.at,week:row.week,complete:row.complete,progress:row.progress,
    result:r.results?row.result:null,margin:r.margins?row.margin:null,projectTotal:r.sale?row.projectTotal:null,
    forecastCost:r.budget&&r.purchase&&r.hourly?row.forecastCost:null,
    actualHours:r.hours?row.actualHours:null,remainingHours:r.budget?row.remainingHours:null};
}
export function riskVisible(key,r){
  const access={loss:r.results,margin:r.margins,hours:r.hours&&r.budget,budget:r.budget&&r.hours,
    invoice:r.sale,overdue:r.sale,extras:r.sale||r.purchase,approvals:r.budget,
    incomplete:r.budget||r.results||r.margins,stale:r.budget||r.results||r.margins};
  return Object.hasOwn(access,key)&&access[key];
}
export function visibleForecast(raw,r){
  const f={...raw,canSeeResult:r.results,lastReliable:visibleStand(raw.lastReliable,r)};
  const hide=(permission,...keys)=>{if(!permission)for(const key of keys)f[key]=null;};
  hide(r.hours,'actualHours');
  hide(r.budget,'remainingHours','budgetHours');
  hide(r.budget&&r.hours,'usage');
  hide(r.results,'result');
  hide(r.results&&r.budget,'startResult','resultDelta');
  hide(r.margins,'margin');
  hide(r.margins&&r.budget,'startMargin','marginDelta');
  hide(r.sale,'extraSale','pendingSale','projectTotal','invoiceBase','invoiced','outstanding','invoicePercent','paidCents','unpaid','overdue','paid');
  hide(r.purchase,'extraCost','orderedCost');
  hide(r.purchase&&r.hourly&&r.budget,'startBudget','totalBudget','forecastCost','remainingCost');
  hide(r.purchase&&r.hourly&&r.hours,'actualCost');
  f.components=raw.components.map((row,i)=>{
    const visible=i===0?r.hourly:r.purchase;
    const out={...row};
    if(!visible||!r.budget){out.budget=null;out.forecast=null;out.remaining=null;}
    if(!visible||!i&&!r.hours)out.actual=null;
    if(!visible)out.ordered=null;
    if(!r.hours)out.actualUnits=null;
    if(!r.budget){out.budgetUnits=null;out.remainingUnits=null;}
    return out;
  });
  f.posts=r.budget?raw.posts.map(post=>visiblePost(post,r)):[];
  f.risks=raw.risks.filter(x=>riskVisible(x.key,r));
  if(!r.budget&&!r.results&&!r.margins)f.missing=[];
  if(!r.close)f.closeBlockers=[];
  if(!r.sale||!r.results||!r.margins||!r.budget||!r.hours)f.nextAction=f.risks[0]?.action||'Bekijk het project';
  return f;
}
function visiblePost(post,r){
  const out={...post};
  if(!r.hourly)delete out.rate;
  if(!r.purchase){delete out.materialCents;delete out.otherCents;}
  if(!r.hours)delete out.actualMinutes;
  return out;
}
function visibleBudget(value,r){
  if(!value)return null;
  const out={ownerId:value.ownerId,ownerName:value.ownerName,at:value.at,actor:value.actor};
  if(r.sale)out.contractCents=value.contractCents;
  if(!r.budget)return out;
  Object.assign(out,{minutes:value.minutes,variant:value.variant,overhead:value.overhead,
    offerVersion:value.offerVersion,variantId:value.variantId,plannedStart:value.plannedStart,plannedEnd:value.plannedEnd,
    reviewer:value.reviewer,reviewedAt:value.reviewedAt});
  if(r.sale)out.orderCents=value.orderCents;
  if(r.hourly)out.laborCents=value.laborCents;
  if(r.purchase)Object.assign(out,{materialCents:value.materialCents,otherCents:value.otherCents});
  if(r.sale&&r.purchase&&r.hourly)out.reason=value.reason;
  return out;
}
export function visibleControl(c,r,f){
  const out={revision:c.revision,baseline:visibleBudget(c.baseline,r),original:visibleBudget(c.original,r),
    pendingBaseline:visibleBudget(c.pendingBaseline,r),technicalAt:c.technicalAt,closedAt:c.closedAt,
    closedBy:c.closedBy,hoursChanged:c.hoursChanged,approvedMinutes:r.budget?c.approvedMinutes:null,planningPercent:c.planningPercent,
    owners:r.control||r.budgetEdit||r.approve?c.owners:[],costs:r.purchase?c.costs:[],
    closeBlockers:f.closeBlockers,weeks:(c.weeks??[]).map(week=>visibleStand(week,r)),lastReliable:f.lastReliable,
    closedForecast:visibleStand(c.closedForecast,r),previousForecast:visibleStand(c.previousForecast,r),
    history:r.budget&&r.sale&&r.hourly&&r.purchase?c.history:[]};
  out.estimate=r.budget&&c.estimate?{at:c.estimate.at,actor:c.estimate.actor,
    note:r.purchase&&r.hourly?c.estimate.note:'',posts:c.estimate.posts.map(p=>visiblePost(p,r))}:null;
  return out;
}

export function projectControl({db,transaction,fail,settings,projectHours,allowed,projectAssigned,visible,financial,event}){
  db.exec(`CREATE TABLE IF NOT EXISTS steel_project_control(job TEXT PRIMARY KEY,revision INTEGER NOT NULL,owner TEXT,data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS steel_project_costs(job TEXT NOT NULL,id TEXT PRIMARY KEY,payload TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS steel_cost_job ON steel_project_costs(job);
    CREATE TABLE IF NOT EXISTS steel_project_changes(id INTEGER PRIMARY KEY,job TEXT NOT NULL,at INTEGER NOT NULL,
      actor TEXT NOT NULL,user_id TEXT NOT NULL,event TEXT NOT NULL,details TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS steel_project_changes_job ON steel_project_changes(job,id);
    CREATE TABLE IF NOT EXISTS steel_project_weeks(job TEXT NOT NULL,week TEXT NOT NULL,stand TEXT NOT NULL,PRIMARY KEY(job,week));
    CREATE TABLE IF NOT EXISTS steel_project_last(job TEXT PRIMARY KEY,stand TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS steel_project_extra_job ON steel_project_extras(job);`);
  const query=(sql,...args)=>db.prepare(sql).all(...args),one=(sql,...args)=>db.prepare(sql).get(...args),run=(sql,...args)=>db.prepare(sql).run(...args);
  function extend(table,columns){
    const fields=query('PRAGMA table_info('+table+')').map(c=>c.name);
    for(const [key,def] of Object.entries(columns))if(!fields.includes(key))db.exec('ALTER TABLE '+table+' ADD COLUMN '+key+' '+def);
  }
  extend('steel_project_extras',{approved:'INTEGER NOT NULL DEFAULT 0',approval:"TEXT NOT NULL DEFAULT ''",
    fileId:"TEXT NOT NULL DEFAULT ''",ownerId:"TEXT NOT NULL DEFAULT ''",invoiceId:"TEXT NOT NULL DEFAULT ''",
    term:"TEXT NOT NULL DEFAULT ''",costIncluded:'INTEGER NOT NULL DEFAULT 0'});
  extend('steel_project_invoices',{paidCents:'INTEGER NOT NULL DEFAULT 0',due:"TEXT NOT NULL DEFAULT ''"});
  const source=db.prepare('SELECT revision,data FROM steel_project_control WHERE job=?');
  function stored(id){
    const row=source.get(id);
    return row?{...JSON.parse(row.data),revision:row.revision}:{revision:0,baseline:null,original:null,
      pendingBaseline:null,estimate:null,approvedMinutes:null,closedAt:null,technicalAt:null};
  }
  function save(job,c,user,description,details={}){
    const {revision,...values}=c;
    run(`INSERT INTO steel_project_control(job,revision,owner,data) VALUES(?,?,?,?)
      ON CONFLICT(job) DO UPDATE SET revision=excluded.revision,owner=excluded.owner,data=excluded.data`,
      job,revision+1,c.baseline?.ownerId??null,JSON.stringify(values));
    run('INSERT INTO steel_project_changes(job,at,actor,user_id,event,details) VALUES(?,?,?,?,?,?)',
      job,Date.now(),user.name,user.id,description,JSON.stringify(details));
    event(job,user,description.split(' · ')[0]);
  }
  const eligible=(user,cid)=>user.status==='actief'&&canOpen(user,cid);
  function canOpen(u,cid,s){
    if(!withinCompanyScope(u,cid)||!hasRouteAccess(u,'projects'))return false;
    return u.rbac?can(u,'menu.projects',cid)&&scopeFor(u,'projects',cid)!=='none':senior(u,cid)||
      projectAssigned(u,cid,s)&&(u.companyId===cid||hasCompanyScope(u));
  }
  const owners=(s,cid)=>s.users.filter(user=>eligible(user,cid)).map(({id,name})=>({id,name}));
  const statusOf=j=>one('SELECT status FROM steel_project_status WHERE job=?',j.id)?.status||(j.planned?'Ingepland':'Aan te maken');
  function getRecords(job){
    const extras=query('SELECT * FROM steel_project_extras WHERE job=? ORDER BY created,id',job);
    for(const row of extras){row.approved=!!row.approved;row.costIncluded=!!row.costIncluded;}
    return {extras,invoices:query('SELECT * FROM steel_project_invoices WHERE job=? ORDER BY day DESC,created DESC,id DESC',job)};
  }
  const costList=id=>orderBalance(query('SELECT payload FROM steel_project_costs WHERE job=? ORDER BY rowid',id).map(row=>JSON.parse(row.payload)));
  function read(j,s,now=Date.now(),details=false){
    const c=stored(j.id);
    c.costs=costList(j.id);
    c.lastReliable=JSON.parse(one('SELECT stand FROM steel_project_last WHERE job=?',j.id)?.stand||'null');
    const rawHours=projectHours?.(j.company,j.id,{summary:!details});
    const hours=rawHours?{...rawHours,records:(rawHours.records||[]).map(row=>({...row,post:c.links?.[row.id]??''}))}:null;
    c.openRegistrations=hours?.openRegistrations||0;
    c.pendingCorrections=hours?.pendingCorrections||0;
    c.hoursChanged=!!c.closedAt&&!!(c.openRegistrations||c.pendingCorrections||stamp(hours)!==c.closedHours);
    if(details){
      c.owners=owners(s,j.company);
      c.history=query('SELECT at,actor,event FROM steel_project_changes WHERE job=? ORDER BY id DESC LIMIT 200',j.id);
      c.weeks=query('SELECT week,stand FROM steel_project_weeks WHERE job=? ORDER BY week DESC LIMIT 104',j.id).map(r=>({week:r.week,...JSON.parse(r.stand)}));
      c.planningPercent=settings(j.company).planningPercent;
    }
    const job={...j,projectStatus:statusOf(j),acceptedCents:one('SELECT cents FROM steel_accepted_offers WHERE job=?',j.id)?.cents??null};
    const data={job,control:c,hours,...getRecords(j.id),now};
    data.forecast=projectFigures(data);
    return data;
  }
  function capture(data){
    const {job,forecast:f,now}=data,stand=JSON.stringify(snapshot(f,now));
    run('INSERT INTO steel_project_weeks VALUES(?,?,?) ON CONFLICT(job,week) DO UPDATE SET stand=excluded.stand',job.id,monday(now),stand);
    if(f.complete)run('INSERT INTO steel_project_last VALUES(?,?) ON CONFLICT(job) DO UPDATE SET stand=excluded.stand',job.id,stand);
  }
  function records(s){
    const companies=new Set(s.companies.map(c=>c.id));
    return query(`SELECT j.id,j.lead,j.company,j.won,j.planned,coalesce(i.name,j.name) AS name,i.number,
       j.created,ps.status AS projectStatus FROM steel_jobs j LEFT JOIN steel_project_info i ON i.job=j.id
       LEFT JOIN steel_project_status ps ON ps.job=j.id WHERE j.won IS NOT NULL AND COALESCE(ps.status,'')<>'Wachten op order'
       ORDER BY j.won DESC,j.id`).filter(j=>companies.has(j.company));
  }
  function overview(s,user){
    const rows=[],now=Date.now();
    for(const j of records(s)){
      if(user&&(!canOpen(user,j.company,s)||!visible(user,j,s,'projects')))continue;
      const data=read(j,s,now);
      if(data.forecast.closedAt&&data.forecast.paid&&!data.control.hoursChanged)continue;
      const f=user?visibleForecast(data.forecast,projectAccess(financial(user,j,s),j.company)):data.forecast;
      const {posts,components,closeBlockers,...row}=f;
      rows.push({...row,id:j.id,name:j.name,number:j.number,company:j.company,...(user?{}:{lead:j.lead}),won:j.won});
    }
    return rows;
  }
  // De lijst ontvangt alleen het toegestane deel van dezelfde prognose als het dossier.
  function summary(j,s,user,now){
    const rights=projectAccess(user,j.company);
    const {forecast,hours}=read(j,s,now);
    const f=visibleForecast(forecast,rights);
    const {ownerName,closedAt,canSeeResult,projectTotal,invoiced,outstanding,unpaid,overdue,
      startResult,result,margin,risks,missing,complete,updatedAt,actualHours}=f;
    const canForecast=rights.results||rights.margins||rights.budget;
    return {ownerName,closedAt,canSeeResult,projectTotal,invoiced,outstanding,unpaid,overdue,
      startResult,result,margin,risks,missing,complete:canForecast?complete:null,updatedAt:canForecast?updatedAt:null,
      actualHours,start:rights.hours?hours?.start:null};
  }
  function captureProjectWeek(s,now=Date.now()){
    transaction(()=>{
      for(const j of records(s)){
        const data=read(j,s,now);
        if(!data.forecast.closedAt||data.control.hoursChanged)capture(data);
      }
    });
  }
  function projectPlanning(id){
    const c=stored(id);
    return c.baseline?{budgetMinutes:c.baseline.minutes,approvedMinutes:c.approvedMinutes??null,closed:!!c.closedAt}:null;
  }
  const invalid=message=>fail(400,message);
  function input(value,max=160,required=false){
    if(!required&&value==null)return '';
    if(typeof value!=='string'||value.trim().length>max||required&&!value.trim())invalid('Controleer de verplichte tekstvelden.');
    return value.trim();
  }
  function integer(value,label,min=0,max=100000000000){
    if(!Number.isSafeInteger(value)||value<min||value>max)invalid('Controleer '+label+'.');
    return value;
  }
  function owner(s,cid,id){
    const value=owners(s,cid).find(row=>row.id===id);
    if(!value)invalid('Kies een actieve verantwoordelijke met toegang tot dit projectbedrijf.');
    return value;
  }
  function estimatePosts(posts){
    if(!Array.isArray(posts)||!posts.length||posts.length>250)invalid('Vul tussen één en 250 werkposten in.');
    const names=new Set();
    return posts.map(row=>{
      if(!row||typeof row!=='object')invalid('Controleer de werkpost.');
      const name=input(row.name,160,true),key=name.toLowerCase();
      if(names.has(key))invalid('Geef iedere werkpost een unieke naam.');
      names.add(key);
      const quantity=row.quantity,done=row.done;
      if(!Number.isFinite(quantity)||quantity<=0||quantity>1e9||!Number.isFinite(done)||done<0||done>1e9)
        invalid('Vul het totaal en de gerealiseerde hoeveelheid in.');
      const minutes=integer(row.minutes,'de resterende uren',0,60000000);
      return {name,unit:input(row.unit,40,true),quantity,done,minutes,
        weight:integer(row.weight??1,'het gewicht',1,100),rate:minutes===0&&row.rate==null?0:integer(row.rate,'de kostprijs per uur',minutes>0?1:0,10000000),
        materialCents:integer(row.materialCents,'de resterende materiaalkosten'),otherCents:integer(row.otherCents,'de overige kosten')};
    });
  }
  function postCost(j,c,p,u,now){
    if(!idOK(p.id))invalid('Open de kostenboeking opnieuw.');
    const entries=costList(j.id);
    if(p.action==='projectCostVoid'){
      const old=entries.find(x=>x.id===p.id&&!x.voided);
      if(!old)fail(404,'Kostenboeking niet gevonden.');
      // Alleen de open verplichting vervalt. Al geboekte facturen blijven meetellen.
      const reason=input(p.reason,500,true);
      run('UPDATE steel_project_costs SET payload=? WHERE id=? AND job=?',JSON.stringify({...old,voided:now,voidedBy:u.name,reason}),old.id,j.id);
      save(j.id,c,u,'Kostenboeking vervallen · '+old.reference+' · '+reason,{old});
      return;
    }
    const {type,kind,day}=p;
    const reference=input(p.reference,120,true),description=input(p.description,500,true);
    if(!['order','invoice'].includes(type)||!['material','other'].includes(kind)||!dayOK(day))
      invalid('Kies een geldige kostensoort, boekingsdatum en documentsoort.');
    const cents=integer(p.cents,'het bedrag exclusief btw',type==='order'?1:-100000000000);
    if(!cents)invalid('Het bedrag moet afwijken van nul.');
    const post=input(p.post);
    if(p.consume&&!post&&!p.orderId)invalid('Kies een werkpost voor deze verrekening.');
    if(post&&!c.estimate?.posts.some(row=>row.name===post))invalid('Kies een werkpost uit de actuele raming.');
    const orderId=input(p.orderId);
    const order=orderId&&entries.find(row=>row.id===orderId&&row.type==='order'&&!row.voided&&row.kind===kind);
    if(orderId&&(type!=='invoice'||!order))invalid('Kies een open bestelling van deze kostensoort bij dit project.');
    if(order&&order.post&&post&&order.post!==post)invalid('De factuur en bestelling horen bij verschillende werkposten.');
    if(one('SELECT 1 FROM steel_project_costs WHERE id=?',p.id)||entries.some(e=>!e.voided&&e.type===type&&e.reference.toLowerCase()===reference.toLowerCase()))
      fail(409,'Dit document is al geregistreerd. Gebruik bij gelijke nummers ook de naam van de leverancier.');
    const row={id:p.id,kind,type,day,description,reference,cents,post:order?.post||post,orderId,
      consume:order?order.consume&&!c.estimate?.existingCosts?.includes(order.id):p.consume===true,actor:u.name,at:now};
    run('INSERT INTO steel_project_costs VALUES(?,?,?)',j.id,p.id,JSON.stringify(row));
    save(j.id,c,u,(type==='order'?'Bestelling':cents<0?'Inkoopcredit':'Inkoopfactuur')+' geboekt · '+reference,row);
  }
  function apply(j,s,u,p){
    const rights=projectAccess(u,j.company,allowed(u,j.company,'plannen'));
    const action=p.action;
    if(!(review.includes(action)?rights.approve:closure.includes(action)?rights.close:rights.control))
      fail(403,'Je mag deze projectgegevens niet wijzigen.');
    if(action==='projectHoursLink'&&!rights.hours)fail(403,'Je mag de uren niet inzien.');
    const now=Date.now(),c=stored(j.id);
    if(c.revision!==p.controlRevision)fail(409,'De projectbewaking is gewijzigd. Open het project opnieuw voor de actuele stand.');
    if(c.closedAt&&action!=='projectReopen')fail(409,'Dit project is financieel afgesloten.');
    const before=read(j,s,now);
    switch(action){
    case 'projectBaselineSave':{
      if(c.pendingBaseline)fail(409,'Beoordeel eerst de openstaande wijziging.');
      const person=owner(s,j.company,p.ownerId);
      const dates=one('SELECT start_date,end_date FROM steel_project_dates WHERE job=?',j.id);
      const variantId=one('SELECT variant FROM steel_version_variants WHERE job=? AND v=?',j.id,j.version)?.variant??null;
      const baseline={offerVersion:j.version,variantId,orderCents:before.job.acceptedCents,plannedStart:dates?.start_date??null,
        plannedEnd:dates?.end_date??null,ownerId:person.id,ownerName:person.name,actor:u.name,userId:u.id,at:now,
        contractCents:integer(p.contractCents,'het orderbedrag'),laborCents:integer(p.laborCents,'het arbeidsbudget'),
        materialCents:integer(p.materialCents,'het materiaalbudget'),otherCents:integer(p.otherCents,'de overige kosten'),
        minutes:integer(p.minutes,'het aantal begrote uren',0,60000000),variant:input(p.variant,180,true),
        overhead:input(p.overhead,1000,true),reason:input(p.reason,1000,!!c.baseline)};
      if(c.baseline){
        c.pendingBaseline=baseline;
        save(j.id,c,u,'Begrotingswijziging voorgesteld · '+baseline.reason,baseline);
      }else{
        c.original=c.baseline=baseline;
        save(j.id,c,u,'Startbegroting vastgelegd · '+baseline.variant,baseline);
      }
      break;
    }
    case 'projectBaselineReview':{
      if(!c.pendingBaseline||typeof p.approve!=='boolean')fail(409,'Er is geen geldige begrotingswijziging geselecteerd.');
      const reason=input(p.reason,1000,true),proposal=c.pendingBaseline;
      if(p.approve){
        owner(s,j.company,proposal.ownerId);
        if(c.baseline.minutes!==proposal.minutes)c.approvedMinutes=null;
        c.baseline={...proposal,reviewer:u.name,reviewedAt:now};
      }
      c.pendingBaseline=null;
      save(j.id,c,u,'Begrotingswijziging '+(p.approve?'goedgekeurd':'afgewezen')+' · '+reason,{proposal,reason});
      break;
    }
    case 'projectPlanningApprove':{
      if(!c.baseline?.minutes)fail(409,'Leg eerst de begrote uren vast.');
      const max=Math.floor(c.baseline.minutes*settings(j.company).planningPercent/100);
      const minutes=p.approvedMinutes==null?null:integer(p.approvedMinutes,'de toegestane planningsuren',c.baseline.minutes+1,max);
      const reason=input(p.reason,500,true);
      c.approvedMinutes=minutes;
      save(j.id,c,u,'Extra planningsuren '+(minutes?'goedgekeurd':'ingetrokken')+' · '+reason,{minutes,reason});
      break;
    }
    case 'projectEstimateSave':{
      if(!c.baseline)fail(409,'Leg eerst de startbegroting vast.');
      const posts=estimatePosts(p.posts);
      c.estimate={posts,note:input(p.note,2000),actor:u.name,at:now,
        bookedMinutes:before.hours?.minutes??null,registered:Object.fromEntries((before.hours?.records||[]).map(row=>[row.id,row.minutes])),
        existingCosts:before.control.costs.map(row=>row.id)};
      if(c.links)for(const [id,post] of Object.entries(c.links))if(!posts.some(row=>row.name===post))delete c.links[id];
      save(j.id,c,u,'Raming bijgewerkt · '+posts.length+' werkposten',c.estimate);
      break;
    }
    case 'projectHoursLink':{
      if(!before.hours?.records?.some(r=>r.id===p.recordId))fail(404,'Urenboeking niet gevonden.');
      const name=input(p.post);
      if(name&&!c.estimate?.posts.some(row=>row.name===name))invalid('Kies een werkpost uit de actuele raming.');
      c.links={...c.links,[p.recordId]:name};
      save(j.id,c,u,'Urenboeking '+(name?'gekoppeld · '+name:'losgekoppeld'),{id:p.recordId,post:name});
      break;
    }
    case 'projectCostSave':
    case 'projectCostVoid':postCost(j,c,p,u,now);break;
    case 'projectClose':{
      if(p.reviewed!==true)invalid('Bevestig de financiële eindcontrole.');
      const f=before.forecast;
      if(f.closeBlockers.length)fail(409,f.closeBlockers[0]+'.');
      c.previousForecast??=before.control.lastReliable;
      c.closedAt=now;c.closedBy=u.name;c.closedHours=stamp(before.hours);
      c.closedForecast=snapshot(f,now);
      save(j.id,c,u,'Project financieel afgesloten',{start:c.original,previous:c.previousForecast,final:c.closedForecast});
      break;
    }
    case 'projectReopen':{
      if(!c.closedAt)fail(409,'Dit project is nog niet financieel afgesloten.');
      const reason=input(p.reason,1000,true);
      c.closedAt=null;c.closedBy=null;c.closedHours=null;c.previousForecast=null;c.closedForecast=null;
      save(j.id,c,u,'Financiële afsluiting heropend · '+reason,{reason});
      break;
    }
    default:fail(400,'Onbekende boeking.');
    }
    capture(read(j,s,now));
  }
  function money(value){
    const text=typeof value==='string'?value.trim():'';
    const dutch=/^-?(?:\d{1,9}|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(text);
    if(!dutch&&!/^-?\d{1,9}(?:\.\d{1,2})?$/.test(text))invalid('Vul een geldig bedrag in.');
    return integer(Math.round(Number(dutch?text.replace(/\./g,'').replace(',','.'):text)*100),'het bedrag',-100000000000);
  }
  function invoiceFields(j,p,old){
    const number=input(p.number,80,true),day=p.day,due=input(p.due??old?.due,10);
    if(!dayOK(day)||due&&(!dayOK(due)||due<day))invalid('Controleer de factuurdatum en vervaldatum.');
    const cents=money(p.amount);
    const paidCents=integer(p.paidCents??old?.paidCents??0,'het betaalde bedrag',Math.min(cents,0),Math.max(cents,0));
    if(one('SELECT 1 FROM steel_project_invoices WHERE job=? AND lower(number)=lower(?) AND id<>?',j.id,number,p.invoiceId))
      fail(409,'Dit factuurnummer is al geregistreerd bij dit project.');
    return {number,day,cents,note:input(p.note,1000),paidCents,due};
  }
  function extraFields(j,s,p,old){
    if(!['Materiaal','Uren','Parkeerkosten','Overige kosten'].includes(p.kind))invalid('Kies een geldig onderdeel.');
    const cost=money(p.cost),sale=money(p.sale),description=input(p.description,1000,true);
    const approved=p.approved===undefined?!!old?.approved:p.approved;
    if(typeof approved!=='boolean'||p.costIncluded!==undefined&&typeof p.costIncluded!=='boolean')invalid('Controleer het akkoord en de kosten.');
    const approval=input(p.approval??old?.approval,1000,approved);
    const invoiceId=input(p.invoiceId??old?.invoiceId),term=input(p.term??old?.term,180);
    const fileId=input(p.fileId??old?.fileId),ownerId=input(p.ownerId??old?.ownerId);
    if(ownerId)owner(s,j.company,ownerId);
    if(approved&&!invoiceId&&!term)invalid('Koppel goedgekeurd meer- of minderwerk aan een factuur of termijn.');
    if(invoiceId&&!one('SELECT 1 FROM steel_project_invoices WHERE id=? AND job=? AND voided IS NULL',invoiceId,j.id))
      invalid('Kies een actieve factuur uit dit project.');
    if(fileId&&!one('SELECT 1 FROM steel_project_files WHERE id=? AND job=?',fileId,j.id))
      invalid('Kies een bijlage uit dit project.');
    return {kind:p.kind,description,cost,sale,approved:+approved,approval,fileId,ownerId,invoiceId,term,costIncluded:+(p.costIncluded??!!old?.costIncluded)};
  }
  // Existing projects retain the original table identifiers and row revisions.
  // Added attributes live on the same row, so payment and amount cannot diverge.
  function account(j,s,u,p){
    const c=stored(j.id),invoice=p.action.startsWith('projectInvoice'),state=p.action.endsWith('State');
    const table=invoice?'steel_project_invoices':'steel_project_extras',id=invoice?p.invoiceId:p.extraId;
    if(!idOK(id))invalid('Open de boeking opnieuw.');
    const old=one('SELECT * FROM '+table+' WHERE id=?',id);
    if(old&&old.job!==j.id)fail(404,'Boeking niet gevonden.');
    if(c.closedAt&&(!invoice||!old||state))fail(409,'Dit project is financieel afgesloten.');
    const now=Date.now();
    let values,description;
    if(state){
      if(!old)fail(404,'Boeking niet gevonden.');
      if(typeof p.voided!=='boolean')invalid('Kies een geldige status.');
      if(p.revision!==old.revision)fail(409,'Deze boeking is gewijzigd. Open het project opnieuw.');
      if(!!old.voided===p.voided)return;
      if(invoice&&p.voided&&old.paidCents)fail(409,'Controleer eerst de betalingen op deze factuur.');
      if(invoice&&p.voided&&one('SELECT 1 FROM steel_project_extras WHERE job=? AND invoiceId=? AND voided IS NULL',j.id,id))
        fail(409,'Zet het gekoppelde meerwerk eerst op een andere factuur of termijn.');
      values={voided:p.voided?now:null};
      description=(invoice?'Factuur':'Meerwerkregel')+(p.voided?' vervallen verklaard':' hersteld')+' · '+(invoice?old.number:old.description);
    }else{
      values=invoice?invoiceFields(j,p,old):extraFields(j,s,p,old);
      const changes=Object.keys(values).filter(key=>old?.[key]!==values[key]);
      if(old?.voided)fail(409,'Herstel deze boeking eerst.');
      if(old&&p.revision===0&&!changes.length)return;
      if(p.revision!==(old?.revision??0))fail(409,'Deze boeking is gewijzigd. Open het project opnieuw.');
      if(!changes.length)return;
      if(c.closedAt&&changes.some(key=>key!=='paidCents'))fail(409,'Na de afsluiting kunnen alleen betalingen worden bijgewerkt.');
      description=invoice?'Factuur '+values.number+(old?' gewijzigd':' geregistreerd'):'Meerwerkregel '+(old?'gewijzigd':'toegevoegd')+' · '+values.description;
      if(invoice&&old&&changes.length===1&&changes[0]==='paidCents')description='Betaling verwerkt · '+values.number;
    }
    if(p.controlRevision!==undefined&&p.controlRevision!==c.revision)
      fail(409,'De projectbewaking is gewijzigd. Open het project opnieuw voor de actuele stand.');
    const keys=Object.keys(values);
    if(old)run('UPDATE '+table+' SET '+keys.map(k=>k+'=?').join(',')+',revision=revision+1,updated=? WHERE id=?',...Object.values(values),now,id);
    else run('INSERT INTO '+table+'(id,job,actor,created,updated,'+keys.join(',')+') VALUES(?,?,?,?,?,'+keys.map(()=>'?').join(',')+')',id,j.id,u.name,now,now,...Object.values(values));
    save(j.id,c,u,description,{id,before:old,changes:values});
    capture(read(j,s,now));
  }
  function ensureOpen(id,revision){
    const c=stored(id);
    if(c.closedAt)fail(409,'Heropen eerst de financiële afsluiting.');
    if(revision!==undefined&&revision!==c.revision)
      fail(409,'De projectbewaking is gewijzigd. Open het project opnieuw voor de actuele stand.');
  }
  function setStatus(j,u,status){
    const c=stored(j.id);
    if(c.closedAt)fail(409,'Heropen eerst de financiële afsluiting.');
    if(status==='Afgerond'&&!c.technicalAt)
      c.previousForecast=JSON.parse(one('SELECT stand FROM steel_project_last WHERE job=?',j.id)?.stand||'null');
    if(status!=='Afgerond')c.previousForecast=null;
    c.technicalAt=status==='Afgerond'?c.technicalAt||Date.now():null;
    run('INSERT INTO steel_project_status VALUES(?,?) ON CONFLICT(job) DO UPDATE SET status=excluded.status',j.id,status);
    save(j.id,c,u,'Projectstatus gewijzigd naar '+status,{status});
  }
  return {
    summary,detail:(j,s)=>read(j,s,Date.now(),true),
    change:(j,s,u,p)=>transaction(()=>accountingActions.includes(p.action)?account(j,s,u,p):apply(j,s,u,p)),
    ensureOpen,setStatus,projectPlanning,captureProjectWeek,
    canOpen,projectOverview:(user,s)=>user?overview(s,user):[],projectSignals:s=>overview(s,null)
  };
}
