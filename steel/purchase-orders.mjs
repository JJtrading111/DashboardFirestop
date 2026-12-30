import {can} from '../public/permissions.mjs';
import {hasCompanyScope,withinCompanyScope,hasRouteAccess} from '../public/model.mjs';
const waiting='Wachten op order';
export function createPurchaseOrders({db,transaction,fail,state,allowed,context,event,visible=()=>true,financial=u=>u}){
  db.exec('CREATE TABLE IF NOT EXISTS steel_purchase_orders(id TEXT PRIMARY KEY,job TEXT NOT NULL,name TEXT NOT NULL,bytes BLOB NOT NULL,actor TEXT NOT NULL,created INTEGER NOT NULL)');
  db.exec('CREATE INDEX IF NOT EXISTS steel_purchase_order_job ON steel_purchase_orders(job)');
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const files=job=>db.prepare('SELECT id,name,length(bytes) AS size,actor,created FROM steel_purchase_orders WHERE job=? ORDER BY created,id').all(job);
  const canManage=(u,cid)=>u.rbac?can(u,'menu.waiting-orders',cid)&&can(u,'projects.purchase',cid):hasRouteAccess(u,'waiting-orders')&&(allowed(u,cid,'gunnen')||allowed(u,cid,'plannen'));
  function authorize(u,j,edit=false){
    if(!j?.won||!visible(u,j))fail(404,'Offerte niet gevonden.');
    if(!withinCompanyScope(u,j.company))fail(403,'Dit bedrijf is niet toegewezen.');
    const route=one('SELECT status FROM steel_project_status WHERE job=?',j.id)?.status===waiting?'waiting-orders':'projects';
    if(u.rbac){
      if(!can(u,'menu.'+route,j.company))fail(403,'Geen toegang tot deze inkooporder.');
    }else if(hasCompanyScope(u)){
      if(!hasRouteAccess(u,route))fail(403,'Geen toegang tot deze inkooporder.');
    }else context(u,j.company,route);
    if(edit&&!canManage(u,j.company))fail(403,'Je mag deze inkooporder niet verwerken.');
  }
  function detail(u,j){
    authorize(u,j);
    const job=state(u).jobs.find(row=>row.id===j.id);
    if(!job)fail(404,'Offerte niet gevonden.');
    return {job,files:files(j.id).map(file=>u.rbac&&!can(financial(u,j),'finance.sale',j.company)?{...file,locked:true}:file),canManage:canManage(u,j.company)};
  }
  function action(u,j,p){
    authorize(u,j,p.action!=='purchaseOrderDetail');
    if(p.action==='purchaseOrderDetail')return detail(u,j);
    transaction(()=>{
      const current=one('SELECT status FROM steel_project_status WHERE job=?',j.id)?.status;
      if(p.action==='purchaseOrderReady'){
        if(!one('SELECT 1 FROM steel_purchase_orders WHERE job=?',j.id))fail(409,'Voeg eerst de inkooporder als bestand toe.');
        if(current!==waiting)return;
        db.prepare('UPDATE steel_project_status SET status=? WHERE job=? AND status=?').run('Aan te maken',j.id,waiting);
        event(j.id,u,'Inkooporder ontvangen · klaar voor planning · status Aan te maken');
        return;
      }
      if(current!==waiting)fail(409,'Deze offerte is al doorgezet naar Projecten. Open het project opnieuw.');
      if(typeof p.fileId!=='string'||!/^[-a-f0-9]{36}$/i.test(p.fileId))fail(400,'Open de upload opnieuw.');
      if(typeof p.name!=='string'||!p.name.trim()||p.name.length>180)fail(400,'Kies een bestand met een geldige naam van maximaal 180 tekens.');
      const name=p.name.trim().replace(/[\x00-\x1f\x7f/\\]/g,'_');
      if(typeof p.content!=='string'||p.content.length>13333336||p.content.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(p.content))fail(400,'Kies een geldig bestand van maximaal 10 MB.');
      const bytes=Buffer.from(p.content,'base64');
      if(bytes.toString('base64')!==p.content)fail(400,'Het bestand is ongeldig.');
      if(!bytes.length||bytes.length>10000000)fail(400,'Kies een bestand van 1 byte tot maximaal 10 MB.');
      const previous=one('SELECT * FROM steel_purchase_orders WHERE id=?',p.fileId);
      if(previous){
        if(previous.job!==j.id)fail(404,'Inkooporder niet gevonden.');
        if(previous.name!==name||!Buffer.from(previous.bytes).equals(bytes))fail(409,'Deze upload is al gebruikt. Kies het bestand opnieuw.');
        return;
      }
      db.prepare('INSERT INTO steel_purchase_orders VALUES(?,?,?,?,?,?)').run(p.fileId,j.id,name,bytes,u.name,Date.now());
      event(j.id,u,'Inkooporder toegevoegd · '+name);
    });
    return detail(u,j);
  }
  function attachment(u,job,id){
    const j=one('SELECT * FROM steel_jobs WHERE id=?',job);
    authorize(u,j);
    if(u.rbac&&!can(financial(u,j),'finance.sale',j.company))fail(403,'Je mag het orderbedrag niet bekijken.');
    const file=one('SELECT name,bytes FROM steel_purchase_orders WHERE job=? AND id=?',job,id);
    if(!file)fail(404,'Inkooporder niet gevonden.');
    return {name:file.name,bytes:Buffer.from(file.bytes)};
  }
  return {action,attachment,files};
}

