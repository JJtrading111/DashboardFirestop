import {scopeFor} from '../public/permissions.mjs';
import {hasCompanyScope,hasRouteAccess,isNavigationAdmin} from '../public/model.mjs';
import {randomBytes,createHash} from 'node:crypto';
const hash=value=>createHash('sha256').update(value).digest('hex');
const newToken=()=>randomBytes(32).toString('base64url');
// Bind every request to the current permissions, including existing leases.
// Do not forward the user's permissions for unrelated modules to the calculator.
function policy(user,cid){
  if(!user.rbac)return {};
  const permissions=(user.rbac.byCompany[cid]?.permissions||[]).filter(key=>/^(?:calculator\.|finance\.|offers\.(?:send|download|convert)|projects\.create|admin\.customers|menu\.customers)/.test(key));
  return {policy:{permissions,ownFinance:scopeFor(user,'finance',cid)==='own',ownOnly:scopeFor(user,'calculator',cid)==='own'}};
}
const adminPurposes=['catalog','company-terms','dv-offer-texts','company-install'];
const canManageDvTexts=user=>isNavigationAdmin(user)&&hasRouteAccess(user,'dv-offer-texts');

export function steelIdentity({db,readState,canCalculate,settings,fail}) {
  db.exec(`CREATE TABLE IF NOT EXISTS steel_identity (
    digest TEXT PRIMARY KEY, session_hash TEXT NOT NULL, company TEXT NOT NULL, purpose TEXT NOT NULL,
    expires INTEGER NOT NULL, project INTEGER NOT NULL DEFAULT 0
  ); CREATE INDEX IF NOT EXISTS steel_identity_expiry ON steel_identity(expires)`);
  function issue(session,cid,purpose,project=0,job=null) {
    if(purpose==='dv-offer-texts'&&!canManageDvTexts(session.user))fail(403,'Alleen beschikbaar voor hoofdbeheer.');
    const workspace=cid===''&&(purpose==='open'||purpose==='session');
    const snapshot=workspace?readState():null;
    if(workspace?!snapshot.companies.some(c=>canCalculate(session.user,c.id,snapshot)):adminPurposes.includes(purpose)?!session.user||hasCompanyScope(session.user)||session.user.role!=='hoofdbeheerder':!canCalculate(session.user,cid))fail(403,'Geen calculatierechten voor dit bedrijf.');
    const code=newToken(),expires=purpose==='session'?session.expires_at:Math.min(session.expires_at,Date.now()+60000);
    db.prepare('DELETE FROM steel_identity WHERE expires<=?').run(Date.now());
    db.prepare('INSERT INTO steel_identity VALUES(?,?,?,?,?,?)').run(hash(code),session.token_hash,cid,purpose,expires,job?JSON.stringify(job):project);
    return code;
  }
  function exchange(code,purpose) {
    if(typeof code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(code)||!['open','session','snapshot','list','create','resolve-flameguard','resolve-profile',...adminPurposes].includes(purpose))fail(401,'Ongeldige Calculator-aanmelding.');
    const row=db.prepare('SELECT i.*,s.user_id,s.expires_at FROM steel_identity i JOIN sessions s ON s.token_hash=i.session_hash WHERE i.digest=? AND i.purpose=? AND min(i.expires,s.expires_at)>?').get(hash(code),purpose,Date.now());
    if(!row)fail(401,'De dashboardaanmelding is verlopen.');
    const state=readState(),user=state.users.find(u=>u.id===row.user_id&&u.status==='actief'),company=state.companies.find(c=>c.id===row.company);
    if(purpose==='dv-offer-texts'&&!canManageDvTexts(user))fail(403,'De beheerrechten zijn ingetrokken.');
    if(purpose==='company-install'&&user&&row.company===''&&isNavigationAdmin(user)&&hasRouteAccess(user,'team')){
      db.prepare('DELETE FROM steel_identity WHERE digest=?').run(row.digest);
      return {userId:user.id,name:user.name,email:user.email,companyId:'',companyName:'',nativeId:null,projectId:0,job:JSON.parse(row.project)};
    }
    if(user&&row.company===''&&(purpose==='open'||purpose==='session')){
      const eligible=state.companies.filter(c=>canCalculate(user,c.id,state));
      if(!eligible.length)fail(403,'Je calculatierechten zijn ingetrokken.');
      const profiles=eligible.map(c=>({name:c.name,id:settings(c.id).nativeId,...policy(user,c.id)}));
      if(purpose==='open')db.prepare('DELETE FROM steel_identity WHERE digest=?').run(row.digest);
      return {userId:user.id,name:user.name,email:user.email,profiles,projectId:Number(row.project)||0,
        ...(purpose==='open'?{lease:issue({user,expires_at:row.expires_at,token_hash:row.session_hash},'','session')}:{})};
    }
    if(!user||!company||(adminPurposes.includes(purpose)?hasCompanyScope(user)||user.role!=='hoofdbeheerder':!canCalculate(user,company.id,state)))fail(403,'Calculatierechten zijn ingetrokken.');
    if(purpose!=='session')db.prepare('DELETE FROM steel_identity WHERE digest=?').run(row.digest);
    const config=settings(company.id);
    return {userId:user.id,name:user.name,email:user.email,...policy(user,company.id),companyId:company.id,companyName:company.name,nativeId:config.nativeId||null,sender:config.sender,projectId:Number(row.project)||0,job:['create','company-terms','dv-offer-texts','company-install'].includes(purpose)?JSON.parse(row.project):null,
      ...(purpose==='open'?{lease:issue({user,expires_at:row.expires_at,token_hash:row.session_hash},company.id,'session')}:{} )};
  }
  /** De gebruiker én het bedrijf achter een Calculator-aanmelding. */
  function calculatorWorkspace(code,nativeId){
    if(typeof code!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(code)||!Number.isSafeInteger(nativeId)||nativeId<1)fail(401,'Ongeldige Calculator-aanmelding.');
    const row=db.prepare(`SELECT i.company,s.user_id FROM steel_identity i JOIN sessions s ON s.token_hash=i.session_hash
      WHERE i.digest=? AND i.purpose='session' AND min(i.expires,s.expires_at)>?`).get(hash(code),Date.now());
    if(!row)fail(401,'De dashboardaanmelding is verlopen.');
    const state=readState(),actor=state.users.find(user=>user.id===row.user_id&&user.status==='actief');
    const company=state.companies.find(candidate=>settings(candidate.id).nativeId===nativeId);
    if(!actor||!company||row.company&&row.company!==company.id||!canCalculate(actor,company.id))fail(403,'Geen calculatierechten voor dit werkbedrijf.');
    return {actor,company};
  }
  const customerWorkspace=(code,nativeId)=>calculatorWorkspace(code,nativeId).actor;
  return {issue,exchange,customerWorkspace,calculatorWorkspace};
}
