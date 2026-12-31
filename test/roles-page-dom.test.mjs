import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';
import {createRolesPage} from '../public/roles-page.mjs';

let JSDOM;
try { ({JSDOM}=await import(process.env.MSGROUP_JSDOM || 'jsdom')); } catch(e) {
  if(process.env.MSGROUP_JSDOM)throw e;
}

test('rolpagina in de DOM met de echte dashboard-API', {skip:!JSDOM&&'jsdom niet geïnstalleerd'}, async t=>{
  const original=globalThis.CSS;
  const {window}=new JSDOM('<main></main>');
  const main=window.document.querySelector('main');
  globalThis.CSS={escape:String};
  t.after(()=>{window.close();globalThis.CSS=original;});
  const origin='https://rollen.example.test';
  const email='admin@example.test', password='Test-rollen-dashboard-2026!';
  const app=createApp({dataDir:':memory:',publicOrigin:origin,publicOriginAliases:'',secureCookies:false,
    adminEmail:email,adminName:'Beheerder',adminPassword:password,bootstrapToken:'',demoCleanupId:'',seedDemoData:false});
  t.after(()=>app.close());
  let cookie='',csrf='';
  async function post(url,payload){
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]),{url,method:'POST',socket:{remoteAddress:'127.0.0.1'},
      headers:{host:new URL(origin).host,origin,'content-type':'application/json',cookie,'x-csrf-token':csrf}});
    const res={headers:{},setHeader(k,v){this.headers[k.toLowerCase()]=String(v);},writeHead(s,h={}){this.status=s;this.headersSent=true;for(const [k,v] of Object.entries(h))this.setHeader(k,v);},end(text){this.bytes=Buffer.from(text||'');}};
    await app.handler(req,res);
    const data=JSON.parse(res.bytes.toString());
    assert.equal(res.status,200,JSON.stringify(data).slice(0,200));
    if(url.endsWith('/login')){cookie=res.headers['set-cookie'].split(';')[0];csrf=data.csrfToken;}
    return data;
  }
  await post('/api/auth/login',{email,password});
  const call=(type,payload)=>post('/api/action',{type,payload,companyId:'c-noord'});
  const extra=(await call('company.create',{name:'Hestia'})).result.company.id;
  const invite=(await call('invitation.create',{name:'Lies',email:'lies@example.test',role:'verkoper',companyId:'c-noord'})).result;
  await post('/api/auth/activate',{token:invite.token,name:'Lies',password});
  const request=payload=>post('/api/roles',payload);
  const refresh=()=>{main.innerHTML=page.render();page.bind(main);};
  const page=createRolesPage({request,refresh});
  const find=selector=>{
    const el=main.querySelector(selector);
    assert.ok(el,'Niet gevonden '+selector+' '+main.querySelector('.rp-error:not(:empty)')?.textContent);
    return el;
  };
  const button=(act,id)=>find('[data-rp-act="'+act+'"]'+(id?'[data-rp-id="'+id+'"]':'')).click();
  const enter=(selector,value,event='change')=>{
    const el=find(selector);
    el.value=value;
    el.dispatchEvent(new window.Event(event,{bubbles:true}));
  };
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const save=async (action='save')=>{
    button(action);await tick();find('[role="alertdialog"]');
    button('confirm');await tick();
    assert.equal(main.querySelector('.rp-modal'),null,main.querySelector('.rp-modal .rp-error')?.textContent);
  };
  await page.load();
  assert.equal(main.querySelectorAll('.rp-row').length,17);
  button('create');enter('[data-rp-field="name"]','Test rol','input');
  button('tab','menu');find('[data-rp-permission="menu.leads"]').click();
  button('tab','actions');enter('[data-rp-query="actions"]','Notities','input');
  find('[data-rp-permission="leads.note"]').click();
  button('tab','scopes');enter('[data-rp-scope="leads"]','selected');
  await save();
  const roles=await request({action:'list'}),role=roles.roles.find(r=>r.name==='Test rol');
  assert.deepEqual(role.permissions,['leads.note','menu.leads']);
  button('view','matrix');enter('[data-rp-filter="matrix"]','leads');
  find('[data-rp-matrix="'+role.id+'"][data-rp-key="leads.callback"]').click();
  await save('save-matrix');
  button('view','users');
  const user=roles.users.find(u=>u.name==='Lies');
  button('user',user.id);
  enter('[data-rp-add="'+extra+'"]',role.id);
  button('tab','exceptions');
  enter('[data-rp-enterprise]',extra);
  enter('[data-rp-override="leads.note"]','false');
  await save();
  const fresh=(await request({action:'list'})).users.find(u=>u.id===user.id);
  assert.deepEqual(fresh.assignments[extra],[role.id]);
  assert.deepEqual(fresh.effective[extra].permissions,['leads.callback','menu.leads']);
  const savedUser=async ()=>(await request({action:'list'})).users.find(u=>u.id===user.id);
  page.editUser(user.id,{allCompanies:true});
  assert.equal(find('[data-rp-company]').value,user.companyId);
  assert.equal(main.querySelectorAll('[data-rp-act="remove-role"][data-rp-id="verkoper"]').length,roles.companies.length);
  assert.equal(main.querySelector('[data-rp-add-all] option[value="verkoper"]'),null);
  button('save');await tick();find('[role="alertdialog"]');
  assert.deepEqual((await savedUser()).assignments,fresh.assignments);
  button('confirm');await tick();
  const expanded=await savedUser();
  assert.equal(expanded.companyId,user.companyId);
  assert.deepEqual(expanded.exceptions,fresh.exceptions);
  assert.deepEqual(expanded.assignments[extra],[role.id,'verkoper']);
  assert.equal(expanded.effective[extra].permissions.includes('leads.note'),false);
  button('user',user.id);
  assert.equal(find('[data-rp-status]').textContent,'');
  enter('[data-rp-add-all]',role.id);
  await save();
  const combined=await savedUser();
  assert.deepEqual(combined.exceptions,fresh.exceptions);
  for(const {id} of roles.companies){
    assert.deepEqual(combined.assignments[id],id===extra?[role.id,'verkoper']:['verkoper',role.id]);
  }
  button('view','history');assert.match(find('.rp-history').textContent,/Test rol/);
  button('view','list');button('edit',role.id);
  assert.equal(find('[data-rp-act="delete"]').disabled,true);
});

