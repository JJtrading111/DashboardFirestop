import {defaultOfferFormat,formatOfferNumber,validOfferFormat} from './offer-number-format.mjs';

export function offerNumbering({db,settings,fail}){
  db.exec(`CREATE TABLE IF NOT EXISTS offer_series(key TEXT PRIMARY KEY,next INTEGER NOT NULL,formats TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS offer_issued(job TEXT PRIMARY KEY, company TEXT NOT NULL, series TEXT NOT NULL, serial INTEGER NOT NULL, number TEXT NOT NULL, UNIQUE(company,number), UNIQUE(series,serial));
    CREATE INDEX IF NOT EXISTS offer_issued_company_serial ON offer_issued(company,serial);`);
  const row=key=>db.prepare('SELECT * FROM offer_series WHERE key=?').get(key);
  const write=db.prepare('INSERT INTO offer_series VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET next=excluded.next,formats=excluded.formats');
  const dashboardKey=id=>'dashboard:'+id;
  const nativeKey=id=>'calculator:'+id;
  function config(company,nativeId){
    const local=company&&row(dashboardKey(company));
    const native=nativeId&&row(nativeKey(nativeId));
    const last=company?db.prepare('SELECT max(serial) AS n FROM offer_issued WHERE company=?').get(company).n:0;
    return {key:nativeId?nativeKey(nativeId):dashboardKey(company),next:Math.max(local?.next||1,native?.next||1,(last||0)+1),formats:JSON.parse(native?.formats||local?.formats||JSON.stringify([defaultOfferFormat]))};
  }
  function forCompany(company){return config(company,settings(company).nativeId);}
  function save(company,p){
    const current=forCompany(company);
    if(current.key!==p.seriesKey)fail(409,'De bedrijfskoppeling is gewijzigd. Open de instellingen opnieuw.');
    if(JSON.stringify(current.formats)!==p.originalFormats)fail(409,'De nummerformaten zijn inmiddels gewijzigd. Ververs de pagina.');
    const formats=Array.isArray(p.formats)?[...new Set(p.formats)]:[];
    if(!formats.length||formats.length>12||!formats.every(validOfferFormat))fail(400,'Gebruik één volgnummer zoals {0000} per formaat. Optioneel zijn {jaar} en {type}.');
    let next=Number(p.next);
    if(!Number.isSafeInteger(next)||next<1||next>999999999)fail(400,'Kies een volgend nummer van 1 tot en met 999999999.');
    if(next===Number(p.originalNext))next=current.next;
    else if(current.next!==Number(p.originalNext))fail(409,'Er is inmiddels een nummer uitgegeven. Ververs de pagina.');
    const last=db.prepare('SELECT max(serial) AS n FROM offer_issued WHERE series=? OR company=?').get(current.key,company).n;
    if(last!=null&&next<=last)fail(409,'Het volgende nummer moet hoger zijn dan het laatst uitgegeven volgnummer ('+last+').');
    write.run(current.key,next,JSON.stringify(formats));
  }
  const used=db.prepare(`SELECT 1 FROM steel_offer_details o JOIN steel_jobs j ON o.job=j.id WHERE j.company=? AND o.job<>? AND
    coalesce(nullif(o.official_number,''),o.kind||'-'||strftime('%Y',j.created/1000,'unixepoch','+1 hour')||'-'||printf('%04d',o.sequence))=? LIMIT 1`);
  function assign(job,company,kind,at,choice,manual,preview=false){
    const prior=db.prepare('SELECT number FROM offer_issued WHERE job=?').get(job);
    if(prior)return prior.number;
    const cfg=forCompany(company),pattern=choice||cfg.formats[0];
    if(!cfg.formats.includes(pattern))fail(409,'Dit nummerformaat is gewijzigd. Open de offerte opnieuw.');
    let serial=cfg.next,number;
    while(serial<=999999999){
      number=manual||formatOfferNumber(pattern,serial,kind,at);
      if(!used.get(company,job,number)&&!db.prepare('SELECT 1 FROM offer_issued WHERE (company=? OR series=?) AND number=?').get(company,cfg.key,number))break;
      if(manual)fail(409,'Dit offertenummer is al in gebruik.');
      serial++;
    }
    if(serial>999999999)fail(409,'De nummerreeks is volledig gebruikt.');
    if(preview)return number;
    db.prepare('INSERT INTO offer_issued VALUES(?,?,?,?,?)').run(job,company,cfg.key,serial,number);
    write.run(cfg.key,serial+1,JSON.stringify(cfg.formats));
    db.prepare('UPDATE steel_offer_details SET official_number=? WHERE job=?').run(number,job);
    return number;
  }
  // Runs inside the preparation update transaction.
  function revise(job,company,kind,manual){
    const prior=db.prepare('SELECT * FROM offer_issued WHERE job=?').get(job);
    if(prior?.company===company&&manual){
      const cfg=forCompany(company);
      if(used.get(company,job,manual)||db.prepare('SELECT 1 FROM offer_issued WHERE job<>? AND (company=? OR series=? OR series=?) AND number=?').get(job,company,cfg.key,prior.series,manual))
        fail(409,'Dit offertenummer is al in gebruik.');
      db.prepare('UPDATE offer_issued SET number=? WHERE job=?').run(manual,job);
      return manual;
    }
    // Keep series counters monotonic, moving only this pending reservation.
    if(prior)db.prepare('DELETE FROM offer_issued WHERE job=?').run(job);
    return assign(job,company,kind,Date.now(),null,manual);
  }
  function transfer(preparation,job){
    const prior=db.prepare('SELECT number FROM offer_issued WHERE job=?').get('prep:'+preparation);
    if(!prior)return;
    db.prepare("UPDATE offer_issued SET job='superseded:'||job WHERE job=?").run(job);
    db.prepare('UPDATE offer_issued SET job=? WHERE job=?').run(job,'prep:'+preparation);
    db.prepare('UPDATE steel_offer_details SET official_number=? WHERE job=?').run(prior.number,job);
  }
  return {forCompany,save,assign,revise,transfer,preview:(company,kind)=>assign('',company,kind,Date.now(),null,null,true)};

}
