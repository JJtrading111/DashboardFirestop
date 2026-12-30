import {dayAt,userColumns} from './db/core.mjs';
import {can,scopeFor} from '../public/permissions.mjs';

// De urenapp gebruikt fysieke werkplekken per bedrijf. Bepaal de toegestane
// handelingen telkens voor die werkplek, ook bij rollen in meerdere bedrijven.
export function hoursRights(user,cid) {
  if(!user?.rbac) return null;
  const scope=scopeFor(user,'hours',cid);
  if(!cid||scope==='none'||!can(user,'menu.uren',cid))return null;
  const grant=key=>can(user,'hours.'+key,cid);
  const team=scope!=='own';
  const viewOthers=team&&grant('viewOthers');
  const plan=team&&grant('plan');
  const manage=team&&grant('manage');
  const admin=viewOthers||plan||manage;
  const worker=!admin||grant('register')||grant('editOwn');
  const rates=viewOthers&&can(user,'finance.hourly',cid)&&!['none','own'].includes(scopeFor(user,'finance',cid));
  return {admin,worker,viewOthers,plan,manage,rates,register:grant('register'),editOwn:grant('editOwn'),
    editOthers:viewOthers&&grant('editOthers'),approve:viewOthers&&grant('approve'),
    export:viewOthers&&grant('export'),editRates:rates&&grant('editRates')};
}

export function hoursCompany(user) {
  if(!user?.rbac)return user?.companyId;
  return [user.companyId,...Object.keys(user.rbac.byCompany)].find(cid=>hoursRights(user,cid))??null;
}

export function hoursMembers(users,cid,viewer) {
  return users.flatMap(user=>{
    if(!user.rbac)return user.companyId===cid||user.id===viewer?.id?[user]:[];
    const rights=hoursRights(user,cid);
    // Een medewerker met extra taken moet planbaar blijven. Het beheerprofiel
    // wordt voor de duur van het verzoek geselecteerd, nooit permanent opgeslagen.
    return rights?[{...user,urenRole:rights.worker?'worker':'admin'}]:[];
  });
}

// Dashboard IDs remain stable when names, companies or email addresses change.
export function syncAccounts(sqlite,users) {
  const prior=new Map(sqlite.prepare('SELECT id,name,email,role,agency,active FROM gebruikers').all().map(row=>[row.id,row]));
  const upsert=sqlite.prepare(`INSERT INTO gebruikers(id,name,email,role,agency,active) VALUES(?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,role=excluded.role,agency=excluded.agency,active=excluded.active`);
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const linked=users.filter(user=>user.urenRole||user.id==='u-admin'&&user.role==='hoofdbeheerder');
    const ids=new Set(linked.map(user=>user.id));
    for(const row of prior.values())if(!ids.has(row.id)&&(row.active||row.email)){
      sqlite.prepare('UPDATE gebruikers SET active=0,email=NULL WHERE id=?').run(row.id);
      sqlite.prepare('DELETE FROM sessies WHERE user_id=?').run(row.id);
    }
    for(const user of linked)if(prior.get(user.id)?.email&&prior.get(user.id).email!==user.email)
      sqlite.prepare('UPDATE gebruikers SET email=NULL WHERE id=?').run(user.id);
    for(const user of linked) {
      const row=prior.get(user.id);
      const role=user.id==='u-admin'&&user.role==='hoofdbeheerder'?'admin':user.urenRole;
      const agency=['worker','agency'].includes(role)?user.urenAgency||null:null;
      const active=Number(user.status==='actief');
      if(row&&row.role===role&&row.agency===agency&&row.name===user.name&&row.email===user.email&&row.active===active)continue;
      upsert.run(user.id,user.name,user.email,role,agency,active);
      if(role==='worker'&&agency&&(row?.agency!==agency||row?.role!==role||!row?.active))
        sqlite.prepare('INSERT INTO bemiddelaar_historie VALUES(?,?,?) ON CONFLICT(user_id,from_day) DO UPDATE SET agency_id=excluded.agency_id').run(user.id,agency,dayAt(Date.now()));
      if(row&&(row.role!==role||!active))sqlite.prepare('DELETE FROM sessies WHERE user_id=?').run(user.id);
    }
    sqlite.exec('COMMIT');
  }catch(error){sqlite.exec('ROLLBACK');throw error;}
}

export function hoursSession(sqlite,session) {
  sqlite.prepare('INSERT OR IGNORE INTO sessies(digest,user_id,expires) VALUES(?,?,?)').run(session.token_hash,session.user.id,session.expires_at);
  return sqlite.prepare(`SELECT ${userColumns},s.digest,s.expires,s.pin,s.unlocked_until,s.failed,s.retry_after,s.demo FROM sessies s JOIN gebruikers u ON u.id=s.user_id WHERE s.digest=? AND u.id=? AND u.active=1`).get(session.token_hash,session.user.id);
}
