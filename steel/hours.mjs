import {createHash} from 'node:crypto';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {urenHandler} from '../uren/dashboard.mjs';
import {guardPlanningWrite} from '../uren/db/planning-budget.mjs';
import {syncAccounts} from '../uren/accounts.mjs';

export function steelHourStores(dataDir,scheduledProjects,drawingAccess,budgetForCompany){
  const stores=new Map();
  function get(cid){
    if(stores.has(cid))return stores.get(cid);
    const dir=dataDir===':memory:'?dataDir:path.join(dataDir,'staal-uren',createHash('sha256').update(cid).digest('hex'));
    if(dir!==':memory:')mkdirSync(dir,{recursive:true});
    const planningBudget=budgetForCompany?.(cid);
    const service=urenHandler(dir,{steel:true,planningBudget,drawings:drawingAccess?.(cid),scheduledProjects:scheduledProjects && (()=>scheduledProjects(cid))}),sql=service.steelDb;
    const users=rows=>rows.map(u=>({...u,urenAgency:null})).filter(u=>u.urenRole!=='agency');
    const usedMinutes=`sum(coalesce((SELECT c.minutes FROM correcties c WHERE c.registration_id=r.id AND c.status='approved'
      ORDER BY c.decided DESC,c.id DESC LIMIT 1),r.work_minutes))`;
    const groupHours=sql.prepare(`SELECT r.project_id AS project, ${usedMinutes} AS minutes
      FROM registraties r WHERE r.stop_server IS NOT NULL AND r.demo=0
        AND r.project_id IN (SELECT value FROM json_each(?)) GROUP BY r.project_id`);
    const api={metrics:service.metrics,plannedMinutes:service.plannedMinutes,serve:(req,res,url,origin,session,rows)=>service.serve(req,res,url,origin,session,users(rows)),
      hasWork:uid=>!!sql.prepare('SELECT 1 FROM planning_diensten WHERE user_id=? LIMIT 1').get(uid),
      usedByProject:ids=>new Map(groupHours.all(JSON.stringify(ids)).map(row=>[row.project,row.minutes])),
      used:jid=>sql.prepare(`SELECT coalesce(${usedMinutes},0) AS n
        FROM registraties r WHERE r.project_id=? AND r.stop_server IS NOT NULL AND r.demo=0`).get(jid).n,
      plan(job,p,member,rows,fail){
        const date=String(p.day||'');
        if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)fail(400,'Kies een geldige plandatum.');
        const address=[p.street,p.number,p.zip,p.city];
        if(address.some(x=>typeof x!=='string'||!x.trim()||x.length>180)||!Number.isFinite(p.lat)||Math.abs(p.lat)>90||!Number.isFinite(p.lng)||Math.abs(p.lng)>180)fail(400,'Vul het volledige werkadres en de coördinaten in.');
        syncAccounts(sql,users(rows));sql.exec('BEGIN IMMEDIATE');
        try {
          sql.prepare('INSERT INTO projecten(id,name,street,number,zip,city,lat,lng,from_day) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET street=excluded.street,number=excluded.number,zip=excluded.zip,city=excluded.city,lat=excluded.lat,lng=excluded.lng,from_day=min(from_day,excluded.from_day)').run(job.id,job.name,...address,p.lat,p.lng,date);
          const shift='staal-'+createHash('sha256').update(JSON.stringify([job.id,member.id,date])).digest('hex').slice(0,32);
          const conflict=sql.prepare('SELECT id FROM planning_diensten WHERE user_id=? AND day=? AND id<>?').get(member.id,date,shift);
          if(conflict)fail(409,'De medewerker is op deze dag al ingepland.');
          const write=()=>sql.prepare('INSERT OR IGNORE INTO planning_diensten(id,user_id,project_id,day,published_at) VALUES(?,?,?,?,?)').run(shift,member.id,job.id,date,Date.now());
          if(planningBudget)guardPlanningWrite(sql,planningBudget,write);else write();
          sql.exec('COMMIT');
        }catch(e){sql.exec('ROLLBACK');if(e.status===409)fail(409,e.message);throw e;}
      },close:service.close};
    stores.set(cid,api);return api;
  }
  return {get,close(){for(const s of stores.values())s.close();}};
}
