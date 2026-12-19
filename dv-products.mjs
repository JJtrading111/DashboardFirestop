import {randomUUID} from 'node:crypto';

/** Het uurtarief dat de Calculator invult zolang er geen ander is ingesteld. */
export const DEFAULT_HOURLY_RATE_CENTS = 6450;

export function createDvProducts({db,transaction,fail,text}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dv_products (
      id TEXT PRIMARY KEY, article_number TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL,
      purchase_cents INTEGER, sale_cents INTEGER, version INTEGER NOT NULL DEFAULT 1, deleted_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS dv_ifc_rules (
      article_id TEXT PRIMARY KEY REFERENCES dv_products(id) ON DELETE CASCADE, rules TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS dv_products_active_number ON dv_products(article_number COLLATE NOCASE)
      WHERE deleted_at IS NULL;
  `);
  transaction(() => {
    const columns = db.prepare('PRAGMA table_info(dv_products)').all().map(column => column.name);
    if (!columns.includes('dimensions')) db.exec("ALTER TABLE dv_products ADD COLUMN dimensions TEXT NOT NULL DEFAULT ''");
    if (!columns.includes('price_type')) db.exec("ALTER TABLE dv_products ADD COLUMN price_type TEXT NOT NULL DEFAULT 'Vaste prijs'");
  });
  const projection = 'id,article_number AS articleNumber,name,unit,purchase_cents AS purchaseCents,sale_cents AS saleCents,dimensions,price_type AS priceType,version';
  const byId = db.prepare(`SELECT ${projection} FROM dv_products WHERE id=? AND deleted_at IS NULL`);
  const active = db.prepare(`SELECT ${projection} FROM dv_products WHERE deleted_at IS NULL ORDER BY article_number COLLATE NOCASE`);
  const insert = db.prepare('INSERT INTO dv_products(id,article_number,name,unit,purchase_cents,sale_cents,dimensions,price_type) VALUES(?,?,?,?,?,?,?,?)');
  const update = db.prepare('UPDATE dv_products SET article_number=?,name=?,unit=?,purchase_cents=?,sale_cents=?,dimensions=?,price_type=?,version=version+1 WHERE id=?');
  const remove = db.prepare('UPDATE dv_products SET deleted_at=?,version=version+1 WHERE id=?');
  const duplicate = db.prepare('SELECT id FROM dv_products WHERE article_number=? COLLATE NOCASE AND deleted_at IS NULL');

  const readRules=db.prepare('SELECT article_id,rules FROM dv_ifc_rules');
  const writeRules=db.prepare('INSERT INTO dv_ifc_rules VALUES(?,?) ON CONFLICT(article_id) DO UPDATE SET rules=excluded.rules');
  function list() {
    const rules=new Map(readRules.all().map(row=>[row.article_id,JSON.parse(row.rules)]));
    return active.all().map(item=>rules.has(item.id)?{...item,ifcRules:rules.get(item.id)}:item);
  }
  function parseRules(rules) {
    if (!Array.isArray(rules)||rules.length>30) fail(400,'Gebruik maximaal 30 IFC-regels per artikel.');
    return rules.map(rule=>{
      if(!rule || !['Leiding','Kanaal','Brandklep','Geluiddemper','Kabelgoot','Kabel'].includes(rule.kind)
        || !['Vloer','Wand'].includes(rule.host)||!['Rond','Rechthoekig'].includes(rule.shape)
        || typeof rule.material!=='string'||rule.material.length>100) fail(400,'Controleer het type en materiaal van de IFC-regel.');
      const number=(field,min=0,max=10000,optional=false)=>{
        const value=rule[field];
        if(optional && (value==null||value==='')) return null;
        if(!['number','string'].includes(typeof value)||!String(value).trim()||!Number.isInteger(+value)||+value<min||+value>max)
          fail(400,'Controleer de maten, brandwerendheid en arbeid van de IFC-regel.');
        return +value;
      };
      const min=number('min');
      return {kind:rule.kind,host:rule.host,shape:rule.shape,material:rule.material.trim(),min,max:number('max',Math.max(1,min)),
        minutes:number('minutes',1,600),work:number('work'),pipe:number('pipe',1,10000,true),iso:number('iso',0,10000,true)};
    });
  }
  function readPrice(raw, label) {
    if (raw == null || typeof raw === 'string' && !raw.trim()) return null;
    const match = typeof raw === 'string' && /^(\d{1,9})(?:[,.](\d{1,2}))?$/.exec(raw.trim());
    if (!match) fail(400, `Vul een geldig bedrag in bij ${label}.`);
    return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2,'0'));
  }
  function requireCurrent(id, version) {
    if (typeof id !== 'string') fail(400, 'Kies een geldig artikel.');
    const article = byId.get(id);
    if (!article) fail(404, 'Dit artikel is niet gevonden.');
    if (article.version !== version) fail(409, 'Dit artikel is inmiddels gewijzigd. Open het artikel opnieuw.');
    return article;
  }
  function nextNumber() {
    const {seq} = db.prepare("SELECT coalesce(max(CAST(substr(article_number,4) AS INTEGER)),0) + 1 AS seq FROM dv_products WHERE upper(article_number) GLOB 'DV-[0-9]*' AND substr(article_number,4) NOT GLOB '*[^0-9]*' AND length(article_number)<=12").get();
    return 'DV-' + String(seq).padStart(4,'0');
  }
  function save(input) {
    return transaction(() => {
      const current = input.id ? requireCurrent(input.id,input.version) : null;
      const number = input.articleNumber?.trim() ? text(input.articleNumber,'Artikelnummer',80) : current?.articleNumber ?? nextNumber();
      const priceType = input.priceType ?? current?.priceType ?? 'Vaste prijs';
      if (!['Vaste prijs','Op aanvraag','In overleg'].includes(priceType)) fail(400,'Kies een geldige prijsafspraak.');
      const dimensions = input.dimensions ?? current?.dimensions ?? '';
      const values = [number,text(input.name,'Artikelnaam',180),text(input.unit,'Eenheid',30),
        readPrice(input.purchasePrice,'Inkoopprijs'),priceType === 'Vaste prijs' ? readPrice(input.salePrice,'Verkoopprijs') : null,
        dimensions ? text(dimensions,'Maatvoering',180) : '',priceType];
      const id = current?.id ?? randomUUID();
      const other = duplicate.get(number);
      if (other && other.id !== id) fail(409, 'Dit artikelnummer is al in gebruik.');
      if (current) update.run(...values,id);
      else insert.run(id,...values);
      if(input.ifcRules!==undefined){
        const rules=parseRules(input.ifcRules);
        if(rules.length) writeRules.run(id,JSON.stringify(rules));
        else db.prepare('DELETE FROM dv_ifc_rules WHERE article_id=?').run(id);
      }
      return list().find(item=>item.id===id);
    });
  }
  function archive(id, version) {
    return transaction(() => {
      requireCurrent(id,version);
      remove.run(Date.now(),id);
      return {id};
    });
  }
  // ── Instellingen bij de artikelen ─────────────────────────────────────────
  // Het uurtarief hoort bij het artikelbestand: de Calculator vult het in bij
  // de regel "Verwachte arbeid" van de werkwijze Doorvoeringen. Per calculatie
  // mag de calculator het nog aanpassen; hier staat wat er standaard in komt.
  db.exec('CREATE TABLE IF NOT EXISTS dv_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const readSetting = db.prepare('SELECT value FROM dv_settings WHERE key=?');
  const writeSetting = db.prepare('INSERT INTO dv_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  function settings() {
    const stored = Number(readSetting.get('hourly_rate_cents')?.value);
    return { hourlyRateCents: Number.isSafeInteger(stored) && stored >= 0 ? stored : DEFAULT_HOURLY_RATE_CENTS };
  }
  function saveSettings(input) {
    const cents = readPrice(input.hourlyRate, 'Uurtarief');
    if (cents == null) fail(400, 'Vul een uurtarief in.');
    writeSetting.run('hourly_rate_cents', String(cents));
    return settings();
  }

  const catalogue = process.env.DV_CATALOGUE_2026;
  if (catalogue) transaction(() => {
    db.exec('CREATE TABLE IF NOT EXISTS dv_catalogue_imports (edition TEXT PRIMARY KEY)');
    if (db.prepare('SELECT 1 FROM dv_catalogue_imports WHERE edition=?').get('2026')) return;
    const rows = JSON.parse(catalogue);
    for (const [name,dimensions,unit,saleCents,priceType] of rows) {
      insert.run(randomUUID(),nextNumber(),name,unit,null,saleCents,dimensions,priceType);
    }
    db.prepare('INSERT INTO dv_catalogue_imports VALUES(?)').run('2026');
    console.info('DV-prijslijst 2026 geïmporteerd:',rows.length,'artikelen');
  });
  return {list,save,archive,settings,saveSettings};
}
