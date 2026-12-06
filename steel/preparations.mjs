export function preparationQueue(db, customerStore, fail, numbers) {
  db.exec(`CREATE TABLE IF NOT EXISTS calculation_preparations (
    id TEXT PRIMARY KEY, company TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
    customerId TEXT NOT NULL, applicant TEXT NOT NULL, received TEXT NOT NULL, deadline TEXT NOT NULL,
    createdAt INTEGER NOT NULL, openedAt INTEGER
  );
  CREATE INDEX IF NOT EXISTS preparation_company_deadline ON calculation_preparations(company, deadline);`);
  if(!db.prepare('PRAGMA table_info(calculation_preparations)').all().some(column=>column.name==='offerId'))
    db.exec('ALTER TABLE calculation_preparations ADD COLUMN offerId TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS preparation_offer ON calculation_preparations(offerId) WHERE offerId IS NOT NULL');
  if(!db.prepare('PRAGMA table_info(calculation_preparations)').all().some(column=>column.name==='projectType'))
    db.exec("ALTER TABLE calculation_preparations ADD COLUMN projectType TEXT CHECK(projectType IN ('aanbesteding','opdracht'))");
  if(!db.prepare('PRAGMA table_info(calculation_preparations)').all().some(c=>c.name==='offerNumber'))
    db.exec('ALTER TABLE calculation_preparations ADD COLUMN offerNumber TEXT');
  const get = db.prepare('SELECT * FROM calculation_preparations WHERE id=?');
  const pending = db.prepare('SELECT * FROM calculation_preparations WHERE offerId IS NULL AND company IN (SELECT value FROM json_each(?)) ORDER BY deadline, createdAt, id');
  const oldMatch = db.prepare(`SELECT * FROM calculation_preparations
    WHERE company=? AND kind=? AND customerId=? AND name=? AND received=? AND deadline=? LIMIT 2`);
  const validDay = value => {
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=new Date(value+'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
  };
  return {
    get:id=>get.get(id),
    forCalculator(company, name, customerId, intake){
      if(!intake||!customerId)return null;
      if(intake.preparationId){
        if(typeof intake.preparationId!=='string')return null;
        const row=get.get(intake.preparationId);
        return row?.company===company&&row.customerId===customerId&&row.kind===intake.kind?row:null;
      }
      if(!['ST','DV'].includes(intake.kind)||!validDay(intake.received)||!validDay(intake.deadline))return null;
      const matches=oldMatch.all(company,intake.kind,customerId,name,intake.received,intake.deadline);
      return matches.length===1?matches[0]:null;
    },
    link(id,offerId){
      const linked=db.prepare('UPDATE calculation_preparations SET offerId=? WHERE id=? AND offerId IS NULL AND NOT EXISTS (SELECT 1 FROM calculation_preparations WHERE offerId=?)').run(offerId,id,offerId);
      if(linked.changes&&get.get(id).offerNumber)numbers.transfer(id,offerId);
    },
    list(companies){
      const ids=companies.map(c=>c.id);
      const rows=pending.all(JSON.stringify(ids));
      return {companies:companies.map(({id,name})=>({id,name})),rows};
    },
    save(p,companies){
      if(!companies.some(c=>c.id===p.company))fail(403,'Kies een bedrijf waarvoor je mag calculeren.');
      const name=typeof p.name==='string'?p.name.trim():'';
      if(!['ST','DV'].includes(p.kind)||name.length<2||name.length>254||!validDay(p.received)||!validDay(p.deadline)||p.deadline<p.received)fail(400,'Controleer de soort, projectnaam en datums.');
      if(typeof p.id!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(p.id))fail(400,'Ongeldig trajectnummer.');
      const applicant=typeof p.customerId==='string'&&customerStore.linkedName(p.customerId);
      if(!applicant)fail(400,'Kies een actief bedrijf uit het klantenbestand.');
      const projectType=p.projectType===undefined?'aanbesteding':p.projectType;
      if(!['aanbesteding','opdracht'].includes(projectType))fail(400,'Kies Aanbesteding of Opdracht.');
      const row={id:p.id,company:p.company,kind:p.kind,name,customerId:p.customerId,received:p.received,deadline:p.deadline,projectType};
      db.prepare('INSERT INTO calculation_preparations(id,company,kind,name,customerId,received,deadline,projectType,applicant,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').run(...Object.values(row),applicant,Date.now());
      const saved=get.get(p.id);
      if(Object.entries(row).some(([key,value])=>saved[key]!==value))fail(409,'Dit trajectnummer is al in gebruik. Open het overzicht opnieuw.');
      const offerNumber=saved.offerNumber||numbers.assign('prep:'+saved.id,saved.company,saved.kind,saved.createdAt);
      if(!saved.offerNumber)db.prepare('UPDATE calculation_preparations SET offerNumber=? WHERE id=?').run(offerNumber,saved.id);
      return {id:saved.id,offerNumber};
    },
    async open(id,companies,resolveCompany){
      const row=typeof id==='string'&&get.get(id);
      if(!row||!companies.some(c=>c.id===row.company))fail(404,'Traject niet gevonden.');
      if(row.offerId)fail(409,'Voor dit traject is al een offerte aangemaakt.');
      if(!customerStore.linkedName(row.customerId))fail(409,'De aanvrager staat niet meer in het klantenbestand.');
      const nativeCompanyId=await resolveCompany(row.company);
      if(!Number.isSafeInteger(nativeCompanyId)||nativeCompanyId<=0)fail(409,'Koppel dit bedrijf eerst aan een calculatorbedrijf in Beheer.');
      if(get.get(id)?.offerId)fail(409,'Voor dit traject is al een offerte aangemaakt.');
      db.prepare('UPDATE calculation_preparations SET openedAt=coalesce(openedAt,?) WHERE id=?').run(Date.now(),id);
      const {kind,name,customerId,received,deadline}=row;
      return {kind,name,customerId,received,deadline,...(row.offerNumber?{offerNumber:row.offerNumber}:{}),...(row.projectType?{projectType:row.projectType}:{}),nativeCompanyId,preparationId:id};
    }
  };
}
