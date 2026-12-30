import {randomBytes,randomUUID} from 'node:crypto';

const calculatorUrl='https://firestop-calculatie-production.up.railway.app/api/dashboard/data';
const servicePurposes=new Set(['sent-list','sent-snapshot','drawing-check','worker-drawing','project-summary','accept-sent','archive-lost']);

export function sentOfferImport({db,transaction,settings,readState,transport,fail,firstFollowup,createDvUpsell,preparations,numbers,attachCalculatorMail}){
  const one=(sql,...args)=>db.prepare(sql).get(...args);
  const run=(sql,...args)=>db.prepare(sql).run(...args);
  db.exec(`CREATE TABLE IF NOT EXISTS steel_sent_offers(
    calc INTEGER PRIMARY KEY,native_id INTEGER,company_name TEXT NOT NULL,name TEXT NOT NULL,
    case_id TEXT,customer TEXT NOT NULL,moved INTEGER,registered INTEGER NOT NULL,
    job TEXT UNIQUE,version INTEGER,retry INTEGER NOT NULL DEFAULT 0)`);
  if(!db.prepare('PRAGMA table_info(steel_sent_offers)').all().some(col=>col.name==='request_type'))db.exec('ALTER TABLE steel_sent_offers ADD COLUMN request_type TEXT');
  if(!db.prepare('PRAGMA table_info(steel_sent_offers)').all().some(col=>col.name==='offer_type'))db.exec('ALTER TABLE steel_sent_offers ADD COLUMN offer_type TEXT');
  if(!db.prepare('PRAGMA table_info(steel_sent_offers)').all().some(col=>col.name==='calculator_name'))db.exec('ALTER TABLE steel_sent_offers ADD COLUMN calculator_name TEXT');
  const localDay=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
  db.exec('CREATE TABLE IF NOT EXISTS steel_sent_customer(calc INTEGER PRIMARY KEY,customer_ref TEXT,contact_ref TEXT,contact_name TEXT)');
  if(!db.prepare('PRAGMA table_info(steel_sent_customer)').all().some(col=>col.name==='intake'))db.exec('ALTER TABLE steel_sent_customer ADD COLUMN intake TEXT');
  db.exec('CREATE TABLE IF NOT EXISTS steel_accepted_offers(job TEXT PRIMARY KEY,cents INTEGER NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS steel_archive_queue(job TEXT PRIMARY KEY,calc INTEGER NOT NULL,native_id INTEGER NOT NULL,retry INTEGER NOT NULL DEFAULT 0)');
  db.exec('CREATE TABLE IF NOT EXISTS steel_version_variants(job TEXT NOT NULL,v INTEGER NOT NULL,variant INTEGER,PRIMARY KEY(job,v))');
  function rememberVariant(job,v,snapshot){
    if(Object.hasOwn(snapshot,'variantId'))run('INSERT INTO steel_version_variants(job,v,variant) VALUES(?,?,?)',job,v,snapshot.variantId);
  }
  function drawingSource(job,company){
    return one(`SELECT v.calc,s.native_id,ref.job AS recorded,ref.variant FROM steel_jobs j
      JOIN steel_offer_details o ON o.job=j.id AND o.kind='ST'
      JOIN steel_versions v ON v.job=j.id AND v.v=j.version JOIN steel_settings s ON s.company=j.company
      LEFT JOIN steel_version_variants ref ON ref.job=j.id AND ref.v=v.v
      WHERE j.id=? AND j.won IS NOT NULL AND s.native_id IS NOT NULL AND (? IS NULL OR j.company=?)`,job,company,company);
  }
  async function workDrawing(source){
    return fetchFromCalculator('worker-drawing',source.calc,source.native_id,source.recorded?{variantId:source.variant}:null);
  }
  const tickets=new Map();
  function exchange(code,purpose){
    const ticket=tickets.get(code);
    if(!ticket||ticket.purpose!==purpose||!servicePurposes.has(purpose)||ticket.expires<=Date.now())fail(401,'De offertecontrole is verlopen.');
    tickets.delete(code);
    return {projectId:ticket.calc,nativeId:ticket.nativeId,...ticket.acceptance};
  }
  async function fetchFromCalculator(purpose,calc=0,nativeId=null,acceptance=null){
    const code=randomBytes(32).toString('base64url');
    tickets.set(code,{purpose,calc,nativeId,acceptance,expires:Date.now()+60_000});
    try{
      if(transport)return await transport({code,purpose,exchange});
      const response=await fetch(calculatorUrl,{method:'POST',redirect:'error',headers:{'content-type':'application/json'},
        body:JSON.stringify({code,purpose}),signal:AbortSignal.timeout(purpose==='sent-list'?8000:purpose==='worker-drawing'?180000:45000)});
      if(purpose==='accept-sent'&&response.status===409)fail(409,'Deze offerte staat niet meer in Verzonden.');
      if(purpose==='worker-drawing'){
        if(response.status===404)fail(404,'Er is nog geen werktekening beschikbaar voor dit project.');
        if(response.status===409)fail(409,'De offertevariant van dit bestaande project is niet vastgelegd.');
        if(!response.ok||!response.headers.get('content-type')?.startsWith('application/pdf'))fail(502,'De werktekening kon niet worden opgehaald.');
        return new Uint8Array(await response.arrayBuffer());
      }
      if(!response.ok){
        if(purpose==='project-summary'){
          const detail=await response.json().catch(()=>null);
          const message=response.status>=400&&response.status<500&&typeof detail?.error==='string'
            ?detail.error.slice(0,300):'De Calculator is tijdelijk niet bereikbaar. Probeer opnieuw te laden.';
          fail(response.status>=400&&response.status<500?response.status:502,message);
        }
        throw Error('Calculator antwoordde met '+response.status);
      }
      return await response.json();
    }finally{tickets.delete(code);}
  }
  function queueArchive(job){
    const source=one(`SELECT coalesce(x.calc,v.calc) AS calc,coalesce(x.native_id,s.native_id) AS native_id
      FROM steel_jobs j JOIN steel_settings s ON s.company=j.company
      LEFT JOIN steel_sent_offers x ON x.job=j.id LEFT JOIN steel_versions v ON v.job=j.id AND v.v=j.version
      WHERE j.id=?`,job);
    if(source?.calc&&source.native_id)run('INSERT OR IGNORE INTO steel_archive_queue(job,calc,native_id) VALUES(?,?,?)',job,source.calc,source.native_id);
  }
  async function drainArchives(){
    const due=db.prepare('SELECT * FROM steel_archive_queue WHERE retry<=? ORDER BY retry LIMIT 10').all(Date.now());
    await Promise.all(due.map(async row=>{
      if(!run('UPDATE steel_archive_queue SET retry=? WHERE job=? AND retry=?',Date.now()+60000,row.job,row.retry).changes)return;
      try{
        const result=await fetchFromCalculator('archive-lost',row.calc,row.native_id);
        if(!['archived','protected','missing'].includes(result.status))throw Error('Ongeldige archiefbevestiging');
        transaction(()=>{
          run('DELETE FROM steel_archive_queue WHERE job=?',row.job);
          const message=result.status==='archived'?'Verplaatst naar Archief in Calculator':result.status==='protected'?'Calculator-project is al geaccepteerd of in uitvoering':'Gekoppeld Calculator-project niet gevonden';
          run('INSERT INTO steel_events(job,at,actor,event) VALUES(?,?,?,?)',row.job,Date.now(),'Calculator',message);
        });
      }catch(error){
        console.warn('Archiveren van calculatorofferte wordt opnieuw geprobeerd:',row.calc,error.message);
      }
    }));
  }
  function link(row,companies){
    if(!row.native_id)return;
    const cid=one('SELECT company FROM steel_settings WHERE native_id=?',row.native_id)?.company;
    if(!companies.has(cid))return;
    const meta=one('SELECT customer_ref,intake FROM steel_sent_customer WHERE calc=?',row.calc);
    const preparation=preparations?.forCalculator(cid,row.name,meta?.customer_ref,meta?.intake?JSON.parse(meta.intake):null);
    const knownJob=row.case_id||preparation?.offerId||(preparation?.leadId&&one('SELECT id FROM steel_jobs WHERE company=? AND lead=?',cid,preparation.leadId)?.id);
    const existing=knownJob?one('SELECT * FROM steel_jobs WHERE id=? AND company=?',knownJob,cid):
      one('SELECT j.* FROM steel_jobs j JOIN steel_versions v ON v.job=j.id WHERE v.calc=? AND j.company=? ORDER BY v.created DESC LIMIT 1',row.calc,cid);
    if(row.case_id&&!existing)return;
    const job=existing?.id||randomUUID();
    if(one('SELECT 1 FROM steel_sent_offers WHERE job=? AND calc<>?',job,row.calc))return;
    if(!existing)run('INSERT INTO steel_jobs(id,company,lead,name,created) VALUES(?,?,NULL,?,?)',job,cid,row.name,row.registered);
    const kind=row.offer_type==='DV'?'DV':preparation?.kind||'ST';
    if(preparation){
      if(preparation.leadId)run('UPDATE steel_jobs SET lead=? WHERE id=? AND lead IS NULL',preparation.leadId,job);
      if(!existing)run('UPDATE steel_offer_details SET customer_ref=?,customer=? WHERE job=?',preparation.customerId,preparation.applicant,job);
      preparations.link(preparation.id,job);
    }
    if(!existing){
      run('UPDATE steel_offer_details SET kind=? WHERE job=?',kind,job);
      if(!preparation?.offerNumber||preparation.kind!==kind)numbers?.assign(job,cid,kind,row.registered);
    }
    const details=one('SELECT request_type,contact_date FROM steel_offer_details WHERE job=?',job);
    const type=details.request_type||row.request_type;
    if(type==='aanbesteding'||type==='opdracht'){
      const days=firstFollowup()[type];
      let date=null;
      if(days!=null){
        const start=Date.parse(localDay.format(row.moved??row.registered));
        date=new Date(start+days*86400000).toISOString().slice(0,10);
      }
      run('UPDATE steel_offer_details SET request_type=?,contact_date=coalesce(contact_date,?) WHERE job=?',type,date,job);
    }
    const version=one('SELECT v FROM steel_versions WHERE job=? AND calc=? ORDER BY v DESC LIMIT 1',job,row.calc)?.v??null;
    run('UPDATE steel_sent_offers SET job=?,version=? WHERE calc=?',job,version,row.calc);
    attachCalculatorMail?.(cid,row.calc,job);
    run('INSERT INTO steel_events(job,at,actor,event) VALUES(?,?,?,?)',job,row.moved??row.registered,'Calculator','Opgenomen vanuit Offerte verzonden');
    console.info('Calculator-offerte gekoppeld aan Offertes, calculatienummer '+row.calc);
  }
  function applyAcceptance(calc,nativeId,amount,acceptedAt,actor){
    const cents=Number(amount),at=Date.parse(acceptedAt);
    if(!Number.isSafeInteger(cents)||cents<=0||!Number.isFinite(at))return false;
    const offer=one(`SELECT x.job,x.customer,j.won FROM steel_sent_offers x JOIN steel_jobs j ON j.id=x.job
      JOIN steel_settings s ON s.company=j.company AND s.native_id=x.native_id WHERE x.calc=? AND x.native_id=?`,calc,nativeId);
    if(!offer)return false;
    recordAcceptance({job:offer.job,winner:offer.customer,cents,at,actor:actor||'Calculator',wasWon:offer.won});
    return true;
  }
  // The caller records acceptance and any related changes in one transaction.
  function recordAcceptance({job,winner,cents,at,actor,wasWon=false}){
    if(!run('INSERT OR IGNORE INTO steel_accepted_offers(job,cents) VALUES(?,?)',job,cents).changes)return false;
    run('UPDATE steel_jobs SET won=coalesce(won,?),winner=coalesce(winner,?) WHERE id=?',at,winner,job);
    if(!wasWon)run('INSERT INTO steel_project_status VALUES(?,?) ON CONFLICT(job) DO UPDATE SET status=excluded.status',job,'Wachten op order');
    createDvUpsell(job,at);
    run('UPDATE steel_contacts SET due=NULL WHERE job=?',job);
    run("UPDATE steel_mail SET status='vervallen' WHERE job=? AND kind='herinnering' AND status='wacht'",job);
    const amount=(cents/100).toLocaleString('nl-NL',{style:'currency',currency:'EUR'});
    run('INSERT INTO steel_events(job,at,actor,event) VALUES(?,?,?,?)',job,at,actor,'Offerte geaccepteerd voor project · '+amount+' excl. btw');
    return true;
  }
  async function accept(calc,nativeId,cents,actor){
    const result=await fetchFromCalculator('accept-sent',calc,nativeId,{acceptedCents:cents,actor});
    transaction(()=>{
      if(!applyAcceptance(calc,nativeId,result.cents,result.acceptedAt,result.actor))fail(409,'Controleer de bedrijfskoppeling voor deze offerte.');
    });
    return {cents:Number(result.cents)};
  }
  function register(rows){
    if(!Array.isArray(rows))throw Error('Ongeldige lijst met calculatoroffertes');
    const companies=new Set(readState().companies.map(c=>c.id));
    transaction(()=>{
      for(const row of rows){
        if(!Number.isSafeInteger(row.calc)||row.calc<1||typeof row.name!=='string'||!row.name.trim()||!Number.isFinite(Date.parse(row.registeredAt)))continue;
        const moved=Date.parse(row.movedAt);
        if(row.customerRef||row.contactRef||row.contactName){
          const intake=row.intake?JSON.stringify(row.intake):null;
          run(`INSERT INTO steel_sent_customer(calc,customer_ref,contact_ref,contact_name,intake) VALUES(?,?,?,?,?) ON CONFLICT(calc) DO UPDATE SET
            customer_ref=excluded.customer_ref,contact_ref=excluded.contact_ref,contact_name=excluded.contact_name,intake=coalesce(excluded.intake,steel_sent_customer.intake)`,
            row.calc,row.customerRef||null,row.contactRef||null,row.contactName||null,intake);
        }
        run(`INSERT INTO steel_sent_offers(calc,native_id,company_name,name,case_id,customer,moved,registered,request_type,offer_type)
          VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(calc) DO UPDATE SET native_id=excluded.native_id,
            request_type=coalesce(excluded.request_type,steel_sent_offers.request_type),
            offer_type=coalesce(excluded.offer_type,steel_sent_offers.offer_type) WHERE steel_sent_offers.job IS NULL`,
          row.calc,row.nativeId??null,row.companyName||'',row.name,row.caseId||null,row.customer||'',Number.isFinite(moved)?moved:null,Date.parse(row.registeredAt),
          ['aanbesteding','opdracht'].includes(row.requestType)?row.requestType:null,row.offerType==='DV'?'DV':null);
        if(Object.hasOwn(row,'calculatorName')&&Number.isSafeInteger(row.nativeId)){
          const name=typeof row.calculatorName==='string'?row.calculatorName.trim().slice(0,180)||null:null;
          run('UPDATE steel_sent_offers SET calculator_name=? WHERE calc=? AND native_id=? AND calculator_name IS NOT ?',name,row.calc,row.nativeId,name);
        }
      }
      for(const row of db.prepare('SELECT * FROM steel_sent_offers WHERE job IS NULL').all())link(row,companies);
      // Only a verified Calculator account can establish ownership. Two
      // employees with the same display name never share personal dossiers.
      for(const row of rows){
        if(!Object.hasOwn(row,'calculatorAccount')||!Number.isSafeInteger(row.nativeId))continue;
        if(typeof row.calculatorAccount==='string'&&/^[a-f0-9]{64}$/.test(row.calculatorAccount))
          run(`INSERT INTO steel_job_calculator(job,native_id,account)
            SELECT job,native_id,? FROM steel_sent_offers WHERE calc=? AND native_id=? AND job IS NOT NULL
            ON CONFLICT(job) DO UPDATE SET native_id=excluded.native_id,account=excluded.account
            WHERE native_id<>excluded.native_id OR account<>excluded.account`,row.calculatorAccount,row.calc,row.nativeId);
        else run('DELETE FROM steel_job_calculator WHERE job=(SELECT job FROM steel_sent_offers WHERE calc=? AND native_id=?)',row.calc,row.nativeId);
      }
      for(const row of rows.filter(row=>row.intake&&row.customerRef)){
        const linked=one('SELECT x.job,x.name,j.company FROM steel_sent_offers x JOIN steel_jobs j ON j.id=x.job WHERE x.calc=?',row.calc);
        if(!linked)continue;
        const preparation=preparations?.forCalculator(linked.company,linked.name,row.customerRef,row.intake);
        if(preparation&&!preparation.offerId)preparations.link(preparation.id,linked.job);
      }
      for(const row of rows)if(row.acceptedAt)applyAcceptance(row.calc,row.nativeId,row.acceptedCents,row.acceptedAt,row.acceptedBy);
    });
  }
  async function attach(row){
    const snap=await fetchFromCalculator('sent-snapshot',row.calc,row.native_id);
    const mins=Math.round(snap.days*settings(row.company).hoursPerDay*60);
    const pdf=Buffer.from(snap.pdf||'','base64');
    if(snap.projectId!==row.calc||!Number.isSafeInteger(snap.cents)||snap.cents<=0||!Number.isFinite(snap.days)||!Number.isSafeInteger(mins)||mins<0||pdf.length>2600000||!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))throw Error('Onvolledige calculatorofferte');
    transaction(()=>{
      if(settings(row.company).nativeId!==row.native_id)return;
      const j=one('SELECT * FROM steel_jobs WHERE id=? AND company=?',row.job,row.company);
      if(!j)return;
      const saved=one('SELECT v FROM steel_versions WHERE job=? AND calc=? ORDER BY v DESC LIMIT 1',j.id,row.calc);
      if(saved){run('UPDATE steel_sent_offers SET version=? WHERE calc=?',saved.v,row.calc);return;}
      // Never replace a newer calculation in an existing lead dossier.
      if(j.version||j.won)return;
      run('INSERT INTO steel_versions VALUES(?,?,?,?,?,?,?,?)',j.id,1,Date.now(),'Calculator',row.calc,snap.cents,mins,pdf);
      rememberVariant(j.id,1,snap);
      run('UPDATE steel_jobs SET version=1 WHERE id=?',j.id);
      run('UPDATE steel_sent_offers SET version=1 WHERE calc=?',row.calc);
    });
  }
  let loading,attachments,failed=false;
  async function synchronize(){
    if(!loading)loading=(async()=>{
      try{register(await fetchFromCalculator('sent-list'));failed=false;}
      catch(error){if(!failed)console.warn('Calculatoroffertes ophalen mislukt:',error.message);failed=true;}
    })().finally(()=>{loading=null;});
    await loading;
    if(!attachments)attachments=(async()=>{
      const rows=db.prepare(`SELECT x.*,j.company FROM steel_sent_offers x JOIN steel_jobs j ON j.id=x.job
        JOIN steel_settings cfg ON cfg.company=j.company AND cfg.native_id=x.native_id
        WHERE x.version IS NULL AND j.version=0 AND j.won IS NULL AND x.retry<=? ORDER BY x.retry,x.calc LIMIT 6`).all(Date.now());
      await Promise.all(rows.map(async row=>{
        try{await attach(row);}catch{run('UPDATE steel_sent_offers SET retry=? WHERE calc=?',Date.now()+300000,row.calc);}
      }));
    })().finally(()=>{attachments=null;});
    return attachments;
  }
  const pending=()=>db.prepare('SELECT calc,name,company_name AS companyName FROM steel_sent_offers WHERE job IS NULL ORDER BY registered DESC').all();
  return {summary:source=>fetchFromCalculator('project-summary',source.calc,source.native_id,source.recorded?{variantId:source.variant}:null),drawingSource,workDrawing,rememberVariant,synchronize,pending,exchange,accept,recordAcceptance,queueArchive,drainArchives,checkDrawing:(calc,nativeId)=>fetchFromCalculator('drawing-check',calc,nativeId),handles:purpose=>servicePurposes.has(purpose),failed:()=>failed};
}
