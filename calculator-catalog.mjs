import {createHash} from 'node:crypto';
export function readCatalog(db){
 const row=db.prepare('SELECT version,content FROM calc_catalog ORDER BY version DESC LIMIT 1').get();
 return {version:row?.version??0,rules:row?JSON.parse(row.content):[]};
}
export function catalogSummary(db){
 return db.prepare('SELECT version,json_array_length(content) AS count FROM calc_catalog ORDER BY version DESC LIMIT 1').get()||{version:0,count:0};
}
export function initializeProductionCatalog(db,source){
 if(catalogSummary(db).version)return;
 const groups=new Map();
 for(const r of source){
  const type={beam:'Ligger',column:'Kolom'}[r.objectType];
  if(!r.isActive||!type||!r.productName||!r.profileText||!(r.thicknessMm>0))continue;
  const product=r.productName.replace(/^Promatect-(XS|H)$/,'Promatect $1');
  const rule={profile:r.profileText.toUpperCase().replace(/\s/g,''),type,sides:r.sidesCount,minutes:r.fireRatingMin,temp:r.criticalTempC,thickness:r.thicknessMm,second:r.plate2ThicknessMm??0,product,id:'bron-'+r.id};
  const key=JSON.stringify([product,rule.profile,type,rule.sides,rule.minutes,rule.temp]);
  if(!groups.has(key)){groups.set(key,rule);continue;}
  const prev=groups.get(key);
  if(prev&&(prev.thickness!==rule.thickness||prev.second!==rule.second))groups.set(key,null);
 }
 const rules=[...groups.values()].filter(Boolean);
 if(rules.length)db.prepare('INSERT INTO calc_catalog VALUES(1,?,?,?)').run(JSON.stringify(rules),'Productie-import',new Date().toISOString());
}
export function createCatalog(db,{fail,transaction}){
 db.exec('CREATE TABLE IF NOT EXISTS calc_catalog(version INTEGER PRIMARY KEY,content TEXT NOT NULL,author TEXT NOT NULL,published TEXT NOT NULL)');
 const key=r=>[r.product,r.profile,r.type,r.sides,r.minutes,r.temp].join('|');
 function parse(raw){
  if(typeof raw!=='string'||raw.length>50000)fail(400,'Het importbestand is te groot of leeg.');
  const lines=raw.trim().split(/\r?\n/),delimiter=lines[0].includes('\t')?'\t':';';
  const cols=lines.shift().replace(/^\uFEFF/,'').split(delimiter).map(v=>v.trim());
  const fields=['Profiel','ObjectType','Zijden','Brandwerendheid_min','KritischeTemp_C','Dikte_mm','Dikte_2e_plaat','Product'];
  if(fields.some(k=>!cols.includes(k)))fail(400,'Controleer de kolomkoppen van de import.');
  return lines.map((line,index)=>{
   const cells=line.split(delimiter).map(v=>v.trim()),value=k=>cells[cols.indexOf(k)]||'',numeric=k=>Number(value(k).replace(',','.'));
   const r={profile:value('Profiel').toUpperCase().replace(/\s/g,''),type:value('ObjectType'),sides:numeric('Zijden'),minutes:numeric('Brandwerendheid_min'),temp:numeric('KritischeTemp_C'),thickness:numeric('Dikte_mm'),second:numeric('Dikte_2e_plaat'),product:value('Product')};
   const valid=r.profile&&r.product&&['Ligger','Kolom','HolleLigger','HolleKolom'].includes(r.type)&&[1,2,3,4].includes(r.sides)&&[30,60,90,120].includes(r.minutes)&&Number.isFinite(r.temp)&&r.temp>0&&Number.isFinite(r.thickness)&&r.thickness>0&&Number.isFinite(r.second)&&r.second>=0&&cells.length===cols.length;
   return {line:index+2,rule:{...r,id:createHash('sha256').update(key(r)).digest('hex').slice(0,20)},valid:!!valid};
  });
 }
 return function catalogAction(p,user){
  return transaction(()=>{
   const current=readCatalog(db);
   if(p.version!==current.version)fail(409,'De catalogus is gewijzigd. Open de calculator opnieuw.');
   const rows=parse(p.raw),keys=new Set(),duplicates=new Set();
   for(const row of rows){const k=key(row.rule);if(keys.has(k))duplicates.add(k);keys.add(k);}
   const rules=new Map(current.rules.map(r=>[key(r),r]));
   const preview=rows.map(row=>{
    const k=key(row.rule),prior=rules.get(k);
    const status=!row.valid?'Fout':duplicates.has(k)?'Conflict':prior?(JSON.stringify(prior)===JSON.stringify(row.rule)?'Ongewijzigd':'Bijwerken'):'Nieuw';
    return {...row,status};
   });
   if(p.action==='preview')return {preview};
   if(p.action!=='publish'||!preview.length||preview.some(r=>['Fout','Conflict'].includes(r.status)))fail(400,'Los de fouten en conflicten op vóór publiceren.');
   if(preview.every(r=>r.status==='Ongewijzigd'))return current;
   for(const row of preview)rules.set(key(row.rule),row.rule);
   const next={version:current.version+1,rules:[...rules.values()]};
   db.prepare('INSERT INTO calc_catalog VALUES(?,?,?,?)').run(next.version,JSON.stringify(next.rules),user.id,new Date().toISOString());
   return next;
  });
 };
}
