import {polygonArea,estimateObject} from './calculator-model.mjs';
const h=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>Number(String(v??'').trim().replace(',','.'));
const fmt=v=>v.toLocaleString('nl-NL',{maximumFractionDigits:2});
const euro=v=>v.toLocaleString('nl-NL',{style:'currency',currency:'EUR'});
const option=(v,t)=>'<option value="'+h(v)+'">'+h(t)+'</option>';
const button=(label,act)=>'<button type="button" class="button secondary" data-do="'+act+'">'+label+'</button>';
export function mountProjects(host,page,api){
 let project=null,scenarioId=null,points=[],busy=false;
 let catalog=page.catalog,preview=null,raw='';
 const projects=[...page.projects],companies=page.prices?.companies||[];
 const post=body=>api('/api/calculator/project',{method:'POST',body});
 const form=(action,fields,label)=>'<form data-op="'+action+'" class="calc-form">'+fields+'<button class="button primary">'+label+'</button></form>';
 const field=(label,html)=>'<label>'+label+html+'</label>';
 const input=(key,required=true)=>'<input name="'+key+'" maxlength="160" '+(required?'required':'')+'>';
 const scenario=()=>project.scenarios.find(s=>s.id===scenarioId);
 function render(){
  const s=project&&scenario();
  let content;
  if(!project){
   content='<h2>Projecten</h2>'+projects.map(p=>'<button type="button" class="button secondary" data-open="'+h(p.id)+'">'+h(p.name)+' · '+h(p.company)+'</button>').join('')+
    '<details><summary>Nieuw project</summary>'+form('create',field('Projectnaam',input('name'))+field('Klant',input('customer'))+field('Bedrijf','<select name="company" required>'+companies.map(c=>option(c.name,c.name)).join('')+'</select>'),'Project aanmaken')+'</details>';
   content+='<details data-catalog><summary>Catalogus · versie '+catalog.version+'</summary><p>'+(catalog.count??catalog.rules.length)+' plaatdikteregels</p>'+form('preview',field('Plaatdikteregels uit Excel of CSV','<textarea name="raw" rows="5" required placeholder="Profiel;ObjectType;Zijden;Brandwerendheid_min;KritischeTemp_C;Dikte_mm;Dikte_2e_plaat;Product">'+h(raw)+'</textarea>'),'Import controleren')+
    (preview?'<table><thead><tr><th>Rij</th><th>Profiel</th><th>Product</th><th>Status</th></tr></thead><tbody>'+preview.map(r=>'<tr><td>'+r.line+'</td><td>'+h(r.rule.profile)+'</td><td>'+h(r.rule.product)+'</td><td>'+r.status+'</td></tr>').join('')+'</tbody></table>'+(preview.length&&!preview.some(r=>['Fout','Conflict'].includes(r.status))?button('Gecontroleerde regels publiceren','publish'):''):'')+'</details>';
  }else{
   const snapshot=project.snapshot,rows=s.objects.map(o=>({o,result:estimateObject(o,snapshot)}));
   content=button('Terug naar projecten','back')+'<h2>'+h(project.name)+'</h2><p>'+h(project.customer)+' · '+h(project.company)+' · Prijspeil '+h(snapshot.date)+'</p>'+
    field('Scenario','<select data-scenario>'+project.scenarios.map(v=>'<option value="'+h(v.id)+'" '+(v.id===s.id?'selected':'')+'>'+h(v.name)+'</option>').join('')+'</select>')+
    '<details><summary>Variant maken</summary>'+form('variant',field('Naam',input('name')),'Kopie van dit scenario maken')+'</details>'+
    '<p>Catalogusversie '+(snapshot.catalog?.version??0)+'</p>'+button('Objectenlijst downloaden','export')+'<h3>Objecten</h3>'+ (rows.length?'<table><thead><tr><th>Object</th><th>Hoeveelheid</th><th>Materiaal excl. btw</th><th></th></tr></thead><tbody>'+rows.map(({o,result})=>'<tr><td>'+h(o.name)+' · '+h(o.type)+'</td><td>'+h(o.area!=null?fmt(o.area*o.layers)+' m²':fmt(o.length)+' m')+'</td><td>'+h(result.amount===null?result.note:euro(result.amount))+'</td><td><button class="button ghost small" data-remove="'+h(o.id)+'">Verwijder</button></td></tr>').join('')+'</tbody></table><p>Subtotaal bekende materiaalkosten: <strong>'+euro(rows.reduce((a,x)=>a+(x.result.amount||0),0))+'</strong></p>':'<p>Dit scenario heeft nog geen objecten.</p>')+
    priceAndHours(s,snapshot)+
    '<details open><summary>Object toevoegen</summary>'+form('add',field('Naam',input('name'))+field('Objecttype','<select name="type">'+['Ligger','Kolom','Vlamscherm','Plafond'].map(t=>option(t,t)).join('')+'</select>')+
    '<div data-profile>'+field('Profiel',input('profile',false))+field('Aantal zijden','<select name="sides">'+[1,2,3,4].map(t=>option(t,t)).join('')+'</select>')+field('Brandwerendheid','<select name="minutes">'+[30,60,90,120].map(t=>option(t,'R'+t)).join('')+'</select>')+field('Kritische temperatuur (°C)','<input inputmode="decimal" name="temp">')+'</div>'+
    field('Behandeling','<select name="treatment">'+['Bekleden','Coaten'].map(t=>option(t,t)).join('')+'</select>')+
    field('Plaat (handmatige keuze)','<select name="material">'+snapshot.materials.map((m,i)=>option(i,m.name+' · '+fmt(m.thickness)+' mm')).join('')+'</select>')+
    '<div data-coating hidden>'+field('Afwerking','<select name="finish">'+['Geen','Zichtwerk','Zichtwerk zonder topcoat'].map(t=>option(t,t)).join('')+'</select>')+'<label><input type="checkbox" name="primer"> Primer</label><p>SC803 · Natte laagdikte onbekend</p></div>'+
    field('Lengte (m)','<input name="length" inputmode="decimal">')+'<div data-ceiling hidden>'+field('Netto oppervlak (m²)','<input name="area" inputmode="decimal">')+field('Lagen','<select name="layers">'+[1,2,3].map(x=>option(x,x)).join('')+'</select>')+'</div>'+
    '<details><summary>Maten intekenen op raster</summary>'+field('Breedte tekenveld (m)','<input name="width" inputmode="decimal" value="20">')+
    '<svg data-board viewBox="0 0 800 400" aria-label="Tekenveld" style="width:100%;background:#f3f2ee;touch-action:manipulation"><g data-shapes></g></svg>'+button('Laatste punt weg','undo')+' <output data-measure></output></details>','Object opslaan')+'</details>';
  }
  host.innerHTML='<div class="calc-work">'+content+'<p data-error role="alert"></p></div>';
  if(preview&&host.querySelector('[data-catalog]'))host.querySelector('[data-catalog]').open=true;
  points=[];if(project)measure();
 }
 function priceAndHours(s,snapshot){
  const pricing=s.pricing||{},days=pricing.laborDays||{},amounts=s.objects.map(o=>estimateObject(o,snapshot));
  const numInput=(name,value)=>'<input name="'+h(name)+'" inputmode="decimal" value="'+h(value??'')+'">';
  const lift=pricing.hoist?(pricing.days||0)*(pricing.dayRate||0):0;
  const labor=snapshot.labor.reduce((sum,row)=>sum+(days[row.name]||0)*(row.dayRate??0),0);
  const missing=amounts.filter(r=>r.amount===null).length;
  const items=snapshot.labor.map(row=>field(row.name+' · '+(row.dayRate==null?'tarief onbekend':euro(row.dayRate)+'/dag'),numInput('dagen-'+row.name,days[row.name]))).join('');
  return '<details><summary>Prijzen en calculatie</summary>'+form('pricing','<h4>Arbeidsdagen per onderdeel</h4>'+items+
   '<label><input type="checkbox" name="hoist" '+(pricing.hoist?'checked':'')+'> Hoogwerker gebruiken</label>'+field('Hoogwerker · dagen',numInput('days',pricing.days??snapshot.hoist?.days))+field('Hoogwerker · dagtarief',numInput('dayRate',pricing.dayRate??snapshot.hoist?.dayRate)),'Prijzen opslaan')+
   '<p>Bekende kosten excl. btw: <strong>'+euro(amounts.reduce((sum,r)=>sum+(r.amount??0),0)+labor+lift)+'</strong></p><p>'+missing+' object(en) zonder volledige materiaalprijs.</p></details>'+
   '<details><summary>Nacalculatie · uren</summary>'+form('hours',field('Medewerker',input('employee'))+field('Activiteit','<select name="category">'+[...snapshot.labor.map(v=>v.name),'Indirect'].map(k=>option(k,k)).join('')+'</select>')+field('Werkdatum','<input type="date" name="day" required>')+field('Uren',numInput('hours',''))+field('Uurtarief excl. btw',numInput('rate','')),'Uren vastleggen')+
   '<table><thead><tr><th>Datum</th><th>Medewerker</th><th>Activiteit</th><th>Uren</th><th>Kosten</th></tr></thead><tbody>'+project.hours.map(r=>'<tr><td>'+h(r.day)+'</td><td>'+h(r.employee)+'</td><td>'+h(r.category)+'</td><td>'+fmt(r.hours)+'</td><td>'+euro(r.hours*r.rate)+'</td></tr>').join('')+'</tbody></table></details>';
 }
 function measure(){
  const f=host.querySelector('[data-op="add"]'),width=n(f.width.value),scale=width/800;
  const polygon=f.type.value==='Plafond',coords=points.map(p=>p.map(v=>Math.round(v*scale*100)/100));
  const existing=scenario().objects.filter(o=>o.points?.length).map(o=>{
   const pts=o.points.map(p=>p.map(v=>v/scale).join(',')).join(' ');
   return o.type==='Plafond'?'<polygon points="'+pts+'" fill="#dae5dc" stroke="#679078"/>':'<polyline points="'+pts+'" fill="none" stroke="#67859b" stroke-width="3"/>';
  }).join('');
  const area=polygonArea(coords);
  const length=coords.length===2?Math.hypot(coords[1][0]-coords[0][0],coords[1][1]-coords[0][1]):null;
  if(points.length){if(polygon)f.area.value=area==null?'':fmt(area).replaceAll('.','');else f.elements.namedItem('length').value=length==null?'':String(Math.round(length*100)/100);}
  f.querySelector('[data-shapes]').innerHTML=existing+'<polyline points="'+points.map(p=>p.join(',')).join(' ')+'" fill="'+(polygon?'#e6dac9':'none')+'" stroke="#965217" stroke-width="3"/>'+points.map(p=>'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="4" fill="#965217"/>').join('');
  f.querySelector('[data-measure]').value=polygon?(area==null?'Plaats een geldig vlak':fmt(area)+' m²'):(length==null?'Plaats twee punten':fmt(length)+' m');
  return coords;
 }
 async function execute(payload){
  if(busy)return;busy=true;
  try{
   const updated=await post(payload);if(!host.isConnected)return;
   project=updated;scenarioId=payload.action==='variant'?updated.scenarios.at(-1).id:updated.scenarios.some(s=>s.id===scenarioId)?scenarioId:updated.scenarios[0].id;
   if(payload.action==='create')projects.unshift(updated);
   render();
  }catch(e){if(host.isConnected)host.querySelector('[data-error]').textContent=e.message;}finally{busy=false;}
 }
 host.onchange=e=>{
  const el=e.target;
  if(el.hasAttribute('data-scenario')){scenarioId=el.value;render();return;}
  const f=el.closest('[data-op="add"]');if(!f)return;
  if(el.name==='type'||el.name==='treatment'){
   const ceiling=f.type.value==='Plafond',structural=['Ligger','Kolom'].includes(f.type.value);
   if(!structural)f.treatment.value='Bekleden';
   f.querySelector('[data-profile]').hidden=!structural;f.treatment.disabled=!structural;f.querySelector('[data-ceiling]').hidden=!ceiling;
   f.elements.namedItem('length').closest('label').hidden=ceiling;f.querySelector('[data-coating]').hidden=f.treatment.value!=='Coaten';
   f.material.closest('label').hidden=f.treatment.value==='Coaten';points=[];
  }
  if(['width','type','treatment'].includes(el.name))measure();
 };
 host.onclick=e=>{
  const el=e.target.closest('button,svg');if(!el)return;
  if(el.dataset.open)return void execute({action:'open',project:el.dataset.open});
  if(el.dataset.do==='publish'){
   const draft=host.querySelector('[name="raw"]').value;
   if(draft!==raw){host.querySelector('[data-error]').textContent='Controleer eerst de gewijzigde invoer.';return;}
   void api('/api/calculator/catalog',{method:'POST',body:{action:'publish',version:catalog.version,raw}}).then(result=>{catalog=result;raw='';preview=null;render();}).catch(error=>host.querySelector('[data-error]').textContent=error.message);
   return;
  }
  if(el.dataset.do==='back'){project=null;render();return;}
  if(el.dataset.remove&&confirm('Dit object uit dit scenario verwijderen?'))return void execute({action:'remove',object:el.dataset.remove,project:project.id,scenario:scenarioId,revision:scenario().revision});
  if(el.dataset.do==='export'){
   const data=[['Object','Type','Profiel','Behandeling','Regel','Lengte (m)','Netto oppervlak (m²)','Lagen','Materiaal excl. btw','Toelichting'],...scenario().objects.map(o=>{
    const result=estimateObject(o,project.snapshot);
    return [o.name,o.type,o.profile,o.treatment,o.ruleId,o.length==null?'':fmt(o.length),o.area==null?'':fmt(o.area),o.layers,result.amount==null?'':fmt(result.amount),result.note];
   })];
   const cell=v=>{let text=String(v??'');if(/^[=+@\-\t\r]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';};
   const blob=new Blob(['\uFEFF'+data.map(r=>r.map(cell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'});
   const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=project.name+'-'+scenario().name+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);return;
  }
  if(el.dataset.do==='undo'){points.pop();measure();return;}
  if(el.hasAttribute('data-board')){
   const matrix=el.getScreenCTM();if(!matrix)return;
   const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
   if(p.x<0||p.y<0||p.x>800||p.y>400)return;
   if(el.closest('form').type.value!=='Plafond'&&points.length===2)points=[];
   points.push([p.x,p.y]);measure();
  }
 };
 host.onsubmit=e=>{
  e.preventDefault();e.stopPropagation();const f=e.target,d=Object.fromEntries(new FormData(f)),action=f.dataset.op;
  if(action==='preview'){
   raw=d.raw;void api('/api/calculator/catalog',{method:'POST',body:{version:catalog.version,action,raw}}).then(result=>{preview=result.preview;render();}).catch(error=>host.querySelector('[data-error]').textContent=error.message);return;
  }
  const payload={...d,action,project:project?.id,scenario:scenarioId,revision:project&&scenario().revision};
  if(action==='pricing'){
   const laborDays={};for(const row of project.snapshot.labor){const v=d['dagen-'+row.name];if(v?.trim())laborDays[row.name]=n(v);}
   Object.assign(payload,{hoist:!!d.hoist,days:n(d.days),dayRate:n(d.dayRate),laborDays});
  }
  if(action==='hours')Object.assign(payload,{hours:n(d.hours),rate:d.rate?.trim()?n(d.rate):null});
  if(action==='add'){if(points.length)payload.points=measure();Object.assign(payload,{sides:Number(d.sides),minutes:Number(d.minutes),temp:d.temp?n(d.temp):null,treatment:f.treatment.value,length:n(f.elements.namedItem('length').value),area:n(f.area.value),layers:Number(d.layers),material:Number(d.material),primer:f.primer.checked});}
  void execute(payload);
 };
 render();
}
