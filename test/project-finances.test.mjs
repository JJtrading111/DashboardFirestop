import test from 'node:test';
import assert from 'node:assert/strict';
import {projectFigures,projectPage,extraForm} from '../public/project-page.mjs';
const fixture=()=>({job:{id:'p',name:'Project',acceptedCents:1000000,minutes:1200},calculation:{materialCents:200000,laborCents:120000,otherCents:100000},hours:{minutes:600,laborCents:50000},invoices:[],extras:[]});
test('Resultaat volgt aanneemsom plus klantmeerwerk min materiaal, geregistreerde ZZP-uren en meerwerkkosten',()=>{
 const d=fixture();let f=projectFigures(d);
 assert.equal(f.forecastCost,250000);assert.equal(f.result,750000);assert.equal(f.margin,75);assert.equal(f.resultDelta,70000);
 d.extras=[{kind:'Uren',cost:20000,sale:50000},{cost:999999,sale:999999,voided:1}];
 f=projectFigures(d);assert.equal(f.projectTotal,1050000);assert.equal(f.forecastCost,270000);assert.equal(f.result,780000);assert.equal(f.extraCount,1);
 assert.equal(f.outstanding,1000000);
 assert.match(projectPage(d,'Flameguard'),/ZZP-uurtarief/);
});
test('Ontbrekend ZZP-tarief of materiaal wordt niet als nul geteld',()=>{
 const d=fixture();d.hours.laborCents=null;
 assert.equal(projectFigures(d).result,null);
 d.hours.laborCents=0;assert.equal(projectFigures(d).result,800000);
 d.calculation=null;assert.equal(projectFigures(d).result,null);
 d.calculation={materialCents:0};assert.equal(projectFigures(d).result,1000000);
 d.job.acceptedCents=null;assert.equal(projectFigures(d).result,null);
});
test('Negatief resultaat, nulaanneemsom en detailtotaal',()=>{
 const d=fixture();d.calculation.materialDetails={totalCents:1200000};
 assert.equal(projectFigures(d).result,-250000);
 d.job.acceptedCents=0;assert.equal(projectFigures(d).margin,null);
});
test('Meerwerk toont de vier soorten, bedragen, veilige teksten en bijlagen',()=>{
 const d=fixture();d.canPlan=true;d.extras=[{id:'e',kind:'Materiaal',description:'<script>',cost:123,sale:456,actor:'Tester'}];d.projectFiles=[{id:'f',name:'Werk.pdf',actor:'Tester'}];
 const html=projectPage(d,'Flameguard','Meerwerk');
 assert.match(html,/&lt;script&gt;/);assert.match(html,/project-file\?job=p&amp;id=f/);assert.match(html,/Klantbedrag/);
 const form=extraForm(null,'uuid');
 for(const name of ['Materiaal','Uren','Parkeerkosten','Overige kosten'])assert.ok(form.includes(name));
});
