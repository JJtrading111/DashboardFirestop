// Bedragen in hele centen exclusief btw. De server levert het peilmoment
// expliciet aan, zodat bewaarde weekstanden nooit meeschuiven met vandaag.
const plus=values=>values.some(n=>!Number.isFinite(n))?null:values.reduce((sum,n)=>sum+n,0);
const minus=(a,b)=>a==null||b==null?null:a-b;
const pct=(a,b)=>a==null||b==null||b===0?null:100*a/b;
const counted=rows=>(rows??[]).filter(row=>!row.voided);
const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
const amount=(rows,key)=>plus(rows.map(r=>r[key]));
const HOUR=3600000;
const dayMs=24*HOUR;

// Een leveranciersfactuur vervangt dezelfde verplichting op de bestelling.
// Bij een credit neemt de open verplichting weer toe, tot de order zelf vervalt.
export function orderBalance(rows){
  const charges=new Map();
  for(const entry of counted(rows)){
    if(entry.type==='invoice'&&entry.orderId)charges.set(entry.orderId,(charges.get(entry.orderId)||0)+entry.cents);
  }
  return (rows??[]).map(row=>row.type!=='order'?row:{...row,
    openCents:row.voided?0:Math.max(0,row.cents-(charges.get(row.id)||0))});
}

function projectedPosts(estimate,hrs,costs){
  if(!estimate?.posts?.length)return [];
  const posts=estimate.posts.map(row=>({...row,estimatedMinutes:row.minutes,actualMinutes:0}));
  const byName=new Map(posts.map(p=>[p.name,p]));
  const consume=(targets,field,total)=>{
    let remaining=total;
    for(const post of targets){
      if(remaining<=0)break;
      const used=Math.min(post[field],remaining);
      remaining-=used;
      post[field]-=used;
    }
  };
  const links=hrs?.records||[];
  let linked=0;
  for(const record of links){
    const target=byName.get(record.post);
    if(!target)continue;
    target.actualMinutes+=record.minutes;
    const worked=Math.max(0,record.minutes-(estimate.registered?.[record.id]??0));
    consume([target],'minutes',worked);
    linked+=worked;
  }
  // Geldt alleen voor uren ná de raming. Een herijking start met de dan
  // geboekte uren, inclusief eerder goedgekeurde correcties.
  if(estimate.bookedMinutes!=null)consume(posts,'minutes',Math.max(0,(hrs?.minutes??0)-estimate.bookedMinutes-linked));
  // Saldeer eerst per post. Een gekoppelde credit verhoogt de nog open
  // bestelling en verlaagt tegelijk de factuur. Verbruik de raming maar één keer.
  for(const kind of ['material','other']){
    const used=new Map();
    for(const entry of costs){
      if(!entry.consume||kind!==entry.kind)continue;
      const delta=entry.type==='order'?entry.openCents:entry.cents;
      used.set(entry.post,(used.get(entry.post)||0)+delta);
    }
    const field=kind==='material'?'materialCents':'otherCents';
    for(const [name,total] of used){
      const post=byName.get(name);
      consume(post?[post]:posts,field,total);
    }
  }
  return posts;
}

