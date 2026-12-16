import test from 'node:test';
import assert from 'node:assert/strict';
import {leadTimeline,popupDate,distance} from '../public/lead-call-popup.mjs';
test('de tijdlijn bewaart meer dan twintig acties en combineert gekoppelde notities zonder echte herhalingen te verliezen',()=>{
 const calls=Array.from({length:35},(_,i)=>({id:'c'+i,at:new Date(Date.UTC(2026,11,1,10,i)).toISOString(),userId:'a',userName:'Verkoper',outcome:'unanswered',detail:'Geen gehoor',noteId:'n'+i}));
 const notes=calls.map(c=>({id:c.noteId,callId:c.id,text:c.detail,createdAt:c.at,authorId:'a',authorName:'Verkoper'}));
 const history=calls.map((c,i)=>({id:'h'+i,at:Date.parse(c.at),name:'Verkoper',outcome:'unanswered',note:'Geen gehoor'}));
 const rows=leadTimeline({workspace:{calls,notes},events:[{id:'e',at:Date.UTC(2026,11,1),author:'Systeem',text:'Lead binnengekomen'}]},history);
 assert.equal(rows.filter(r=>r.type==='call').length,35);assert.equal(rows.filter(r=>r.type==='log').length,1);assert.equal(rows[0].id,'call:c34');
});
test('datums gebruiken de Nederlandse dag en tonen het jaar alleen wanneer dat nodig is',()=>{
 const now=Date.parse('2026-12-16T10:00:00Z');assert.equal(distance('2026-12-17T09:00:00Z',now),'Morgen');assert.equal(distance('2026-12-14T09:00:00Z',now),'2 dagen te laat');
 assert.equal(popupDate('2026-12-18T08:30:00Z',true,now).includes('2026'),false);assert.equal(popupDate('2027-01-02T08:30:00Z',true,now).includes('2027'),true);
});
