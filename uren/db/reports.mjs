import { MINUTE, addDays, audit, clean, dayAt, email, fail, guid } from './core.mjs';
import { signedIn } from './auth.mjs';
import { dashboard } from './admin.mjs';
import { reportWeek } from './review.mjs';
import { encode64, excel, pdfReport, xml } from './formats.mjs';

const summaryColumns=['Zzp’er','Bemiddelaar','Werkuren','Reisuren','Totaal','Gefactureerd','Verschil'];
const hours=n=>n==null?null:Math.round(n/60*10000)/10000;
const formatted=n=>n==null?'—':new Intl.NumberFormat('nl-NL',{maximumFractionDigits:2}).format(n);
const reportClock=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',hour:'2-digit',minute:'2-digit'});
const sumField=(list,field)=>list.reduce((n,r)=>n+(r[field]||0),0);
function reportRows(data){
  return data.workers.map(worker=>{
    const logs=data.records.filter(r=>r.user_id===worker.id);
    const bills=data.invoices.filter(r=>r.user_id===worker.id);
    const work=sumField(logs,'work_minutes'),travel=sumField(logs,'travel_minutes');
    const invoice=bills.length?sumField(bills,'minutes'):null;
    const compare=logs.filter(r=>bills.some(b=>b.agency_id===r.agency_id));
    const group=[...new Set([...logs.map(r=>r.agency_name),...bills.map(r=>data.agencies.find(a=>a.id===r.agency_id)?.name)].filter(Boolean))].join(', ');
    const fallback=data.assignments.find(a=>a.user_id===worker.id&&a.from_day<=addDays(data.week,6));
    return [worker.name,group||fallback?.name||(data.agencies.length===1?data.agencies[0].name:'—'),...[work,travel,work+travel,invoice,invoice==null?null:invoice-sumField(compare,'work_minutes')-sumField(compare,'travel_minutes')].map(hours)];
  });
}
function createReport(data,admin){
  const rows=reportRows(data);
  const signals=[];
  for(const r of data.records){
    const label=r.worker_name+' · '+r.work_day+' · '+r.project_name+' · ';
    for(const act of ['start','stop']){
      if(r[act+'_outside'])signals.push(label+(act==='start'?'Ingeklokt':'Uitgeklokt')+' buiten straal'+(admin?' · '+(r[act+'_address']||'Adres onbekend')+' · '+r[act+'_distance']+' m':''));
      if(r[act+'_drift'])signals.push(label+'Tijdafwijking bij '+act);
    }
    if(r.auto_closed)signals.push(label+'Niet afgemeld'+(r.auto_confirmed?' (bevestigd)':''));
    if(r.pending_correction)signals.push(label+'Open correctie');
    if(r.travel_demo)signals.push(label+'Voorbeeldreisuren');
  }
  if(admin)for(const change of data.changes)signals.push(change.name+' · '+dayAt(change.valid_from)+' · Huisadres gewijzigd');
  const period=data.week+' t/m '+addDays(data.week,6);
  const title='MSGroup · Weekoverzicht';
  const local=value=>value?reportClock.format(value):null;
  const details=data.records.map(r=>[r.work_day,r.worker_name,r.project_name,local(r.corrected_start||r.start_device),r.start_address,local(r.corrected_stop||r.stop_device),r.stop_address,hours(r.work_minutes),hours(r.travel_minutes)]);
  return {title,period,week:data.week,rows,signals,details,projectHours:data.projectHours};
}
function spreadsheet(report){
  const summary=[[report.title,report.period],summaryColumns,...report.rows,[],['Signalen'],...report.signals.map(s=>[s]),[],['Dag','Zzp’er','Project','Start','Startadres','Stop','Stopadres','Werkuren','Reisuren'],...report.details];
  const projects=[['Project','Zzp’er','Bemiddelaar','Werkuren','Reisuren','Totaal uren','Week vanaf','Project-ID','Zzp-ID','Werkminuten','Reisminuten'],
    ...report.projectHours.map(p=>[p.project_name,p.worker_name,p.agency_name,hours(p.work_minutes),hours(p.travel_minutes),
      hours(p.work_minutes+p.travel_minutes),report.week,p.project_id,p.user_id,p.work_minutes,p.travel_minutes])];
  return excel(summary,'Urenoverzicht',[['Uren per project',projects]]);
}
function documentPdf(report){
  const projectRows=report.projectHours.map(p=>[p.project_name,p.worker_name,...[p.work_minutes,p.travel_minutes,p.work_minutes+p.travel_minutes].map(n=>formatted(hours(n)))]);
  return pdfReport(report.title,report.period,summaryColumns,report.rows.map(([a,b,...value])=>[a,b,...value.map(formatted)]),report.signals,
    projectRows.length?['Uren per project',['Project','Zzp’er','Werkuren','Reisuren','Totaal'],projectRows]:null);
}
export async function exportReport(db,user,q){
  signedIn(user);
  if(user.role==='worker')fail(403,'Dit overzicht is voor beheerders en bemiddelaars.');
  const week=reportWeek(q.get('week'));
  const format=q.get('format');
  const data=await dashboard(db,user,week);
  let bytes,name;
  if(format==='template'){
    if(user.role!=='agency')fail(403,'Het factuurblad is voor bemiddelaars.');
    bytes=excel([['Zzp-ID','Naam','Gefactureerde uren','Week vanaf'],...data.workers.map(u=>[u.id,u.name,hours(data.invoices.find(r=>r.user_id===u.id)?.minutes),week])],'Factuururen');
    name='factuurblad-'+week+'.xlsx';
  }else if(format==='xlsx'||format==='pdf'){
    const report=createReport(data,user.role==='admin');
    bytes=format==='xlsx'?spreadsheet(report):documentPdf(report);
    name='week-'+week+'.'+format;
  }else fail(400,'Kies Excel of PDF.');
  return new Response(bytes,{headers:{'content-type':format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'content-disposition':'attachment; filename="msgroup-'+name+'"','cache-control':'no-store','x-content-type-options':'nosniff'}});
}
export const validTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export async function reportSettings(db){
  const config=await db.first("SELECT value FROM instellingen WHERE key='weekly-report'");
  return {config:config?JSON.parse(config.value):{enabled:true,weekday:1,time:'07:00'},recipients:await db.all('SELECT * FROM rapportontvangers ORDER BY email')};
}
export async function saveReportSettings(db,user,b){
  signedIn(user,'admin');
  if(!validTime(b.time)||!Number.isInteger(b.weekday)||b.weekday<1||b.weekday>7)fail(400,'Kies een geldige verzenddag en tijd.');
  const value={enabled:b.enabled===true,weekday:b.weekday,time:b.time};
  const old=(await reportSettings(db)).config;
  await db.batch([db.prepare("INSERT INTO instellingen VALUES ('weekly-report',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(value)),audit(db,user.id,'Rapportplanning gewijzigd','weekly-report',old,value)]);
  return {ok:true};
}
export async function saveRecipient(db,user,b){
  signedIn(user,'admin');
  const mail=email(b.email),agency=clean(b.agency,90)||null;
  if(agency&&!await db.first('SELECT 1 FROM bemiddelaars WHERE id=?',agency))fail(400,'Kies een geldige bemiddelaar.');
  const old=await db.first('SELECT * FROM rapportontvangers WHERE email=?',mail),id=old?.id||guid();
  await db.batch([db.prepare('INSERT INTO rapportontvangers VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET agency_id=excluded.agency_id',id,mail,agency),audit(db,user.id,'Rapportontvanger opgeslagen',id,old,{mail,agency})]);
  return {ok:true};
}
export async function removeRecipient(db,user,b){
  signedIn(user,'admin');
  const item=await db.first('SELECT * FROM rapportontvangers WHERE id=?',clean(b.id,90));
  if(!item)fail(404,'Ontvanger niet gevonden.');
  await db.batch([db.prepare('DELETE FROM rapportontvangers WHERE id=?',item.id),audit(db,user.id,'Rapportontvanger verwijderd',item.id,item)]);
  return {ok:true};
}
export async function claimDelivery(db,id,user,kind,subject,now=Date.now()){
  const {meta}=await db.run("INSERT INTO bezorgingen VALUES (?,?,?,?,?,NULL,'pending') ON CONFLICT(id) DO UPDATE SET claimed=excluded.claimed,status='pending' WHERE sent IS NULL AND claimed<?",id,user,kind,subject,now,now-10*MINUTE);
  return !!meta.changes;
}
export async function finishDelivery(db,id,status,now=Date.now()){
  await db.run('UPDATE bezorgingen SET sent=?,status=? WHERE id=?',status==='failed'?null:now,status,id);
}
export async function sendMail(env,to,subject,content,id){
  if(!env.MAIL_FROM||!env.RESEND_API_KEY||!to||to.endsWith('.invalid'))return false;
  try{
    const res=await fetch('https://api.resend.com/emails',{method:'POST',headers:{authorization:'Bearer '+env.RESEND_API_KEY,'content-type':'application/json','Idempotency-Key':id},
      body:JSON.stringify({from:env.MAIL_FROM,to:[to],subject,...content}),signal:AbortSignal.timeout(6000)});
    return res.ok;
  }catch{return false;}
}
export async function weeklyDelivery(db,env,recipient,week,now){
  const key='week:'+week+':'+recipient.id;
  const demo=env.DEMO_MODE==='1'&&(!env.RESEND_API_KEY||!env.MAIL_FROM);
  if(!demo&&(!env.RESEND_API_KEY||!env.MAIL_FROM))return false;
  if(!await claimDelivery(db,key,null,'week','Weekrapport '+week,now))return false;
  try{
    const user=recipient.agency_id?{id:'report',role:'agency',agency:recipient.agency_id}:{id:'report',role:'admin',agency:null};
    const report=createReport(await dashboard(db,user,week),user.role==='admin');
    const totals=[2,3,4,5,6].map(i=>{
      const values=report.rows.map(row=>row[i]).filter(v=>v!=null);
      return values.length?values.reduce((a,b)=>a+b,0):null;
    });
    const table=report.rows.map(([name,agency,...value])=>'<tr>'+[name,agency,...value.map(formatted)].map(cell=>'<td>'+xml(cell)+'</td>').join('')+'</tr>').join('');
    const html='<h1>'+xml(report.title)+'</h1><p>'+xml(report.period)+'</p>'+
      '<p>'+summaryColumns.slice(2).map((column,i)=>xml(column)+' '+formatted(totals[i])+' uur').join(' · ')+'</p>'+
      '<table border="1" cellpadding="6"><tr>'+summaryColumns.map(c=>'<th>'+xml(c)+'</th>').join('')+'</tr>'+table+'</table>'+
      '<h2>Signalen</h2>'+(report.signals.length?'<ul>'+report.signals.map(s=>'<li>'+xml(s)+'</li>').join('')+'</ul>':'<p>Geen signalen.</p>')+
      '<p><a href="'+xml(env.APP_URL||'')+'/?week='+encodeURIComponent(week)+'">Open het weekoverzicht</a></p>';
    const attachments=[{filename:'MSGroup-'+week+'.xlsx',content:encode64(spreadsheet(report))},
      {filename:'MSGroup-'+week+'.pdf',content:encode64(documentPdf(report))}];
    const status=demo?'demo':await sendMail(env,recipient.email,report.title+' · '+report.period,{html,attachments},key)?'sent':'failed';
    await finishDelivery(db,key,status,now);
    return status!=='failed';
  }catch(error){
    await finishDelivery(db,key,'failed',now);
    throw error;
  }
}
