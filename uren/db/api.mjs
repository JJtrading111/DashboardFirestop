import { activateBuiltInAgreement, agreementDashboard, agreementPreviewPdf, agreementTemplatePdf, saveAgreementProfile, signedAgreementPdf, uploadAgreement } from './agreements.mjs';
import { database, fail, initialize, MINUTE } from './core.mjs';
import {requireHoursAction,hoursOverview} from './permissions.mjs';
import { authContext, demoLogin, limit, ownerFor, passwordLogin, profile, redeemLink, requestLink, setPin, signedIn, signOut } from './auth.mjs';
import { anonymize, dashboard, hourlyRateSchedule, invite, markRead, retention, saveAgency, saveHourlyRate, saveProject, saveWorker, updatePassword } from './admin.mjs';
import { clock, consent, geocode, workerData } from './clock.mjs';
import { projectDocuments, projectPdf, projectSignature, uploadProjectDocument } from './documents.mjs';
import { computeTravel, findHome, getTravelRules, listHomes, removeTravelRule, saveHome, saveTravelRule } from './travel.mjs';
import { approveWeek, askCorrection, confirmAuto, decideCorrection, saveInvoices, signWeek } from './review.mjs';
import { exportReport, removeRecipient, reportSettings, saveRecipient, saveReportSettings } from './reports.mjs';
import { cancelPlanning, copyPlanning, getPlanning, publishPlanning, readPlanningMessages, savePlanning, savePlanningPreferences } from './planning.mjs';
import { deliverPlanningChanges, deletePushRule, listRules, outsideDelivery, pushReady, runJobs, savePushRule, setSubscription } from './jobs.mjs';