export function projectFigures(data){
  // Een serverantwoord is al per bevoegdheid gefilterd. Vul verborgen
  // bedragen nooit opnieuw in met een lokale optelsom.
  if(data.forecast)return data.forecast;
  const {job={},hours:hrs,control:c={},now=0}=data;
  const baseline=c.baseline,original=c.original||baseline,estimate=c.estimate;
  const costs=counted(orderBalance(c.costs)),extra=counted(data.extras),invoices=counted(data.invoices);
  const accepted=extra.filter(r=>r.approved===true||r.approved===1);
  const pending=extra.filter(r=>!accepted.includes(r));
  const pendingSale=amount(pending,'sale'),extraSale=amount(accepted,'sale');
  const extraCost=amount(extra.filter(r=>!r.costIncluded),'cost');
  const projectTotal=plus([baseline?.contractCents??job.acceptedCents,extraSale]);
  const issued=data.invoices?amount(invoices,'cents'):null;
  const payments=data.invoices?plus(invoices.map(r=>r.paidCents??0)):null;
  const outstanding=minus(projectTotal,issued),unpaid=minus(issued,payments);
  const today=localDate.format(now);
  const pastDue=data.invoices?plus(invoices.filter(i=>i.due&&i.due<today).map(i=>i.cents-(i.paidCents||0))):null;
  const overdue=pastDue==null||unpaid==null?null:Math.max(0,Math.min(pastDue,unpaid));
  const status=job.projectStatus||(job.planned?'Ingepland':'Aan te maken');
  const technical=status==='Afgerond',closed=!!c.closedAt;
  const paid=closed&&outstanding===0&&unpaid===0;
  const posts=projectedPosts(estimate,hrs,costs.filter(row=>!estimate?.existingCosts?.includes(row.id)));
  const remainingMinutes=posts.length?amount(posts,'minutes'):null;
  const remainingHours=remainingMinutes==null?null:remainingMinutes/60;
  const actualHours=hrs?.minutes==null?null:hrs.minutes/60,budgetHours=baseline?.minutes==null?null:baseline.minutes/60;
  const remainingLabor=posts.length?plus(posts.map(p=>p.minutes===0?0:p.rate==null?null:Math.round(p.rate*p.minutes/60))):null;
  const usage=pct(actualHours,budgetHours);
  const weight=p=>p.weight??1;
  const progress=posts.length&&posts.every(p=>p.quantity>0&&p.done!=null)?
    100*posts.reduce((n,p)=>n+Math.min(1,p.done/p.quantity)*weight(p),0)/posts.reduce((n,p)=>n+weight(p),0):null;
  const startBudget=plus([original?.materialCents,original?.laborCents,original?.otherCents]);
  const startResult=minus(original?.contractCents,startBudget);
  const startMargin=pct(startResult,original?.contractCents);
  const stale=!!(estimate&&!closed&&now-estimate.at>7*dayMs);
  const missing=[];
  if(!baseline||startBudget==null)missing.push('Startbegroting ontbreekt');
  if(projectTotal==null)missing.push('Aanneemsom ontbreekt');
  if(!posts.length||progress==null)missing.push('Raming van het resterende werk ontbreekt');
  if(stale)missing.push('Raming is ouder dan zeven dagen');
  if(hrs?.minutes==null)missing.push('Urenregistratie ontbreekt');
  else if(hrs.laborCents==null)missing.push('Uurtarief bij geboekte uren ontbreekt');
  if(posts.length&&remainingLabor==null)missing.push('Uurtarief bij resterende uren ontbreekt');
  if(c.hoursChanged)missing.push('Uren of tarieven gewijzigd na financiële afsluiting');
  if(c.openRegistrations)missing.push('Er zijn nog niet afgesloten urenregistraties');
  if(c.pendingCorrections)missing.push('Er zijn nog niet beoordeelde urencorrecties');
  const ledger=(name,kind,key)=>({
    name,budget:baseline?.[key]??null,
    actual:amount(costs.filter(r=>r.kind===kind&&r.type==='invoice'),'cents'),
    ordered:amount(costs.filter(r=>r.kind===kind&&r.type==='order'),'openCents'),
    remaining:posts.length?amount(posts,key):null
  });
  const components=[
    {name:'Uren',budget:baseline?.laborCents??null,actual:hrs?.laborCents??null,ordered:0,remaining:remainingLabor,
      budgetUnits:budgetHours,actualUnits:actualHours,remainingUnits:remainingHours},
    ledger('Materiaal','material','materialCents'),
    {name:'Meerwerk',budget:0,actual:extraCost,ordered:0,remaining:0},
    ledger('Overige kosten','other','otherCents')
  ];
  for(const row of components)row.forecast=plus([row.actual,row.ordered,row.remaining]);
  const totalBudget=amount(components,'budget'),actualCost=amount(components,'actual');
  const orderedCost=amount(components,'ordered'),remainingCost=amount(components,'remaining');
  const forecastCost=plus([actualCost,orderedCost,remainingCost]);
  if(forecastCost==null&&!missing.length)missing.push('Kosten zijn onvolledig');
  const complete=missing.length===0;
  const result=complete?minus(projectTotal,forecastCost):null,margin=pct(result,projectTotal);
  const resultDelta=minus(result,startResult),marginDelta=minus(margin,startMargin);
  const unlinked=accepted.filter(e=>!invoices.some(i=>i.id===e.invoiceId));
  const closeBlockers=[...missing];
  if(!technical)closeBlockers.push('Markeer het project eerst als technisch gereed');
  if(c.pendingBaseline)closeBlockers.push('Beoordeel de voorgestelde begrotingswijziging');
  if(progress!=null&&progress<99.999999)closeBlockers.push('Controleer de nog niet voltooide werkposten');
  if(remainingMinutes>0||remainingCost>0)closeBlockers.push('Er staan nog resterende uren of kosten in de raming');
  if(orderedCost>0)closeBlockers.push('Verwerk de openstaande bestellingen');
  if(pending.length)closeBlockers.push('Bevestig of laat het niet-goedgekeurde meer- en minderwerk vervallen');
  if(unlinked.length)closeBlockers.push('Koppel goedgekeurd meer- en minderwerk aan de definitieve factuur');
  if(outstanding!==0)closeBlockers.push('Controleer de eindfactuur en eventuele creditnota’s');
  if(invoices.some(i=>!i.due&&i.cents!==(i.paidCents||0)))closeBlockers.push('Vul de ontbrekende vervaldata in');
  const risks=[];
  const risk=(key,label,severity,action)=>risks.push({key,label,severity,action});
  if(!closed||c.hoursChanged){
    if(result<0)risk('loss','Verwacht verlies','critical','Bespreek het verwachte verlies met beheer');
    if(!complete)risk('incomplete','Onvolledige prognose','warning',missing[0]);
    if(stale)risk('stale','Raming ouder dan zeven dagen','warning','Werk de resterende uren en inkopen bij');
    if(marginDelta!=null&&marginDelta<=-3+1e-8)risk('margin','Marge minstens 3 procentpunt gedaald','warning','Controleer de kostensoorten');
    if(usage!=null&&progress!=null&&usage-progress>=10-1e-8)risk('hours','Urenverbruik loopt voor op voortgang','warning','Controleer de voortgang en resterende uren');
    if(baseline&&actualHours!=null&&actualHours+(remainingHours||0)>budgetHours)risk('budget','Uren boven de begroting','warning','Bespreek extra uren en planning');
    if(c.pendingBaseline)risk('approvals','Begrotingswijziging wacht op akkoord','info','Beoordeel de begrotingswijziging');
    if(pending.length)risk('extras','Onbevestigd meer- of minderwerk','warning','Leg het klantakkoord vast');
    if(technical&&outstanding!==0)risk('invoice','Eindfacturatie nog open','warning','Controleer de laatste factuur of creditnota');
  }
  if(overdue>0)risk('overdue','Betalingstermijn verstreken','warning','Volg de openstaande facturen op');
  const nextAction=risks[0]?.action||(closed?(paid?'Geen actie':'Controleer de betaling'):technical?(closeBlockers[0]||'Sluit financieel af'):'Werk de raming wekelijks bij');
  return {
    extraCost,extraSale,extraCount:extra.length,pendingSale,pendingCount:pending.length,unlinkedCount:unlinked.length,
    budgetHours,actualHours,remainingHours,progress,usage,components,posts,totalBudget,startBudget,actualCost,orderedCost,remainingCost,
    forecastCost:complete?forecastCost:null,projectTotal,invoiced:issued,invoiceBase:projectTotal,outstanding,invoicePercent:pct(issued,projectTotal),
    paidCents:payments,unpaid,overdue,paid,technicalAt:technical?c.technicalAt??null:null,closedAt:c.closedAt??null,status,
    startResult,startMargin,result,margin,resultDelta,marginDelta,complete,missing,risks,nextAction,closeBlockers,
    ownerId:baseline?.ownerId??null,ownerName:baseline?.ownerName??null,
    updatedAt:estimate?.at??null,lastReliable:c.lastReliable??null
  };
}