test('Alle bedrijven vereist volledige beheerrechten en kiest bij meerdere rollen nooit zelf', {skip:!JSDOM&&'jsdom niet geïnstalleerd'},async t=>{
  const {window}=new JSDOM('<main></main>');
  t.after(()=>window.close());
  const main=window.document.querySelector('main');
  const user={id:'u',companyId:'b',assignments:{b:['lezer']},exceptions:{},canEdit:true};
  const data={canAssign:true,canAssignAll:false,groups:[],allowed:[],history:[],users:[user],
    roles:['lezer','planner','beschermd','inactief','beperkt'].map(id=>({id,name:id,protected:id==='beschermd',archived:id==='inactief',
      scopes:{projects:'company'},permissions:id==='beperkt'?['projects.plan']:[]})),
    companies:[{id:'a',name:'A'},{id:'b',name:'B'}]};
  const page=createRolesPage({request:async()=>data,refresh:()=>{main.innerHTML=page.render();page.bind(main);}});
  await page.load();
  const open=()=>{
    page.editUser(user.id,{allCompanies:true});
    assert.equal(main.querySelector('[data-rp-status]').textContent,'');
    return main.querySelector('[data-rp-add-all]');
  };
  assert.equal(open(),null);
  data.canAssignAll=true;
  user.canEdit=false;
  assert.equal(open(),null);
  user.canEdit=true;
  data.canAssign=false;
  assert.equal(open(),null);
  data.canAssign=true;
  for(const ids of [[],['beschermd'],['inactief'],['beperkt'],['lezer','planner']]){
    user.assignments.b=ids;
    assert.deepEqual([...open().options].map(option=>option.value),['','lezer','planner']);
  }
  const picker=main.querySelector('[data-rp-add-all]');
  picker.value='planner';
  picker.dispatchEvent(new window.Event('change',{bubbles:true}));
  assert.equal(main.querySelectorAll('[data-rp-act="remove-role"][data-rp-id="planner"]').length,2);
  assert.equal(main.querySelectorAll('[data-rp-act="remove-role"][data-rp-id="lezer"]').length,1);
  assert.match(main.querySelector('.rp-alert').textContent,/eigen bedrijf/);
  assert.deepEqual(user.assignments,{b:['lezer','planner']});
});

