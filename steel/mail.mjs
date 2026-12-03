export function graphMail(env=process.env, request=fetch) {
  function ready() { return !!(env.STEEL_GRAPH_TENANT && env.STEEL_GRAPH_CLIENT && env.STEEL_GRAPH_SECRET); }
  async function send({from,to,subject,text,pdf}) {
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
        body:JSON.stringify({saveToSentItems:true,message:{subject,body:{contentType:'Text',content:text},toRecipients:[{emailAddress:{address:to}}],attachments:[{'@odata.type':'#microsoft.graph.fileAttachment',name:'Offerte.pdf',contentType:'application/pdf',contentBytes:pdf}]}})
      });
    } catch {throw Object.assign(Error('Uitkomst onbekend. Controleer Verzonden items vóór opnieuw verzenden.'),{uncertain:true});}
    if(response.status!==202)throw Object.assign(Error('Microsoft 365 heeft de verzending niet bevestigd (HTTP '+response.status+').'),{uncertain:response.status>=500});
  }
  return {ready,send};
}
