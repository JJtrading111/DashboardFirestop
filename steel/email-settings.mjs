import {validEmail} from './senders.mjs';

export const emailTrajectories=[
  {id:'ST',label:'ST'},
  {id:'DV',label:'DV'},
  {id:'maintenance',label:'Onderhoud'}
];
const routeKeys=['default',...emailTrajectories.map(({id})=>id)];

export function createEmailSettings({db,senders,mail,fail,now=Date.now}){
  db.exec(`CREATE TABLE IF NOT EXISTS steel_email_settings(
    company TEXT PRIMARY KEY, version INTEGER NOT NULL, enabled INTEGER NOT NULL, routes TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS steel_email_tests(
    company TEXT NOT NULL,sender TEXT NOT NULL,revision INTEGER NOT NULL,tested INTEGER,error TEXT NOT NULL,
    PRIMARY KEY(company,sender));`);
  const settings=db.prepare('SELECT * FROM steel_email_settings WHERE company=?');
  const tests=db.prepare('SELECT * FROM steel_email_tests WHERE company=? AND sender=?');
  const saveSettings=db.prepare(`INSERT INTO steel_email_settings VALUES(?,?,?,?)
    ON CONFLICT(company) DO UPDATE SET version=excluded.version,enabled=excluded.enabled,routes=excluded.routes`);
  const saveTest=db.prepare(`INSERT INTO steel_email_tests VALUES(?,?,?,?,?)
    ON CONFLICT(company,sender) DO UPDATE SET revision=excluded.revision,tested=excluded.tested,error=excluded.error`);
  const activeTests=new Set();

  function read(company){
    const row=settings.get(company);
    return row?{version:row.version,enabled:row.enabled===1,legacy:row.enabled===-1,routes:JSON.parse(row.routes)}:
      {version:0,enabled:false,legacy:false,routes:{}};
  }
  const providers=()=>({graph:!!mail.graphReady?.(),service:!!mail.serviceReady?.(),smtp:!!senders?.ready()});
  function companySender(company,id){
    const sender=id&&senders?.get(id);
    return sender?.companies.includes(company)?sender:null;
  }
  function status(company,sender){
    const test=tests.get(company,sender.id),revision=senders.revision(sender.id);
    const ready=providers()[sender.route]&&(sender.route!=='smtp'||sender.hasSecret);
    return {ready,tested:test?.revision===revision?test.tested:null,error:test?.revision===revision?test.error:''};
  }
  function view(company){
    const config=read(company);
    const choices=(senders?.available({companyId:company})??[]).map(sender=>({...sender,...status(company,sender)}));
    return {...config,senders:choices};
  }
  function resolve(company,kind){
    const config=read(company);
    if((!config.version||config.legacy)&&kind!=='maintenance')return null;
    if(!config.enabled)return {error:'E-mailverzending staat uit voor dit bedrijf.'};
    const id=(emailTrajectories.some(type=>type.id===kind)&&config.routes[kind])||config.routes.default;
    const sender=companySender(company,id);
    if(!sender)return {error:'Stel een afzender in voor dit traject of kies een standaardafzender voor dit bedrijf.'};
    const check=status(company,sender);
    if(!check.ready)return {error:'De verzendkoppeling van '+sender.email+' is niet beschikbaar.'};
    if(!check.tested)return {error:'Stuur eerst een geslaagde testmail voor '+sender.email+'.'};
    return {sender};
  }
  function update(company,input,legacyAvailable){
    const current=read(company);
    if(input.version!==current.version)fail(409,'De e-mailinstellingen zijn gewijzigd. Laad de instellingen opnieuw.');
    let {routes,enabled,legacy}=current;
    if(!current.version)legacy=legacyAvailable;
    if(input.action==='save'){
      if(!input.routes||typeof input.routes!=='object'||Array.isArray(input.routes)||
        Object.keys(input.routes).some(key=>!routeKeys.includes(key)))fail(400,'Kies geldige afzenders per trajectsoort.');
      routes={};
      for(const key of routeKeys){
        const id=input.routes[key];
        if(id==null||id==='')continue;
        if(typeof id!=='string'||!companySender(company,id))fail(400,'Kies een afzender die bij dit bedrijf hoort.');
        routes[key]=id;
      }
    }else if(input.action==='activate'){enabled=true;legacy=false;}
    else if(input.action==='deactivate'){enabled=false;legacy=false;}
    else fail(400,'Onbekende e-mailinstelling.');
    if(enabled){
      const ids=[...new Set(Object.values(routes))];
      if(!ids.length)fail(409,'Kies eerst minstens één afzender voor dit bedrijf.');
      for(const id of ids){
        const sender=companySender(company,id);
        if(!sender)fail(409,'Kies een geldige afzender voor iedere ingevulde trajectsoort.');
        const check=status(company,sender);
        if(!check.ready||!check.tested)fail(409,'Verstuur eerst een geslaagde testmail voor '+sender.email+'.');
      }
    }
    saveSettings.run(company,current.version+1,legacy?-1:Number(enabled),JSON.stringify(routes));
    return view(company);
  }
  async function test(company,id,recipient){
    const to=String(recipient??'').trim().toLowerCase(),sender=companySender(company,id);
    if(!sender)fail(404,'Deze afzender hoort niet bij dit bedrijf.');
    if(!validEmail(to))fail(400,'Vul een geldig e-mailadres in voor de testmail.');
    if(!status(company,sender).ready)fail(409,'Sluit eerst de verzendkoppeling van '+sender.email+' aan.');
    const revision=senders.revision(id),key=company+':'+id;
    if(activeTests.has(key))fail(409,'Voor deze afzender loopt al een test.');
    activeTests.add(key);
    try{
      await mail.test({sender:id,to,withPdf:true});
    }catch(error){
      if(senders.revision(id)===revision)saveTest.run(company,id,revision,null,String(error.message).slice(0,200));
      fail(error.uncertain?409:502,error.message);
    }finally{
      activeTests.delete(key);
    }
    if(senders.revision(id)!==revision||!companySender(company,id))fail(409,'De afzender is tijdens de test gewijzigd. Stuur opnieuw een testmail.');
    saveTest.run(company,id,revision,now(),'');
    return {to,view:view(company)};
  }
  function forget(company){
    db.prepare('DELETE FROM steel_email_settings WHERE company=?').run(company);
    db.prepare('DELETE FROM steel_email_tests WHERE company=?').run(company);
  }
  return {view,resolve,update,test,forget,providers};
}