function json(value,status=200,cookie) {
  return Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff',...(cookie?{'set-cookie':cookie}:{})}});
}
export async function handleApi(request,env,context) {
  try {
    const url=new URL(request.url);
    const path=url.pathname.slice(5);
    const read=request.method==='GET';
    if(!env.DB)fail(503,'De database is nog niet beschikbaar.');
    if(!read&&request.method!=='POST')fail(405,'Deze methode is niet toegestaan.');
    const pdfUpload=!read&&['admin/document','admin/agreement'].includes(path);
    let body={};
    if(!read){
      const origin=request.headers.get('origin');
      const configured=env.APP_URL?new URL(env.APP_URL).origin:null;
      if(origin!==url.origin&&(!configured||origin!==configured))fail(403,'Open de app opnieuw om deze actie uit te voeren.');
      if(!pdfUpload){
        if(!request.headers.get('content-type')?.startsWith('application/json'))fail(415,'Verstuur JSON.');
        const raw=await request.text();
        if(raw.length>30000)fail(413,'De aanvraag is te groot.');
        try {body=JSON.parse(raw);}catch{fail(400,'Ongeldige aanvraag.');}
        if(!body||Array.isArray(body)||typeof body!=='object')fail(400,'Ongeldige aanvraag.');
      }
    }
    const db=database(env.DB);
    const owner=ownerFor(request,env);
    if(env.DEMO_MODE==='1'&&!owner)fail(403,'Open de besloten site met je ChatGPT-account.');
    if(!env.DASHBOARD_USER)await initialize(db,env);
    const user=env.DASHBOARD_USER||await authContext(db,request,env);
    requireHoursAction(user,path,read);
    if(env.DASHBOARD_USER&&((path.startsWith('auth/')&&!['auth/pin','auth/lock'].includes(path))||['admin/invite','admin/worker','admin/anonymize'].includes(path)))fail(403,'Beheer gebruikers vanuit het dashboard.');
    if(pdfUpload){
      const upload=path==='admin/agreement'?uploadAgreement:uploadProjectDocument;
      return json(await upload(db,env.BUCKET,user,request,url.searchParams));
    }
    if(read&&path==='admin/documents'){
      const project=url.searchParams.get('project');
      const [legacy,agreement]=await Promise.all([projectDocuments(db,user,project),agreementDashboard(db,user,project,url.searchParams.get('page'))]);
      return json({...legacy,...agreement});
    }
    if(read&&path==='admin/agreement-template')return await agreementTemplatePdf(db,env.BUCKET,user,url.searchParams.get('id'));
    if(read&&path==='worker/agreement-preview')return await agreementPreviewPdf(db,env.BUCKET,user,url.searchParams);
    if(read&&path==='agreement-signed')return await signedAgreementPdf(db,env.BUCKET,user,url.searchParams.get('registration'));
    if(read&&path==='admin/document-signature')return json(await projectSignature(db,user,url.searchParams.get('project'),url.searchParams.get('worker')));
    if(read&&path==='project-document')return await projectPdf(db,env.BUCKET,user,url.searchParams.get('id'));
    if(read&&path==='session'){
      const task=retention(db).catch(error=>console.error('Retentie:',String(error)));
      if(context?.waitUntil)context.waitUntil(task);else await task;
      const accounts=owner?await db.all("SELECT id,name,role FROM gebruikers WHERE active=1 AND email LIKE '%@voorbeeld.invalid' ORDER BY CASE role WHEN 'admin' THEN 1 WHEN 'agency' THEN 2 ELSE 3 END, name"):[];
      return json({user:profile(user),integrated:!!env.DASHBOARD_USER,demo:!!owner,accounts,mail:!!(env.MAIL_FROM&&env.RESEND_API_KEY),pushKey:pushReady(env)?env.VAPID_PUBLIC_KEY:null});
    }
    if(read&&path==='dashboard')return json(hoursOverview(user,await dashboard(db,user,url.searchParams.get('week'))));
    function markDrawings(shifts){
      if(!env.DRAWINGS||user.role!=='worker')return;
      const availability=new Map();
      for(const shift of shifts||[]){
        if(!availability.has(shift.project_id))availability.set(shift.project_id,!!env.DRAWINGS.source(shift.project_id));
        shift.workDrawing=availability.get(shift.project_id);
      }
    }
    if(read&&path==='planning'){
      const data=await getPlanning(db,user,url.searchParams.get('week'));
      markDrawings(data.shifts);
      return json(data);
    }
    if(read&&path==='work-drawing'){
      signedIn(user,'worker');
      const shift=await db.first('SELECT project_id FROM planning_diensten WHERE id=? AND user_id=?',url.searchParams.get('shift'),user.id);
      const source=shift&&env.DRAWINGS?.source(shift.project_id);
      if(!source)fail(404,'Geen werktekening beschikbaar voor deze dienst.');
      const bytes=await env.DRAWINGS.read(source);
      return new Response(bytes,{headers:{'content-type':'application/pdf','content-disposition':'inline; filename="Werktekening.pdf"','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
    }
    if(read&&path==='worker'){const data=await workerData(db,user);markDrawings(data.planning?.shifts);return json(data);}
    if(read&&path==='export')return await exportReport(db,user,url.searchParams);
    if(read&&path==='rates')return json(await hourlyRateSchedule(db,user,url.searchParams.get('user')));
    if(read&&path==='admin/home')return json(await listHomes(db,user,url.searchParams.get('id')));
    if(read&&path==='admin/operations'){
      signedIn(user,'admin');
      const [travel,report,rules,deliveries]=await Promise.all([getTravelRules(db),reportSettings(db),listRules(db),db.all('SELECT kind,subject,claimed,sent,status FROM bezorgingen ORDER BY claimed DESC LIMIT 25')]);
      const reports=!user.rights||user.rights.export;
      return json({travel,report:reports?report:{config:{},recipients:[]},rules,deliveries:reports?deliveries:[],mail:!!(env.MAIL_FROM&&env.RESEND_API_KEY),route:!!env.ORS_API_KEY,push:pushReady(env)});
    }
    if(read)fail(404,'Pagina niet gevonden.');
    const actions={
      'auth/demo':()=>demoLogin(db,request,env,body),
      'auth/link':()=>requestLink(db,request,env,body),
      'auth/password':()=>passwordLogin(db,request,env,body),
      'auth/redeem':()=>redeemLink(db,request,env,body),
      'auth/logout':()=>signOut(db,request,user),
      'auth/pin':()=>setPin(db,user,body),
      'auth/lock':async()=>{if(user?.role==='worker')await db.run('UPDATE sessies SET unlocked_until=0 WHERE digest=?',user.digest);return {ok:true};},
      'auth/set-password':()=>updatePassword(db,user,body),
      'planning/save':()=>savePlanning(db,user,body),
      'planning/cancel':()=>cancelPlanning(db,user,body),
      'planning/copy':()=>copyPlanning(db,user,body),
      'planning/preferences':()=>savePlanningPreferences(db,user,body),
      'planning/read':()=>readPlanningMessages(db,user),
      'planning/publish':async()=>{
        const result=await publishPlanning(db,user,body);
        if(result.count){
          const delivery=deliverPlanningChanges(db,env,Date.now(),result.batchId).catch(error=>console.error('Planningmelding:',String(error)));
          if(context?.waitUntil)context.waitUntil(delivery);else await delivery;
        }
        return result;
      },
      'worker/consent':()=>consent(db,user),
      'worker/agreement-profile':()=>saveAgreementProfile(db,user,body),
      'admin/agreement-activate':()=>activateBuiltInAgreement(db,env.BUCKET,user),
      'worker/clock':async()=>{
        const result=await clock(db,user,body);
        if(body.kind==='stop')await computeTravel(db,env,result.id).catch(error=>console.error('Reisuren:',String(error)));
        if(result.outside){
          const task=outsideDelivery(db,env,'notice-'+body.id).catch(error=>console.error('Locatiemelding:',String(error)));
          if(context?.waitUntil)context.waitUntil(task);else await task;
        }
        return result;
      },
      'worker/home-search':async()=>{signedIn(user,'worker');await limit(db,'home:'+user.id,12,MINUTE);return {addresses:await findHome(user,body)};},
      'worker/home':()=>saveHome(db,user,body),
      'worker/correction':()=>askCorrection(db,user,body),
      'agency/invoices':()=>saveInvoices(db,user,body),
      'agency/sign':()=>signWeek(db,user,body),
      'rates/save':()=>saveHourlyRate(db,user,body),
      'admin/approve-week':()=>approveWeek(db,user,body),
      'admin/correction':async()=>{
        const result=await decideCorrection(db,user,body);
        if(body.approve)await computeTravel(db,env,result.registration).catch(error=>console.error('Reisuren:',String(error)));
        return result;
      },
      'admin/confirm-auto':async()=>{
        const result=await confirmAuto(db,user,body);
        await computeTravel(db,env,result.registration).catch(error=>console.error('Reisuren:',String(error)));
        return result;
      },
      'admin/travel':()=>saveTravelRule(db,user,body),
      'admin/travel-remove':()=>removeTravelRule(db,user,body),
      'admin/report':()=>saveReportSettings(db,user,body),
      'admin/recipient':()=>saveRecipient(db,user,body),
      'admin/recipient-remove':()=>removeRecipient(db,user,body),
      'admin/push-rule':()=>savePushRule(db,user,body),
      'admin/push-rule-remove':()=>deletePushRule(db,user,body),
      'admin/jobs':async()=>{signedIn(user,'admin');await limit(db,'jobs:'+user.id,4,MINUTE);return runJobs(db,env);},
      'push/subscribe':()=>{if(!pushReady(env))fail(503,'Web Push is nog niet ingesteld.');return setSubscription(db,user,body,false);},
      'push/unsubscribe':()=>setSubscription(db,user,body,true),
      'admin/project':()=>saveProject(db,user,body),
      'admin/agency':()=>saveAgency(db,user,body,!!env.DASHBOARD_USER),
      'admin/worker':()=>saveWorker(db,user,body),
      'admin/anonymize':()=>anonymize(db,user,body),
      'admin/invite':()=>{if(env.DEMO_MODE==='1')fail(503,'Uitnodigingen zijn beschikbaar in de productieomgeving.');return invite(db,request,env,user,body);},
      'admin/read':()=>markRead(db,user,body),
      'admin/geocode':async()=>{signedIn(user,'admin');await limit(db,'geocode:'+user.id,35,MINUTE);return geocode(user,body);}
    };
    if(!Object.hasOwn(actions,path))fail(404,'Actie niet gevonden.');
    const result=await actions[path]();
    return result.cookie?json(result.value,200,result.cookie):json(result);
  }catch(error){
    if(!error.status)console.error('API:',String(error));
    if(new URL(request.url).pathname==='/api/work-drawing')return new Response(error.status?error.message:'De werktekening kon niet worden geopend. Probeer het opnieuw.',{status:error.status||500,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'private, no-store'}});
    return json({message:error.status?error.message:'Er is iets misgegaan. Probeer het opnieuw.',...error.details},error.status||500);
  }
}
