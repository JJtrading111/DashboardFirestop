import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {steelWorkflow} from '../steel/workflow.mjs';
import {projectPage,invoiceForm} from '../public/project-page.mjs';
import {asCents,asMinutes,controlForm} from '../public/project-control-ui.mjs';

let JSDOM;
try { ({JSDOM}=await import(process.env.MSGROUP_JSDOM||'jsdom')); }
catch(e){if(process.env.MSGROUP_JSDOM)throw e;}

function detail(){
  const baseline={at:1780300800000,ownerId:'u',actor:'Jan',minutes:3000,variant:'V2',overhead:'Inclusief',
    contractCents:1000000,laborCents:200000,materialCents:250000,otherCents:50000};
  const post={name:'Hal',quantity:100,done:30,unit:'m²',minutes:1800,weight:1,rate:4000,materialCents:152000,otherCents:10000};
  return {
    job:{id:'p',company:'c',name:'Testproject <script>',won:1,projectStatus:'In uitvoering',projectNumber:'123'},
    projectRights:{edit:true,complete:true,hours:true,budget:true,budgetEdit:true,control:true,approve:true,
      close:true,purchase:true,hourly:true,sale:true,results:true,margins:true},
    hours:{minutes:60,records:[{id:'h',work_day:'2026-06-02',worker:'Jan',minutes:60,rate:4000}]},
    control:{revision:7,baseline,owners:[{id:'u',name:'Jan'}],planningPercent:125,
      estimate:{at:1780300800000,actor:'Jan',posts:[post]},
      costs:[{id:'o',kind:'other',type:'order',reference:'ABC',description:'Huur',day:'2026-06-02',cents:10000,post:'Hal',openCents:6000}],
      weeks:[{at:1780300800000,result:177892,margin:17.7892,progress:25}],
      closeBlockers:['Werk nog niet gereed']},
    extras:[],invoices:[{id:'i',number:'V-1',day:'2026-06-02',cents:200000,paidCents:90000,revision:1}],
    forecast:{posts:[{...post,minutes:1740}],result:-2381,margin:-0.2381,projectTotal:1000000,startResult:500000,
      forecastCost:1002381,startMargin:50,actualHours:1,budgetHours:50,usage:2,remainingHours:29,
      progress:30,risks:[{key:'loss',severity:'critical',label:'Verlies verwacht',action:'Controleer <a> & maand'}]}
  };
}

test('Bedragen en uren blijven eenduidig bij Nederlandse invoer',()=>{
  assert.equal(asCents('42,70'),4270);
  assert.equal(asCents('-0.29',true),-29);
  assert.equal(asMinutes('8,25'),495);
  assert.equal(asMinutes('08:15'),495);
  for(const s of ['1.234','2.000,50','-12','','1e9','NaN'])assert.throws(()=>asCents(s));
  assert.throws(()=>asMinutes('0:67'));
});

test('Detail gebruikt de geleverde prognose en de verrekende resturen',()=>{
  const data=detail();
  const html=projectPage(data,'Firestop','Prognose');
  assert.match(html,/-23,81/);
  assert.match(html,/Verlies verwacht/);
  assert.match(html,/Controleer &lt;a&gt; &amp; maand/);
  assert.doesNotMatch(html,/<script>|data-control-action="close"/);
  assert.match(html,/Werk nog niet gereed/);
  assert.match(controlForm(data,'estimate'),/name="hours" value="29:00"/);
  data.forecast.complete=false;
  data.forecast.result=null;
  data.forecast.lastReliable=data.control.weeks[0];
  const incomplete=projectPage(data,'Firestop');
  assert.match(incomplete,/Onvolledige prognose/);
  assert.match(incomplete,/Laatste betrouwbare stand/);
  assert.doesNotMatch(incomplete,/-23,81/);
});

test('Rechten voor resultaten, uren, budget en bewerken zijn onafhankelijk',()=>{
  const data=detail();
  data.projectRights={results:false,margins:false,budget:true,control:false,hourly:false,purchase:false,sale:false,hours:false};
  data.forecast.risks=[];
  const html=projectPage(data,'Firestop','Prognose');
  assert.doesNotMatch(html,/Verwachte winst|23,81|1.778,92|Uurtarief|Opdrachtbedrag|data-control-action="baseline"|data-project-tab="Uren"/);
  assert.match(html,/Resterend werk/);
  assert.doesNotMatch(projectPage(data,'Firestop','Facturatie'),/Factuur registreren/);
  data.extras=[{kind:'Materiaal',description:'Nieuwe deur',cost:49814,sale:83150,approval:'Akkoord per mail',term:'Eindtermijn'}];
  assert.doesNotMatch(projectPage(data,'Firestop','Meerwerk'),/498,14|831,50|Akkoord per mail|Eindtermijn|data-extra-edit/);
  data.projectRights.budget=false;
  assert.doesNotMatch(projectPage(data,'Firestop','Prognose'),/data-project-tab="Prognose"|Resterend werk|23,81/);
});

