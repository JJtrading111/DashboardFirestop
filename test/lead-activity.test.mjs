import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLeadActivity,buildCallReport} from '../public/model.mjs';
const note=(id,at,text,extra={})=>({id,createdAt:at,text,authorId:'seller',authorName:'Verkoper',...extra});
const call=(id,at,detail,extra={})=>({id,at,detail,userId:'seller',userName:'Verkoper',outcome:'reached',...extra});
test('bestaande notitie-belparen uit een opslagactie geven ieder een activiteit zonder historie te verwijderen',()=>{
 const w={notes:[note('n1','2026-12-10T13:15:00Z','Terugbellen op 15 december'),note('n2','2026-12-10T11:31:00Z','Navragen bij aannemer'),note('n3','2026-11-25T13:50:00Z','Zelfstandige oude notitie')],calls:[call('c1','2026-12-10T13:15:00.000Z','Terugbellen op 15 december'),call('c2','2026-12-10T11:31:00Z','Navragen bij aannemer',{outcome:'unanswered'})]};
 const before=structuredClone(w),activity=buildLeadActivity(w);
 assert.equal(w.notes.length+w.calls.length,5);assert.equal(activity.length,3);assert.deepEqual(activity.map(a=>a.title),['Gesproken','Geen gehoor','Gespreksnotitie']);
 assert.deepEqual(activity.map(a=>a.detail),['Terugbellen op 15 december','Navragen bij aannemer','Zelfstandige oude notitie']);assert.deepEqual(w,before);
});
test('nieuwe expliciete koppeling voegt dezelfde belactie samen, ook als tijdstempels in opslag afwijken',()=>{
 const activity=buildLeadActivity({notes:[note('n','2026-12-10T13:15:01Z','Besproken',{callId:'c'})],calls:[call('c','2026-12-10T13:15:00Z','Besproken',{noteId:'n',person:'Contactpersoon'})]});
 assert.equal(activity.length,1);assert.equal(activity[0].combined,true);assert.equal(activity[0].noteId,'n');assert.match(activity[0].detail,/Contactpersoon/);assert.match(activity[0].detail,/Besproken/);
});
test('afzonderlijke momenten, andere auteurs of andere tekst blijven losse activiteiten',()=>{
 for(const [n,c]of [[note('n','2026-12-10T13:15:01Z','Tekst'),call('c','2026-12-10T13:15:00Z','Tekst')],[note('n','2026-12-10T13:15:00Z','Tekst',{authorId:'other'}),call('c','2026-12-10T13:15:00Z','Tekst')],[note('n','2026-12-10T13:15:00Z','Andere notitie'),call('c','2026-12-10T13:15:00Z','Tekst')],[note('n','2026-12-10T13:15:00Z','Tekst',{callId:'ander-gesprek'}),call('c','2026-12-10T13:15:00Z','Tekst')]])assert.equal(buildLeadActivity({notes:[n],calls:[c]}).length,2);
});
test('echt herhaalde gesprekken blijven apart meetellen en een notitie wordt maar een keer gekoppeld',()=>{
 const at='2026-12-10T13:15:00Z',w={notes:[note('n',at,'Zelfde tekst')],calls:[call('c1',at,'Zelfde tekst'),call('c2',at,'Zelfde tekst')]},activity=buildLeadActivity(w);
 assert.equal(activity.length,2);assert.equal(activity.filter(a=>a.combined).length,1);assert.equal(activity.filter(a=>a.kind==='call').length,2);
 const state={companies:[{id:'company',name:'Bedrijf'}],users:[{id:'seller',name:'Verkoper',companyId:'company',status:'actief'}],workspaces:{company:{lead:w}},callLog:w.calls.map(c=>({...c,companyId:'company',leadId:'lead'}))};
 assert.equal(buildCallReport(state,{now:Date.parse('2026-12-10T14:00:00Z')}).totals.calls,2);
});
test('oudere auteurvelden zonder ID kunnen exact overeenkomen, maar onvolledige gegevens worden niet gegokt',()=>{
 const at='2026-12-10T13:15:00Z';
 assert.equal(buildLeadActivity({notes:[note('n',at,'Tekst',{authorId:undefined})],calls:[call('c',at,'Tekst',{userId:undefined})]}).length,1);
 assert.equal(buildLeadActivity({notes:[note('n',at,'Tekst',{authorId:undefined,authorName:undefined})],calls:[call('c',at,'Tekst',{userId:undefined,userName:undefined})]}).length,2);
 assert.deepEqual(buildLeadActivity({}),[]);
});
