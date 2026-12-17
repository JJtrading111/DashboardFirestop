// Verzenden van offertes. Drie routes, zie steel/senders.mjs:
//   smtp     — de mailserver van het bedrijf zelf
//   service  — de centrale verzenddienst (Resend) met een geverifieerd domein
//   graph    — Microsoft 365 van MS Group, via de app-registratie in de omgeving
//
// Zonder afzenderprofiel blijft het oude gedrag gelden: Microsoft 365 met het
// adres uit de bedrijfsinstellingen.
import {buildMessage,address} from './mime.mjs';
import {smtpSend} from './smtp.mjs';

const onzeker=(bericht)=>Object.assign(Error(bericht),{uncertain:true});

export function graphMail(env=process.env, request=fetch) {
  function ready() { return !!(env.STEEL_GRAPH_TENANT && env.STEEL_GRAPH_CLIENT && env.STEEL_GRAPH_SECRET); }
  async function send({from,to,subject,text,html,pdf,replyTo,attachments=[],inlineImages=[]}) {
    if (!ready()) throw Error('Microsoft 365 is nog niet gekoppeld.');
    const tokenResponse=await request('https://login.microsoftonline.com/'+encodeURIComponent(env.STEEL_GRAPH_TENANT)+'/oauth2/v2.0/token',{
      method:'POST',signal:AbortSignal.timeout(15000),body:new URLSearchParams({client_id:env.STEEL_GRAPH_CLIENT,client_secret:env.STEEL_GRAPH_SECRET,scope:'https://graph.microsoft.com/.default',grant_type:'client_credentials'})
    });
    if(!tokenResponse.ok)throw Error('Microsoft 365 heeft de aanmelding geweigerd.');
    const {access_token}=await tokenResponse.json();
    if(!access_token)throw Error('Microsoft 365 heeft geen toegang verleend.');
    let response;
    try {
      response=await request('https://graph.microsoft.com/v1.0/users/'+encodeURIComponent(from)+'/sendMail',{
        method:'POST',signal:AbortSignal.timeout(25000),headers:{authorization:'Bearer '+access_token,'content-type':'application/json'},
        body:JSON.stringify({saveToSentItems:true,message:{subject,body:{contentType:html?'HTML':'Text',content:html||text},toRecipients:[{emailAddress:{address:to}}],...(replyTo?{replyTo:[{emailAddress:{address:replyTo}}]}:{}),
          attachments:[...(attachments.length?attachments:pdf?[{filename:'Offerte.pdf',content:pdf}]:[]),...inlineImages].map(a=>({
            '@odata.type':'#microsoft.graph.fileAttachment',name:a.filename,contentType:a.type||'application/pdf',
            contentBytes:a.content,...(a.cid?{contentId:a.cid,isInline:true}:{})
          }))}})
      });
    } catch {throw Object.assign(Error('Uitkomst onbekend. Controleer Verzonden items vóór opnieuw verzenden.'),{uncertain:true});}
    if(response.status!==202)throw Object.assign(Error('Microsoft 365 heeft de verzending niet bevestigd (HTTP '+response.status+').'),{uncertain:response.status>=500});
  }
  return {ready,send};
}

/**
 * De verzender die alle routes kent. `senders` is de afzenderopslag; zonder
 * `sender` in de opdracht gaat het bericht via Microsoft 365, zoals voorheen.
 */