test('Een afgesloten project toont de eindcontrole en laat uitsluitend betalingen wijzigen',()=>{
  const data=detail();
  Object.assign(data.control,{closedAt:1780300800000,closedForecast:data.forecast,previousForecast:data.control.weeks[0]});
  const html=projectPage(data,'Firestop','Prognose');
  assert.match(html,/Vorige prognose/);
  assert.match(html,/Bij afsluiting/);
  assert.match(html,/data-control-action="reopen"/);
  assert.doesNotMatch(html,/data-control-action="(baseline|estimate|invoice|void|order|close)"/);
  const form=invoiceForm(data.invoices[0],'i',data);
  assert.match(form,/name="amount"[^>]+readonly/);
  assert.doesNotMatch(form,/name="paid"[^>]+readonly/);
  assert.doesNotMatch(projectPage(data,'Firestop','Meerwerk'),/data-extra-new/);
});

test('Controlekamer opent de prognose en verwerkt projectformulieren in de shadow DOM',
  {skip:!JSDOM&&'jsdom niet geïnstalleerd'},async t=>{
  const {window}=new JSDOM('<body></body>',{url:'https://msgroup.test/'});
  const {document}=window;
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const actor={id:'u',name:'Jan',role:'hoofdbeheerder',companyId:'c',status:'actief'};
  const org={companies:[{id:'c',name:'Firestop',columns:[]}],users:[actor],leads:[],callLog:[],workspaces:{}};
  const requests=[];
  const flow=steelWorkflow({db,readState:()=>org,projectHours:()=>({...detail().hours,laborCents:4000}),
    fail:(status,message)=>{throw Object.assign(Error(message),{status});},
    transaction:fn=>{
      db.exec('BEGIN IMMEDIATE');
      try{const result=fn();db.exec('COMMIT');return result;}
      catch(error){db.exec('ROLLBACK');throw error;}
    },customerStore:{linkedName:()=>null},mail:{ready:()=>false,graphReady:()=>false}});
  const act=body=>flow.act({user:actor},body);
  const {id}=await act({action:'createOffer',company:'c',offerType:'ST',requestType:'opdracht',name:'Voorbeeld',customer:'Bouw BV',manualAmount:'10000'});
  db.prepare('UPDATE steel_jobs SET won=1 WHERE id=?').run(id);
  window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const globals={window,document,customElements:window.customElements,HTMLElement:window.HTMLElement,
    CSS:{escape:String},FormData:window.FormData,fetch:async(url,options)=>{
      const result=await (async()=>{
        if(url==='/api/session')return {authenticated:true,user:{id:'u'},csrfToken:'csrf'};
        if(url==='/api/steel/state')return flow.state(actor);
        assert.equal(url,'/api/steel/action');
        assert.equal(options.headers['x-csrf-token'],'csrf');
        const request=JSON.parse(options.body);
        requests.push(request);
        return act(request);
      })();
      return {ok:true,json:async()=>structuredClone(result)};
    }};
  const original=Object.fromEntries(Object.keys(globals).map(key=>[key,globalThis[key]]));
  Object.assign(globalThis,globals);
  t.after(()=>{window.close();Object.assign(globalThis,original);});
  await import('../public/steel-ui.mjs');
  document.body.innerHTML='<steel-workspace view="projects" viewer="u" company="c" open-project="'+id+'"></steel-workspace>';
  const workspace=document.querySelector('steel-workspace'),root=workspace.shadowRoot;
  const query=selector=>root.querySelector(selector);
  const click=selector=>{
    const button=query(selector);
    assert.ok(button,selector+' ontbreekt. '+query('#message')?.textContent);
    button.click();
  };
  const action=name=>click('[data-control-action="'+name+'"]');
  const tab=name=>click('[data-project-tab="'+name+'"]');
  const set=(name,value)=>{
    const field=query('dialog[open] [name="'+name+'"]');
    assert.ok(field,'Veld ontbreekt '+name);
    if(typeof value==='boolean')field.checked=value;else field.value=value;
    field.dispatchEvent(new window.Event('change',{bubbles:true}));
  };
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  async function submit(expected){
    const count=requests.length,revision=workspace.projectDetail.control.revision;
    const form=query('dialog[open] form');
    assert.ok(form);
    assert.equal(form.checkValidity(),true);
    form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
    await tick();
    const message=query('dialog[open] [role=alert]')?.textContent;
    assert.equal(requests.length,count+(expected?1:0),message);
    if(!expected)return message;
    const request=requests.at(-1);
    assert.equal(request.action,expected);
    assert.ok(!message,message);
    assert.equal(request.controlRevision,revision);
    assert.equal(request.job,id);
    assert.equal(request.company,'c');
    return request;
  }
  await tick();
  assert.equal(query('[aria-current]')?.dataset.projectTab,'Prognose',query('#message')?.textContent);
  assert.equal(requests[0].action,'projectDetail');
  assert.ok(!workspace.hasAttribute('open-project'));
  action('baseline');
  for(const [key,value] of Object.entries({ownerId:'u',variant:'V2',overhead:'Inclusief',hours:'50:00',contractCents:'10000',laborCents:'2000',materialCents:'2500',otherCents:'500'}))set(key,value);
  assert.equal((await submit('projectBaselineSave')).minutes,3000);
  action('baseline');set('hours','50:45');set('reason','Aanpassing');
  assert.equal((await submit('projectBaselineSave')).minutes,3045);
  action('approve');set('reason','Controle gereed');await submit('projectBaselineReview');
  assert.equal(workspace.projectDetail.control.baseline.minutes,3045);
  action('planning');set('approvedHours','52,75');set('reason','Extra werk');
  assert.equal((await submit('projectPlanningApprove')).approvedMinutes,3165);
  action('estimate');action('add-post');
  assert.equal(root.querySelectorAll('[data-control-post]').length,2);
  root.querySelectorAll('[data-control-action="remove-post"]')[1].click();
  for(const [key,value] of Object.entries({name:'Hal',quantity:'72,5',unit:'m²',done:30,hours:29,rate:40,materialCents:'1.200',otherCents:'100'}))set(key,value);
  assert.match(await submit(),/geldig getal/);
  set('materialCents','1200');
  assert.deepEqual((await submit('projectEstimateSave')).posts,[{...detail().forecast.posts[0],quantity:72.5,materialCents:120000}]);
  action('order');set('kind','other');set('reference','ABC');set('description','Huur opslag');set('post','Hal');set('consume',true);set('cents','60');
  const order=await submit('projectCostSave');
  assert.equal(workspace.projectDetail.forecast.posts[0].otherCents,4000);
  action('invoice');set('orderId',order.id);set('reference','F1');set('description','Huur opslag');set('cents','60');
  assert.equal(query('dialog[open] [name=consume]').disabled,true);
  const cost=await submit('projectCostSave');
  assert.deepEqual([cost.type,cost.kind,cost.cents,cost.orderId,cost.post,cost.consume],['invoice','other',6000,order.id,'Hal',false]);
  tab('Uren');action('link-hours');set('post','Hal');
  assert.equal((await submit('projectHoursLink')).recordId,'h');
  tab('Facturatie');click('[data-invoice-new]');set('number','V1');set('day','2026-06-02');set('amount','10060');set('due','2026-07-14');
  const {invoiceId}=await submit('projectInvoiceSave');
  tab('Meerwerk');click('[data-extra-new]');set('description','Extra deur');set('cost','25');set('sale','60');set('approved',true);
  assert.match(await submit(),/klantakkoord/);
  set('approval','Ondertekend');set('invoiceId',invoiceId);set('costIncluded',true);
  const extra=await submit('projectExtraSave');
  assert.deepEqual([extra.invoiceId,extra.costIncluded,extra.approved],[invoiceId,true,true]);
  tab('Facturatie');click('[data-invoice-edit]');set('paid','1280,75');set('due','2026-07-14');
  const invoice=await submit('projectInvoiceSave');
  assert.deepEqual([invoice.paidCents,invoice.due],[128075,'2026-07-14']);
  tab('Prognose');action('estimate');set('done','72,5');set('hours',0);set('materialCents',0);set('otherCents',0);
  await submit('projectEstimateSave');
  click('[data-project-status-change="Afgerond"]');await tick();
  assert.deepEqual(workspace.projectDetail.control.closeBlockers,[]);
  action('close');set('reviewed',true);set('costsChecked',true);
  await submit('projectClose');
  assert.equal(workspace.projectDetail.forecast.result,996000);
  assert.match(query('.pc-stack').textContent,/Bij afsluiting/);
  tab('Facturatie');click('[data-invoice-edit]');set('paid','10060');await submit('projectInvoiceSave');
  assert.equal(workspace.projectDetail.forecast.paid,true);
  tab('Prognose');action('reopen');set('reason','Nagekomen kosten');
  await submit('projectReopen');
  assert.equal(workspace.projectDetail.control.closedAt,null);
  action('invoice');set('reference','F2');set('cents','30');set('description','Nagekomen factuur');
  await act({action:'projectPlanningApprove',company:'c',job:id,controlRevision:workspace.projectDetail.control.revision,
    approvedMinutes:null,reason:'Inzet vervallen'});
  const form=query('[data-control-form]');
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  await tick();
  assert.match(query('[data-control-error]').textContent,/gewijzigd/);
  assert.equal(form.elements.namedItem('reference').value,'F2');
  action('cancel');action('refresh');await tick();
  assert.equal(workspace.projectDetail.control.approvedMinutes,null);
  assert.ok(!workspace.projectDetail.control.costs.some(item=>item.reference==='F2'));
});
