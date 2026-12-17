// Afzenderprofielen: van welk adres gaan offertes de deur uit, en hoe.
//
// Eén afzender kan bij meerdere bedrijven en meerdere gebruikers horen. Per
// bedrijf en per gebruiker kan één afzender de standaard zijn; die staat
// voorgevuld in het verzendvenster en wordt gebruikt door de wachtrij.
//
// Drie routes:
//   smtp     — de mailserver van het bedrijf zelf (server, poort, inloggegevens)
//   service  — de centrale verzenddienst (Resend), met een geverifieerd domein
//   graph    — Microsoft 365 van MS Group, via de bestaande app-registratie
//
// Het wachtwoord van een SMTP-afzender wordt versleuteld opgeslagen met
// MAIL_ENCRYPTION_KEY en komt nooit terug naar de browser.
import {randomUUID,randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';

export const ROUTES=['smtp','service','graph'];
export const SECURITY=['starttls','tls','geen'];
const EMAIL=/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
export const validEmail=v=>typeof v==='string'&&v.length<=254&&EMAIL.test(v.trim());
const text=(v,max)=>String(v??'').replace(/[\r\n\t]+/g,' ').trim().slice(0,max);

/** Versleutelt met AES-256-GCM, net als de bronnen van de scraper. */
function cipher(encryptionKey){
  if(!encryptionKey)return null;
  const key=Buffer.from(encryptionKey,'base64url');
  if(key.length!==32||key.toString('base64url')!==encryptionKey)throw Error('MAIL_ENCRYPTION_KEY must be 32 random bytes encoded as base64url.');
  return {
    seal(value){
      const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);
      return Buffer.concat([iv,c.update(Buffer.from(value,'utf8')),c.final(),c.getAuthTag()]).toString('base64');
    },
    open(stored){
      const raw=Buffer.from(stored,'base64');
      const d=createDecipheriv('aes-256-gcm',key,raw.subarray(0,12));
      d.setAuthTag(raw.subarray(raw.length-16));
      return Buffer.concat([d.update(raw.subarray(12,raw.length-16)),d.final()]).toString('utf8');
    },
  };
}

