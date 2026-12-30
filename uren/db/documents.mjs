import { audit, clean, fail, guid, hex } from './core.mjs';
import { signedIn } from './auth.mjs';

const MAX_PDF_BYTES=10*1024*1024;
export const requiredDocumentSql=`
  SELECT id,filename FROM project_documenten d WHERE d.project_id=? AND d.active=1
  AND NOT EXISTS (SELECT 1 FROM project_handtekeningen s WHERE s.project_id=d.project_id AND s.user_id=?)
`;
export async function requiredDocument(db,projectId,userId) {
  return db.first(requiredDocumentSql,projectId,userId);
}
export function requestSignature(document) {
  fail(409,'Onderteken eerst het projectdocument.',{code:'project-signature',document});
}

export function validateStrokes(strokes) {
  if(!Array.isArray(strokes)||strokes.length>100)fail(400,'Teken je handtekening in het vak.');
  let points=0;
  let drawn=false;
  for(const stroke of strokes){
    if(!Array.isArray(stroke)||stroke.length<2||(points+=stroke.length)>1200)fail(400,'Wis je handtekening en teken opnieuw.');
    for(const point of stroke){
      if(!Array.isArray(point)||point.length!==2||!point.every(value=>Number.isInteger(value)&&value>=0&&value<=1000)){
        fail(400,'Wis je handtekening en teken opnieuw.');
      }
      if(Math.hypot(point[0]-stroke[0][0],point[1]-stroke[0][1])>=15)drawn=true;
    }
  }
  if(!drawn)fail(400,'Teken je handtekening in het vak.');
  return JSON.stringify(strokes);
}

export async function projectDocuments(db,user,projectId) {
  signedIn(user,'admin');
  const [document,signatures]=await Promise.all([
    db.first('SELECT id,filename,uploaded_at FROM project_documenten WHERE project_id=? AND active=1',projectId),
    db.all(`SELECT s.user_id,u.name,d.id AS document_id,d.filename,s.signed_at
      FROM project_handtekeningen s JOIN gebruikers u ON u.id=s.user_id
      JOIN project_documenten d ON d.id=s.document_id
      WHERE s.project_id=? ORDER BY s.signed_at DESC,u.name`,projectId)
  ]);
  return {document,signatures};
}
export async function projectSignature(db,user,projectId,workerId) {
  signedIn(user,'admin');
  const row=await db.first(`SELECT u.name,s.strokes,s.signed_at,d.id AS document_id,d.filename
    FROM project_handtekeningen s JOIN gebruikers u ON u.id=s.user_id
    JOIN project_documenten d ON d.id=s.document_id WHERE s.project_id=? AND s.user_id=?`,projectId,workerId);
  if(!row)fail(404,'Deze handtekening is niet gevonden.');
  return {...row,strokes:JSON.parse(row.strokes)};
}

export async function readPdf(request) {
  if(request.headers.get('content-type')!=='application/pdf')fail(415,'Kies een PDF-bestand.');
  if(Number(request.headers.get('content-length'))>MAX_PDF_BYTES)fail(413,'Kies een PDF van maximaal 10 MB.');
  if(!request.body)fail(400,'Kies een PDF-bestand.');
  const reader=request.body.getReader();
  const chunks=[];
  let size=0;
  while(true){
    const {done,value}=await reader.read();
    if(done)break;
    size+=value.byteLength;
    if(size>MAX_PDF_BYTES){
      await reader.cancel();
      fail(413,'Kies een PDF van maximaal 10 MB.');
    }
    chunks.push(value);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){
    bytes.set(chunk,offset);
    offset+=chunk.byteLength;
  }
  if(!/^%PDF-\d\.\d$/.test(new TextDecoder().decode(bytes.subarray(0,8))))fail(400,'Dit bestand is geen geldige PDF.');
  return bytes;
}
export async function uploadProjectDocument(db,bucket,user,request,params) {
  signedIn(user,'admin');
  if(!bucket)fail(503,'Documentopslag is momenteel niet beschikbaar.');
  const projectId=clean(params.get('project'),80);
  const filename=clean(params.get('filename'),180).replace(/[\\/\u0000-\u001f\u007f]/g,'_');
  if(!filename.toLowerCase().endsWith('.pdf'))fail(400,'Kies een PDF-bestand.');
  if(!await db.first('SELECT 1 FROM projecten WHERE id=?',projectId))fail(404,'Dit project is niet gevonden.');
  const bytes=await readPdf(request);
  const id=guid();
  const sha256=hex(await crypto.subtle.digest('SHA-256',bytes));
  await bucket.put('project-documenten/'+id,bytes);
  const uploadedAt=Date.now();
  await db.batch([
    db.prepare('UPDATE project_documenten SET active=0 WHERE project_id=? AND active=1',projectId),
    db.prepare('INSERT INTO project_documenten (id,project_id,filename,sha256,uploaded_at,active) VALUES (?,?,?,?,?,1)',id,projectId,filename,sha256,uploadedAt),
    audit(db,user.id,'Projectdocument geüpload',projectId,null,{id,filename})
  ]);
  return {id};
}
export async function projectPdf(db,bucket,user,id) {
  signedIn(user);
  if(user.role!=='admin'&&(user.role!=='worker'||!user.consent))fail(403,'Je hebt geen toegang tot dit document.');
  if(user.rights&&user.role==='worker'&&!await db.first(`SELECT 1 FROM project_documenten d
      JOIN planning_diensten p ON p.project_id=d.project_id WHERE d.id=? AND p.user_id=?`,id,user.id))
    fail(404,'Dit document is niet beschikbaar.');
  const doc=await db.first(`SELECT d.filename FROM project_documenten d JOIN projecten p ON p.id=d.project_id
    WHERE d.id=? AND (? OR (d.active=1 AND p.active=1))`,id,+(user.role==='admin'));
  if(!doc)fail(404,'Dit document is niet beschikbaar.');
  if(!bucket)fail(503,'Documentopslag is momenteel niet beschikbaar.');
  const pdf=await bucket.get('project-documenten/'+id);
  if(!pdf)fail(503,'Dit bestand kan momenteel niet worden geopend.');
  return pdfResponse(pdf.body,doc.filename);
}
export function pdfResponse(body,name){
  const filename=encodeURIComponent(name.toWellFormed()).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16));
  return new Response(body,{
    headers:{
      'cache-control':'private, no-store',
      'cross-origin-resource-policy':'same-origin',
      'referrer-policy':'no-referrer',
      'content-type':'application/pdf',
      'content-disposition':"inline; filename*=UTF-8''"+filename,
      'x-content-type-options':'nosniff'
    }
  });
}
