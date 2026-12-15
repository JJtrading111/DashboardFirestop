import test from 'node:test';
import assert from 'node:assert/strict';
import {filterCallItems} from '../public/call-list-ui.mjs';

test('zoeken doorzoekt project, bouwbedrijf, contact, plaats en overige beschikbare belactievelden',()=>{
 const row={title:'Woonzorgcomplex',organization:'De Vries Bouw',contactCompany:'Aannemer Noord',contactName:'René Jansen',city:'Dokkum',address:'Kerkstraat 12',projectNumber:'P-321',offerNumber:'27006',offerType:'ST',phone:'0512-123456',email:'rene@example.test',companyName:'Flamestop',assigneeName:'Remond',originAssigneeName:'Jeroen',subject:'Offerte bespreken',note:'Opname ingepland',description:'Nieuwe appartementen',category:'team'};
 for(const query of ['woonzorg','DE VRIES','aannemer noord','Rene','dokkum','kerkstraat','P-321','27006','ST','0512','rene@example','Flamestop','Remond','Jeroen','bespreken','opname','appartementen','collega'])assert.deepEqual(filterCallItems([row],query),[row],query);
 assert.deepEqual(filterCallItems([row],'dokkum rene vries'),[row]);
 assert.deepEqual(filterCallItems([row],'Dokkum Amsterdam'),[]);
});

test('zoeken behoudt de oorspronkelijke volgorde en wijzigt de beschikbare lijst niet',()=>{
 const rows=[{title:'Project A',city:'Utrecht'},{title:'Project B',city:'Sneek'},{title:'Project C',city:'Utrecht'}],before=structuredClone(rows);
 assert.deepEqual(filterCallItems(rows,'utrecht').map(x=>x.title),['Project A','Project C']);
 assert.equal(filterCallItems(rows,'  '),rows);assert.deepEqual(rows,before);
 assert.deepEqual(filterCallItems([{title:'Leeg contact'}],'ontbreekt'),[]);
});
