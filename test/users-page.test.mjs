import test from 'node:test';
import assert from 'node:assert/strict';
import {createUsersPage,filterUsers,savedUserSettings,summarizeCompanies,invitationAccessFields,userMenuGroups} from '../public/users-page.mjs';
import {hasCompanyScope,visibleCompanyIds} from '../public/model.mjs';
const companies=['Flameguard','Flamestop','Flameseal','Firestop','Hestia'].map((name,i)=>({name,id:String(i)}));
const owner={id:'u-admin',name:'Beheerder',role:'hoofdbeheerder',status:'actief',companyId:'0',email:'beheer@example.test',visibleCompanyIds:['0']};
const seller={id:'u-seller',name:'Jeroen Vos',role:'verkoper',status:'actief',companyId:'1',email:'jeroen@example.test',visibleCompanyIds:['1','2'],calcCompanies:['1']};
test('samenvattingen en zoekfilter combineren rol, naam, mail en bedrijf',()=>{
 assert.equal(summarizeCompanies(['0','1','2','3','4'],companies),'Alle bedrijven');
 assert.equal(summarizeCompanies(['0','1','2','3'],companies),'Alle behalve Hestia');
 assert.equal(summarizeCompanies(['0','1','2'],companies),'3 van 5 bedrijven');
 assert.equal(summarizeCompanies(['0','1'],companies),'Flameguard, Flamestop');
 assert.equal(summarizeCompanies([],companies,true),'Geen bedrijf zichtbaar');
 assert.deepEqual(filterUsers([owner,seller],companies,'FLAMESTOP','verkoper'),[seller]);
 assert.deepEqual(filterUsers([owner,seller],companies,'JEROEN@','all'),[seller]);
 assert.deepEqual(filterUsers([owner,seller],companies,'Beheerder (alle bedrijven)','all'),[owner]);
 assert.deepEqual(filterUsers([owner,seller],companies,'Jeroen','zzp'),[]);
});
test('hoofdbeheerder altijd alle bedrijven en overige calculatiebedrijven beperkt tot zichtbaar',()=>{
 assert.equal(hasCompanyScope(owner),false);
 assert.deepEqual(savedUserSettings(owner,companies).visible,companies.map(c=>c.id));
 assert.deepEqual(savedUserSettings(owner,companies).calc,companies.map(c=>c.id));
 assert.deepEqual(savedUserSettings({...seller,calcCompanies:['1','3']},companies).calc,['1']);
 assert.deepEqual(visibleCompanyIds({...seller,visibleCompanyIds:undefined},companies),['1']);
});
test('compacte pagina heeft rolfilters met nulwaarden, opgeslagen samenvatting en geen open detail',()=>{
 const view=createUsersPage({getContext:()=>({viewer:owner,users:[owner,seller],companies,settings:{},admin:true,canInvite:true}),mutate(){},render(){}});
 const html=view.html();
 assert.match(html,/Gebruikers en ZZP’ers/);
 assert.match(html,/data-up-filter="zzp" aria-pressed="false"[^>]*>ZZP <span>0<\/span>/);
 assert.match(html,/aria-expanded="false" aria-label="Open de gegevens van Jeroen Vos"/);
 assert.doesNotMatch(html,/class="up-expanded"/);
 assert.match(html,/Flamestop, Flameseal/);
 assert.match(html,/data-up-search/);
 assert.ok(userMenuGroups(owner,{}).every(group=>group.visible.length===group.items.length));
});
test('uitnodigen gebruikt knoppen met de bestaande veldnamen',()=>{
 const html=invitationAccessFields(['hoofdbeheerder','verkoper'],companies,'verkoper','0');
 assert.match(html,/name="role" value="verkoper"/);
 assert.match(html,/name="companyId" value="0"/);
 assert.match(html,/data-invite-choice="role" data-value="verkoper" aria-pressed="true"/);
 assert.match(html,/data-invite-choice="companyId" data-value="" aria-pressed="false" disabled/);
 assert.doesNotMatch(html,/<select/);
});

