import {companyChoice} from './company-choice.mjs';
import {esc as h,money,num,date,companyDot,phases,phase,badge,progress,nextStep} from './project-display.mjs';
const number=(n,format=money)=>`<span class="${n<0?'pj-loss':''}">${format(n)}</span>`;
const pct=v=>num(v,'%');
const total=(rows,get)=>rows.every(j=>Number.isFinite(get(j)))?rows.reduce((n,j)=>n+get(j),0):null;
const count=n=>n+(n===1?' project':' projecten');
const used=j=>j.summary?.actualHours??(j.used==null?null:j.used/60);
const budget=j=>Object.hasOwn(j,'minutes')?(j.minutes??0)/60:null;
const amount=j=>j.acceptedCents;
const excluded=j=>j.summary?.canSeeResult&&j.summary.complete===false;
const attention=j=>j.summary?.complete===false||(!j.summary?.ownerName&&!j.summary?.closedAt);
const scoped=(jobs,f)=>jobs.filter(j=>!f.company||j.company===f.company);
const client=j=>j.customer||j.winner||'—';
const statuses=['all','pending','planned','running','finished','closed','attention'];
const matches=(j,key)=>key==='all'||(key==='attention'?attention(j):phase(j,j.summary)===phases[statuses.indexOf(key)-1]);
const labels={name:'projectnaam',company:'bedrijf',customer:'opdrachtgever',hours:'uren',amount:'opdrachtbedrag',status:'status',startResult:'startwinst',result:'verwachte winst',margin:'marge',outstanding:'nog te factureren',unpaid:'openstaand'};
const views=[['planning','Planning & uren'],['profit','Winstbewaking']];
const filters=['Alle',...phases,'Aandacht'];
const fields={planning:[['name','Project'],['company','Bedrijf'],['customer','Opdrachtgever'],['hours','Uren'],['amount','Opdrachtbedrag'],['status','Status']],
 profit:[['name','Project'],['startResult','Startwinst'],['result','Verwacht'],['margin','Marge'],['outstanding','Nog te factureren'],['unpaid','Openstaand']]};