export function createMailer({senders=null,env=process.env,request=fetch,graph=graphMail(env,request),smtp=smtpSend}={}){
  const serviceReady=()=>!!env.RESEND_API_KEY;
  /** Is er überhaupt een manier om te versturen? */
  const ready=()=>graph.ready()||serviceReady()||!!senders?.list().length;

  async function viaService({sender,to,subject,text,html,attachments}){
    if(!serviceReady())throw Error('De verzenddienst is nog niet gekoppeld (RESEND_API_KEY ontbreekt).');
    let response;
    try{
      response=await request('https://api.resend.com/emails',{
        method:'POST',signal:AbortSignal.timeout(25000),
        headers:{authorization:'Bearer '+env.RESEND_API_KEY,'content-type':'application/json'},
        body:JSON.stringify({from:address(sender.email,sender.name),to:[to],subject,text,...(html?{html}:{}),
          ...(sender.replyTo?{reply_to:sender.replyTo}:{}),
          ...(attachments.length?{attachments:attachments.map(a=>({filename:a.filename,content:a.content,...(a.cid?{content_id:a.cid,content_type:a.type}:{})}))}:{})}),
      });
    }catch{throw onzeker('Uitkomst onbekend. Controleer bij de verzenddienst of het bericht verstuurd is.');}
    if(response.ok)return;
    let uitleg='';
    try{const body=await response.json();uitleg=body?.message||body?.error?.message||'';}catch{/* geen json */}
    if(response.status===403||response.status===422)throw Error('De verzenddienst weigert '+sender.email+': '+(uitleg||'is het domein al geverifieerd?'));
    throw Object.assign(Error('De verzenddienst heeft de verzending niet bevestigd (HTTP '+response.status+')'+(uitleg?': '+uitleg:'')+'.'),{uncertain:response.status>=500});
  }

  async function viaSmtp({sender,to,subject,text,html,attachments}){
    const message=buildMessage({from:sender.email,fromName:sender.name,to,replyTo:sender.replyTo,subject,text,html,
      attachments:attachments.map(a=>({filename:a.filename,content:a.content,type:a.type||'application/pdf',cid:a.cid}))});
    await smtp({host:sender.host,port:sender.port,security:sender.security,username:sender.username,password:sender.password,
      from:sender.email,to,message});
  }

  /**
   * `sender` is het id van een afzenderprofiel; ontbreekt dat, dan gaat het
   * bericht via Microsoft 365 met het adres in `from`.
   */
  async function send({sender:senderId='',from='',to,subject,text,html,pdf,filename='Offerte.pdf',attachments,inlineImages=[]}){
    // Eén pdf (de wachtrij) of een lijst bijlagen (verzenden vanuit de Calculator).
    const bijlagen=(attachments?.length?attachments:pdf?[{filename,content:pdf}]:[])
      .map(a=>({filename:a.filename||'Offerte.pdf',content:a.content}));
    const parts=[...bijlagen,...inlineImages];
    if(!senderId)return graph.send({from,to,subject,text,html,pdf:bijlagen[0]?.content,attachments:bijlagen,...(inlineImages.length?{inlineImages}:{})});
    const sender=senders?.credentials(senderId);
    if(!sender)throw Error('Deze afzender bestaat niet meer. Kies een andere afzender.');
    if(sender.route==='smtp')return viaSmtp({sender,to,subject,text,html,attachments:parts});
    if(sender.route==='service')return viaService({sender,to,subject,text,html,attachments:parts});
    return graph.send({from:sender.email,replyTo:sender.replyTo,to,subject,text,html,pdf:bijlagen[0]?.content,attachments:bijlagen,...(inlineImages.length?{inlineImages}:{})});
  }

  /** Een testbericht naar een eigen adres, om de instellingen te controleren. */
  async function test({sender:senderId,to,withPdf=false}){
    const naam=senders?.get(senderId)?.name||'';
    await send({sender:senderId,to,subject:'Testbericht van het dashboard',
      ...(withPdf?{pdf:testOfferPdf(),filename:'Testofferte.pdf'}:{}),
      text:'Dit is een testbericht van het MSGroup-dashboard.\n\nKomt dit bericht aan, dan kunnen offertes vanaf '+(naam?naam+' ':'')+'verstuurd worden.'});
  }

  return {ready,serviceReady,graphReady:graph.ready,send,test};
}

function testOfferPdf(){
  const content='BT /F1 22 Tf 45 770 Td (Testofferte MSGroup System) Tj 0 -32 Td /F1 12 Tf (Dit document is uitsluitend bedoeld als e-mailtest.) Tj ET';
  const objects=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream'
  ];
  let pdf='%PDF-1.4\n';
  const offsets=[];
  for(const [index,object] of objects.entries()){
    offsets.push(pdf.length);
    pdf+=(index+1)+' 0 obj\n'+object+'\nendobj\n';
  }
  const xref=pdf.length;
  pdf+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n';
  for(const offset of offsets)pdf+=String(offset).padStart(10,'0')+' 00000 n \n';
  pdf+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return Buffer.from(pdf,'ascii').toString('base64');
}
