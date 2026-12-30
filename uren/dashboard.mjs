import {projectMetrics} from './project-metrics.mjs';
import {readFile, mkdir, rename, writeFile, rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {syncAccounts,hoursSession,hoursRights} from './accounts.mjs';
import {guardPlanningWrite,plannedMinutes} from './db/planning-budget.mjs';
import {handleApi} from './db/api.mjs';
import {sqliteDB} from './scripts/sqlite.mjs';
import {memoryBucket} from './scripts/documents-bucket.mjs';

const types = {html:'text/html; charset=utf-8',js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
const files = new Set(['index.html','manifest.webmanifest','favicon.svg','sw.js', ...['app.css','app.js','clock.js','signature.js','invoice-file.js','icon-192.png','icon-512.png'].map(name=>'assets/'+name)]);

function documentBucket(directory) {
  function filename(key) {
    if (!/^(project-documenten|overeenkomsten)\/[\w-]+$/.test(key)) throw Error('Ongeldige documentnaam');
    return path.join(directory,key);
  }
  return {
    async put(key,bytes) {
      const file=filename(key), temporary=file+'.'+randomUUID();
      await mkdir(path.dirname(file),{recursive:true});
      try { await writeFile(temporary,bytes); await rename(temporary,file); }
      finally { await rm(temporary,{force:true}); }
    },
    async get(key) {
      try { return {body:await readFile(filename(key))}; }
      catch(error) { if(error.code==='ENOENT') return null; throw error; }
    }
  };
}

export function urenHandler(dataDir,{steel=false,scheduledProjects,drawings,planningBudget}={}) {
  const {db,sqlite}=sqliteDB(dataDir===':memory:' ? dataDir : path.join(dataDir,'uren-dashboard.sqlite'));
  const bucket=dataDir===':memory:' ? memoryBucket() : documentBucket(path.join(dataDir,'uren-documenten'));
  async function serve(req,res,url,origin,session,users) {
    const route=url.pathname.slice('/uren/'.length);
    if(route.startsWith('api/')) {
      const rights=hoursRights(session.user,session.hoursCompany);
      if(session.user.rbac&&!rights){res.writeHead(403);res.end();return;}
      syncAccounts(sqlite,users);
      const actor=hoursSession(sqlite,session);
      if(!actor){res.writeHead(403);res.end();return;}
      if(rights) {
        actor.rights=rights;
        const own=rights.worker&&url.searchParams.get('myHours')==='1';
        actor.role=rights.admin&&!own?'admin':'worker';
      }
      if(steel)actor.steel=true;
      if(scheduledProjects && actor.role==='admin' && (!rights||rights.plan) && (route==='api/planning'||route.startsWith('api/planning/'))){
        const rows=scheduledProjects();
        sqlite.prepare(`INSERT INTO projecten(id,name,street,number,zip,city,lat,lng,from_day,to_day)
          SELECT value->>'$.id',value->>'$.name',coalesce(value->>'$.street',''),coalesce(value->>'$.number',''),coalesce(value->>'$.zip',''),coalesce(value->>'$.city',''),coalesce(value->>'$.lat',''),coalesce(value->>'$.lng',''),value->>'$.start_date',value->>'$.end_date'
          FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET
          name=excluded.name,from_day=CASE WHEN excluded.to_day IS NULL THEN projecten.from_day ELSE excluded.from_day END,to_day=coalesce(excluded.to_day,projecten.to_day),
          street=CASE WHEN excluded.street<>'' THEN excluded.street ELSE projecten.street END,
          number=CASE WHEN excluded.street<>'' THEN excluded.number ELSE projecten.number END,
          zip=CASE WHEN excluded.street<>'' THEN excluded.zip ELSE projecten.zip END,
          city=CASE WHEN excluded.street<>'' THEN excluded.city ELSE projecten.city END,
          lat=CASE WHEN excluded.street<>'' THEN excluded.lat ELSE projecten.lat END,
          lng=CASE WHEN excluded.street<>'' THEN excluded.lng ELSE projecten.lng END`).run(JSON.stringify(rows));
      }
      const headers=new Headers();
      for(const name of ['origin','content-type','content-length']) {
        if(req.headers[name]) headers.set(name,req.headers[name]);
      }
      const request=new Request(new URL('/'+route+url.search,origin),{
        method:req.method,headers,...(req.method==='POST'?{body:req,duplex:'half'}:{})
      });
      const changePlanning=planningBudget&&req.method==='POST'&&['api/planning/save','api/planning/copy','api/planning/cancel','api/planning/publish'].includes(route);
      const guardedDb=changePlanning?{...db,batch:statements=>db.batch(statements,write=>guardPlanningWrite(sqlite,planningBudget,write))}:db;
      const response=await handleApi(request,{DB:guardedDb,BUCKET:bucket,DRAWINGS:drawings,DASHBOARD_USER:actor,APP_URL:origin+'/uren'});
      for(const [name,value] of response.headers) res.setHeader(name,name==='set-cookie'?value.replace('Path=/;', 'Path=/uren/;'):value);
      res.writeHead(response.status);
      res.end(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const file=route||'index.html';
    if(!['GET','HEAD'].includes(req.method)||!files.has(file)) {res.writeHead(404);res.end();return;}
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(self)');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' https://unpkg.com; style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://tile.openstreetmap.org https://unpkg.com; connect-src 'self'; frame-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'");
    res.setHeader('X-Frame-Options','SAMEORIGIN');
    res.setHeader('Content-Type',types[file.split('.').pop()]);
    res.end(req.method==='HEAD'?undefined:await readFile(new URL('./public/'+file,import.meta.url)));
  };
  return {metrics:(job,options)=>projectMetrics(sqlite,job,options),serve,plannedMinutes:(project,kind,dayMinutes)=>plannedMinutes(sqlite,project,kind,dayMinutes),steelDb:steel?sqlite:undefined,hasAgency:id=>!!sqlite.prepare('SELECT 1 FROM bemiddelaars WHERE id=?').get(id),close:()=>sqlite.close()};
}
