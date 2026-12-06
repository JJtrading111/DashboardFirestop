export function preparationQueue(db, customerStore, fail) {
  db.exec(`CREATE TABLE IF NOT EXISTS calculation_preparations (
    id TEXT PRIMARY KEY, company TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
    customerId TEXT NOT NULL, applicant TEXT NOT NULL, received TEXT NOT NULL, deadline TEXT NOT NULL,
    createdAt INTEGER NOT NULL, openedAt INTEGER
  );
  CREATE INDEX IF NOT EXISTS preparation_company_deadline ON calculation_preparations(company, deadline);`);
  const get = db.prepare('SELECT * FROM calculation_preparations WHERE id=?');
  const validDay = value => {
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=new Date(value+'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
  };
  return {
    list(companies){
      const ids=companies.map(c=>c.id);
      const rows=db.prepare('SELECT * FROM calculation_preparations WHERE company IN (SELECT value FROM json_each(?)) ORDER BY deadline, createdAt, id').all(JSON.stringify(ids));
      return {companies:companies.map(({id,name})=>({id,name})),rows};
    },
    save(p,companies){
      if(!companies.some(c=>c.id===p.company))fail(403,'Kies een bedrijf waarvoor je mag calculeren.');
      const name=typeof p.name==='string'?p.name.trim():'';
      if(!['ST','DV'].includes(p.kind)||name.length<2||name.length>254||!validDay(p.received)||!validDay(p.deadline)||p.deadline<p.received)fail(400,'Controleer de soort, projectnaam en datums.');
      if(typeof p.id!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(p.id))fail(400,'Ongeldig trajectnummer.');
      const applicant=typeof p.customerId==='string'&&customerStore.linkedName(p.customerId);
      if(!applicant)fail(400,'Kies een actief bedrijf uit het klantenbestand.');
      const row={id:p.id,company:p.company,kind:p.kind,name,customerId:p.customerId,received:p.received,deadline:p.deadline};
      db.prepare('INSERT INTO calculation_preparations(id,company,kind,name,customerId,received,deadline,applicant,createdAt) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').run(...Object.values(row),applicant,Date.now());
      const saved=get.get(p.id);
      if(Object.entries(row).some(([key,value])=>saved[key]!==value))fail(409,'Dit trajectnummer is al in gebruik. Open het overzicht opnieuw.');
      return {id:saved.id};
    },
    async open(id,companies,resolveCompany){
      const row=typeof id==='string'&&get.get(id);
      if(!row||!companies.some(c=>c.id===row.company))fail(404,'Traject niet gevonden.');
      if(!customerStore.linkedName(row.customerId))fail(409,'De aanvrager staat niet meer in het klantenbestand.');
      const nativeCompanyId=await resolveCompany(row.company);
      if(!Number.isSafeInteger(nativeCompanyId)||nativeCompanyId<=0)fail(409,'Koppel dit bedrijf eerst aan een calculatorbedrijf in Beheer.');
      db.prepare('UPDATE calculation_preparations SET openedAt=coalesce(openedAt,?) WHERE id=?').run(Date.now(),id);
      const {kind,name,customerId,received,deadline}=row;
      return {kind,name,customerId,received,deadline,nativeCompanyId};
    }
  };
}
