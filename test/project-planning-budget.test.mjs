import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {guardPlanningWrite,plannedMinutes} from '../uren/db/planning-budget.mjs';

function planning(t){
  const store=()=>{
    const db=new DatabaseSync(':memory:');
    t.after(()=>db.close());
    db.exec(`
      CREATE TABLE planning_diensten(id TEXT PRIMARY KEY,user_id TEXT,project_id TEXT,day TEXT,starts TEXT,ends TEXT);
      CREATE TABLE planning_concepten(id TEXT PRIMARY KEY,user_id TEXT,project_id TEXT,day TEXT,starts TEXT,ends TEXT,removed INTEGER DEFAULT 0);
    `);
    return db;
  };
  const central=store(),company=store();
  const rule={name:'Hal',controlled:true,budget:600,hoursPerDay:7.5,percent:150,approvedMinutes:null,closed:false};
  const lookup=(db,project)=>({
    ...rule,otherMinutes:(kind,dayMinutes)=>plannedMinutes(db===company?central:company,project,kind,dayMinutes)
  });
  // De aanroepende urenservice beheert de transactie, inclusief de rollback bij een 409.
  function write(db,sql){
    db.exec('BEGIN IMMEDIATE');
    try{
      const changed=guardPlanningWrite(db,id=>lookup(db,id),()=>{
        db.exec(sql);
        return db.prepare('SELECT changes() AS n').get().n;
      });
      db.exec('COMMIT');
      return changed;
    }catch(error){
      db.exec('ROLLBACK');
      throw error;
    }
  }
  const minutes=(db,kind='effective')=>plannedMinutes(db,'p',kind,450);
  return {central,company,write,minutes,rule};
}

test('Bedrijfsplanning en centrale uren tellen samen, inclusief dagdiensten en de grens van één minuut',t=>{
  const {central,company,write,minutes,rule}=planning(t);
  write(central,"INSERT INTO planning_diensten VALUES('d','a','p','2026-03-16',NULL,NULL)");
  assert.equal(minutes(central),450);
  assert.equal(write(company,"INSERT INTO planning_diensten VALUES('e','b','p','2026-03-17','08:00','10:30')"),1);
  assert.equal(minutes(central)+minutes(company),600);
  assert.throws(()=>write(company,"UPDATE planning_diensten SET ends='10:31'"),{status:409,message:/toestemming/});
  assert.equal(minutes(company),150);
  rule.approvedMinutes=660;
  write(company,"UPDATE planning_diensten SET ends='11:30'");
  assert.equal(minutes(central)+minutes(company),660);
  assert.throws(()=>write(central,"INSERT INTO planning_diensten VALUES('f','a','p','2026-03-18','09:00','09:01')"),
    {status:409,message:/toestemming/});
  assert.equal(minutes(central),450);
});

test('Een goedgekeurd totaal passeert het bedrijfsmaximum niet en een mislukte batch draait volledig terug',t=>{
  const {company,write,minutes,rule}=planning(t);
  rule.approvedMinutes=1200;
  write(company,`INSERT INTO planning_diensten VALUES
    ('a','u','p','2026-03-16',NULL,NULL),('b','u','p','2026-03-17',NULL,NULL)`);
  assert.equal(minutes(company),900);
  assert.throws(()=>write(company,`
    INSERT INTO planning_diensten VALUES('c','u','ander','2026-03-18','08:00','09:00');
    INSERT INTO planning_diensten VALUES('d','u','p','2026-03-19','08:00','08:01')`),
    {status:409,message:/maximaal 15 uur \(150%/});
  assert.equal(minutes(company),900);
  assert.equal(plannedMinutes(company,'ander','published',450),0);
});

test('Concepten vervangen bestaande diensten zonder dubbeltelling. Ook de gepubliceerde stand heeft een grens',t=>{
  const {central,company,write,minutes}=planning(t);
  write(central,"INSERT INTO planning_diensten VALUES('a','u','p','2026-03-16','08:00','14:00')");
  write(central,"INSERT INTO planning_concepten VALUES('a','u','p','2026-03-16','08:00','10:00',0)");
  assert.equal(minutes(central,'published'),360);
  assert.equal(minutes(central),120);
  write(company,"INSERT INTO planning_concepten VALUES('b','v','p','2026-03-17','08:00','16:00',0)");
  assert.equal(minutes(central)+minutes(company),600);
  assert.throws(()=>write(company,`
    INSERT INTO planning_diensten SELECT id,user_id,project_id,day,starts,ends FROM planning_concepten;
    DELETE FROM planning_concepten`),{status:409,message:/toestemming/});
  assert.equal(minutes(company,'published'),0);
  assert.equal(minutes(company),480);
  write(company,"UPDATE planning_concepten SET removed=1 WHERE id='b'");
  assert.equal(minutes(company),0);
});

test('Na financiële afsluiting mag de inzet wel omlaag, maar ook binnen het budget niet meer omhoog',t=>{
  const {company,write,rule,minutes}=planning(t);
  write(company,"INSERT INTO planning_diensten VALUES('a','u','p','2026-03-16','08:00','10:00')");
  rule.closed=true;
  assert.throws(()=>write(company,"UPDATE planning_diensten SET ends='10:01'"),{status:409,message:/financieel afgesloten/});
  assert.equal(minutes(company),120);
  write(company,"UPDATE planning_diensten SET ends='09:00'");
  assert.equal(minutes(company),60);
});

test('Oud project zonder vastgelegde startbegroting behoudt de procentuele grens van de calculatie',t=>{
  const {company,write,rule,minutes}=planning(t);
  rule.controlled=false;
  rule.percent=125;
  write(company,"INSERT INTO planning_diensten VALUES('a','u','p','2026-03-16','06:00','18:30')");
  assert.equal(minutes(company),750);
  assert.throws(()=>write(company,"UPDATE planning_diensten SET ends='18:31'"),{status:409,message:/125%/});
  rule.budget=null;
  assert.throws(()=>write(company,"UPDATE planning_diensten SET ends='18:31'"),{status:409,message:/begrote uren/});
  assert.equal(minutes(company),750);
});
