import test from 'node:test';
import assert from 'node:assert/strict';
import {initialOfferView,nextOfferSort,offerRow,offerSummary,offerContactGroups,offerToday,relativeContact} from '../public/offers-overview.mjs';

test('archiefdatums gebruiken Amsterdamse dagen en beide grenzen zijn inclusief',()=>{
  const records=['2026-12-03T22:59:59Z','2026-12-03T23:00:00Z','2026-12-04T22:59:59Z','2026-12-04T23:00:00Z',null].map((at,i)=>
    offerRow({id:String(i),created:0,offerType:'ST',lostAt:at && Date.parse(at)}));
  const count=(from,to)=>offerSummary(records,{...initialOfferView(),archive:true,from,to}).filtered.length;
  assert.equal(count('2026-12-04','2026-12-04'),2);
  assert.equal(count('2026-12-04',''),3);
  assert.equal(count('','2026-12-04'),3);
  assert.equal(count('',''),5);
});

const today='2026-12-04';
const rows=[
  {id:'1',type:'ST',number:'ST-2026-0147',name:'Heerenveen',company:'Noordkant',contactDate:'2026-12-01',amount:8640000,executionWeek:'2027-W04',priority:'hoog',requestType:'aanbesteding'},
  {id:'2',type:'DV',number:'DV-2026-0093',name:'De Linde',company:'Wouda',contactDate:'2026-12-04',amount:1285000,executionWeek:'2026-W51',priority:'hoog',requestType:'opdracht'},
  {id:'3',type:'ST',number:'ST-2026-0151',name:'Productiehal',company:'Terp',contactDate:'2026-12-11',amount:14230000,executionWeek:'2027-W06',priority:'gemiddeld',requestType:'opdracht'},
  {id:'4',type:'DV',number:'DV-2026-0098',name:'Basisschool',company:'De Wadden',contactDate:null,amount:null,executionWeek:null,priority:null,requestType:null},
].map((row,created)=>({...row,created}));

test('offertesoorttellers blijven gelijk, terwijl selectie en samenvatting alle filters toepassen',()=>{
  const initial=initialOfferView();
  const all=offerSummary(rows,initial,today);
  assert.deepEqual(all.filtered.map(row=>row.id),['1','2','3','4']);
  assert.equal(all.due,3);
  assert.equal(all.overdue,1);
  const selection=offerSummary(rows,{...initial,type:'DV',query:'wOuDa',requestType:'opdracht',priority:'hoog'},today);
  assert.deepEqual(selection.counts,{all:4,ST:2,DV:2});
  assert.deepEqual(selection.filtered.map(row=>row.id),['2']);
  assert.equal(selection.total,1285000);
  assert.equal(selection.highTotal,1285000);
  assert.equal(selection.overdue,0);
});

test('bedrijfsfilter beperkt de offertes, soorttellers en bedragen tot het gekozen eigen bedrijf',()=>{
  const data=rows.map((row,i)=>({...row,companyId:i<2?'noord':'zuid'}));
  const view={...initialOfferView(),companyId:'noord',type:'DV'};
  const result=offerSummary(data,view,today);
  assert.deepEqual(result.filtered.map(r=>r.id),['2']);
  assert.deepEqual(result.counts,{all:2,ST:1,DV:1});
  assert.equal(result.total,1285000);
  assert.equal(offerSummary(data,{...view,companyId:'leeg'},today).filtered.length,0);
});

test('sortering gebruikt jaar en week, prioriteitsrang, contactdatum bij gelijke waarden en lege waarden onderaan',()=>{
  const initial=initialOfferView();
  const sorted=(key,direction)=>offerSummary(rows,{...initial,sort:key,direction},today).filtered.map(row=>row.id);
  assert.deepEqual(sorted('executionWeek','asc'),['2','1','3','4']);
  assert.deepEqual(sorted('priority','desc'),['1','2','3','4']);
  assert.deepEqual(sorted('amount','desc'),['3','1','2','4']);
  assert.deepEqual(nextOfferSort(initial,'amount'),{sort:'amount',direction:'desc'});
  assert.deepEqual(nextOfferSort(initial,'contactDate'),{sort:'contactDate',direction:'desc'});
});

test('contactmomenten rekenen per lokale dag en hebben de opgegeven drempels',()=>{
  assert.equal(offerToday(Date.parse('2026-12-03T23:30:00Z')),today);
  for(const [date,text,tone] of [
    ['2026-12-01','3 dagen te laat','overdue'], ['2026-12-03','1 dag te laat','overdue'],
    [today,'Vandaag','today'], ['2026-12-05','Morgen','soon'], ['2026-12-11','over 7 dagen','this-week'],
    ['2026-12-17','over 13 dagen','later'], ['2027-01-06','over 5 weken','later'],
  ])assert.deepEqual(relativeContact(date,today),{text,tone});
});

test('contactmomenten houden vandaag, zeven dagen en offertes zonder datum uit elkaar',()=>{
  const rows=[null,'2026-12-03','2026-12-04','2026-12-05','2026-12-11','2026-12-12']
    .map((contactDate,i)=>({contactDate,amount:i*100}));
  const groups=offerContactGroups(rows,'2026-12-04');
  assert.deepEqual(Object.fromEntries(Object.entries(groups).map(([key,{rows,total}])=>[key,[rows.length,total]])),
    {overdue:[1,100],today:[1,200],week:[2,700],later:[1,500],undated:[1,0]});
});
