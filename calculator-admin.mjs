const roles=['Calculator','Alleen lezen'];
export function createCalculatorAdmin(db,{fail,readState,transaction}){
 db.exec(`CREATE TABLE IF NOT EXISTS calculator_members(user_id TEXT PRIMARY KEY,settings TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS calculator_audit(id INTEGER PRIMARY KEY,user_id TEXT NOT NULL,action TEXT NOT NULL,at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS calculator_audit_user ON calculator_audit(user_id,id DESC);`);
 function record(userId,action){
  db.prepare('INSERT INTO calculator_audit(user_id,action,at) VALUES(?,?,?)').run(userId,action,Date.now());
 }
 function overview(){
  const {companies,users}=readState();
  const members=new Map(db.prepare('SELECT * FROM calculator_members').all().map(r=>[r.user_id,JSON.parse(r.settings)]));
  const history=db.prepare('SELECT action,at FROM calculator_audit WHERE user_id=? ORDER BY id DESC LIMIT 100');
  const login=db.prepare("SELECT max(at) AS at FROM calculator_audit WHERE user_id=? AND action='Aangemeld'");
  return {companies:companies.map(({id,name})=>({id,name})),users:users.map(u=>{
   const settings=members.get(u.id)||{};
   const chief=u.role==='hoofdbeheerder';
   const visible=chief?companies:companies.filter(c=>c.id===u.companyId||settings.visible?.includes(c.id));
   return {id:u.id,name:u.name,companyId:u.companyId,role:chief?'Beheerder':settings.role||'Alleen lezen',
    publish:chief||settings.role==='Calculator'&&settings.publish===true,visible:visible.map(c=>c.id),
    history:history.all(u.id),lastLogin:login.get(u.id).at};
  })};
 }
 function save(actor,p){
  const {companies,users}=readState(),target=users.find(u=>u.id===p.userId);
  if(!target||target.role==='hoofdbeheerder'||!roles.includes(p.role)||typeof p.publish!=='boolean'||!Array.isArray(p.visible)||!p.visible.every(id=>companies.some(c=>c.id===id)))fail(400,'Controleer de gebruiker, de rol en de geselecteerde bedrijven.');
  const visible=[...new Set([target.companyId,...p.visible].filter(Boolean))];
  transaction(()=>{
   db.prepare('INSERT INTO calculator_members VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET settings=excluded.settings').run(target.id,JSON.stringify({role:p.role,publish:p.role==='Calculator'&&p.publish,visible}));
   record(actor.id,'Calculatorrechten bijgewerkt voor '+target.name);
  });
 }
 return {overview,save,record};
}
