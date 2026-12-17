import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createUserDossiers,documentDaysLeft,canManageDossier} from '../user-dossiers.mjs';
import {dashboardRoles,dossierRole,hasRouteAccess} from '../public/model.mjs';
import {dossierBody,documentAlertsBody,documentRulesHTML} from '../public/user-dossiers-ui.mjs';

const user=(id,role,companyId='a',extra={})=>({id,name:id,role,companyId,status:'actief',...extra});
const owner=user('u-admin','hoofdbeheerder'),aAdmin=user('manager','bedrijfsbeheerder'),bAdmin=user('manager-b','bedrijfsbeheerder','b');
const zzp=user('contractor','zzp','a',{urenRole:'worker'}),other=user('other','zzp','b',{urenRole:'worker'}),admin=user('office','administratie'),inspector=user('inspector','inspecteur');
const now=Date.parse('2026-12-17T23:15:00Z'); // 18 december in Amsterdam
function fixture(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const s={users:[owner,aAdmin,bAdmin,zzp,other,admin,inspector],companies:[{id:'a',name:'Bedrijf A'},{id:'b',name:'Bedrijf B'}]};
 const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
 return{db,s,dossiers:createUserDossiers({db,readState:()=>s,fail,now:()=>now})};
}
const file={filename:'VCA.pdf',base64:Buffer.from('%PDF-1.7 valid test').toString('base64')};
const add=(d,actor=owner,member=zzp,expiresOn='2027-01-05')=>d.act(actor,{action:'add',userId:member.id,label:'VCA',expiresOn,...file});
const status=n=>err=>err.status===n;

