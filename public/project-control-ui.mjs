// Projectbewaking deelt de serverprognose met de Controlekamer. Een afgeschermd
// bedrag blijft afgeschermd, ook wanneer de invoer voor dat bedrag ontbreekt.
import {appointmentStatus,badge,nextStep,progress} from './project-display.mjs';
const h=v=>String(v??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const euros=new Intl.NumberFormat('nl-NL',{style:'currency',currency:'EUR'});
const number=new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2});
const money=v=>Number.isFinite(v)?euros.format(v/100):'—';
const num=(v,suffix='')=>Number.isFinite(v)?number.format(v)+suffix:'—';
const pct=v=>num(v,'%');
const signed=(v,format)=>v==null?'—':(v>0?'+':'')+format(v);
const asText=n=>n==null?'':String(n).replace('.',',');
const amount=cents=>asText(cents==null?null:cents/100);
const asHours=minutes=>minutes==null?'':Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0');
const date=v=>v?new Date(v).toLocaleDateString('nl-NL',{day:'numeric',month:'short',year:'numeric',timeZone:'Europe/Amsterdam'}):'—';
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam'}).format(new Date());
const button=(key,label,id='',primary=false)=>`<button type="button" class="${primary?'offers-primary':'pc-btn'}" data-control-action="${key}" data-control-id="${h(id)}">${h(label)}</button>`;
const tab=(id,label=id)=>`<button type="button" class="pc-btn" data-project-tab="${id}">${h(label)}</button>`;
const header=(title,desc,actions='')=>`<header><div><h2>${h(title)}</h2>${desc?'<p>'+h(desc)+'</p>':''}</div><div class="pc-actions">${actions}</div></header>`;
const metric=(label,value,note='',tone='')=>`<div class="pc-metric ${tone}"><span>${h(label)}</span><strong>${h(value)}</strong>${note?'<small class="'+(String(note).includes('-')?'pj-loss':'')+'">'+h(note)+'</small>':''}</div>`;
const empty=text=>`<p class="pc-help">${h(text)}</p>`;
const list=(rows,cls='')=>rows?.length?`<ul class="${cls}">${rows.map(text=>'<li>'+h(text)+'</li>').join('')}</ul>`:'';
const meter=(label,v,color='')=>`<div class="pc-meter"><div><span>${h(label)}</span><b>${pct(v)}</b></div><div class="pd-bar ${color}"><span style="width:${Number.isFinite(v)?Math.max(0,Math.min(v,100)):0}%"></span></div></div>`;
const table=(labels,rows,foot='',cls='')=>`<div class="pd-table-scroll pc-table ${cls}" tabindex="0"><table><thead><tr>${labels.map(label=>'<th scope="col">'+h(label)+'</th>').join('')}</tr></thead><tbody>${rows.join('')}</tbody>${foot?'<tfoot>'+foot+'</tfoot>':''}</table></div>`;
const row=values=>'<tr>'+values.map((v,i)=>i?'<td>'+v+'</td>':'<th scope="row">'+v+'</th>').join('')+'</tr>';
const allowed=(data,key)=>data.projectRights?!!data.projectRights[key]:true;
export const showForecast=d=>!!(d.control||d.forecast)&&(!d.projectRights||['control','close','approve','results','margins','budget','purchase'].some(key=>d.projectRights[key]));
const active=data=>!!data.projectRights?.control&&!data.control?.closedAt;
function statusLine(data,f,compact=false){
  const c=data.control||{},status=c.closedAt?'Financieel afgesloten':c.technicalAt||data.job.projectStatus==='Afgerond'?'Technisch gereed':f.status||'In uitvoering';
  const last=f.lastReliable??c.lastReliable;
  const facts=[allowed(data,'results')&&metric(c.closedAt?'Projectwinst':'Verwachte winst',money(f.result),
      allowed(data,'budget')?'Begroot '+money(f.startResult):'',f.result<0?'pc-negative':'pc-focus'),
    allowed(data,'margins')&&metric('Marge',pct(f.margin),allowed(data,'budget')?'Begroot '+pct(f.startMargin):'',f.margin<0?'pc-negative':''),
    !compact&&allowed(data,'results')&&allowed(data,'budget')&&metric('Verschil met begroting',signed(f.resultDelta,money),
      allowed(data,'margins')&&f.marginDelta!=null?signed(f.marginDelta,n=>num(n,' procentpunt')):'',f.resultDelta<0?'pc-negative':''),
    allowed(data,'sale')&&metric('Verwachte omzet',money(f.projectTotal),c.baseline?.contractCents!=null?'Begroot '+money(c.baseline.contractCents):'Aanneemsom + akkoord meerwerk'),
    allowed(data,'budget')&&allowed(data,'purchase')&&allowed(data,'hourly')&&metric('Verwachte eindkosten',money(f.forecastCost),'Begroot '+money(f.startBudget))].filter(Boolean);
  return `<section class="pd-card pc-overview">
    ${header(compact?'Projectresultaat':'Prognose bij oplevering',
      compact?'Prognose bij oplevering · excl. btw':[status,f.ownerName?'Projectleider '+f.ownerName:'',f.updatedAt?'Bijgewerkt '+date(f.updatedAt):''].filter(Boolean).join(' · '),
      compact?'':button('refresh','Vernieuwen'))}
    ${facts.length?'<div class="pc-metrics">'+facts.join('')+'</div>':''}
    ${f.complete===false?`<div class="pc-notice" role="status"><strong>Onvolledige prognose</strong>
      ${list(f.missing)}${compact?tab('Prognose',c.baseline?'Raming invoeren':'Startbegroting bekijken'):''}
      ${last&&[allowed(data,'results')&&last.result!=null,allowed(data,'margins')&&last.margin!=null].some(Boolean)?'<p>Laatste betrouwbare stand op '+date(last.at)+' · '+[allowed(data,'results')&&money(last.result),allowed(data,'margins')&&pct(last.margin)].filter(Boolean).join(' · ')+'</p>':''}</div>`:''}
    ${f.risks?.some(r=>r.key!=='incomplete')?`<ul class="pc-risks">${f.risks.filter(r=>r.key!=='incomplete').map(r=>`<li class="${r.severity==='critical'?'pc-critical':''}"><strong>${h(r.label)}</strong> ${h(r.action)}</li>`).join('')}</ul>`:''}
    ${!compact&&f.nextAction?'<p class="pc-next"><b>Volgende actie</b> '+h(f.nextAction)+'</p>':''}
    </section>`;
}
function budget(data,f){
  const rights=data.projectRights;
  const showHours=allowed(data,'hours')&&allowed(data,'budget');
  const fullCosts=allowed(data,'hourly')&&allowed(data,'purchase');
  const components=(f.components||[]).filter(r=>!rights||
    (r.name==='Uren'?rights.hourly&&rights.hours:rights.purchase));
  const values=r=>row([h(r.name),money(r.budget),money(r.actual),money(r.ordered),money(r.remaining),money(r.forecast)]);
  return `<section class="pd-card">
    ${header('Voortgang en kosten','De raming bevat alleen werk dat nog niet geboekt of besteld is. Bedragen zijn exclusief btw.')}
    <div class="pc-meters">${meter('Uitgevoerd werk',f.progress,'pc-teal')}${showHours?meter('Uren verbruikt',f.usage,f.usage>100?'over':''):''}</div>
    ${showHours?`<p class="pc-help">${num(f.actualHours,' uur')} gewerkt · ${num(f.budgetHours,' uur')} begroot · ${num(f.remainingHours,' uur')} resterend in de raming</p>`:''}
    ${components.length&&allowed(data,'budget')?table(['Onderdeel','Begroot','Geboekt','Open orders','Nog nodig','Eindkosten'],
      components.map(values),fullCosts?row(['Totaal',money(f.totalBudget),allowed(data,'hours')?money(f.actualCost):'—',money(f.orderedCost),money(f.remainingCost),money(f.forecastCost)]):''):''}
    </section>`;
}
function work(data){
  const c=data.control||{},base=c.baseline,pending=c.pendingBaseline,estimate=c.estimate,edit=active(data);
  const owners=c.owners||[],ownerName=b=>owners.find(o=>o.id===b.ownerId)?.name||b.ownerName||'—';
  const hours=allowed(data,'budget'),rate=allowed(data,'hourly'),purchase=allowed(data,'purchase');
  const planningLimit=base&&Math.min(c.approvedMinutes??base.minutes,Math.floor(base.minutes*(c.planningPercent??100)/100));
  const details=b=>[ ['Projectleider',ownerName(b)],['Calculatievariant',b.variant||'—'],['Algemene kosten',b.overhead||'—'],
    ['Uren',num(b.minutes==null?null:b.minutes/60,' u')],allowed(data,'sale')&&['Opdrachtbedrag',money(b.contractCents)],
    rate&&['Arbeid',money(b.laborCents)],purchase&&['Materiaal',money(b.materialCents)],purchase&&['Overige kosten',money(b.otherCents)] ].filter(Boolean);
  const renderBase=b=>{
    const rows=details(b);
    if(rate&&purchase&&[b.laborCents,b.materialCents,b.otherCents].every(Number.isFinite)){
      const cost=b.laborCents+b.materialCents+b.otherCents;
      rows.push(['Begrote kosten',money(cost)]);
      if(allowed(data,'results')&&b.contractCents!=null){
        const result=b.contractCents-cost;
        rows.push(['Begrote winst',money(result)+(allowed(data,'margins')&&b.contractCents?' · '+pct(100*result/b.contractCents):''),result<0]);
      }
    }
    return `<dl class="pc-facts">${rows.map(([k,v,loss])=>'<div><dt>'+h(k)+'</dt><dd class="'+(loss?'pj-loss':'')+'">'+h(v)+'</dd></div>').join('')}</dl>`;
  };
  const baseline=`<section class="pd-card">${header('Startbegroting',base?'Vastgelegd door '+base.actor+' · '+date(base.at):'Controleer de order en calculatie voordat het werk begint.',
    edit&&!pending?button('baseline',base?'Wijziging voorstellen':'Begroting vastleggen','',!base):'')}
    ${base?renderBase(base):empty('De begroting is nog niet vastgelegd.')}
    ${base&&c.original&&base.at!==c.original.at?'<details><summary>Oorspronkelijke begroting</summary>'+renderBase(c.original)+'</details>':''}
    ${base&&!c.closedAt?`<div class="pc-planning"><span>Maximaal in te plannen <b>${num(planningLimit/60,' uur')}</b>. ${c.planningPercent>100?'Boven '+num(base.minutes/60,' uur')+' is goedkeuring nodig. ':''}Bedrijfsgrens ${pct(c.planningPercent)} (${num(Math.floor(base.minutes*c.planningPercent/100)/60,' uur')}).</span>
      ${data.projectRights?.approve?'<div class="pc-actions">'+(base.minutes&&c.planningPercent>100?button('planning','Extra inzet goedkeuren'):'')+(c.approvedMinutes!=null?button('reset-planning','Intrekken'):'')+'</div>':''}</div>`:''}
    ${pending?`<div class="pc-notice"><strong>Voorstel ter goedkeuring</strong><p>${h(pending.actor)} · ${h(pending.reason)}</p>${renderBase(pending)}
      ${data.projectRights?.approve&&!c.closedAt?'<div class="pc-actions">'+button('reject','Afwijzen')+button('approve','Goedkeuren','',true)+'</div>':''}</div>`:''}
    </section>`;
  const posts=data.forecast?.posts||estimate?.posts||[];
  return `${baseline}
    <section class="pd-card">${header('Raming resterend werk',estimate?'Resterend werk bijgewerkt door '+estimate.actor+' · '+date(estimate.at):'Resterend werk bestaat uit de nog benodigde uren, materialen en overige kosten.',
    edit&&base?button('estimate','Uitgebreid per werkpost'):'')}
    ${edit&&base?inlineEstimate(base,posts,estimate):''}
    ${posts.length?table(['Werkpost','Uitgevoerd','Gewicht',...(hours?['Resterend']:[]),...(rate?['Uurtarief']:[]),...(purchase?['Materiaal','Overig']:[])],
      posts.map(p=>row([h(p.name),h(num(p.done)+' / '+num(p.quantity)+' '+p.unit),num(p.weight??1),...(hours?[num(p.minutes==null?null:p.minutes/60,' u')]:[]),...(rate?[money(p.rate)]:[]),...(purchase?[money(p.materialCents),money(p.otherCents)]:[])]))):empty(base?'Resterend werk is nog niet geraamd.':'Leg eerst de startbegroting vast om het resterende werk te ramen.')}
    ${posts.length?empty('Nieuwe uren en gekoppelde kosten zijn verrekend met de laatste raming.'+(allowed(data,'hours')&&edit?' Koppel uren aan werkposten op het tabblad Uren.':'')):''}
    ${estimate?.note&&rate&&purchase?'<p class="pc-help">'+h(estimate.note)+'</p>':''}</section>`;
}
function inlineEstimate(base,posts,estimate){
  const p=posts[0];
  if(posts.length>1||p&&(p.quantity!==100||p.unit!=='%'))return empty('Deze raming bevat werkposten met eigen hoeveelheden of tarieven. Werk ze afzonderlijk bij via Uitgebreid per werkpost.');
  const rate=p?.rate??(base.minutes&&base.laborCents?Math.round(base.laborCents*60/base.minutes):null);
  return `<form class="pj-estimate" data-control-form="quick">
    ${field('Nog nodig aan uren (u)','hours',asHours(p?.minutes),'required placeholder="8:30 of 8,5"')}
    ${numeric('Nog nodig aan materiaal (€)','materialCents',amount(p?.materialCents))}
    ${numeric('Overige kosten (€)','otherCents',amount(p?.otherCents))}
    ${numeric('Voortgang (%)','done',asText(p?.done))}
    ${numeric('Kostprijs per uur (€)','rate',amount(rate))}
    <button class="offers-primary" type="submit">Raming opslaan</button>
    <p class="pc-help">Controleer de kostprijs per uur. Vul alleen nog niet geboekte of bestelde kosten in, excl. btw.</p>
    <p data-control-error role="alert"></p></form>`;
}
function purchases(data){
  const c=data.control||{},edit=active(data),costs=c.costs||[];
  const items=costs.map(entry=>{
    const ref=costs.find(o=>o.id===entry.orderId);
    return row([h(entry.reference)+'<small>'+date(entry.day)+'</small>',
      (entry.type==='order'?'Bestelling':'Factuur')+(ref?'<small>Bij '+h(ref.reference)+'</small>':''),
      h(entry.description)+'<small>'+(entry.kind==='material'?'Materiaal':'Overig')+(entry.post?' · '+h(entry.post):'')+'</small>',
      money(entry.cents),entry.voided?'Vervallen':entry.type==='order'?money(entry.openCents):'Geboekt',
      !entry.voided&&edit?button('void','Laten vervallen',entry.id):'']);
  });
  return `<section class="pd-card">${header('Inkoop en overige kosten','Koppel leveranciersfacturen aan de bestelling. Alleen het open deel telt nog als verplichting.',
    edit?button('order','Bestelling toevoegen')+button('invoice','Inkoopfactuur boeken','',true):'')}
    ${items.length?table(['Referentie','Soort','Omschrijving','Bedrag','Openstaand',''],items,'','pc-orders'):empty('Nog geen inkopen geboekt. Open bestellingen tellen mee als verwachte kosten, geboekte inkoopfacturen als werkelijke kosten.')}</section>`;
}
function closing(data,f){
  const c=data.control||{},blocked=c.closeBlockers||f.closeBlockers||[],rights=data.projectRights;
  const results=allowed(data,'results'),margins=allowed(data,'margins');
  const comparison=c.closedAt&&c.closedForecast&&(results||margins)?table(
    ['Stand',...(results?['Winst']:[]),...(margins?['Marge']:[])],
    [allowed(data,'budget')&&['Begroting',{result:f.startResult,margin:f.startMargin}],
      c.previousForecast&&['Vorige prognose',c.previousForecast],['Bij afsluiting',c.closedForecast]]
      .filter(Boolean).map(([label,stand])=>row([label,...(results?[money(stand.result)]:[]),...(margins?[pct(stand.margin)]:[])]))):'';
  const actions=c.closedAt?(rights?.close?button('reopen','Financieel heropenen'):''):
      rights?.close&&!blocked.length?button('close','Financieel afsluiten','',true):'';
  return `<section class="pd-card">${header('Eindcontrole',c.closedAt?'Financieel afgesloten op '+date(c.closedAt):'Controleer alle kosten, facturen en meerwerkafspraken vóór de financiële afsluiting.',actions)}
    <div class="pc-steps">
      <span class="${c.technicalAt||data.job.projectStatus==='Afgerond'?'good':''}">${c.technicalAt||data.job.projectStatus==='Afgerond'?'Technisch gereed':'Werk nog niet gereed'}</span>
      <span class="${c.closedAt?'good':''}">${c.closedAt?'Financieel afgesloten':'Financieel open'}</span>
      ${allowed(data,'sale')?'<span class="'+(f.paid?'good':'')+'">'+(f.paid?'Volledig betaald':'Betaling niet afgerond')+'</span>':''}
    </div>
    <ul class="pj-checks">${[
      [c.technicalAt||data.job.projectStatus==='Afgerond','Werk technisch gereed','Meld het uitgevoerde werk gereed op locatie.'],
      allowed(data,'sale')&&[f.pendingCount===0&&f.unlinkedCount===0,'Meerwerk afgesloten','Bevestig of laat regels vervallen en koppel de facturen.'],
      allowed(data,'sale')&&[f.outstanding===0,'Alles gefactureerd','Controleer de eindfactuur en eventuele creditnota’s.'],
      allowed(data,'sale')&&[f.outstanding===0&&f.unpaid===0,'Betalingen ontvangen','Werk de ontvangen bedragen bij onder Facturatie.']
    ].filter(Boolean).map(([ok,label,help])=>`<li class="${ok?'done':''}"><span>${ok?'✓':'○'}</span><div><b>${label}</b><small>${help}</small></div></li>`).join('')}</ul>
    ${comparison}
    ${blocked.length&&!c.closedAt?list(blocked,'pc-blockers'):''}
    <div class="pc-actions">${!c.closedAt&&data.job.projectStatus!=='Afgerond'&&rights?.complete?'<button type="button" class="pc-btn" data-project-status-change="Afgerond">Technisch gereed melden</button>':''}
      ${tab('Meerwerk')}${allowed(data,'sale')?tab('Facturatie'):''}</div></section>`;
}
function weeks(data){
  const rows=data.control?.weeks||[],results=allowed(data,'results'),margins=allowed(data,'margins');
  if(!showForecast(data))return '';
  if(!rows.length)return '<section class="pd-card"><h2>Weekstanden</h2>'+empty('Na de eerste vastlegging zie je hier de laatste stand van iedere week.')+'</section>';
  const ordered=[...rows].sort((a,b)=>new Date(b.at)-new Date(a.at));
  const render=stands=>table(['Stand op','Voortgang',...(results?['Winst']:[]),...(margins?['Marge']:[])],
    stands.map(w=>row([date(w.at),pct(w.progress),...(results?[money(w.result)]:[]),...(margins?[pct(w.margin)]:[])])));
  return `<section class="pd-card">${header('Weekstanden','Laatste stand van iedere week.')}
    ${render(ordered.slice(0,6))}
    ${rows.length>6?'<details><summary>Oudere weekstanden ('+(rows.length-6)+')</summary>'+render(ordered.slice(6))+'</details>':''}</section>`;
}
export function controlPage(data,f,overview=false){
  const c=data.control||{};
  const sale=allowed(data,'sale'),budgetAccess=allowed(data,'budget');
  const showWork=budgetAccess&&!!data.control;
  const billing=sale?`<section class="pd-card">${header('Opdracht en facturatie')}
    ${progress(f.invoicePercent,'green')}<small>${pct(f.invoicePercent)} gefactureerd van ${money(f.projectTotal)}</small>
    <dl class="pj-bills">${[['Aanneemsom',c.baseline?.contractCents??data.job.acceptedCents],['Akkoord meer- en minderwerk',f.extraSale],
      ['Gefactureerd',f.invoiced],['Nog te factureren',f.outstanding],['Nog te ontvangen',f.unpaid]].map(([label,v])=>`<div><dt>${label}</dt><dd>${money(v)}</dd></div>`).join('')}</dl>
    <div class="pc-actions">${tab('Meerwerk')+tab('Facturatie')}</div></section>`:'';
  const heading=showForecast(data)?statusLine(data,f,overview):'';
  if(overview){
    const step=nextStep(data.job,f);
    const target=step.tab==='Prognose'&&!showForecast(data)||['Uren','Afspraken'].includes(step.tab)&&!allowed(data,'hours')?'Projectinfo':step.tab;
    const appointments=data.hours?.appointments||[];
    const now=new Date(),day=today(),time=now.toLocaleTimeString('nl-NL',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Amsterdam'});
    const upcoming=appointments.filter(r=>!r.removed&&(r.day>day||r.day===day&&(!r.ends||r.ends>time)))
      .sort((a,b)=>(a.day+(a.starts||'')).localeCompare(b.day+(b.starts||''))).slice(0,2);
    const agenda=allowed(data,'hours')?`<section class="pd-card">${header('Komende afspraken','',tab('Afspraken','Alle '+appointments.length))}
      ${upcoming.map(r=>`<div class="pj-appointment"><time>${date(r.day)}</time><div><b>${h(r.worker||'—')}</b><small>${r.starts?h(r.starts)+' – '+h(r.ends||'—'):'Tijd nog niet ingevuld'}</small></div>${badge(appointmentStatus(r))}</div>`).join('')||empty('Er staan geen komende afspraken in Uren.')}</section>`:'';
    const action=`<section class="pd-card pj-action"><small>Volgende actie</small><h2>${h(step.title)}</h2>${step.note?'<p>'+h(step.note)+'</p>':''}
      <button type="button" class="offers-primary" data-project-tab="${target}">Naar ${target.toLowerCase()}</button></section>`;
    return `<div class="pj-columns"><div class="pc-stack">${heading}${budgetAccess?budget(data,f):''}${weeks(data)}
      ${!heading&&!budgetAccess?'<section class="pd-card"><h2>Projectgegevens</h2>'+empty('Bekijk het werkadres en de projectgegevens via Projectinfo.')+tab('Projectinfo')+'</section>':''}</div>
      <aside class="pc-stack">${action}${billing}${agenda}</aside></div>`;
  }
  if(!showForecast(data))return empty('De prognose is voor dit project niet beschikbaar.');
  return `<div class="pc-stack pj-columns"><div class="pc-stack">${showWork?work(data):''}${allowed(data,'purchase')?purchases(data):''}${heading}</div>
    <aside>${closing(data,f)}</aside></div>
    <dialog class="pc-modal" data-control-dialog aria-labelledby="pc-dialog-title"></dialog>`;
}

const field=(label,name,value='',attributes='required maxlength="180"')=>
  `<label>${h(label)}<input name="${name}" value="${h(value)}" ${attributes}></label>`;
const numeric=(label,key,value)=>field(label,key,value,'inputmode="decimal" required maxlength="16"');
const options=(items,selected)=>items.map(([id,text])=>`<option value="${h(id)}"${id===selected?' selected':''}>${h(text)}</option>`).join('');
const choose=(label,key,items,selected='',req=true)=>`<label>${h(label)}<select name="${key}" ${req?'required':''}>${options(items,selected)}</select></label>`;
const check=(label,key,yes=false,req=false)=>`<label class="pc-check"><input type="checkbox" name="${key}"${yes?' checked':''}${req?' required':''}>${h(label)}</label>`;
const reason=()=>field('Reden','reason','','required maxlength="500"');
const ownerOptions=c=>(c?.owners||[]).map(o=>[o.id,o.name]);
const split=markup=>'<div class="pc-fields">'+markup+'</div>';
const works=c=>(c.estimate?.posts||[]).map(p=>[p.name,p.name]);
const postRow=(p={})=>`<fieldset data-control-post><legend>Werkpost</legend>
  <div class="pc-post">${field('Werkzaamheden','name',p.name,'required maxlength="100"')}${field('Eenheid','unit',p.unit,'required maxlength="24" placeholder="m² of stuks"')}
  ${numeric('Hoeveelheid','quantity',asText(p.quantity))}${numeric('Uitgevoerd','done',asText(p.done??0))}${field('Gewicht','weight',p.weight??1,'type="number" min="1" max="100" required')}</div>
  <div class="pc-post-costs">${field('Resterende uren','hours',asHours(p.minutes),'required placeholder="8:30 of 8,5"')}${numeric('Tarief per uur (€)','rate',amount(p.rate))}
  ${numeric('Materiaal (€)','materialCents',amount(p.materialCents))}${numeric('Overig (€)','otherCents',amount(p.otherCents))}</div>
  <div class="pc-actions">${button('remove-post','Werkpost verwijderen')}</div></fieldset>`;

export function controlForm(data,key,id=''){
  const c=data.control,base=c.baseline,calc=data.calculation,estimate=c.estimate;
  let title='',content='',save='Opslaan';
  if(key==='baseline'){
    title=base?'Begrotingswijziging voorstellen':'Begroting vastleggen';
    content=empty('Controleer de vooringevulde bedragen met de opdracht. Gebruik kostprijzen exclusief btw. De oorspronkelijke begroting blijft bewaard.')+
      split(choose('Projectleider','ownerId',[['','Kies een projectleider'],...ownerOptions(c)],base?.ownerId)+
      field('Calculatievariant of referentie','variant',base?.variant??(calc?.variantId!=null?'Variant '+calc.variantId:''))+
      numeric('Aanneemsom (€)','contractCents',amount(base?.contractCents??data.job.acceptedCents))+
      field('Begrote uren','hours',asHours(base?.minutes??data.job.minutes),'required placeholder="8:30 of 8,5"')+
      numeric('Arbeidskosten (€)','laborCents',amount(base?.laborCents??calc?.laborCents))+
      numeric('Materiaalkosten (€)','materialCents',amount(base?.materialCents??calc?.materialDetails?.totalCents??calc?.materialCents))+
      numeric('Overige kosten (€)','otherCents',amount(base?.otherCents??calc?.otherCents))+
      field('Inbegrepen algemene kosten','overhead',base?.overhead??'','required maxlength="300"'))+(base?reason():'');
    save=base?'Voorleggen ter goedkeuring':'Begroting vastleggen';
  }else if(key==='approve'||key==='reject'){
    title=key==='approve'?'Begroting goedkeuren':'Begroting afwijzen';
    content=empty(c.pendingBaseline?.reason)+reason();save=title;
  }else if(key==='estimate'){
    title='Resterend werk ramen';
    content=empty('Geef aan hoeveel er klaar is. Vul alleen nog uit te voeren uren en nog niet geboekte of bestelde kosten in, exclusief btw. Geef afgeronde posten nul resterende kosten en uren.')+
      empty('Met gewicht 2 telt een werkpost dubbel mee ten opzichte van gewicht 1. Vul uren in als 8:30 of 8,5.')+
      '<div data-control-posts>'+((data.forecast?.posts||estimate?.posts||[]).map(postRow).join('')||postRow())+'</div>'+
      button('add-post','+ Werkpost toevoegen')+
      '<label>Toelichting<textarea name="note" rows="2" maxlength="1000">'+h(estimate?.note)+'</textarea></label>';
    save='Raming opslaan';
  }else if(key==='order'||key==='invoice'){
    const invoice=key==='invoice';
    title=invoice?'Inkoopfactuur boeken':'Bestelling toevoegen';
    const orders=(c.costs||[]).filter(cost=>cost.type==='order'&&!cost.voided);
    content=empty('Bedragen exclusief btw. Koppel een factuur aan de bijbehorende bestelling, zodat de kosten één keer meetellen.')+
      (invoice?choose('Bij bestelling','orderId',[['','Geen gekoppelde bestelling'],...orders.map(o=>[o.id,o.reference+' · '+o.description+' · open '+money(o.openCents)])],'',false):'')+
      split(choose('Kostensoort','kind',[['material','Materiaal'],['other','Overige kosten']])+
        field(invoice?'Factuurnummer':'Bestelnummer','reference','','required maxlength="100"')+
        field('Datum','day',today(),'type="date" required')+numeric('Bedrag (€)','cents',''))+
      field('Omschrijving','description','','required maxlength="250"')+
      (works(c).length?choose('Werkpost','post',[['','Geen koppeling'],...works(c)],'',false)+check('Dit bedrag zit al in de resterende raming. Trek het daarvan af.','consume'):'');
    save=title;
  }else if(key==='void'){
    const entry=c.costs.find(e=>e.id===id);
    title='Boeking laten vervallen';
    content=empty(entry.reference+' · '+entry.description+' · '+money(entry.cents))+reason();save='Laten vervallen';
  }else if(key==='link-hours'){
    title='Uren aan werkpost koppelen';
    content=choose('Werkpost','post',[['','Automatisch verrekenen'],...works(c)],data.hours?.records.find(r=>r.id===id)?.post,false);
  }else if(key==='planning'||key==='reset-planning'){
    title=key==='planning'?'Extra inzet goedkeuren':'Extra inzet intrekken';
    content=empty('Begrote inzet '+asHours(base.minutes)+' uur. Het bedrijfsmaximum is '+pct(c.planningPercent)+'.')+
      (key==='planning'?field('Maximale totale inzet in uren','approvedHours',asHours(c.approvedMinutes),'required placeholder="112:30 of 112,5"'):'')+reason();save=title;
  }else if(key==='close'){
    title='Financieel afsluiten';
    content=empty('Daarna kun je alleen betalingen bijwerken. Voor andere wijzigingen is heropening met een reden nodig.')+
      check('Alle uren, leveranciersfacturen en open bestellingen zijn gecontroleerd.','costsChecked',false,true)+
      check('Meerwerk, creditnota’s en eindfacturen zijn gecontroleerd.','reviewed',false,true);
    save=title;
  }else if(key==='reopen'){
    title='Project financieel heropenen';content=reason();save='Heropenen';
  }else throw Error('Onbekende projectactie.');
  return `<form data-control-form="${key}" data-control-id="${h(id)}">
    <header><div><h2 id="pc-dialog-title">${title}</h2><p>${h(data.job.name)}</p></div><button type="button" class="offers-dismiss" data-control-action="cancel" aria-label="Sluiten">×</button></header>
    <div class="pc-body">${content}</div><p data-control-error role="alert"></p>
    <footer>${button('cancel','Annuleren')}<button class="offers-primary" type="submit">${save}</button></footer></form>`;
}

// Geldbedragen gaan als gehele centen naar de server. Onduidelijke
// duizendtallen zijn bewust ongeldig, zodat 1.200 niet als 1,20 wordt geboekt.
export function decimal(value,scale=2,signed=false){
  const text=String(value??'').trim();
  if(!new RegExp('^'+(signed?'-?':'')+'[0-9]+(?:[.,][0-9]{1,'+scale+'})?$').test(text))
    throw Error('Vul een geldig getal in zonder scheidingsteken voor duizendtallen.');
  const result=Number(text.replace(',','.'));
  if(!Number.isSafeInteger(Math.round(result*10**scale)))throw Error('Het getal is te groot.');
  return result;
}
export const asCents=(value,signed=false)=>Math.round(decimal(value,2,signed)*100);
export function asMinutes(value){
  const text=String(value??'').trim();
  if(/^\d{1,8}:[0-5]\d$/.test(text)){
    const [hours,minutes]=text.split(':').map(Number);return hours*60+minutes;
  }
  return Math.round(decimal(text)*60);
}
function payload(form,data){
  const el=k=>form.elements.namedItem(k),s=k=>el(k)?.value.trim()||'';
  const key=form.dataset.controlForm,id=form.dataset.controlId;
  const number=(node,read)=>{try{return read(node.value);}catch(e){node.focus();throw Error((node.closest('label')?.firstChild?.textContent?.trim()||'Waarde')+' · '+e.message);}};
  const cents=k=>number(el(k),asCents);
  const reason=s('reason');
  switch(key){
    case 'baseline':return {action:'projectBaselineSave',ownerId:s('ownerId'),variant:s('variant'),overhead:s('overhead'),contractCents:cents('contractCents'),
      minutes:number(el('hours'),asMinutes),laborCents:cents('laborCents'),materialCents:cents('materialCents'),otherCents:cents('otherCents'),reason};
    case 'approve':case 'reject':return {action:'projectBaselineReview',approve:key==='approve',reason};
    case 'quick':{
      const prior=data.forecast?.posts||data.control.estimate?.posts||[],p=prior[0];
      if(prior.length>1||p&&(p.quantity!==100||p.unit!=='%'))throw Error('Werk de raming per werkpost bij.');
      const done=number(el('done'),decimal),minutes=number(el('hours'),asMinutes),rate=cents('rate');
      if(done>100)throw Error('De voortgang mag maximaal 100% zijn.');
      if(minutes&&!rate)throw Error('Vul de kostprijs per uur in.');
      return {action:'projectEstimateSave',note:data.control.estimate?.note||'',posts:[{
        name:p?.name||'Resterend werk',unit:'%',quantity:100,done,weight:p?.weight||1,minutes,rate,
        materialCents:cents('materialCents'),otherCents:cents('otherCents')}]};
    }
    case 'estimate':{
      const posts=[...form.querySelectorAll('[data-control-post]')].map(fieldset=>{
        const pick=k=>fieldset.querySelector('[name="'+k+'"]');
        const read=(k,fn)=>number(pick(k),fn);
        const quantity=read('quantity',v=>decimal(v,4)),done=read('done',v=>decimal(v,4));
        if(quantity<=0)throw Error('Vul per werkpost een hoeveelheid groter dan nul in.');
        return {name:pick('name').value.trim(),unit:pick('unit').value.trim(),quantity,done,weight:read('weight',decimal),
          minutes:read('hours',asMinutes),rate:read('rate',asCents),materialCents:read('materialCents',asCents),otherCents:read('otherCents',asCents)};
      });
      return {action:'projectEstimateSave',posts,note:s('note')};
    }
    case 'order':case 'invoice':{
      const consume=!!el('consume')?.checked;
      if(consume&&!s('post'))throw Error('Kies de werkpost waarvan deze boeking afgaat.');
      return {action:'projectCostSave',id,kind:s('kind'),type:key,description:s('description'),reference:s('reference'),cents:number(el('cents'),value=>asCents(value,key==='invoice')),
        day:s('day'),orderId:s('orderId'),post:s('post'),consume};
    }
    case 'void':return {action:'projectCostVoid',id,reason};
    case 'link-hours':return {action:'projectHoursLink',recordId:id,post:s('post')};
    case 'planning':case 'reset-planning':return {action:'projectPlanningApprove',approvedMinutes:key==='planning'?number(el('approvedHours'),asMinutes):null,reason};
    case 'close':return {action:'projectClose',reviewed:el('reviewed').checked&&el('costsChecked').checked};
    case 'reopen':return {action:'projectReopen',reason};
    default:throw Error('Onbekende projectactie.');
  }
}
export function changeControl(el,data){
  const form=el.closest('[data-control-form]');
  if(!form)return;
  if(el.name==='orderId'){
    const order=data.control.costs.find(o=>o.id===el.value);
    const {kind,consume,post}=form.elements;
    if(order)kind.value=order.kind;
    kind.disabled=!!order;
    if(consume){consume.checked=false;consume.disabled=!!order;}
    if(post){post.value=order?.post||'';post.disabled=!!order;}
  }
}
export function handleControlClick(workspace,buttonEl){
  if(workspace.busy)return;
  const data=workspace.projectDetail,key=buttonEl.dataset.controlAction;
  if(key==='refresh'){void workspace.showProject(workspace.openProjectId,workspace.projectTab);return;}
  const dialog=workspace.shadowRoot.querySelector('[data-control-dialog]');
  if(!dialog)return;
  if(key==='cancel'){dialog.close();return;}
  if(key==='add-post'){
    const list=dialog.querySelector('[data-control-posts]');
    list.insertAdjacentHTML('beforeend',postRow());list.lastElementChild.querySelector('input').focus();return;
  }
  if(key==='remove-post'){
    const post=buttonEl.closest('[data-control-post]');
    if(post.parentElement.children.length<2){dialog.querySelector('[data-control-error]').textContent='Er moet minimaal één werkpost blijven.';return;}
    post.remove();dialog.querySelector('[data-control-error]').textContent='';return;
  }
  dialog.innerHTML=controlForm(data,key,['order','invoice'].includes(key)?crypto.randomUUID():buttonEl.dataset.controlId);
  dialog.oncancel=e=>{if(workspace.busy)e.preventDefault();};
  dialog.showModal();
}
export async function saveControl(workspace,form){
  const data=workspace.projectDetail;
  if(workspace.busy||!data?.control)return;
  const error=form.querySelector('[data-control-error]'),submit=form.querySelector('button[type="submit"]');
  error.textContent='';
  const job=data.job;
  workspace.busy=true;submit.disabled=true;
  try{
    const body={...payload(form,data),job:job.id,company:job.company,controlRevision:data.control.revision};
    const updated=await workspace.api('steel/action',body);
    if(workspace.openProjectId!==String(job.id))return;
    form.closest('dialog')?.close();
    workspace.projectDetail=updated;
    const project=workspace.projectRows.find(row=>row.id===job.id);
    if(project)Object.assign(project,updated.job);
    workspace.renderProjectDetail();
    const status=workspace.shadowRoot.querySelector('[data-control-notice]');
    if(status){status.textContent='Projectbewaking bijgewerkt.';status.focus({preventScroll:true});}
  }catch(e){error.textContent=e.message||'Opslaan is niet gelukt.';}
  finally{workspace.busy=false;submit.disabled=false;}
}
export function hoursRows(data){
  const job=data.job,hrs=data.hours,canLink=active(data)&&data.control?.estimate?.posts?.length;
  const hourly=allowed(data,'hourly');
  const records=hrs?.records||[],base=data.control?.baseline,percent=data.control?.planningPercent;
  const minutes=allowed(data,'budget')?base?.minutes??job.minutes:null;
  const max=minutes!=null&&percent?Math.floor(minutes*percent/100):null;
  const used=hrs?.minutes,usage=minutes>0&&used!=null?used/minutes*100:null;
  const info=minutes!=null?metric('Begroot',num(minutes/60,' u'))+metric('Nog beschikbaar',num(used!=null?(minutes-used)/60:null,' u'),
    max!=null?'Tot '+num(max/60,' u')+(base&&max>minutes?' met goedkeuring':' volgens bedrijfsgrens'):''):'';
  const link=data.canHours?'<a class="offers-primary" href="/uren/?tab=planning&amp;project='+encodeURIComponent(job.id)+'">Open project in Uren</a>':'';

  const items=records.map(r=>row([date(r.work_day),h(r.worker||'—'),num(r.minutes/60,' u'),
    ...(hourly?[money(r.rate),money(r.rate==null?null:Math.round(r.minutes*r.rate/60))]:[]),h(r.post||'—'),
    ...(canLink?[button('link-hours',r.post?'Wijzigen':'Werkpost kiezen',r.id)]:[])]));
  return `<section class="pd-card">${header('Uren van dit project','',records.length?link:'')}
    <div class="pc-metrics">${metric('Geregistreerd',num(used==null?null:used/60,' u'))}${info}</div>
    ${minutes!=null?meter('Verbruikt',usage,usage>100?'over':''):''}
    ${canLink?empty('Nieuwe uren gaan af van de resterende raming. Zonder koppeling worden de werkposten op volgorde verrekend.'):''}
    ${items.length?table(['Werkdag','Medewerker','Uren',...(hourly?['Uurtarief','Kosten']:[]),'Werkpost',...(canLink?['']:[])],items,'','pc-orders'):'<div class="pj-empty"><b>Nog geen afgeronde urenregistraties voor dit project.</b><p>Na het uitklokken verschijnen hier de medewerker, werkdag en gewerkte uren.</p>'+link+'</div>'}
    <dialog class="pc-modal" data-control-dialog aria-labelledby="pc-dialog-title"></dialog></section>`;
}

export const controlStyles=`
.project-detail{--pc-ink:#172538;--pc-line:#dfe5ec;--pc-muted:#526173;--pc-sea:#08755d;--pc-blue:#1f4fd8}
.project-detail [data-control-notice]:empty{display:none}
.project-detail [data-control-notice]:not(:empty){background:#e5f6ef;color:#135944;padding:12px 16px;border-radius:8px;margin-bottom:16px}
.project-detail [data-control-notice][role=alert]:not(:empty){background:#feecec;color:#922216}
.pc-stack{display:grid;grid-template-columns:minmax(0,1fr);gap:18px}
.pc-stack .pd-card header,.pc-actions,.pc-steps,.pc-modal header,.pc-modal footer{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.pc-stack .pd-card header,.pc-modal header{justify-content:space-between}
.pc-stack .pd-card header{margin-bottom:16px}
.project-detail .pc-btn,.project-detail .pc-stack .offers-primary,.pc-modal .offers-primary{min-height:40px;padding:8px 13px;font:600 13px/1.35 Inter,system-ui,sans-serif;cursor:pointer;border-radius:8px}
.project-detail .pc-btn{background:white;color:var(--pc-ink);border:1px solid #cbd4df}
.project-detail .pc-btn:hover{color:var(--pc-blue);border-color:#b4c6ee;background:#f3f6fe}
.pc-stack .pd-card :is(h2,h3,p,strong,td,th,dd,small),.pc-modal :is(p,label){overflow-wrap:anywhere}
.pc-stack .pd-card header p,.project-detail .pc-help,.pc-modal header p,.pc-body>p{font-size:13px;color:var(--pc-muted);line-height:1.55}
.pc-stack .pc-help{margin:8px 0}
.pc-metrics,.pc-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:1px;background:var(--pc-line);border:1px solid var(--pc-line);border-radius:9px;overflow:hidden}
.pc-metric,.pc-facts>div{background:white;padding:13px 15px;display:flex;flex-direction:column;gap:5px}
.pc-metric>span,.pc-metric small,.pc-facts dt,.pc-table small{display:block;color:var(--pc-muted);font-size:12px;font-weight:450;line-height:1.5}
.pc-metric>strong{font-size:clamp(18px,1.52vw,25px);line-height:1.25;color:var(--pc-ink);font-variant-numeric:tabular-nums}
.pc-metric.pc-focus{background:#102844}
.pc-focus>span,.pc-focus small{color:#d3dfee}
.pc-focus>strong{color:white}
.pc-metric.pc-negative{background:#fff1ee}
.pc-negative>strong{color:#a1291b}
.pc-meters,.pc-fields,.pc-post-costs,.pc-post{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 20px}
.pc-meter>div:first-child{display:flex;align-items:center;justify-content:space-between;gap:12px}
.pc-meter .pd-bar{margin:7px 0}
.pc-meter .pc-teal span{background:var(--pc-sea)}
.pc-table{margin-top:16px}
.pc-table table{min-width:665px;width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
.pc-table :is(td,th){border-bottom:1px solid var(--pc-line);padding:11px 12px;font-size:13px;background:transparent;color:var(--pc-ink);text-align:right}
.pc-table th:first-child,.pc-orders :is(td:nth-child(2),td:nth-child(3)){text-align:left}
.pc-table thead th{background:#f4f6fa;font-size:12px;font-weight:600;color:var(--pc-muted)}
.pc-table tbody th{font-weight:550}
.pc-table tfoot td,.pc-table tfoot th{font-weight:650;background:#eff4fc}
.pc-facts{grid-template-columns:repeat(4,minmax(0,1fr));margin:0}
.pc-facts dd{margin:0;font-size:14px;font-weight:600}
.pc-notice,.pc-risks li{background:#fff5df;color:#714208;padding:12px 16px;margin:12px 0 0;border-radius:8px;font-size:13px;line-height:1.55}
.pc-notice p,.pc-risks li p{margin:5px 0}
.pc-notice ul,.pc-blockers{margin:5px 0;padding-left:22px}
.pc-notice .pc-actions,.pc-blockers+.pc-actions,.pc-steps+.pc-actions{margin-top:16px}
.pc-risks{display:grid;padding:0;list-style:none;margin:0}
.pc-risks li{margin-top:7px}
.pc-risks li.pc-critical{background:#feefef;color:#94251b}
.pc-risks li strong,.pc-next b{margin-right:8px}
.pc-next{margin:12px 0 0}
.pc-steps span{background:#f1f4f8;color:#314862;font-size:13px;font-weight:550;padding:7px 11px;border-radius:6px}
.pc-blockers{font-size:13px;color:#78450b;margin-top:12px}
.pc-planning{margin:15px 0 0;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
.project-detail dialog.pc-modal{width:min(920px,calc(100vw - 32px));max-height:92dvh;border:0;border-radius:15px;margin:auto;padding:0;background:#fff;color:var(--pc-ink);box-shadow:0 20px 70px #11274433}
.project-detail dialog.pc-modal::backdrop{background:#0b1c3566;backdrop-filter:blur(2px)}
.project-detail .pc-modal form{display:flex;flex-direction:column;align-items:stretch;max-height:91dvh;gap:0;padding:0;margin:0}
.pc-modal :is(header,footer){padding:18px 24px;flex:none;background:white}
.pc-modal header{border-bottom:1px solid var(--pc-line);align-items:flex-start}
.pc-modal header :is(h2,p){margin:0}
.pc-modal header h2{font-size:20px}
.pc-modal .offers-dismiss{position:static}
.pc-modal footer{border-top:1px solid var(--pc-line);justify-content:flex-end}
.pc-modal .pc-body{min-height:0;overflow:auto;overscroll-behavior:contain;padding:22px 24px;background:#f7f9fc;display:flex;flex-direction:column;align-items:stretch;gap:14px}
.pc-modal .pc-body>*{flex:none}
.pc-body>p{margin:0}
.project-detail .pc-modal label{display:grid;gap:5px;font-weight:550;color:#34465d;font-size:13px;margin:0;min-width:0}
.project-detail .pc-modal :is(input:not([type=checkbox]),select,textarea){min-height:42px;width:100%;max-width:100%;min-width:0;display:block;margin:0;padding:9px 10px;border-radius:7px;border:1px solid #cbd4df;background:white;color:var(--pc-ink);font:400 14px/1.4 Inter,system-ui,sans-serif}
.project-detail .pc-modal .pc-check,.project-detail .pd-invoice-dialog .pc-check{display:flex;align-items:center;gap:10px;margin:0;padding:8px 0}
.project-detail .pc-check input[type=checkbox]{width:19px;height:19px;min-height:19px;flex:none;margin:0;accent-color:var(--pc-blue)}
.project-detail .pc-modal textarea{resize:vertical}
.pc-modal [role=alert]:empty{display:none}
.pc-modal [role=alert]:not(:empty){color:#a82a20;background:#fff1ee;font-size:14px;margin:0;padding:12px 24px}
.pc-modal fieldset{margin:10px 0 0;border:1px solid var(--pc-line);background:#fff;border-radius:10px;padding:12px 16px;min-width:0}
.pc-modal legend{font-weight:650;padding:0 6px}
.pc-post{grid-template-columns:minmax(120px,2fr) repeat(4,minmax(0,1fr))}
.pc-post-costs{grid-template-columns:repeat(4,minmax(0,1fr));margin-top:12px}
.pc-modal fieldset .pc-actions{justify-content:flex-end;margin-top:8px}
.pc-modal [data-control-action="remove-post"]{font-weight:500;min-height:30px;font-size:12px;color:#ab2b22;border:0;background:transparent}
.pc-modal [data-control-action="add-post"]{align-self:flex-start}
.pc-stack details>summary{cursor:pointer;font-size:14px;font-weight:600;padding:14px 0}
.pc-modal :disabled{opacity:.6;cursor:not-allowed}
@media(max-width:760px){
 .pc-meters,.pc-fields{grid-template-columns:1fr}
 .pc-facts,.pc-post-costs,.pc-post{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
 .pc-post>label:first-child{grid-column:1/-1}
 .pc-stack .pd-card,.pc-modal :is(header,footer,.pc-body){padding:15px}
 .pc-metric{padding:10px}
 .pc-metrics{grid-template-columns:repeat(auto-fit,minmax(min(130px,100%),1fr))}
 .project-detail dialog.pc-modal{width:calc(100vw - 12px);max-height:97dvh}
 .project-detail .pc-modal form{max-height:96dvh}
 .pc-modal fieldset{padding:10px}
 .pc-modal footer{gap:7px}
}
`;