const ratio=(a,b)=>a==null||b==null?null:b>0?a/b*100:a>0?null:0;
export function filteredProjects(jobs,companies,f){
 const term=f.query.trim().toLocaleLowerCase('nl');
 const name=j=>companies.get(j.company)?.name||'';
 const val=j=>({name:j.name,company:name(j),customer:client(j),hours:ratio(used(j),budget(j)),amount:amount(j),status:phase(j,j.summary)})[f.sort]??j.summary?.[f.sort]??'';
 const base=scoped(jobs,f).filter(j=>!term||[j.name,client(j),name(j),j.projectNumber].some(s=>s?.toLocaleLowerCase('nl').includes(term)));
 const rows=base.filter(j=>matches(j,f.status)).sort((a,b)=>{
   const x=val(a),y=val(b);
   const cmp=typeof x==='number'&&typeof y==='number'?x-y:String(x).localeCompare(String(y),'nl',{numeric:true});
   return cmp*(f.direction==='desc'?-1:1)||a.name.localeCompare(b.name,'nl',{numeric:true});
 });
 return {base,rows};
}
function summary(rows,canProfit){
 const valid=rows.filter(j=>j.summary?.canSeeResult&&j.summary.complete===true),missing=rows.filter(excluded).length;
 const known=rows.filter(j=>j.summary?.canSeeResult).length;
 const booked=total(rows,used),hours=total(rows,budget),percent=ratio(booked,hours);
 const sum=key=>total(rows,j=>j.summary?.[key]);
 const tile=(title,value,sub,bar='')=>`<div><span>${title}</span><strong>${value}</strong>${bar}<small>${sub}</small></div>`;
 const warning=missing?`<div class="pj-warning"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3 2 21h20zM12 9v5m0 2v2"/></svg><div><b>${count(missing)} ${missing===1?'valt':'vallen'} buiten de winstberekening.</b> Controleer de startbegroting en de raming van het resterende werk.</div><button data-show-attention>Toon aandachtspunten</button></div>`:'';
 return `<div class="pj-stats" data-project-stats>
   ${tile('Totaal opdrachtbedrag',money(total(rows,amount)),count(rows.length)+' · excl. btw')}
   ${canProfit?tile('Verwachte winst',number(valid.length?total(valid,j=>j.summary.result):null),missing?`<b>${missing} van ${known} prognoses onvolledig</b>`:count(valid.length)+' in berekening'):''}
   ${tile('Nog te factureren',money(sum('outstanding')),sum('invoiced')===0?'Nog niets gefactureerd':'Gefactureerd '+money(sum('invoiced')))}
   ${tile('Openstaande facturen',money(sum('unpaid')),sum('overdue')===0?'Niets vervallen':'Vervallen '+money(sum('overdue')))}
   ${tile('Uren gemaakt',num(booked,' u'),'van '+num(hours,' u')+' begroot · '+pct(percent),progress(percent))}
 </div>${warning}`;
}
export function listShell(jobs,companies,f){
 const rows=scoped(jobs,f),canProfit=jobs.some(j=>j.summary?.canSeeResult);
 if(!canProfit||!f.view)f.view='planning';
 return `<section class="offers-page pj projects-page">
   ${companyChoice([...companies.values()],f.company||'alle',id=>id==='alle'?jobs.length:jobs.filter(j=>j.company===id).length)}
   <header class="offers-header"><div><h1>Projecten</h1><p>${f.company?'Projecten van '+h(companies.get(f.company)?.name):'Alle projecten'} met opdrachtgever, uren, opdrachtbedrag${canProfit?' en verwachte winst':''}.</p></div>
   ${canProfit?`<div class="pj-switch" role="group" aria-label="Weergave">${views.map(([key,label])=>`<button data-project-view="${key}" aria-pressed="${key===f.view}">${label}</button>`).join('')}</div>`:''}</header>
   ${summary(rows,canProfit)}
   <div class="pj-frame"><div class="pj-toolbar"><div class="pj-chips" role="group" aria-label="Projectstatus">${statuses.map((key,i)=>key==='closed'&&!rows.some(j=>matches(j,key))?'':`<button data-project-status="${key}">${filters[i]} <span></span></button>`).join('')}</div>
   <label class="pj-search"><input type="search" name="projectQuery" aria-label="Zoek project, opdrachtgever of bedrijf" placeholder="Zoek project, opdrachtgever of bedrijf" value="${h(f.query)}"></label></div>
   <div data-project-results></div></div><dialog class="offers-dialog project-plan-dialog" aria-labelledby="project-plan-title"></dialog></section>`;
}
function line(j,company,profit){
 const f=j.summary||{},owner=f.ownerName||'Projectleider nog niet gekoppeld';
 const meta=profit?companyDot(company.name):h(owner)+(f.start?' · start '+date(f.start):'');
 const id=h(j.id),step=nextStep(j,f);
 const project=`<td><button class="pj-open" data-project-open="${id}">${h(j.name)}</button><small>${j.projectNumber?h(j.projectNumber)+' · ':''}${meta}</small></td>`;
 const next=`<td><button class="pj-next" data-step-job="${id}" data-step-tab="${step.tab}">${profit&&f.complete===false?badge('Onvolledige prognose')+'<small>'+h(f.missing?.[0]||step.title)+'</small>':h(step.title)}</button></td>`;
 if(profit)return `<tr>${project}<td>${number(f.startResult)}</td><td>${number(f.complete?f.result:null)}</td><td>${number(f.complete?f.margin:null,pct)}</td><td>${money(f.outstanding)}</td><td>${money(f.unpaid)}</td>${next}</tr>`;
 const a=used(j),b=budget(j);
 return `<tr>${project}<td>${companyDot(company.name)}</td><td>${h(client(j))}</td><td>${num(a)} / ${num(b,' u')}${progress(ratio(a,b),a>b?'over':'')}</td><td><b>${money(amount(j))}</b></td><td>${badge(phase(j,f))}${company.allowed?.includes('plannen')&&!f.closedAt?`<button class="pj-site" data-project-plan="${id}">Werkadres</button>`:''}</td>${next}</tr>`;
}
export function drawResults(root,jobs,companies,f){
 const {base,rows}=filteredProjects(jobs,companies,f),profit=f.view==='profit';
 for(const chip of root.querySelectorAll('[data-project-status]')){
   const key=chip.dataset.projectStatus;
   chip.setAttribute('aria-pressed',String(f.status===key));
   chip.querySelector('span').textContent=base.filter(j=>matches(j,key)).length;
 }
 const heading=fields[f.view].map(([key,title])=>{
   const order=f.sort!==key?'none':f.direction==='asc'?'ascending':'descending';
   return `<th scope="col" aria-sort="${order}"><button data-project-sort="${key}">${title}${order==='none'?'':order==='ascending'?' ↑':' ↓'}</button></th>`;
 }).join('');
 root.querySelector('[data-project-results]').innerHTML=`<div class="pj-scroll" tabindex="0" role="region" aria-label="Projecten"><table class="pj-list ${profit?'profit':''}"><thead><tr>${heading}<th>${profit?'Volgende actie':'Volgende stap'}</th></tr></thead>
 <tbody data-project-list>${rows.map(j=>line(j,companies.get(j.company),profit)).join('')||'<tr><td class="pj-empty" colspan="7">Geen projecten met deze filters.</td></tr>'}</tbody></table></div>
 <footer class="pj-footer"><span data-project-count>${count(rows.length)} · gesorteerd op ${labels[f.sort]}</span><span>Totaal <strong data-project-total>${money(total(rows,amount))}</strong> · excl. btw</span></footer>`;
}
