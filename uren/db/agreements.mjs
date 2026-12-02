import { audit, clean, digest, fail, guid, hex, number, projectColumns } from './core.mjs';
import { profile, signedIn } from './auth.mjs';
import { pdfResponse, readPdf, validateStrokes } from './documents.mjs';
import { filledAgreement } from './agreement-pdf.mjs';
import { builtInAgreement } from './pdf-dependencies.mjs';

export const builtInAgreementName='Flameworks - overeenkomst van aanneming van werk.pdf';
const profileKeys=['company','businessAddress','kvk'];

export function businessDetails(value){
  return value?JSON.parse(value):{company:'',businessAddress:'',kvk:''};
}
export function updateBusinessDetails(body,previous,required=false){
  const current=businessDetails(previous);
  const business={...current};
  for(const [key,max] of [['company',100],['businessAddress',140],['kvk',8]]){
    if(!Object.hasOwn(body,key))continue;
    if(typeof body[key]!=='string'||body[key].trim().length>max)fail(400,'Controleer de bedrijfsgegevens.');
    business[key]=clean(body[key],max).replace(/\s+/g,' ');
  }
  if(business.kvk&&!/^\d{8}$/.test(business.kvk))fail(400,'Vul een KvK-nummer van 8 cijfers in.');
  if(required&&profileKeys.some(key=>!business[key]))fail(400,'Vul de bedrijfsnaam, het vestigingsadres en het KvK-nummer in.');
  return profileKeys.some(key=>business[key])?JSON.stringify(business):null;
}
export async function saveAgreementProfile(db,user,body){
  signedIn(user,'worker');
  const business=updateBusinessDetails(body,user.business,true);
  await db.run("UPDATE gebruikers SET business=? WHERE id=? AND role='worker' AND active=1",business,user.id);
  return {user:profile({...user,business})};
}
export const activeAgreementFilter='FROM overeenkomst_sjablonen WHERE active=1';
export async function activeAgreement(db){
  return db.first('SELECT id,filename,sha256 '+activeAgreementFilter);
}
function agreementDetails(user,project){
  const details=businessDetails(user.business);
  if(profileKeys.some(key=>!details[key])){
    fail(409,'Vul je bedrijfsgegevens in om te kunnen ondertekenen.',{code:'agreement-profile',business:details});
  }
  return {name:user.name,...details,project:project.name};
}
async function agreementContext(template,user,project,action){
  const details=agreementDetails(user,project);
  const fingerprint=await digest(JSON.stringify([template.id,user.id,user.digest,project.id,action,details]));
  return {details,fingerprint};
}
export async function agreementForClock(template,user,project,action,signature){
  const {details,fingerprint}=await agreementContext(template,user,project,action);
  if(signature?.document!==template.id||signature.fingerprint!==fingerprint){
    fail(409,'Onderteken de overeenkomst voor dit inklokmoment.',{
      code:'agreement-signature',document:{id:template.id,filename:template.filename,fingerprint,details}
    });
  }
  return {snapshot:JSON.stringify(details),strokes:validateStrokes(signature.strokes)};
}
export async function agreementDashboard(db,user,projectId,page){
  signedIn(user,'admin');
  const offset=number(page||0,0,20000,'Ongeldige pagina.',true)*50;
  const [agreement,signatures]=await Promise.all([
    activeAgreement(db),
    db.all(`SELECT s.registration_id,s.signed_at,json_extract(s.profile,'$.name') AS name,t.filename
      FROM overeenkomst_handtekeningen s JOIN overeenkomst_sjablonen t ON t.id=s.template_id
      WHERE s.project_id=? ORDER BY s.signed_at DESC,s.registration_id DESC LIMIT 51 OFFSET ?`,projectId,offset)
  ]);
  return {agreement:agreement&&{id:agreement.id,filename:agreement.filename},agreementSignatures:signatures.slice(0,50),hasNext:signatures.length>50};
}
function agreementBucket(bucket){
  if(!bucket)fail(503,'Documentopslag is momenteel niet beschikbaar.');
  return bucket;
}
async function agreementBytes(bucket,template){
  const file=await agreementBucket(bucket).get('overeenkomsten/'+template.id);
  if(!file)fail(503,'De overeenkomst kan momenteel niet worden geopend.');
  const bytes=new Uint8Array(await new Response(file.body).arrayBuffer());
  if(hex(await crypto.subtle.digest('SHA-256',bytes))!==template.sha256)fail(503,'Deze documentversie is momenteel niet beschikbaar.');
  return bytes;
}
async function storeAgreement(db,bucket,user,filename,bytes){
  agreementBucket(bucket);
  const testDetails={company:'Voorbeeld B.V.',businessAddress:'Werkstraat 12, 1234 AB Dokkum',
    kvk:'01234567',name:'Voorbeeld Ondertekenaar',project:'Demoproject'};
  try{await filledAgreement(bytes,testDetails,{signedAt:Date.now(),strokes:[[[100,100],[450,500]]]});}
  catch{fail(400,'Gebruik een invulbare PDF met de velden bedrijfsnaam, vestigingsadres, kvk_nummer, ondertekenaar, datum en handtekening. Gebruik het Flameworks-sjabloon als voorbeeld.');}
  const id=guid(),now=Date.now();
  const sha256=hex(await crypto.subtle.digest('SHA-256',bytes));
  await bucket.put('overeenkomsten/'+id,bytes);
  await db.batch([
    db.prepare('UPDATE overeenkomst_sjablonen SET active=0 WHERE active=1'),
    db.prepare('INSERT INTO overeenkomst_sjablonen (id,filename,sha256,uploaded_at,active) VALUES (?,?,?,?,1)',id,filename,sha256,now),
    audit(db,user.id,'Algemene overeenkomst geactiveerd',id,null,{filename})
  ]);
  return {id};
}
export async function activateBuiltInAgreement(db,bucket,user){
  signedIn(user,'admin');
  return storeAgreement(db,bucket,user,builtInAgreementName,builtInAgreement);
}
export async function uploadAgreement(db,bucket,user,request,params){
  signedIn(user,'admin');
  const filename=clean(params.get('filename'),180).replace(/[\\/\u0000-\u001f\u007f]/g,'_');
  if(!filename.toLowerCase().endsWith('.pdf'))fail(400,'Kies een PDF-bestand.');
  return storeAgreement(db,bucket,user,filename,await readPdf(request));
}
export async function agreementTemplatePdf(db,bucket,user,id){
  signedIn(user,'admin');
  if(!id)return pdfResponse(builtInAgreement,builtInAgreementName);
  const row=await db.first('SELECT id,filename,sha256 FROM overeenkomst_sjablonen WHERE id=?',id);
  if(!row)fail(404,'Dit sjabloon is niet gevonden.');
  return pdfResponse(await agreementBytes(bucket,row),row.filename);
}
export async function agreementPreviewPdf(db,bucket,user,params){
  signedIn(user,'worker');
  if(!user.consent)fail(403,'Bevestig eerst de informatie over locatiegebruik.');
  const [template,project]=await Promise.all([
    activeAgreement(db),
    db.first('SELECT '+projectColumns+' FROM projecten WHERE id=? AND active=1',params.get('project'))
  ]);
  if(!template||template.id!==params.get('template')||!project)fail(409,'De overeenkomst is gewijzigd. Open de klokactie opnieuw.');
  const {details,fingerprint}=await agreementContext(template,user,project,params.get('action'));
  if(fingerprint!==params.get('proof'))fail(409,'De gegevens zijn gewijzigd. Open de klokactie opnieuw.');
  const bytes=await agreementBytes(bucket,template);
  try{return pdfResponse(await filledAgreement(bytes,details),template.filename);}
  catch{fail(422,'De PDF kan met deze profielgegevens niet worden ingevuld. Controleer je bedrijfsgegevens of neem contact op met de beheerder.');}
}
export async function signedAgreementPdf(db,bucket,user,registration){
  signedIn(user);
  if(!['admin','worker'].includes(user.role))fail(403,'Je hebt geen toegang tot deze overeenkomst.');
  const row=await db.first(`SELECT s.signed_at,s.profile,s.strokes,t.filename,t.id,t.sha256 FROM overeenkomst_handtekeningen s
    JOIN overeenkomst_sjablonen t ON t.id=s.template_id WHERE s.registration_id=? AND (? OR s.user_id=?)`,
    registration,+(user.role==='admin'),user.id);
  if(!row)fail(404,'Deze ondertekende overeenkomst is niet gevonden.');
  const bytes=await agreementBytes(bucket,row);
  const signed=await filledAgreement(bytes,JSON.parse(row.profile),{signedAt:row.signed_at,strokes:JSON.parse(row.strokes)});
  return pdfResponse(signed,row.filename.replace(/\.pdf$/i,' - ondertekend.pdf'));
}