test('six business roles with two preserved admin scopes and safe new menu defaults',()=>{
 assert.equal(new Set(dashboardRoles.map(dossierRole)).size,6);
 assert.equal(hasRouteAccess(user('calc','calculator'),'calculator'),true);
 assert.equal(hasRouteAccess(user('calc','calculator'),'nieuw'),true);
 assert.equal(hasRouteAccess(user('calc','calculator'),'users'),false);
 assert.equal(hasRouteAccess(zzp,'uren'),true);
 assert.equal(hasRouteAccess(zzp,'offers'),false);
 assert.equal(hasRouteAccess(zzp,'users'),false);
 assert.equal(hasRouteAccess(inspector,'maintenance-inspect'),true);
 assert.equal(hasRouteAccess(inspector,'maintenance'),false);
 assert.equal(hasRouteAccess(admin,'projects'),true);
 assert.equal(hasRouteAccess(admin,'settings'),false);
 assert.equal(hasRouteAccess({...admin,menuAccess:{settings:true}},'settings'),true);
});
test('private dossier storage, permissions, metadata changes, file replacement and deletion',t=>{
 const {db,dossiers:d}=fixture(t);
 const saved=add(d).documents[0];
 assert.equal(saved.label,'VCA');assert.equal(saved.expiresOn,'2027-01-05');assert.equal(saved.daysLeft,18);
 assert.ok(!JSON.stringify(saved).includes(file.base64));
 assert.equal(d.list(zzp,zzp.id).canEdit,false);
 assert.equal(d.list(aAdmin,zzp.id).canEdit,true);
 assert.equal(canManageDossier({...aAdmin,visibleCompanyIds:['b']},zzp),false);
 assert.equal(d.download(zzp,saved.id).bytes.toString(),'%PDF-1.7 valid test');
 for(const actor of [admin,bAdmin,other,inspector]){
  assert.throws(()=>d.list(actor,zzp.id),status(404));
  assert.throws(()=>d.download(actor,saved.id),status(404));
 }
 assert.throws(()=>add(d,zzp),status(404));
 assert.throws(()=>d.act(zzp,{action:'delete',id:saved.id,confirmed:true}),status(404));
 assert.throws(()=>add(d,bAdmin),status(404));
 assert.throws(()=>add(d,owner,zzp,'2026-02-30'),status(400));
 assert.throws(()=>d.act(owner,{action:'add',userId:zzp.id,label:'VCA',filename:'evil.html',base64:file.base64}),status(400));
 assert.throws(()=>d.act(owner,{action:'add',userId:zzp.id,label:'VCA',filename:'test.pdf',base64:'bad data'}),status(400));
 const changed=d.act(aAdmin,{action:'update',id:saved.id,label:'VCA VOL',expiresOn:'',filename:'new.pdf',base64:Buffer.from('updated').toString('base64')}).documents[0];
 assert.equal(changed.expiresOn,null);assert.equal(changed.daysLeft,null);assert.equal(changed.label,'VCA VOL');
 assert.equal(d.download(owner,saved.id).bytes.toString(),'updated');
 assert.throws(()=>d.act(owner,{action:'delete',id:saved.id}),status(400));
 d.act(owner,{action:'delete',id:saved.id,confirmed:true});
 assert.throws(()=>d.download(owner,saved.id),status(404));
 assert.equal(db.prepare('SELECT count(*) n FROM user_documents').get().n,0);
});
test('document alerts follow configured role, company and calendar dates, never leak bytes',t=>{
 const {dossiers:d}=fixture(t);
 add(d,owner,zzp,'2026-12-17');add(d,owner,zzp,'2027-01-05');add(d,owner,zzp,'2027-02-01');add(d,owner,zzp,'');
 add(d,owner,other,'2026-12-19');
 assert.equal(documentDaysLeft('2026-12-18',now),0);
 assert.equal(d.alerts(owner).length,3);assert.equal(d.alerts(aAdmin).length,2);assert.equal(d.alerts(bAdmin).length,1);
 assert.equal(d.alerts(admin).length,0);
 const rules=d.administration(owner);rules.zzp={days:20,recipients:['administratie','inspecteur']};
 assert.throws(()=>d.administration(aAdmin,{rules}),status(403));
 assert.throws(()=>d.administration(owner,{rules:{...rules,zzp:{days:30,recipients:['zzp']}}}),status(400));
 d.administration(owner,{rules});
 assert.equal(d.alerts(owner).length,0);
 const alerts=d.alerts(admin);assert.equal(alerts.length,2);
 assert.equal(alerts[0].daysLeft,-1);assert.equal(alerts[0].canOpen,false);
 assert.equal(alerts.some(a=>a.userId===other.id||a.filename||a.base64),false);
 assert.equal(d.alerts(inspector).length,2);
 assert.deepEqual(d.summaries(owner)[zzp.id],{total:4,expiring:1,expired:1});
 assert.deepEqual(d.summaries(zzp),{});
 rules.zzp={days:20,recipients:[]};d.administration(owner,{rules});
 assert.deepEqual(d.alerts(admin),[]);
 d.removeUser(zzp.id);assert.deepEqual(d.list(zzp,zzp.id).documents,[]);
});
test('dossier and notification UI escapes metadata and presents read-only download, dates and configuration',t=>{
 const {dossiers:d}=fixture(t);add(d);
 const own=dossierBody({data:d.list(zzp,zzp.id)});
 assert.match(own,/VCA/);assert.match(own,/05-01-2027/);assert.match(own,/Downloaden/);
 assert.doesNotMatch(own,/Document toevoegen|data-action="document-delete"/);
 assert.match(dossierBody({data:d.list(owner,zzp.id),editId:'new'}),/Afloopdatum \(optioneel\)/);
 assert.match(documentAlertsBody(d.alerts(owner)),/Dossier openen/);
 assert.match(documentRulesHTML(d.administration(owner)),/recipient-zzp/);
 assert.doesNotMatch(documentRulesHTML(d.administration(owner)),/name="recipient-zzp" value="zzp"/);
 assert.match(documentAlertsBody([{label:'<script>',userName:'U',company:'A',role:'zzp',expiresOn:'2026-12-17',daysLeft:-1}]),/&lt;script&gt;/);
});

test('global administrator dossiers can route expiry alerts to a chosen company without exposing files',t=>{
 const {s,dossiers:d}=fixture(t),global=user('global','hoofdbeheerder',null);
 s.users.push(global);
 add(d,owner,global,'2026-12-17');
 assert.equal(d.alerts(admin).length,0);
 const rules=d.administration(owner);
 rules.beheerder.companyId='a';
 d.administration(owner,{rules});
 const alerts=d.alerts(admin);
 assert.equal(alerts.length,1);assert.equal(alerts[0].userId,global.id);assert.equal(alerts[0].canOpen,false);
 assert.throws(()=>d.download(admin,alerts[0].id),status(404));
 assert.equal(d.alerts(user('remote-office','administratie','b')).length,0);
});
