import {createHash} from 'node:crypto';
import {projectFigures} from '../public/project-forecast.mjs';
import {projectAccess,visibleForecast,visibleControl,controlActions} from './project-control.mjs';
import {can,scopeFor} from '../public/permissions.mjs';

// The old task labels still drive the compact per-company summary in Gebruikers.
const taskRights={
  aanvragen:['offers','offers.request'],calculeren:['calculator'],verzenden:['offers','offers.send'],
  gunnen:['offers','offers.convert','offers.status'],plannen:['projects','projects.plan'],
  melding:['projects','projects.alerts']
};
export function taskAllowed(user,cid,task){
  const [area,...keys]=taskRights[task]||[];
  return !!area&&can(user,'menu.'+area,cid)&&keys.every(key=>can(user,key,cid));
}
const jobActions={
  ...Object.fromEntries(controlActions.map(action=>[action,[]])),
  offerHistory:[],checkDrawing:['offers.download'],saveOfferContact:['offers.note'],
  acceptManualOffer:['offers.status','offers.convert','finance.sale'],
  acceptSentOffer:['offers.status','offers.convert','finance.sale'],
  changeOfferAmount:['offers.edit','finance.sale'],openOfferCalculation:['menu.calculator'],
  updateOffer:[],saveOfferDetails:['offers.edit'],restoreOffer:['menu.archive','offers.archive'],
  reportOfferLost:['offers.status'],followNote:['offers.note'],followRecipient:['offers.edit'],
  createCalc:['menu.calculator','calculator.create'],snapshot:['menu.calculator','offers.edit','finance.sale'],
  send:['offers.send'],remind:['offers.send'],manualReminder:['offers.send'],retry:['offers.send'],
  award:['offers.convert','offers.status'],lost:['offers.status'],note:['offers.note'],
  purchaseOrderDetail:[],purchaseOrderUpload:['projects.purchase'],purchaseOrderReady:['projects.purchase'],
  projectDetail:[],projectStatus:[],projectInfoSave:['projects.edit'],projectNote:['projects.edit'],
  projectInvoiceSave:['projects.editBudget','finance.sale'],projectInvoiceState:['projects.editBudget','finance.sale'],
  projectExtraSave:['projects.editBudget','finance.sale','finance.purchase'],
  projectExtraState:['projects.editBudget','finance.sale','finance.purchase'],projectFileSave:['projects.edit'],
  scheduleProject:['projects.plan'],prepareProject:['projects.plan'],plan:['projects.plan','projects.staff'],handle:['projects.alerts']
};
export function steelRolesAccess({db,fail,projectHours}){
  // The legacy event log contains display names, not account IDs. Only stable
  // account links count for 'Alleen eigen', even for two people with the same name.
  db.exec('CREATE TABLE IF NOT EXISTS steel_job_owner(job TEXT PRIMARY KEY, user TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS steel_job_calculator(job TEXT PRIMARY KEY, native_id INTEGER NOT NULL, account TEXT NOT NULL)');
  const creator=db.prepare('SELECT user FROM steel_job_owner WHERE job=?');
  const calculator=db.prepare('SELECT account,c.native_id FROM steel_job_calculator c JOIN steel_settings s ON s.native_id=c.native_id WHERE c.job=? AND s.company=?');
  const account=(user,id)=>createHash('sha256').update(user.id+'/'+id).digest('hex');
  const preparer=db.prepare('SELECT actor FROM preparation_events WHERE preparation=? ORDER BY eventId LIMIT 1');
  const prepared=db.prepare('SELECT id,calculatorId FROM calculation_preparations WHERE offerId=? AND company=?');
  const archived=db.prepare('SELECT 1 FROM steel_offer_followup WHERE job=? AND lossReason IS NOT NULL');
  const pendingOrder=db.prepare("SELECT 1 FROM steel_project_status WHERE job=? AND status='Wachten op order'");
  const ownPrep=(user,row)=>row.calculatorId===user.id||preparer.get(row.id)?.actor===user.id;
  function ownJob(user,j,s,area){
    if(creator.get(j.id)?.user===user.id||j.lead&&s.workspaces?.[j.company]?.[j.lead]?.ownerId===user.id)return true;
    const linked=calculator.get(j.id,j.company);
    if(linked&&(linked.account===account(user,'workspace')||linked.account===account(user,linked.native_id)))return true;
    const prep=prepared.get(j.id,j.company);
    if(prep&&ownPrep(user,prep))return true;
    return area==='projects'&&(db.prepare('SELECT owner FROM steel_project_control WHERE job=?').get(j.id)?.owner===user.id||
      !!projectHours?.(j.company,j.id,{summary:true})?.appointments?.some(row=>!row.removed&&row.user_id===user.id));
  }
  function visible(user,j,s,area){
    if(!user.rbac)return true;
    if(!j||!can(user,'menu.'+area,j.company))return false;
    if(area==='offers'&&!can(user,'menu.archive',j.company)&&archived.get(j.id))return false;
    if(area==='projects'&&!can(user,'menu.waiting-orders',j.company)&&pendingOrder.get(j.id))return false;
    const scope=scopeFor(user,area,j.company);
    return scope!=='none'&&(scope!=='own'||ownJob(user,j,s,area));
  }
  function need(u,cid,...keys){
    if(u.rbac&&(!cid||!keys.every(key=>can(u,key,cid))))fail(403,'Je rol geeft geen toestemming voor deze handeling bij dit bedrijf.');
  }
  function financialUser(u,j,s){
    if(!u.rbac||scopeFor(u,'finance',j.company)!=='own'||ownJob(u,j,s,j.won?'projects':'offers'))return u;
    const byCompany=u.rbac.byCompany,company=byCompany[j.company];
    return {...u,rbac:{...u.rbac,byCompany:{...byCompany,[j.company]:{...company,
      permissions:company.permissions.filter(key=>!key.startsWith('finance.'))}}}};
  }
  function check(u,p,j,s){
    if(!u.rbac)return;
    const action=p.action,cid=j.company;
    if(!Object.hasOwn(jobActions,action))fail(403,'Deze handeling is niet toegestaan.');
    const area=/^(project|purchaseOrder|scheduleProject|prepareProject|plan$|handle$)/.test(action)?'projects':'offers';
    if(!visible(u,j,s,area))fail(404,'Dossier niet gevonden.');
    u=financialUser(u,j,s);
    need(u,cid,...jobActions[action]);
    if(area==='projects'){
      const status=db.prepare('SELECT status FROM steel_project_status WHERE job=?').get(j.id)?.status;
      if(status==='Wachten op order')need(u,cid,'menu.waiting-orders');
      if(action==='projectStatus'||action==='projectInfoSave'&&p.status!==(status||(j.planned?'Ingepland':'Aan te maken')))
        need(u,cid,p.status==='Afgerond'?'projects.complete':'projects.edit');
      return;
    }
    const previous=db.prepare('SELECT contact_date,priority FROM steel_offer_details WHERE job=?').get(j.id);
    if(archived.get(j.id))need(u,cid,'menu.archive');
    if(action==='updateOffer'||action==='saveOfferDetails'){
      if(Object.hasOwn(p,'manualAmount')||Object.hasOwn(p,'offerPdf'))need(u,cid,'offers.edit','finance.sale');
      if(p.contact||Object.hasOwn(p,'note'))need(u,cid,'offers.note');
      if((previous?.contact_date||null)!==(p.contactDate||null))need(u,cid,'offers.callback');
      if((previous?.priority||null)!==(p.priority||null))need(u,cid,'offers.chance');
    }
  }
  function checkPreparation(user,p,row){
    if(!user.rbac)return;
    if(!row)return fail(404,'Traject niet gevonden.');
    const cid=row.company,own=ownPrep(user,row);
    need(user,cid,'menu.nieuw','menu.calculator');
    if(scopeFor(user,'calculator',cid)==='own'&&!own)fail(404,'Traject niet gevonden.');
    if(p.action==='preparationDelete')need(user,cid,'calculator.delete');
    if(p.action==='preparationOpen')need(user,cid,'calculator.create');
    if(['preparationOpen','preparationDocuments','preparationUpdate'].includes(p.action))need(user,cid,own?'calculator.editOwn':'calculator.editOthers');
    if(p.action==='preparationUpdate'&&(p.targetCompany&&p.targetCompany!==cid||p.calculatorId!==undefined&&p.calculatorId!==row.calculatorId))
      need(user,cid,'calculator.transfer');
    if(p.targetCompany&&p.targetCompany!==cid)need(user,p.targetCompany,'calculator.transfer','menu.nieuw','menu.calculator');
  }
  const prepVisible=(user,row)=>!user.rbac||can(user,'menu.nieuw',row.company)&&can(user,'menu.calculator',row.company)&&
    (scopeFor(user,'calculator',row.company)!=='own'||ownPrep(user,row));
  function preparationRights(user,row){
    if(!user.rbac)return row;
    const yes=key=>can(user,'calculator.'+key,row.company);
    const edit=yes(ownPrep(user,row)?'editOwn':'editOthers');
    return {...row,preparationRights:{edit,open:edit&&yes('create'),remove:yes('delete'),transfer:edit&&yes('transfer')}};
  }
  return {visible,financialUser,need,check,checkPreparation,prepVisible,preparationRights,setOwner:(job,u)=>db.prepare('INSERT OR IGNORE INTO steel_job_owner VALUES(?,?)').run(job,u.id)};
}
const without=(obj,...keys)=>{for(const key of keys)delete obj[key];};
export function filterEvents(u,cid,events){
  if(!u.rbac)return events;
  return events.filter(({event})=>!event||(!/€|\b(?:euro|bedrag|factuur|meerwerk|offertebedrag)/i.test(event)
    ||can(u,'finance.sale',cid)&&can(u,'finance.purchase',cid)));
}
export function restrictJob(u,job){
  if(!u.rbac)return job;
  const cid=job.company,yes=key=>can(u,key,cid);
  if(!yes('finance.sale'))without(job,'acceptedCents','cents','manualAmountCents','issuedCents','sentAmountCents');
  if(!yes('finance.budget'))without(job,'minutes','alert','handled');
  if(!yes('menu.uren')||!yes('hours.viewOthers')||scopeFor(u,'hours',cid)==='own')without(job,'used');
  if(!yes('menu.customers'))without(job,'customerRef','sourceCustomerRef','sourceContactRef');
  if(job.events)job.events=filterEvents(u,cid,job.events);
  if(job.canWorkOffer){
    job.offerRights={
      edit:yes('offers.edit'),note:yes('offers.note'),callback:yes('offers.callback'),
      chance:yes('offers.chance'),status:yes('offers.status'),send:yes('offers.send'),
      convert:yes('offers.convert')&&yes('offers.status')&&yes('finance.sale'),
      download:yes('offers.download')&&yes('finance.sale'),drawing:yes('offers.download'),
      archive:yes('offers.archive')&&yes('menu.archive'),customers:yes('menu.customers'),
      sale:yes('finance.sale')
    };
    job.canEditAmount=job.canEditAmount&&yes('offers.edit')&&yes('finance.sale');
  }
  return job;
}
export function restrictDetail(u,data,acceptedCents=data.job.acceptedCents){
  const cid=data.job.company,yes=key=>can(u,key,cid),c=data.calculation,h=data.hours;
  const rights=projectAccess(u,cid,data.canPlan);
  data.projectRights=rights;
  data.forecast=visibleForecast(projectFigures({...data,job:{...data.job,acceptedCents}}),rights);
  if(data.control)data.control=visibleControl(data.control,rights,data.forecast);
  if(!u.rbac)return data;
  const {sale,purchase,hourly,budget}=rights;
  if(c){
    if(!purchase)without(c,'materials','materialDetails');
    if(!budget||!purchase)without(c,'materialCents','otherCents');
    if(!hourly||!budget)without(c,'laborCents');
    if(!budget)without(c,'days');
    if(!yes('menu.calculator')||!sale||!purchase||!hourly||!yes('finance.margins'))without(c,'activity');
  }
  if(h){
    if(!yes('menu.uren')||!yes('hours.viewOthers')||scopeFor(u,'hours',cid)==='own')data.hours=null;
    else if(!hourly){
      without(h,'laborCents');
      for(const row of h.records||[])without(row,'rate');
    }
  }
  for(const row of data.extras){
    if(!sale)without(row,'sale','invoiceId','approval','term');
    if(!purchase)without(row,'cost','costIncluded');
  }
  if(!sale){data.invoices=null;data.purchaseOrders=[];}
  data.logbook=filterEvents(u,cid,data.logbook);
  if(!yes('menu.offers')||!data.job.canWorkOffer)data.offerNotes=[];
  data.canHours=yes('menu.uren')&&yes('projects.staff');
  return data;
}
