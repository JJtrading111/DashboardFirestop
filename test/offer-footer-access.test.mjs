import test from 'node:test';
import assert from 'node:assert/strict';
import {offerFooter} from '../public/offer-dialog.mjs';

const visibleButtons=html=>[...html.matchAll(/<button\b([^>]*)>([^<]+)<\/button>/g)]
  .filter(([,attrs])=>!(/\bhidden\b/.test(attrs))).map(([, , label])=>label);
const noTaskRights={allowed:[]};

test('de footer van een handmatige offerte toont alle toepasselijke acties zonder aparte rolrechten',()=>{
  const job={canAcceptManual:true,canEditAmount:true,canManageOffer:false};
  assert.deepEqual(visibleButtons(offerFooter(job,noTaskRights,true,'offers')),
    ['Offerte niet gekregen','Offerte akkoord','Prijs wijzigen','Sluiten','Opslaan']);
  assert.deepEqual(visibleButtons(offerFooter(job,noTaskRights,false,'offers')),['Sluiten']);
});

test('de footer van een verzonden calculatie laat herinneringen toe, maar behoudt de calculatorrechten',()=>{
  const job={sentCalc:1,calc:1,issued:true,version:1,canEditAmount:false};
  assert.deepEqual(visibleButtons(offerFooter(job,noTaskRights,true,'offers')),
    ['Offerte niet gekregen','Offerte akkoord','Herinnering versturen','Sluiten','Opslaan']);
  assert.deepEqual(visibleButtons(offerFooter(job,{allowed:['calculeren']},true,'offers')),
    ['Offerte niet gekregen','Offerte akkoord','Offerte wijzigen','Herinnering versturen','Sluiten','Opslaan']);
});

test('afgehandelde offertes tonen geen openstaande acties; herstel alleen vanuit Archief',()=>{
  const job={canAcceptManual:true,canEditAmount:true,closed:true,lossReason:'Prijs te hoog'};
  assert.deepEqual(visibleButtons(offerFooter(job,noTaskRights,true,'offers')),['Sluiten','Opslaan']);
  assert.deepEqual(visibleButtons(offerFooter(job,noTaskRights,true,'archive')),
    ['Terugzetten naar Offertes','Sluiten','Opslaan']);
});
