import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createUserDossiers} from '../user-dossiers.mjs';
import {documentRulesHTML,documentAlertsBody,dossierBody} from '../public/user-dossiers-ui.mjs';

const user=(id,role,companyId='a',assignments)=>({id,name:id,role,companyId,status:'actief',
 ...(assignments?{roleBinding:{assignments,exceptions:{}},visibleCompanyIds:Object.keys(assignments),
 rbac:{byCompany:Object.fromEntries(Object.keys(assignments).map(cid=>[cid,{permissions:[],scopes:{admin:'selected'}}]))}}:{})});
function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const root=user('u-admin','hoofdbeheerder',null),old=user('historisch-profiel','zzp');
 const worker=user('werk','rol-a','a',{a:['rol-a','monteur'],b:['monteur']});
 const recipient=user('bureau','planner','a',{a:['planner','rol-b'],b:['administratie']});
 const state={users:[root,old,worker,recipient],companies:[{id:'a',name:'A'},{id:'b',name:'B'}]};
 const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
 const roles=['hoofdbeheerder','bedrijfsbeheerder','administratie','zzp','monteur','planner','rol-a','rol-b'].map(id=>({id,name:id}));
 const common={db,readState:()=>state,fail,now:()=>Date.parse('2026-03-01T10:00:00Z')};
 const d=createUserDossiers({...common,getRoles:()=>roles}),add=u=>d.act(root,{action:'add',label:'VCA',userId:u.id,expiresOn:'2026-03-14',filename:'vca.pdf',base64:'YQ=='}).documents[0];
 return {root,old,worker,recipient,roles,state,d,common,add};
}

test('oude meldingsregels blijven actief en nieuwe rollen krijgen geen ontvangers',t=>{
 const {root,old,recipient,roles,state,d,common,add}=setup(t);
 const legacy=createUserDossiers(common),saved=legacy.administration(root);
 saved.zzp={days:15,recipients:['administratie']};
 legacy.administration(root,{rules:saved});
 const config=d.administration(root);
 assert.deepEqual(config.zzp,saved.zzp);
 assert.deepEqual(config['rol-a'],{days:30,recipients:[]});
 assert.deepEqual(config.monteur,{days:30,recipients:[]});
 assert.deepEqual(config.beheerder,saved.beheerder);
 add(old);
 assert.equal(d.alerts(recipient).length,0); // administratie alleen in B
 assert.equal(d.alerts(user('oud','administratie')).length,1);
 config.zzp.recipients.push('rol-b');
 d.administration(root,{rules:config});
 assert.equal(d.alerts(recipient).length,1);
 const role=roles.find(r=>r.id==='rol-b');
 role.name='Hoofd <Planning>';
 const html=documentRulesHTML(d.administration(root),state.companies,roles);
 assert.match(html,/value="rol-b" checked> Hoofd &lt;Planning&gt;/);
 assert.doesNotMatch(html,/name="recipient-rol-b" value="rol-b"/);
 role.archived=true;
 const after=d.administration(root);
 assert.ok(!Object.hasOwn(after,'rol-b'));
 assert.deepEqual(after.zzp.recipients,['administratie']);
 assert.equal(d.alerts(recipient).length,0);
 assert.throws(()=>d.administration(root,{rules:config}),{status:400});
 after.zzp.recipients.push('rol-b');
 assert.throws(()=>d.administration(root,{rules:after}),{status:400});
});

test('alle combinaties worden binnen hetzelfde bedrijf gekoppeld en ontdubbeld, zonder toegang tot het bestand',t=>{
 const {root,worker,recipient,d,add,roles}=setup(t);
 const file=add(worker);
 assert.deepEqual(d.alerts(root),[]);
 const rules=d.administration(root);
 rules['rol-a']={days:15,recipients:['administratie']};
 rules.monteur={days:12,recipients:['planner']};
 d.administration(root,{rules});
 assert.deepEqual(d.alerts(recipient),[]); // andere rol in B, datum buiten termijn in A
 rules.monteur={days:17,recipients:['administratie']};
 d.administration(root,{rules});
 const [remote]=d.alerts(recipient);
 assert.equal(remote.company,'B');
 assert.equal(remote.role,'monteur');
 assert.equal(remote.daysLeft,13);
 assert.equal(remote.canOpen,false);
 assert.equal(remote.filename,undefined);
 assert.throws(()=>d.download(recipient,file.id),{status:404});
 assert.deepEqual(d.alerts({...recipient,visibleCompanyIds:['a']}),[]);
 assert.deepEqual(d.alerts({...recipient,status:'historisch'}),[]);
 rules['rol-a'].recipients.push('planner','rol-b');
 rules.monteur.recipients.push('planner','rol-a');
 d.administration(root,{rules});
 roles.find(r=>r.id==='rol-a').name='Uitvoer & controle';
 const alerts=d.alerts(recipient);
 assert.equal(alerts.length,1);
 assert.match(documentAlertsBody(alerts),/Uitvoer &amp; controle/);
 assert.equal(d.list(worker,worker.id).warningDays,17);
 assert.match(dossierBody({data:d.list(worker,worker.id)}),/Uitvoer &amp; controle/);
 assert.equal(d.summaries(root)[worker.id].expiring,1);
 assert.deepEqual(d.alerts(worker),[]);
 recipient.rbac.byCompany.a.permissions=['admin.readDossiers','menu.users'];
 assert.equal(d.alerts(recipient)[0].canOpen,true);
 assert.equal(d.list(recipient,worker.id).canEdit,false);
 recipient.rbac.byCompany.a.scopes.admin='own';
 assert.equal(d.alerts(recipient)[0].canOpen,false);
 assert.throws(()=>d.download(recipient,file.id),{status:404});
});