test('alleen inzage laat een klant en contactpersoon lezen zonder bewerkknoppen', {skip:!JSDOM&&'jsdom niet geïnstalleerd'}, async t=>{
  const {mountCustomers}=await import('../public/customers-ui.mjs');
  const {window}=new JSDOM('<main></main>');
  t.after(()=>window.close());
  const main=window.document.querySelector('main');
  const definitions={customer:[{key:'name',label:'Naam',type:'text'}],contact:[]};
  const customer={id:'123',values:{name:'Voorbeeld'},contactCount:1};
  const contacts=[{id:'p1',values:{firstName:'Marit',lastName:'Visser'}}],requests=[];
  mountCustomers(main,{editable:false,api:async path=>{
    requests.push(path);
    return path==='/api/customers'?{customers:[customer],definitions}:{customer,contacts,definitions};
  }});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(main.querySelector('[data-customer-new]').hidden,true);
  const dialog=main.querySelector('dialog');
  dialog.showModal=()=>dialog.setAttribute('open','');
  main.querySelector('[data-customer-open]').click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(dialog.open,true);
  assert.match(dialog.textContent,/Marit Visser/);
  assert.equal(dialog.querySelector('input').disabled,true);
  assert.equal(dialog.querySelector('[data-customer-delete],[data-crm-save],[data-contact-edit],[data-contact-new],[data-contact-delete]'),null);
  dialog.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  assert.deepEqual(requests,['/api/customers','/api/customers/123']);
});

test('uitnodigen selecteert uitsluitend een toegestane rol bij wisseling van bedrijf', {skip:!JSDOM&&'jsdom niet geïnstalleerd'},async t=>{
  const {invitationAccessFields,handleInvitationChoice}=await import('../public/users-page.mjs');
  const {window}=new JSDOM(invitationAccessFields(['lezer','planner'],[{id:'a',name:'A'},{id:'b',name:'B'}],'lezer','a',{lezer:'Lezer',planner:'Planner'},{lezer:['a'],planner:['b']}));
  t.after(()=>window.close());
  const el=sel=>window.document.querySelector(sel);
  assert.equal(el('[data-invite-choice=allCompanies]'),null);
  assert.equal(el('[data-value=planner]').disabled,true);
  assert.equal(handleInvitationChoice(el('[data-value=b]')),true);
  assert.equal(el('[name=role]').value,'planner');
  assert.equal(el('[data-value=lezer]').disabled,true);
  assert.equal(el('[data-value=planner]').disabled,false);
});

test('Alle bedrijven behoudt rol en hoofdbedrijf en is exclusief met één of geen bedrijf', {skip:!JSDOM&&'jsdom niet geïnstalleerd'},async t=>{
  const {invitationAccessFields,handleInvitationChoice}=await import('../public/users-page.mjs');
  const fields=invitationAccessFields(['hoofdbeheerder','verkoper','planner'],[{id:'a',name:'Firestop'},{id:'b',name:'Hestia'}],
    'verkoper','a',{},{planner:['b']},['hoofdbeheerder','verkoper']);
  const {window}=new JSDOM('<form>'+fields+'</form>');
  t.after(()=>window.close());
  const el=sel=>window.document.querySelector(sel);
  const data=()=>Object.fromEntries(new window.FormData(el('form')));
  const selected=()=>[...window.document.querySelectorAll('[aria-label="Bedrijf"] [aria-pressed=true]')].map(b=>b.textContent.trim());
  const all=el('[data-invite-choice=allCompanies]');
  assert.deepEqual(selected(),['Firestop']);
  handleInvitationChoice(el('[data-value=b]'));
  handleInvitationChoice(all);
  assert.deepEqual(selected(),['Alle bedrijven']);
  assert.deepEqual(data(),{role:'verkoper',companyId:'b',allCompanies:'true'});
  assert.match(el('[data-up-invite-help]').textContent,/Hestia is het hoofdbedrijf/);
  assert.equal(handleInvitationChoice(el('[data-value=planner]')),false);
  handleInvitationChoice(el('[data-value=b]'));
  assert.equal(data().allCompanies,'false');
  handleInvitationChoice(el('[data-value=planner]'));
  assert.equal(all.disabled,true);
  handleInvitationChoice(el('[data-value=hoofdbeheerder]'));
  handleInvitationChoice(el('[data-value=""]'));
  assert.deepEqual(selected(),['Geen bedrijf']);
  handleInvitationChoice(all);
  assert.deepEqual(selected(),['Alle bedrijven']);
  assert.equal(data().companyId,'a');
  handleInvitationChoice(el('[data-value=a]'));
  assert.deepEqual(selected(),['Firestop']);
});
