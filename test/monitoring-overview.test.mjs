import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createProjectOverview, overviewHTML, summarizeProjects} from '../public/project-overview.mjs';
import {createNotificationRules} from '../public/notification-rules.mjs';

let JSDOM;
try { ({JSDOM}=await import(process.env.MSGROUP_JSDOM||'jsdom')); } catch(error) {
  if(process.env.MSGROUP_JSDOM)throw error;
}
const domTest={skip:!JSDOM&&'jsdom niet geïnstalleerd',timeout:10000};
function page(t){
  const {window}=new JSDOM('<main></main>');
  t.after(()=>window.close());
  const main=window.document.querySelector('main');
  const find=selector=>main.querySelector(selector);
  const change=(selector,value,event='change')=>{
    const el=find(selector);
    el.value=value;
    el.dispatchEvent(new window.Event(event,{bubbles:true}));
  };
  return {main,find,change};
}

const common={company:'a',complete:true,startResult:5000,unpaid:1000,overdue:500,pendingSale:0};
const profit={...common,id:'1',name:'Plein',projectTotal:120000,result:12000,resultDelta:7000,margin:10,outstanding:2000};
const loss={...common,id:'2',name:'Brug',projectTotal:20000,result:-3000,resultDelta:-8000,margin:-15,outstanding:0};
const missing={...common,id:'3',name:'School',company:'b',complete:false,lastReliable:{at:100,result:50000},outstanding:4000};
const rows=[profit,loss,missing];

test('De groepsmarge weegt omzet en winst van volledige projecten. Factuursaldi omvatten ook onvolledige projecten',()=>{
  assert.deepEqual(summarizeProjects(rows),{
    total:3,excluded:1,loss:1,result:9000,start:10000,delta:-1000,margin:100*9000/140000,
    outstanding:6000,unpaid:3000,overdue:1500,pendingSale:0
  });
  assert.equal(summarizeProjects([missing]).result,null);
  assert.equal(summarizeProjects([{...profit,projectTotal:0}]).margin,null);
  const html=overviewHTML(rows);
  assert.match(html,/1 van 3 projecten buiten de winstberekening/);
  assert.match(html,/Laatst bekend op/);
});

test('Verborgen bedragen worden niet teruggerekend of als gedeeltelijke groepstotalen getoond',()=>{
  const limited={...loss,margin:null,unpaid:null,outstanding:null,startResult:null,resultDelta:null};
  const summary=summarizeProjects([profit,limited]);
  for(const key of ['margin','unpaid','outstanding','start','delta'])assert.equal(summary[key],null,key);
  assert.equal(summary.result,9000);
  assert.doesNotMatch(overviewHTML([limited]),/Marge|Openstaand|Nog te factureren|Facturatie/);
});

test('Projectbewaking begrenst de bedrijven, toont veilige namen en filtert verlies en ontbrekende ramingen',domTest,async t=>{
  const {main,find,change}=page(t);
  const first={...profit,name:'Plein <b> & tuin',id:'1" title="onbedoeld',ownerName:'<i>eigenaar</i>'};
  const data=[first,loss,missing,{...profit,id:'4',name:'Geen inzage',canSeeResult:false},
    {...loss,id:'5',name:'Ander bedrijf',company:'c'}];
  const opened=[];
  const board=createProjectOverview({api:async()=>({rows:data}),open:row=>opened.push(row.id)});
  board.mount(main,{viewer:'beheer',full:true,companies:[{id:'a',name:'A'},{id:'b',name:'B'}]});
  await tick();
  const displayed=()=>Array.from(main.querySelectorAll('[data-pb-job]'),b=>b.dataset.pbJob);
  assert.deepEqual(displayed(),[loss.id,missing.id,first.id]);
  assert.doesNotMatch(main.textContent,/Geen inzage|Ander bedrijf/);
  assert.equal(main.querySelector('tbody i,tbody b,[title="onbedoeld"]'),null);
  assert.match(main.textContent,/Plein <b> & tuin/);
  find('[data-pb-filter="loss"]').click();
  assert.deepEqual(displayed(),[loss.id]);
  find('[data-pb-job]').click();
  assert.deepEqual(opened,[loss.id]);
  find('[data-pb-filter="missing"]').click();
  assert.deepEqual(displayed(),[missing.id]);
  change('[data-pb-company]','a');
  assert.deepEqual(displayed(),[loss.id,first.id]);
  assert.equal(find('.pb-gap'),null);
});

test('Regel opslaan wacht op de actuele voorvertoning en behoudt bedrijf, escalatie en vervanger',domTest,async t=>{
  const {main,find,change}=page(t);
  const rule={company:'a',kind:'ST',event:'ready',recipient:'owner',enabled:true,time:'09:00',
    repeatHours:0,escalateHours:4,targetId:'',substituteId:'p',requireReceipt:false};
  const data={events:[{id:'ready',name:'Gereed',kinds:['ST']}],roles:[],companies:[
    {id:'a',name:'A',users:[{id:'p',name:'Paul'},{id:'m',name:'Mila'}],rules:[rule]},
    {id:'b',name:'B',users:[],rules:[{...rule,company:'b',substituteId:''}]}
  ]};
  const previews=[Promise.withResolvers(),Promise.withResolvers()];
  const writes=[];
  const api=async(path,{body,method}={})=>{
    if(path==='/api/notifications/preview'){
      if(!previews.length)return {users:[{name:'Mila'}]};
      const request=Promise.withResolvers();
      previews.shift().resolve({...request,body});
      return request.promise;
    }
    assert.equal(path,'/api/notifications/settings');
    if(body){writes.push({body,method});Object.assign(rule,body);}
    return structuredClone(data);
  };
  const editor=createNotificationRules({api,discard:()=>false});
  t.after(()=>editor.reset());
  const [before,after]=previews;
  await editor.mount(main,'a');
  const stale=await before.promise;
  change('[name="recipient"]','user');
  assert.match(find('[data-nr-preview]').textContent,/Selecteer eerst/);
  change('[name="targetId"]','m');
  change('[name="repeatHours"]','6','input');
  change('[data-nr-company]','b');
  assert.equal(find('[data-nr-company]').value,'a');
  const current=await after.promise;
  const expected={...rule,recipient:'user',targetId:'m',repeatHours:6};
  assert.deepEqual(current.body,expected);
  stale.resolve({users:[{name:'Oude ontvanger'}]});
  await tick();
  const save=find('button[type="submit"]');
  assert.equal(save.disabled,true);
  save.click();
  assert.deepEqual(writes,[]);
  current.resolve({users:[{name:'Mila <b>'}],note:'Toegang gecontroleerd'});
  await tick();
  assert.equal(find('[data-nr-preview] strong').textContent,'Mila <b>');
  assert.equal(save.disabled,false);
  save.click();
  await tick();
  assert.deepEqual(writes,[{method:'POST',body:expected}]);
  assert.equal(editor.isEditing(),false);
  assert.match(find('[data-nr-feedback]').textContent,/opgeslagen voor A/);
  assert.equal(find('[name="repeatHours"]').value,'6');
});
