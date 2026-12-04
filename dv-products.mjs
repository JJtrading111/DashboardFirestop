import {randomUUID} from 'node:crypto';

export function createDvProducts({db,transaction,fail,text}) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dv_products (
      id TEXT PRIMARY KEY, article_number TEXT NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL,
      purchase_cents INTEGER, sale_cents INTEGER, version INTEGER NOT NULL DEFAULT 1, deleted_at INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS dv_products_active_number ON dv_products(article_number COLLATE NOCASE)
      WHERE deleted_at IS NULL;
  `);
  const projection = 'id,article_number AS articleNumber,name,unit,purchase_cents AS purchaseCents,sale_cents AS saleCents,version';
  const byId = db.prepare(`SELECT ${projection} FROM dv_products WHERE id=? AND deleted_at IS NULL`);
  const active = db.prepare(`SELECT ${projection} FROM dv_products WHERE deleted_at IS NULL ORDER BY article_number COLLATE NOCASE`);
  const insert = db.prepare('INSERT INTO dv_products(id,article_number,name,unit,purchase_cents,sale_cents) VALUES(?,?,?,?,?,?)');
  const update = db.prepare('UPDATE dv_products SET article_number=?,name=?,unit=?,purchase_cents=?,sale_cents=?,version=version+1 WHERE id=?');
  const remove = db.prepare('UPDATE dv_products SET deleted_at=?,version=version+1 WHERE id=?');
  const duplicate = db.prepare('SELECT id FROM dv_products WHERE article_number=? COLLATE NOCASE AND deleted_at IS NULL');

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
  function save(input) {
    const number = text(input.articleNumber,'Artikelnummer',80);
    const values = [number,text(input.name,'Artikelnaam',180),text(input.unit,'Eenheid',30),
      readPrice(input.purchasePrice,'Inkoopprijs'),readPrice(input.salePrice,'Verkoopprijs')];
    return transaction(() => {
      const current = input.id ? requireCurrent(input.id,input.version) : null;
      const id = current?.id ?? randomUUID();
      const other = duplicate.get(number);
      if (other && other.id !== id) fail(409, 'Dit artikelnummer is al in gebruik.');
      if (current) update.run(...values,id);
      else insert.run(id,...values);
      return byId.get(id);
    });
  }
  function archive(id, version) {
    return transaction(() => {
      requireCurrent(id,version);
      remove.run(Date.now(),id);
      return {id};
    });
  }
  return {list:()=>active.all(),save,archive};
}
