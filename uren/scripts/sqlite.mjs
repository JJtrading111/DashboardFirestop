import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';

export function sqliteDB(path=':memory:'){
  const sqlite=new DatabaseSync(path);
  sqlite.exec('PRAGMA foreign_keys=ON');
  const dir=new URL('../drizzle/',import.meta.url);
  const {entries}=JSON.parse(readFileSync(new URL('meta/_journal.json',dir),'utf8'));
  sqlite.exec('CREATE TABLE IF NOT EXISTS lokale_migraties (name TEXT PRIMARY KEY)');
  for(const {tag,idx} of entries){
    if(sqlite.prepare('SELECT 1 FROM lokale_migraties WHERE name=?').get(tag))continue;
    const already=idx===0&&sqlite.prepare("SELECT 1 FROM sqlite_master WHERE name='instellingen'").get();
    sqlite.exec('BEGIN');
    try{
      if(!already)sqlite.exec(readFileSync(new URL(tag+'.sql',dir),'utf8'));
      sqlite.prepare('INSERT INTO lokale_migraties VALUES (?)').run(tag);
      sqlite.exec('COMMIT');
    }catch(error){sqlite.exec('ROLLBACK');throw error;}
  }
  const db={
    prepare(sql){
      const stmt=sqlite.prepare(sql);
      return {bind(...values){
        return {
          first:()=>stmt.get(...values)||null,
          all:()=>({results:stmt.all(...values)}),
          run:()=>({meta:stmt.run(...values)})
        };
      }};
    },
    batch(statements,guard){
      sqlite.exec('BEGIN IMMEDIATE');
      try{
        const write=()=>statements.map(stmt=>stmt.run());
        const results=guard?guard(write):write();
        sqlite.exec('COMMIT');
        return results;
      }catch(error){sqlite.exec('ROLLBACK');throw error;}
    }
  };
  return {db,sqlite};
}