test('een gecombineerd opslagverzoek schrijft enkel wijzigingen, en volgt nieuwe serverstandaarden',async()=>{
 const {persistUserSettings}=await import('../public/users-page.mjs');
 let actual={role:'verkoper',companyId:'0',visible:['0'],calc:['0']};
 const calls=[];
 const desired={role:'calculator',companyId:'1',visible:['1','2'],calc:['1','2'],explicitVisible:true,explicitCalc:true};
 const mutate=async(type,payload)=>{calls.push(type);if(type==='user.update')actual={role:payload.role,companyId:payload.companyId,visible:['1'],calc:['1']};else if(type==='user.visible-companies')actual.visible=payload.companies;else if(type==='user.calc-companies')actual.calc=payload.companies;};
 await persistUserSettings({id:'seller',desired,stored:actual,mutate,readSaved:()=>actual});
 assert.deepEqual(calls,['user.update','user.visible-companies','user.calc-companies']);
 assert.deepEqual(actual.calc,['1','2']);
 calls.length=0;
 await persistUserSettings({id:'seller',desired,stored:actual,mutate,readSaved:()=>actual});
 assert.deepEqual(calls,[]);
 const reset={role:'administratie',companyId:'1',visible:['1','2'],calc:['1','2'],explicitVisible:false,explicitCalc:false};
 await persistUserSettings({id:'seller',desired:reset,stored:actual,mutate,readSaved:()=>actual});
 assert.deepEqual(calls,['user.update']);
 assert.deepEqual(reset.calc,['1']);
});
test('gedeeltelijke fout laat de niet-opgeslagen calculatiekeuze staan en herhaalt geen succesvolle actie',async()=>{
 const {persistUserSettings}=await import('../public/users-page.mjs');
 let actual={role:'verkoper',companyId:'0',visible:['0'],calc:['0']};
 const desired={...actual,visible:['0','1'],calc:['0','1'],explicitVisible:true,explicitCalc:true};
 const calls=[];let fail=true;
 async function mutate(type,payload){calls.push(type);if(type==='user.visible-companies')actual.visible=payload.companies;else if(fail)throw Error('Tijdelijke opslagfout');else actual.calc=payload.companies;}
 await assert.rejects(persistUserSettings({id:'seller',desired,stored:actual,mutate,readSaved:()=>actual}),/Tijdelijke opslagfout/);
 assert.deepEqual(actual.visible,['0','1']);
 assert.deepEqual(actual.calc,['0']);
 assert.deepEqual(desired.calc,['0','1']);
 fail=false;
 await persistUserSettings({id:'seller',desired,stored:actual,mutate,readSaved:()=>actual});
 assert.deepEqual(calls,['user.visible-companies','user.calc-companies','user.calc-companies']);
 assert.deepEqual(actual.calc,['0','1']);
});

test('een andere gebruiker openen vraagt toestemming en annuleren behoudt het concept',()=>{
 const previousDocument=globalThis.document,previousCSS=globalThis.CSS;
 globalThis.document={querySelector:()=>null};globalThis.CSS={escape:String};
 try{
  const c={viewer:owner,users:[owner,seller],companies,settings:{},admin:true,canInvite:true,canManageRole:()=>true,canManageMenu:()=>true,canDossier:()=>false,canReset:()=>false,canDelete:()=>false};
  const page=createUsersPage({getContext:()=>c,mutate:async()=>{},render(){}});
  const click=dataset=>{const el={dataset,closest:s=>s==='button'||s==='[data-users-page]'?el:null};page.onClick({target:el,preventDefault(){}});};
  page.html();
  click({upOpen:seller.id});
  assert.match(page.html(),/Sluit de gegevens van Jeroen Vos/);
  click({upChoice:'role',value:'calculator'});
  assert.match(page.html(),/Nog niet opgeslagen/);
  click({upOpen:owner.id});
  assert.match(page.html(),/Niet-opgeslagen wijzigingen/);
  click({upAction:'cancel-switch'});
  assert.doesNotMatch(page.html(),/Niet-opgeslagen wijzigingen/);
  assert.match(page.html(),/Nog niet opgeslagen/);
  click({upOpen:owner.id});
  click({upAction:'discard-switch'});
  assert.match(page.html(),/Sluit de gegevens van Beheerder/);
  assert.doesNotMatch(page.html(),/Nog niet opgeslagen/);
  click({upOpen:seller.id});
  assert.match(page.html(),/data-up-choice="role" data-value="verkoper" aria-pressed="true"/);
 }finally{globalThis.document=previousDocument;globalThis.CSS=previousCSS;}
});
