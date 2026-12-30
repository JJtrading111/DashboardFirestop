import test from 'node:test';
import assert from 'node:assert/strict';
import {projectFigures,projectPage,extraForm} from '../public/project-page.mjs';
import {orderBalance} from '../public/project-forecast.mjs';

const now=Date.parse('2026-03-26T14:00:00Z');
const fixture=()=>({
  job:{id:'p',name:'Project',acceptedCents:10000000},now,
  hours:{minutes:600*60,laborCents:3300000},
  control:{
    baseline:{contractCents:10000000,laborCents:5500000,materialCents:2500000,otherCents:500000,minutes:1000*60},
    costs:[{id:'m',type:'invoice',kind:'material',cents:1800000},{id:'o',type:'order',kind:'material',cents:700000}],
    estimate:{at:now,bookedMinutes:600*60,posts:[
      {name:'Plaatsing',quantity:100,done:50,rate:5500,minutes:500*60,materialCents:400000,otherCents:600000}]}
  },
  invoices:[{id:'V1',cents:7000000,paidCents:6000000,due:'2026-03-25'}],
  extras:[{cost:100000,sale:200000,approved:true,invoiceId:'V1'},{cost:200000,sale:400000},
    {cost:999999,sale:999999,voided:1}]
});

test('Voorbeeld uit Projectbewaking rekent inclusief resterend werk, uitsluitend met bevestigde omzet',()=>{
  const d=fixture(),f=projectFigures(d);
  assert.equal(f.startBudget,8500000);
  assert.equal(f.startResult,1500000);
  assert.equal(f.projectTotal,10200000);
  assert.equal(f.pendingSale,400000);
  assert.equal(f.extraCount,2);
  assert.equal(f.forecastCost,9850000);
  assert.deepEqual(f.components.map(row=>row.forecast),[6050000,2900000,300000,600000]);
  assert.equal(f.result,350000);
  assert.equal(f.margin.toFixed(1),'3.4');
  assert.equal(f.resultDelta,-1150000);
  assert.equal(f.invoiced,7000000);
  assert.equal(f.outstanding,3200000);
  assert.equal(f.unpaid,1000000);
  assert.equal(f.overdue,1000000);
  assert.equal(f.progress,50);
  assert.equal(f.usage,60);
  assert.deepEqual(f.risks.map(r=>r.key),['margin','hours','budget','extras','overdue']);
});

test('Ontbrekende, onbevestigde en verouderde gegevens geven geen schijnresultaat',()=>{
  for(const alter of [
    d=>d.hours.laborCents=null,d=>d.hours=null,d=>d.control.baseline=null,d=>d.control.estimate=null,
    d=>d.control.estimate.posts[0].rate=null,d=>d.control.openRegistrations=1,
    d=>d.control.pendingCorrections=1,d=>d.now+=7*86400000+1
  ]){
    const d=fixture();alter(d);
    const f=projectFigures(d);
    assert.equal(f.complete,false);
    assert.equal(f.forecastCost,null);
    assert.equal(f.result,null);
    assert.equal(f.margin,null);
    assert.ok(f.missing.length);
  }
  const d=fixture();d.now+=7*86400000;
  assert.equal(projectFigures(d).complete,true);
});

test('Minderwerk, credits, nulomzet, verlies en reeds elders verwerkte kosten',()=>{
  const d=fixture();
  d.extras.push({sale:-10200000,cost:1200000,costIncluded:true,approved:true});
  d.invoices.push({id:'V2',cents:-1000000,paidCents:0,due:'2026-04-04'});
  const f=projectFigures(d);
  assert.equal(f.projectTotal,0);
  assert.equal(f.margin,null);
  assert.equal(f.result,-9850000);
  assert.equal(f.unpaid,0);
  assert.equal(f.overdue,0);
  assert.equal(f.risks[0].key,'loss');
  assert.ok(!f.risks.some(r=>r.key==='overdue'));
});

test('Een factuur neemt de verplichting over zonder dubbeltelling, tot een credit of vervallen boeking',()=>{
  const d=fixture(),rows=d.control.costs;
  rows.push({type:'invoice',orderId:'o',kind:'material',cents:250000});
  assert.equal(orderBalance(rows)[1].openCents,450000);
  rows.push({type:'invoice',orderId:'o',kind:'material',cents:-50000});
  assert.equal(orderBalance(rows)[1].openCents,500000);
  assert.equal(projectFigures(d).forecastCost,9850000);
  rows[2].voided=1;
  assert.equal(orderBalance(rows)[1].openCents,750000);
  assert.equal(projectFigures(d).forecastCost,9850000);
  assert.equal(rows[1].openCents,undefined);
});

test('Verbruik na een raming verlaagt uitsluitend het restant van de gekozen werkpost',()=>{
  const d=fixture(),post=d.control.estimate.posts[0];
  d.control.estimate.posts.push({...post,name:'Afronding',done:100,weight:3,minutes:120});
  d.control.costs.push({type:'invoice',kind:'other',post:'Afronding',consume:true,cents:25000});
  d.hours.records=[{id:'1',minutes:60,post:'Afronding'}];
  d.hours.minutes+=60;
  const f=projectFigures(d);
  assert.equal(f.progress,87.5);
  assert.equal(f.posts[0].minutes,30000);
  assert.equal(f.posts[0].otherCents,600000);
  assert.equal(f.posts[1].minutes,60);
  assert.equal(f.posts[1].otherCents,575000);
  assert.equal(d.control.estimate.posts[1].minutes,120);
});
test('Meerwerk toont de vier soorten, bedragen, veilige teksten en bijlagen',()=>{
 const d=fixture();d.canPlan=true;d.extras=[{id:'e',kind:'Materiaal',description:'<script>',cost:123,sale:456,actor:'Tester'}];d.projectFiles=[{id:'f',name:'Werk.pdf',actor:'Tester'}];
 const html=projectPage(d,'Flameguard','Meerwerk');
 assert.match(html,/&lt;script&gt;/);assert.match(html,/project-file\?job=p&amp;id=f/);assert.match(html,/Klantbedrag/);
 const form=extraForm(null,'uuid');
 for(const name of ['Materiaal','Uren','Parkeerkosten','Overige kosten'])assert.ok(form.includes(name));
});
