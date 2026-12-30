import {can} from '../public/permissions.mjs';
import {hasRouteAccess,isNavigationAdmin,withinCompanyScope} from '../public/model.mjs';
import {validTime} from './notification-time.mjs';

const projectEvents={
 loss:'Verlies verwacht',margin:'Marge daalt',hours:'Urenverbruik loopt voor',stale:'Raming verouderd',
 incomplete:'Kosten of raming ontbreken',overdue:'Betaling verlopen',extras:'Meerwerk wacht op akkoord',
 invoice:'Facturatie controleren',budget:'Urenbudget overschreden',approvals:'Goedkeuring vereist'
};
export const events=[
 {id:'ready',name:'Klaar voor calculatie',kinds:['ST','DV'],description:'Direct naar de calculator. Bij uitblijven van actie volgt een melding aan bedrijfsbeheer, uiterlijk twee uur voor een vastgelegd tijdstip.'},
 {id:'due',name:'Prijs nog niet ingediend',kinds:['ST','DV'],description:'Op de werkdag vooraf op het gekozen tijdstip en opnieuw twee uur voor de indiening als een tijd is vastgelegd.'},
 {id:'overdue',name:'Indieningstermijn verstreken',kinds:['ST','DV'],description:'Direct naar de ontvanger en bedrijfsbeheer. Bij overschrijding van de escalatietijd ontvangt hoofdbeheer ook een melding.'},
 ...Object.entries(projectEvents).map(([key,name])=>({id:'project.'+key,name,kinds:['project'],description:key==='loss'?'Direct naar de ontvanger en bedrijfsbeheer.':'Zodra de projectbewaking dit risico signaleert.'}))
];
export const names=new Map(events.map(e=>[e.id,e.name]));
const defaults=(company,kind,event)=>({company,kind,event,enabled:true,recipient:'owner',targetId:'',substituteId:'',time:'09:00',
 repeatHours:0,escalateHours:['ready','overdue'].includes(event)?4:0,requireReceipt:false});
export function manager(user,cid){
 if(!user||user.status!=='actief'||!withinCompanyScope(user,cid))return false;
 if(isNavigationAdmin(user))return true;
 if(user.rbac)return can(user,'menu.notifications',cid)&&can(user,'admin.notifications',cid);
 return user.role==='bedrijfsbeheerder'&&user.companyId===cid&&hasRouteAccess(user,'notifications');
}
const member=(user,cid)=>user.status==='actief'&&withinCompanyScope(user,cid)&&(user.rbac?
 !!user.rbac.byCompany[cid]:user.companyId===cid||isNavigationAdmin(user)||user.visibleCompanyIds?.includes(cid));
const roleIds=(u,cid)=>u.roleBinding?u.roleBinding.assignments[cid]||[]:u.companyId===cid||isNavigationAdmin(u)?[u.role]:[];
const validHours=(n,max)=>Number.isInteger(n)&&n>=0&&n<=max;
export const preparationRecipient=prep=>'contact:'+(prep.contactId||prep.customerId||prep.id);

// De Controlekamer telt alleen nog niet gekoppelde voorbereidingen. Bij zo'n
// traject kan er één externe indiening voor de gekozen aanvrager zijn.
export function pendingPreparation(db){
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notification_submissions'").get())return ()=>true;
 const declined=db.prepare('SELECT 1 FROM notification_declined WHERE company=? AND subject=?');
 const done=db.prepare(`SELECT 1 FROM notification_submissions s
  LEFT JOIN notification_rules r ON r.company=s.company AND r.kind=? AND r.event='due'
  WHERE s.company=? AND s.subject=? AND s.recipient=? AND s.offer='' AND s.version=0 AND s.submitted IS NOT NULL
   AND (coalesce(json_extract(r.rule,'$.requireReceipt'),0)=0 OR s.receipt IS NOT NULL)`);
 return prep=>{
  const subject='preparation:'+prep.id;
  return !declined.get(prep.company,subject)&&!done.get(prep.kind,prep.company,subject,preparationRecipient(prep));
 };
}

export function notificationRules({db,fail,getRoles}){
 db.exec(`CREATE TABLE IF NOT EXISTS notification_rules(
  company TEXT NOT NULL,kind TEXT NOT NULL,event TEXT NOT NULL,rule TEXT NOT NULL,PRIMARY KEY(company,kind,event))`);
 const apply=db.prepare('INSERT INTO notification_rules VALUES(?,?,?,?) ON CONFLICT(company,kind,event) DO UPDATE SET rule=excluded.rule');
 const all=db.prepare('SELECT rule FROM notification_rules');
 function load(){
  const rules=new Map(all.all().map(row=>{
   const rule=JSON.parse(row.rule);
   return [[rule.company,rule.kind,rule.event].join('/'),rule];
  }));
  return (cid,kind,event)=>rules.get([cid,kind,event].join('/'))||defaults(cid,kind,event);
 }
 function roster(state,cid){
  return state.users.filter(u=>member(u,cid)).map(u=>({id:u.id,name:u.name,roleIds:roleIds(u,cid)}));
 }
 function data(state,actor){
  const read=load(),companies=state.companies.filter(c=>manager(actor,c.id));
  if(!companies.length)fail(403,'Je mag geen meldingsregels beheren.');
  return {events,roles:getRoles().filter(r=>!r.archived).map(({id,name})=>({id,name})),
   companies:companies.map(({id,name})=>{
    const users=roster(state,id);
    const fixed=db.prepare('SELECT user FROM preparation_calculators WHERE company=?').get(id)?.user;
    return {id,name,users,defaultCalculatorId:users.some(u=>u.id===fixed)?fixed:'',
     rules:events.flatMap(event=>event.kinds.map(kind=>read(id,kind,event.id)))};
   })};
 }
 function validate(state,actor,input){
  const {company,kind,event,enabled,recipient,targetId='',substituteId='',time='09:00',repeatHours,escalateHours,requireReceipt=false}=input||{};
  if(!state.companies.some(c=>c.id===company)||!manager(actor,company))fail(403,'Je mag geen regels beheren voor dit bedrijf.');
  const users=roster(state,company),known=id=>users.some(u=>u.id===id);
  if(!events.some(e=>e.id===event&&e.kinds.includes(kind))||typeof enabled!=='boolean'||typeof requireReceipt!=='boolean'
    ||!validHours(repeatHours,168)||!validHours(escalateHours,40)||!validTime(time))fail(400,'Controleer de gebeurtenis, het tijdstip en de uren voor herhaling en escalatie.');
  if(!['owner','role','user','management'].includes(recipient)||recipient==='user'&&!known(targetId)||
    recipient==='role'&&!getRoles().some(r=>r.id===targetId&&!r.archived)||
    substituteId!==''&&(!known(substituteId)||recipient==='user'&&substituteId===targetId))
   fail(400,'Kies een actieve ontvanger en eventueel een andere vervanger voor dit bedrijf.');
  return {company,kind,event,enabled,recipient,targetId:['user','role'].includes(recipient)?targetId:'',
    substituteId,time,repeatHours,escalateHours,requireReceipt:event==='due'&&requireReceipt};
 }
 function save(rule){
  apply.run(rule.company,rule.kind,rule.event,JSON.stringify(rule));
 }
 return {load,data,validate,save,roleIds,member};
}
