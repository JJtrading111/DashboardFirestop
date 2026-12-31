import {companyColor} from './company-choice.mjs';
export const esc=v=>String(v??'').replace(/[<>&"']/g,k=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[k]));
const eur=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'}),decimal=new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2});
export const money=n=>Number.isFinite(n)?eur.format(n/100):'—';
export const num=(n,suffix='')=>Number.isFinite(n)?decimal.format(n)+suffix:'—';
const localTime=options=>new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',...options});
const dayFmt=localTime({dateStyle:'full'}),timeFmt=localTime({timeStyle:'short'}),short=localTime({day:'numeric',month:'short',year:'numeric'});
export const date=d=>d?short.format(new Date(d)):'—';
export const companyDot=name=>`<span class="pj-company"><i style="background:${companyColor(name)}"></i>${esc(name)}</span>`;
export const phases=['Aan te maken','Ingepland','In uitvoering','Technisch gereed','Afgerond'];
export const phase=(j,f)=>f?.closedAt?'Afgerond':j.projectStatus==='Afgerond'?'Technisch gereed':j.projectStatus||(j.planned?'Ingepland':'Aan te maken');
export function badge(title,label=title){
 const tone=({'Aan te maken':'warn','Ingepland':'blue','Gepubliceerd':'blue','In uitvoering':'purple','Technisch gereed':'good','Afgerond':'good','Betaald':'good','Verlopen':'bad','Verwijdering in concept':'bad','Onvolledige prognose':'warn'})[title]||'';
 return `<span class="pj-badge ${tone}">${esc(label)}</span>`;
}
export const appointmentStatus=r=>r.removed?'Verwijdering in concept':r.status==='published'?'Gepubliceerd':'Concept';
export const progress=(percent,cls='')=>`<div class="pj-bar ${cls}" aria-hidden="true"><i style="width:${Math.max(0,Math.min(100,percent||0))}%"></i></div>`;
export function nextStep(j,f={}){
 const stage=phase(j,f),missing=f.missing||[],problem=missing[0];
 const action=(title,tab='Prognose',note='')=>({title,tab,note});
 if(f.closedAt)return f.unpaid>0?action('Betaling opvolgen','Facturatie'):action('Afsluiting bekijken','Prognose');
 if(missing.some(x=>x.startsWith('Startbegroting')))return action('Startbegroting vastleggen','Prognose','Leg de projectleider, uren en kosten vast.');
 if(missing.some(x=>x.startsWith('Raming')))return action(f.updatedAt?'Raming bijwerken':'Raming resterend werk invoeren','Prognose','Zonder actuele raming valt het project buiten de winstberekening.');
 if(problem)return action(problem,/urenregistratie|urencorrectie/i.test(problem)?'Uren':'Prognose');
 if(!f.ownerName&&f.complete!=null)return action('Projectleider koppelen');
 const risk=f.risks?.find(r=>r.key!=='incomplete');
 if(risk)return action(risk.action,({invoice:'Facturatie',overdue:'Facturatie',extras:'Meerwerk'})[risk.key]||'Prognose',risk.label);
 if(stage==='Aan te maken')return j.street?action('Project inplannen','Afspraken'):action('Werkadres invullen','Projectinfo');
 if(stage==='Ingepland')return action('Start van het werk controleren','Afspraken','Wijzig de status zodra het werk op locatie begint.');
 if(stage==='Technisch gereed')return action('Eindcontrole uitvoeren');
 return action('Voortgang bijwerken');
}
export function groupLog(data,source='Alles'){
 const events=[];
 const add=(rows,origin)=>{for(const r of rows||[])if(Number.isFinite(r.at))events.push({...r,source:origin});};
 add(data.control?.history,'Projectbewaking');
 add(data.logbook,'Offertetraject');
 add(data.hours?.logs,'Uren');
 add(data.calculation?.activity,'Calculatie');
 const groups=[],last=new Map();
 for(const r of events.sort((a,b)=>b.at-a.at)){
   if(source!=='Alles'&&source!==r.source)continue;
   const day=dayFmt.format(r.at),key=JSON.stringify([day,r.source,r.actor,r.event]);
   const prev=last.get(key),count=Number.isSafeInteger(r.count)&&r.count>0?r.count:1;
   if(prev&&prev.at-r.at<=60000){prev.count+=count;continue;}
   const item={...r,day,count};groups.push(item);last.set(key,item);
 }
 return groups;
}
export function logbook(data,{source='Alles',limit=30}={}){
 const rows=groupLog(data,source),sources=['Alles','Projectbewaking','Offertetraject','Uren'];
 if(data.calculation?.activity?.length)sources.push('Calculatie');
 let lastDay='';
 const html=rows.slice(0,limit).map(r=>{
   const title=r.day===lastDay?'':`<h3>${esc(r.day.charAt(0).toUpperCase()+r.day.slice(1))}</h3>`;lastDay=r.day;
   return `${title}<div class="pj-event"><time>${timeFmt.format(r.at)}</time><i class="${r.source==='Projectbewaking'?'blue':''}"></i>
     <div><b>${esc(r.event)}</b>${r.count>1?' <strong>'+r.count+'×</strong>':''}<small>${esc(r.actor||'—')} · ${r.source}</small></div></div>`;
 }).join('');
 return `<section class="pd-card pj-log"><h2>Logboek</h2><div class="pj-chips">${sources.map(s=>`<button data-log-source="${s}" aria-pressed="${source===s}">${s}</button>`).join('')}</div>
 ${html||'<p class="pj-empty">Geen meldingen voor deze bron.</p>'}${rows.length>limit?'<button class="pc-btn" data-log-more>Oudere meldingen laden</button>':''}</section>`;
}
