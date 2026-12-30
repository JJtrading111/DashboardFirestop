import test from 'node:test';
import assert from 'node:assert/strict';
import {createRolesPage} from '../public/roles-page.mjs';
import {navigationSections} from '../public/model.mjs';
import {areas,levels,permissionGroups} from '../public/permissions.mjs';

function example(){
  const groups=permissionGroups(navigationSections),allowed=groups.flatMap(g=>g.items.map(i=>i.key));
  const scopes=Object.fromEntries(areas.map(a=>[a.id,'selected']));
  const base={description:'Beschrijving',color:'#223344',archived:false,protected:false,system:false,scopes};
  const roles=[
    {...base,id:'chief',name:'Hoofdbeheerder',protected:true,system:true,permissions:allowed},
    {...base,id:'sales',name:'Verkoper',system:true,permissions:['menu.leads','leads.note']},
    {...base,id:'reader',name:'Lezer <test>',permissions:['menu.offers']}
  ];
  const users=[
    {name:'Beheerder',id:'chief',role:'chief',companyId:'f',status:'actief',assignments:{f:['chief']},exceptions:{},canEdit:false},
    {name:'Lies',id:'l',role:'sales',companyId:'f',status:'actief',assignments:{f:['sales']},exceptions:{f:{'leads.note':false}},canEdit:true}
  ];
  return {groups,areas,levels,allowed,roles,users,companies:[{id:'f',name:'Firestop'},{id:'h',name:'Hestia'}],revision:4,
    actorId:'chief',canAssign:true,canPreview:true,canManage:true,history:[{actor:'Beheerder',at:'2026-01-21T11:00:00Z',summary:'Aangepast',changes:['Verkoper & administratie']}]};
}
async function harness(data=example()){
  const requests=[],previews=[],events={};
  const page=createRolesPage({
    request:async payload=>{
      requests.push(structuredClone(payload));
      if(payload.action==='list')return structuredClone(data);
      return payload.confirm?{...data,revision:5}:{impact:{users:['Lies'],companies:['Firestop'],changes:['Verkoper · Notities toevoegen']}};
    },
    refresh(){},openPreview(id){previews.push(id);}
  });
  const click=(rpAct,rpId,props={})=>events.click({target:{closest:()=>({dataset:{rpAct,rpId,...props}})}});
  const change=(dataset,value,checked=false)=>events.change({target:{dataset,value,checked,
    hasAttribute:attr=>attr==='data-rp-company'&&Object.hasOwn(dataset,'rpCompany'),closest:()=>({dataset:{rpGroup:'leads'}})}});
  const element={isConnected:false,matches:()=>true,addEventListener:(name,fn)=>events[name]=fn};
  await page.load();page.bind(element);
  return {requests,previews,page,click,change};
}

test('rolpagina toont alleen beschikbare acties en ontsmet namen',async()=>{
  const {page,click}=await harness();
  assert.match(page.render(),/Lezer &lt;test&gt;/);
  assert.doesNotMatch(page.render(),/data-rp-act="duplicate" data-rp-id="chief"/);
  await click('edit','chief');
  assert.match(page.render(),/Deze rol is beschermd/);
  assert.doesNotMatch(page.render(),/data-rp-act="save"/);
  await click('close');
  await click('edit','sales');
  assert.doesNotMatch(page.render(),/data-rp-act="delete"/);
  const delegated=await harness({...example(),canManage:false,canPreview:false,history:[]});
  assert.doesNotMatch(delegated.page.render(),/Nieuwe gebruikersrol|data-rp-act="duplicate"/);
  await delegated.click('view','users');
  assert.match(delegated.page.render(),/Rollen wijzigen/);
  assert.doesNotMatch(delegated.page.render(),/data-rp-act="preview"/);
});

test('dupliceren wijzigt het origineel niet en opslaan vereist bevestiging met dezelfde revisie',async t=>{
  const css=globalThis.CSS;
  globalThis.CSS={escape:String};
  t.after(()=>{globalThis.CSS=css;});
  const {page,click,change,requests}=await harness();
  await click('duplicate','sales');
  assert.match(page.render(),/Kopie van Verkoper/);
  await click('tab','actions');
  change({rpPermission:'leads.edit'},'',true);
  await click('tab','scopes');
  change({rpScope:'leads'},'own');
  await click('save');
  assert.equal(requests.length,2);
  assert.equal(requests[1].roles[0].id,undefined);
  assert.equal(requests[1].roles[0].scopes.leads,'own');
  assert.deepEqual(requests[1].roles[0].permissions,['menu.leads','leads.note','leads.edit']);
  assert.match(page.render(),/1 gebruiker/);
  assert.match(page.render(),/Notities toevoegen/);
  await click('cancel');
  assert.equal(requests.length,2);
  assert.equal(page.isEditing(),true);
  await click('save');await click('confirm');
  assert.deepEqual(requests[3],{...requests[1],revision:4,confirm:true});
  assert.equal(page.isEditing(),false);
});

test('matrix groepeert gewijzigde rollen en negeert teruggedraaide keuzes',async t=>{
  const css=globalThis.CSS;globalThis.CSS={escape:String};t.after(()=>{globalThis.CSS=css;});
  const {page,click,change,requests}=await harness();
  await click('view','matrix');
  change({rpMatrix:'sales',rpKey:'leads.note'},'',false);
  assert.equal(page.isEditing(),true);
  change({rpMatrix:'sales',rpKey:'leads.note'},'',true);
  assert.equal(page.isEditing(),false);
  change({rpMatrix:'reader',rpKey:'offers.note'},'',true);
  change({rpMatrix:'sales',rpKey:'leads.create'},'',true);
  await click('save-matrix');
  assert.deepEqual(requests.at(-1).roles.map(r=>r.id),['reader','sales']);
});

test('meerdere rollen per bedrijf behouden uitzonderingen tot expliciet herstel',async t=>{
  const css=globalThis.CSS;globalThis.CSS={escape:String};t.after(()=>{globalThis.CSS=css;});
  const {page,click,change,requests}=await harness();
  page.editUser('l');
  change({rpAdd:'f'},'reader');
  change({rpAdd:'h'},'reader');
  await click('tab','exceptions');
  assert.match(page.render(),/1 persoonlijke uitzondering/);
  change({rpCompany:'f',rpOverride:'offers.download'},'true');
  await click('save');
  assert.deepEqual(requests.at(-1).assignments,{f:['sales','reader'],h:['reader']});
  assert.deepEqual(requests.at(-1).exceptions,{f:{'leads.note':false,'offers.download':true}});
  await click('cancel');await click('restore');await click('confirm');
  assert.equal(requests.length,2);
  await click('save');
  assert.deepEqual(requests.at(-1).exceptions,{});
});

test('laatste rol verwijderen vraagt vooraf om bevestiging voor het wissen van uitzonderingen',async()=>{
  const {page,click,requests}=await harness();
  page.editUser('l');
  await click('remove-role','sales',{rpCompany:'f'});
  assert.match(page.render(),/Laatste rol verwijderen/);
  await click('confirm');await click('save');
  assert.deepEqual(requests.at(-1).assignments,{});
  assert.deepEqual(requests.at(-1).exceptions,{});
});

test('geschiedenis is veilig weergegeven en voorbeeld opent voor de gekozen gebruiker',async()=>{
  const {page,click,previews}=await harness();
  await click('view','history');
  assert.match(page.render(),/Verkoper &amp; administratie/);
  await click('view','users');
  await click('preview','l');
  assert.deepEqual(previews,['l']);
  page.reset();
  assert.doesNotMatch(page.render(),/Lies|Verkoper/);
});
