import test from 'node:test';
import assert from 'node:assert/strict';
import {projectPage} from '../public/project-page.mjs';
import {groupLog,logbook,nextStep,phase} from '../public/project-display.mjs';
import {filteredProjects,listShell,drawResults} from '../public/project-list.mjs';
import {saveControl} from '../public/project-control-ui.mjs';
import {rememberedCompany,selectCompany,watchCompany} from '../public/company-choice.mjs';
import {waitingOrdersShell,waitingOrdersRows} from '../public/purchase-orders.mjs';

const companies=new Map([['a',{id:'a',name:'Firestop'}],['b',{id:'b',name:'Flamestop'}]]);
const blank={canSeeResult:true,complete:false,ownerName:null,missing:['Startbegroting ontbreekt'],result:52499};
const jobs=[
 {id:'1',name:'Zaal',projectNumber:'P-124',company:'a',acceptedCents:10000,summary:blank},
 {id:'2',name:'Bibliotheek',customer:'ABC',company:'b',acceptedCents:52000,summary:{canSeeResult:true,complete:true,result:-401,margin:-2,ownerName:'Piet'}},
 {id:'3',name:'Hal',company:'a',acceptedCents:15000,summary:{canSeeResult:true,complete:true,result:501,ownerName:null}}
];
test('Planning en winst delen dezelfde zichtbare rijen en tellen een ontbrekende projectleider afzonderlijk',()=>{
 const filters={company:'',query:'',sort:'name',direction:'asc',status:'attention',view:'planning'};
 const visible=f=>filteredProjects(jobs,companies,{...filters,...f}).rows.map(j=>j.id);
 assert.deepEqual(visible({}),['3','1']);
 assert.deepEqual(visible({view:'profit',query:'P-124'}),['1']);
 assert.deepEqual(visible({company:'b'}),[]);
 assert.deepEqual(visible({status:'all',query:'abc'}),['2']);
 assert.deepEqual(visible({status:'all',query:'Firestop'}),['3','1']);
 const html=listShell(jobs,companies,filters);
 assert.match(html,/1 project valt buiten/);assert.match(html,/1,00/);assert.doesNotMatch(html,/524,99/);
 const container={},root={querySelectorAll:()=>[],querySelector:()=>container};
 drawResults(root,jobs,companies,{...filters,view:'profit'});
 assert.match(container.innerHTML,/250,00/);assert.doesNotMatch(container.innerHTML,/524,99|Bibliotheek/);
 drawResults(root,jobs,companies,{...filters,view:'profit',company:'b',status:'all'});
 assert.match(container.innerHTML,/pj-loss[^>]*>[^<]*4,01/);
 drawResults(root,jobs,companies,{...filters,query:'geen match'});
 assert.match(container.innerHTML,/Geen projecten met deze filters/);
 assert.equal(phase({projectStatus:'Afgerond'},{}),'Technisch gereed');
 assert.equal(phase({projectStatus:'Afgerond'},{closedAt:1}),'Afgerond');
 assert.equal(nextStep({},blank).title,'Startbegroting vastleggen');
 assert.equal(nextStep({},{missing:['Raming van het resterende werk ontbreekt']}).title,'Raming resterend werk invoeren');
});

test('Logboek groepeert per bron, gebruiker en Nederlandse dag binnen één minuut zonder de bron te wijzigen',()=>{
 const at=Date.parse('2026-12-31T23:59:59+01:00');
 const row={at,actor:'Jo',event:'Verwijderd <test>'};
 const data={hours:{logs:[row,{...row,at:at-60000},{...row,at:at-60001},{...row,actor:'Ad'},{...row,at:at+1000}]},control:{history:[row]},calculation:{activity:[{...row,count:5}]}};
 const original=structuredClone(data);
 assert.deepEqual(groupLog(data,'Uren').map(r=>r.count),[1,2,1,1]);
 assert.equal(groupLog(data).length,6);
 assert.match(logbook(data),/Donderdag 31 december 2026/);
 assert.match(logbook(data),/5×/);assert.doesNotMatch(logbook(data),/<test>/);
 assert.match(logbook(data,{limit:1}),/Oudere meldingen laden/);
 assert.deepEqual(data,original);
});

test('Eenvoudige raming gebruikt dezelfde minuten, centen en revisie als werkposten en overschrijft geen uitgebreide raming',async()=>{
 const data={job:{id:'test',company:'a'},control:{revision:7,baseline:{minutes:17760,laborCents:1950000}},forecast:{posts:[]},projectRights:{budget:true,control:true,sale:true,hourly:true,purchase:true}};
 const html=projectPage(data,'Firestop','Prognose');
 assert.match(html,/data-control-form="quick"/);assert.match(html,/name="rate" value="65,88"/);
 const inputs={hours:'8:30',rate:'65,88',materialCents:'100,25',otherCents:'0',done:'75,5'};
 const errors={},form={dataset:{controlForm:'quick'},elements:{namedItem:k=>({value:inputs[k]||''})},querySelector:()=>errors,closest:()=>null};
 const sent=[],workspace={projectDetail:data,api:async(path,p)=>{sent.push(p);return data;},openProjectId:'test',projectRows:[],renderProjectDetail(){},shadowRoot:{querySelector:()=>null}};
 await saveControl(workspace,form);
 assert.equal(sent[0].controlRevision,7);
 assert.deepEqual(sent[0].posts,[{name:'Resterend werk',unit:'%',quantity:100,done:75.5,weight:1,minutes:510,rate:6588,materialCents:10025,otherCents:0}]);
 inputs.done='101';await saveControl(workspace,form);assert.match(errors.textContent,/100%/);
 data.forecast.posts=[{quantity:10,unit:'m²'},{quantity:100,unit:'%'}];
 assert.doesNotMatch(projectPage(data,'Firestop','Prognose'),/data-control-form="quick"/);
 await saveControl(workspace,form);assert.equal(sent.length,1);
});

test('Gedeelde bedrijfskeuze, opslag, wijziging in een ander venster en afmelden van de luisteraar',t=>{
 const old=globalThis.window;
 t.after(()=>{globalThis.window=old;});
 const store=new Map(),values=[];
 globalThis.window=Object.assign(new EventTarget(),{CustomEvent,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
 const stop=watchCompany(id=>values.push(id));
 selectCompany('a');assert.equal(store.get('msgroup-bedrijf'),'a');assert.equal(rememberedCompany('me'),'a');
 window.dispatchEvent(Object.assign(new Event('storage'),{key:'msgroup-bedrijf',newValue:'b'}));
 stop();selectCompany('alle');assert.deepEqual(values,['a','b']);
 const orders=waitingOrdersShell([...companies.values()],{company:'a',query:''},jobs);
 assert.match(orders,/aria-current="step"/);assert.match(orders,/data-company="a"/);
 assert.match(waitingOrdersRows(jobs,[...companies.values()]),/Inkooporder toevoegen/);
});

test('Materiaal telt gegroepeerde coating één keer en houdt de koppeling met Calculator',()=>{
 const object={objectType:'beam',criticalTempC:500,treatmentType:'coaten',totalAmount:0,aantal:1};
 const details={totalCents:12500,objectRows:[object,object],coatingRows:[{...object,productName:'Product A',totalAmount:125,fireMinutes:60,unitPrice:25}]};
 const html=projectPage({job:{id:'a',company:'b'},canCalculator:true,calculation:{materialDetails:details}},'Firestop','Materiaal');
 assert.match(html,/2 regels · 1 coatingregel/);assert.equal(html.split('Product A').length,2);
 assert.match(html,/offerteCalculatie=a&amp;offerteBedrijf=b/);
});
