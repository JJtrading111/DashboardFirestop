import {catalogSummary} from './calculator-catalog.mjs';
import {polygonArea} from './public/calculator-model.mjs';
import {randomUUID} from 'node:crypto';

export function createCalculatorProjects(db,{fail,transaction,prices}){
 db.exec(`CREATE TABLE IF NOT EXISTS calc_projects(id TEXT PRIMARY KEY, name TEXT NOT NULL, company TEXT NOT NULL, customer TEXT NOT NULL, snapshot TEXT NOT NULL, created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS calc_scenarios(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES calc_projects(id),name TEXT NOT NULL,objects TEXT NOT NULL,revision INTEGER NOT NULL,UNIQUE(project_id,name));`);
 if(!db.prepare('PRAGMA table_info(calc_scenarios)').all().some(col=>col.name==='pricing'))db.exec("ALTER TABLE calc_scenarios ADD COLUMN pricing TEXT NOT NULL DEFAULT '{}'");
 db.exec('CREATE TABLE IF NOT EXISTS calc_hours(id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES calc_projects(id),employee TEXT NOT NULL,category TEXT NOT NULL,day TEXT NOT NULL,hours REAL NOT NULL,rate REAL NOT NULL)');
 const clean=(value,label)=>{if(typeof value!=='string'||!value.trim()||value.length>160)fail(400,'Controleer '+label+'.');return value.trim();};
 function details(id){
  const project=db.prepare('SELECT * FROM calc_projects WHERE id=?').get(id);
  if(!project)fail(404,'Project niet gevonden.');
  return {...project,hours:db.prepare('SELECT * FROM calc_hours WHERE project_id=? ORDER BY day DESC,rowid DESC').all(id),snapshot:JSON.parse(project.snapshot),scenarios:db.prepare('SELECT * FROM calc_scenarios WHERE project_id=? ORDER BY rowid').all(id).map(s=>({...s,pricing:JSON.parse(s.pricing),objects:JSON.parse(s.objects)}))};
 }
 function number(value,positive=false){
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||(positive&&value===0)||value>1e8)fail(400,'Controleer de ingevoerde maat.');return value;
 }
 function act(p){return transaction(()=>{
  if(p.action==='create'){
   const source=prices?.companies.find(c=>c.name===p.company);
   if(!source)fail(400,'Selecteer een bedrijf met gecontroleerde prijzen.');
   const id=randomUUID();
   db.prepare('INSERT INTO calc_projects VALUES(?,?,?,?,?,?)').run(id,clean(p.name,'de projectnaam'),source.name,clean(p.customer,'de klant'),JSON.stringify({...source,date:prices.date,catalog:catalogSummary(db)}),new Date().toISOString());
   db.prepare('INSERT INTO calc_scenarios(id,project_id,name,objects,revision) VALUES(?,?,?,?,0)').run(randomUUID(),id,'Basis','[]');
   return details(id);
  }
  const project=details(clean(p.project,'het project'));
  if(p.action==='open')return project;
  const scenario=project.scenarios.find(s=>s.id===p.scenario);
  if(!scenario)fail(404,'Variant niet gevonden.');
  if(scenario.revision!==p.revision)fail(409,'Deze variant is gewijzigd. Open het project opnieuw.');
  if(p.action==='hours'){
   const emp=clean(p.employee,'de medewerker'),category=clean(p.category,'de activiteit');
   if(!/^\d{4}-\d{2}-\d{2}$/.test(p.day)||!Number.isFinite(Date.parse(p.day))||new Date(p.day).toISOString().slice(0,10)!==p.day||number(p.hours,true)>24)fail(400,'Controleer de werkdatum en de uren.');
   db.prepare('INSERT INTO calc_hours VALUES(?,?,?,?,?,?,?)').run(randomUUID(),project.id,emp,category,p.day,p.hours,number(p.rate));
   db.prepare('UPDATE calc_scenarios SET revision=revision+1 WHERE id=?').run(scenario.id);
  }else if(p.action==='pricing'){
   if(typeof p.hoist!=='boolean')fail(400,'Controleer de hoogwerker.');
   const pricing={hoist:p.hoist,days:number(p.days),dayRate:number(p.dayRate),laborDays:{}};
   for(const labor of project.snapshot.labor){
    const entered=p.laborDays?.[labor.name];
    if(entered!=null)pricing.laborDays[labor.name]=number(entered);
   }
   db.prepare('UPDATE calc_scenarios SET pricing=?,revision=revision+1 WHERE id=?').run(JSON.stringify(pricing),scenario.id);
  }else if(p.action==='variant'){
   const name=clean(p.name,'de variantnaam');
   if(project.scenarios.some(s=>s.name.toLocaleLowerCase()===name.toLocaleLowerCase()))fail(409,'Deze variant bestaat al.');
   db.prepare('INSERT INTO calc_scenarios VALUES(?,?,?,?,0,?)').run(randomUUID(),project.id,name,JSON.stringify(scenario.objects),JSON.stringify(scenario.pricing));
  }else{
   let objects=scenario.objects;
   if(p.action==='add'){
    const type=p.type;if(!['Ligger','Kolom','Vlamscherm','Plafond'].includes(type))fail(400,'Onbekend objecttype.');
    const coating=p.treatment==='Coaten';
    if(!coating&&(!Number.isInteger(p.material)||!project.snapshot.materials[p.material]))fail(400,'Selecteer een materiaal.');
    const length=type==='Plafond'?null:number(p.length,true);
    const layers=type==='Plafond'?p.layers:1;
    if(![1,2,3].includes(layers))fail(400,'Kies één tot drie lagen.');
    if(p.points!=null&&(!Array.isArray(p.points)||p.points.length>500||!p.points.every(point=>Array.isArray(point)&&point.length===2&&point.every(v=>Number.isFinite(v)&&v>=0&&v<=1e5))))fail(400,'Ongeldige tekening.');
    const area=type==='Plafond'?number(p.points?polygonArea(p.points):p.area,true):type==='Vlamscherm'?length:null;
    const profile=String(p.profile||'').trim().toUpperCase().replace(/\s/g,'').slice(0,60);
    const catalog=project.snapshot.catalog;
    const candidates=catalog?.rules??(catalog?.version?db.prepare("SELECT value FROM calc_catalog,json_each(calc_catalog.content) WHERE version=? AND json_extract(value,'$.profile')=?").all(catalog.version,profile).map(row=>JSON.parse(row.value)):[]);
    const rule=candidates.find(r=>r.profile===profile&&r.type===type&&r.sides===p.sides&&r.temp===p.temp&&r.minutes===p.minutes&&r.product===project.snapshot.materials[p.material]?.name);
    if(!coating&&rule&&rule.thickness!==project.snapshot.materials[p.material].thickness)fail(400,'De geselecteerde plaatdikte wijkt af van de catalogusregel.');
    objects.push({profile,sides:p.sides,minutes:p.minutes,temp:p.temp,secondThickness:coating?0:rule?.second||0,ruleId:coating?null:rule?.id||null,id:randomUUID(),type,name:clean(p.name,'de objectnaam'),treatment:coating?'Coaten':'Bekleden',material:coating?null:p.material,length,layers,area,points:p.points?.map(point=>[number(point[0]),number(point[1])])||null,
     finish:coating&&['Zichtwerk','Zichtwerk zonder topcoat'].includes(p.finish)?p.finish:'Geen',primer:coating&&p.primer===true});
   }else if(p.action==='remove'){
    if(!objects.some(o=>o.id===p.object))fail(404,'Object niet gevonden.');
    objects=objects.filter(o=>o.id!==p.object);
   }else fail(400,'Onbekende actie.');
   db.prepare('UPDATE calc_scenarios SET objects=?,revision=revision+1 WHERE id=?').run(JSON.stringify(objects),scenario.id);
  }
  return details(project.id);
 });}
 return {act,list:()=>db.prepare('SELECT id,name,company,customer,created FROM calc_projects ORDER BY created DESC').all()};
}