export function createSenderStore({db,transaction,fail=(code,message)=>{throw Error(message)},encryptionKey='',now=Date.now}){
  const slot=cipher(encryptionKey);
  db.exec(`CREATE TABLE IF NOT EXISTS steel_senders(
    id TEXT PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL,reply_to TEXT NOT NULL DEFAULT '',
    route TEXT NOT NULL DEFAULT 'smtp',host TEXT NOT NULL DEFAULT '',port INTEGER NOT NULL DEFAULT 587,
    security TEXT NOT NULL DEFAULT 'starttls',username TEXT NOT NULL DEFAULT '',secret TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL,updated INTEGER NOT NULL,tested INTEGER,last_error TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS steel_sender_links(
    sender TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('company','user')),ref TEXT NOT NULL,
    preferred INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(kind,ref,sender));`);
  const query=(sql,...args)=>db.prepare(sql).all(...args),one=(sql,...args)=>db.prepare(sql).get(...args),run=(sql,...args)=>db.prepare(sql).run(...args);

  const links=id=>query('SELECT kind,ref,preferred FROM steel_sender_links WHERE sender=?',id);
  /** Wat de browser mag zien: nooit het wachtwoord, wel of er één is. */
  function publicSender(row){
    const own=links(row.id);
    return {
      id:row.id,name:row.name,email:row.email,replyTo:row.reply_to,route:row.route,
      host:row.host,port:row.port,security:row.security,username:row.username,
      hasSecret:!!row.secret,tested:row.tested??null,lastError:row.last_error,
      companies:own.filter(l=>l.kind==='company').map(l=>l.ref),
      users:own.filter(l=>l.kind==='user').map(l=>l.ref),
      defaultFor:own.filter(l=>l.preferred).map(l=>l.kind+':'+l.ref),
    };
  }
  const list=()=>query('SELECT * FROM steel_senders ORDER BY name,email').map(publicSender);
  const revision=id=>one('SELECT updated FROM steel_senders WHERE id=?',id)?.updated;
  const get=id=>{const row=one('SELECT * FROM steel_senders WHERE id=?',id);return row?publicSender(row):null;};

  /** Alles wat nodig is om te versturen, inclusief wachtwoord. Blijft op de server. */
  function credentials(id){
    const row=one('SELECT * FROM steel_senders WHERE id=?',id);
    if(!row)return null;
    let password='';
    if(row.secret){
      if(!slot)throw Error('MAIL_ENCRYPTION_KEY ontbreekt, het wachtwoord kan niet worden gelezen.');
      password=slot.open(row.secret);
    }
    return {id:row.id,name:row.name,email:row.email,replyTo:row.reply_to,route:row.route,
      host:row.host,port:row.port,security:row.security,username:row.username,password};
  }

  /**
   * Opslaan. Zonder id een nieuwe afzender. Een leeg wachtwoord laat het
   * bestaande wachtwoord staan. `companies` en `users` zijn complete lijsten;
   * `defaultFor` bevat 'company:<id>' of 'user:<id>' voor de standaardkeuze.
   */
  const write=fn=>db.isTransaction?fn():transaction(fn);
  function save(input,{companyIds=[],userIds=[]}={}){
    const bestaand=input.id?one('SELECT * FROM steel_senders WHERE id=?',input.id):null;
    if(input.id&&!bestaand)fail(404,'Deze afzender bestaat niet meer.');
    const route=ROUTES.includes(input.route)?input.route:'smtp';
    const email=String(input.email??'').trim().toLowerCase();
    if(!validEmail(email))fail(400,'Vul een geldig afzenderadres in.');
    const replyTo=String(input.replyTo??'').trim().toLowerCase();
    if(replyTo&&!validEmail(replyTo))fail(400,'Vul een geldig antwoordadres in, of laat het leeg.');
    const name=text(input.name,120)||email;
    const security=SECURITY.includes(input.security)?input.security:'starttls';
    const host=text(input.host,200).toLowerCase();
    const opgegeven=input.port!==undefined&&input.port!==null&&input.port!=='';
    const port=opgegeven?Number(input.port):(security==='tls'?465:587);
    if(!Number.isInteger(port)||port<1||port>65535)fail(400,'Vul een geldige poort in (1 tot 65535).');
    const username=text(input.username,200);
    const wachtwoord=typeof input.password==='string'?input.password:'';
    if(route==='smtp'){
      if(!host)fail(400,'Vul de mailserver in, bijvoorbeeld smtp.bedrijf.nl.');
      if(!username)fail(400,'Vul de gebruikersnaam van het mailaccount in.');
      if(!bestaand?.secret&&!wachtwoord)fail(400,'Vul het wachtwoord van het mailaccount in.');
      if(wachtwoord&&!slot)fail(409,'Zet eerst MAIL_ENCRYPTION_KEY klaar; zonder die sleutel wordt een wachtwoord niet opgeslagen.');
    }
    const companies=[...new Set(companyIds.map(String))],users=[...new Set(userIds.map(String))];
    const keuzes=Array.isArray(input.defaultFor)?input.defaultFor.map(String):[];
    const id=bestaand?.id||randomUUID();
    const tijd=Math.max(now(),(bestaand?.updated??-1)+1);
    const secret=wachtwoord&&route==='smtp'?slot.seal(wachtwoord):route==='smtp'?(bestaand?.secret||''):'';
    write(()=>{
      if(bestaand){
        run(`UPDATE steel_senders SET name=?,email=?,reply_to=?,route=?,host=?,port=?,security=?,username=?,secret=?,updated=?,
          tested=CASE WHEN ?=1 THEN NULL ELSE tested END,last_error='' WHERE id=?`,
          name,email,replyTo,route,route==='smtp'?host:'',port,security,route==='smtp'?username:'',secret,tijd,
          bestaand.host!==host||bestaand.username!==username||bestaand.secret!==secret||bestaand.route!==route?1:0,id);
      }else{
        run(`INSERT INTO steel_senders(id,name,email,reply_to,route,host,port,security,username,secret,created,updated)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,id,name,email,replyTo,route,route==='smtp'?host:'',port,security,route==='smtp'?username:'',secret,tijd,tijd);
      }
      run('DELETE FROM steel_sender_links WHERE sender=?',id);
      for(const [kind,refs] of [['company',companies],['user',users]])for(const ref of refs){
        const preferred=keuzes.includes(kind+':'+ref)?1:0;
        // Per bedrijf of gebruiker is er maar één standaard.
        if(preferred)run('UPDATE steel_sender_links SET preferred=0 WHERE kind=? AND ref=?',kind,ref);
        run('INSERT INTO steel_sender_links(sender,kind,ref,preferred) VALUES(?,?,?,?)',id,kind,ref,preferred);
      }
    });
    return get(id);
  }

  function remove(id){
    if(!one('SELECT 1 FROM steel_senders WHERE id=?',id))fail(404,'Deze afzender bestaat niet meer.');
    write(()=>{run('DELETE FROM steel_sender_links WHERE sender=?',id);run('DELETE FROM steel_senders WHERE id=?',id);});
  }

  const markTested=(id,error='')=>run('UPDATE steel_senders SET tested=?,last_error=? WHERE id=?',error?null:now(),String(error||'').slice(0,200),id);

  /** De afzenders die deze gebruiker voor dit bedrijf mag gebruiken, standaard eerst. */
  function available({companyId='',userId=''}={}){
    const rijen=query(`SELECT s.*,
        MAX(CASE WHEN l.kind='user' AND l.ref=? THEN 1 ELSE 0 END) AS van_gebruiker,
        MAX(CASE WHEN l.kind='user' AND l.ref=? THEN l.preferred ELSE 0 END) AS standaard_gebruiker,
        MAX(CASE WHEN l.kind='company' AND l.ref=? THEN 1 ELSE 0 END) AS van_bedrijf,
        MAX(CASE WHEN l.kind='company' AND l.ref=? THEN l.preferred ELSE 0 END) AS standaard_bedrijf
      FROM steel_senders s JOIN steel_sender_links l ON l.sender=s.id
      GROUP BY s.id HAVING van_gebruiker=1 OR van_bedrijf=1`,userId,userId,companyId,companyId);
    return rijen
      .map(r=>({...publicSender(r),preferred:!!r.standaard_gebruiker||!r.standaard_gebruiker&&!!r.standaard_bedrijf,
        rank:r.standaard_gebruiker?0:r.van_gebruiker?1:r.standaard_bedrijf?2:3}))
      .sort((a,b)=>a.rank-b.rank||a.name.localeCompare(b.name))
      .map(({rank,...rest})=>rest);
  }

  /**
   * Welke afzender hoort hier standaard bij? Eerst de eigen keuze van de
   * gebruiker, dan die van het bedrijf, en anders de enige afzender van dat
   * bedrijf. Geen enkele koppeling betekent: terugvallen op Microsoft 365.
   */
  function resolve({companyId='',userId=''}={}){
    const keuzes=available({companyId,userId});
    if(!keuzes.length)return null;
    const eigen=keuzes.find(s=>s.defaultFor.includes('user:'+userId));
    if(eigen)return eigen;
    const bedrijf=keuzes.find(s=>s.defaultFor.includes('company:'+companyId));
    if(bedrijf)return bedrijf;
    const vanBedrijf=keuzes.filter(s=>s.companies.includes(companyId));
    if(vanBedrijf.length===1)return vanBedrijf[0];
    const vanGebruiker=keuzes.filter(s=>s.users.includes(userId));
    if(vanGebruiker.length===1)return vanGebruiker[0];
    return null;
  }

  /** Mag deze gebruiker met deze afzender versturen? */
  const allowed=(id,{companyId='',userId=''}={})=>available({companyId,userId}).some(s=>s.id===id);
  /** Opruimen als een bedrijf of gebruiker verdwijnt. */
  const forget=(kind,ref)=>run('DELETE FROM steel_sender_links WHERE kind=? AND ref=?',kind,ref);

  return {list,get,revision,save,remove,credentials,available,resolve,allowed,markTested,forget,ready:()=>!!slot};
}
