// Opbouw van een e-mailbericht (RFC 5322) met een pdf als bijlage.
//
// Alles wordt als base64 verstuurd: dat voorkomt gedoe met regellengtes,
// accenten en punten aan het begin van een regel. De koppen die niet uit
// ASCII bestaan krijgen de codering van RFC 2047.
import {randomUUID} from 'node:crypto';

const CRLF='\r\n';
const ascii=s=>/^[\x20-\x7e]*$/.test(s);
/** Een kop met accenten of andere tekens buiten ASCII, gecodeerd volgens RFC 2047. */
const encodeHeader=s=>ascii(s)?s:'=?UTF-8?B?'+Buffer.from(s,'utf8').toString('base64')+'?=';
/** Naam en adres samen: "Jan de Vries" <jan@example.nl>. */
export function address(email,name=''){
  const adres=String(email||'').trim();
  const naam=String(name||'').trim();
  if(!naam)return adres;
  return (ascii(naam)?'"'+naam.replace(/["\\]/g,' ')+'"':encodeHeader(naam))+' <'+adres+'>';
}
const wrap=b=>{const s=b.toString('base64');let out='';for(let i=0;i<s.length;i+=76)out+=s.slice(i,i+76)+CRLF;return out;};
/** Alleen koppen die geen nieuwe regels bevatten; anders kan iemand extra koppen injecteren. */
const clean=s=>String(s??'').replace(/[\r\n]+/g,' ').trim();

/**
 * Bouwt het complete bericht. `attachments` is een lijst van
 * {filename, content (Buffer of base64-string), type}.
 */
export function buildMessage({from,fromName='',to,replyTo='',subject='',text='',html,attachments=[],date=new Date(),messageId}){
  const afzender=clean(from);
  if(!afzender)throw Error('Een afzenderadres is verplicht.');
  const ontvangers=(Array.isArray(to)?to:[to]).map(clean).filter(Boolean);
  if(!ontvangers.length)throw Error('Een ontvanger is verplicht.');
  const domein=afzender.split('@')[1]||'localhost';
  const koppen=[
    'From: '+address(afzender,clean(fromName)),
    'To: '+ontvangers.join(', '),
    ...(replyTo?['Reply-To: '+clean(replyTo)]:[]),
    'Subject: '+encodeHeader(clean(subject)),
    'Date: '+date.toUTCString().replace('GMT','+0000'),
    'Message-ID: <'+(messageId||randomUUID()+'@'+domein)+'>',
    'MIME-Version: 1.0',
  ];
  const body=Buffer.from(String(html||text||''),'utf8');
  const contentType=html?'text/html':'text/plain';
  const lijst=attachments.filter(Boolean);
  if(!lijst.length){
    return koppen.concat(['Content-Type: '+contentType+'; charset=utf-8','Content-Transfer-Encoding: base64','']).join(CRLF)+CRLF+wrap(body);
  }
  const grens='msg-'+randomUUID();
  const inline=lijst.filter(a=>a.cid),related='related-'+randomUUID();
  const bodyPart='Content-Type: '+contentType+'; charset=utf-8'+CRLF+'Content-Transfer-Encoding: base64'+CRLF+CRLF+wrap(body);
  const imagePart=a=>'--'+related+CRLF+'Content-Type: '+clean(a.type)+CRLF+'Content-ID: <'+clean(a.cid)+'>'+CRLF+
    'Content-Disposition: inline; filename="'+clean(a.filename)+'"'+CRLF+'Content-Transfer-Encoding: base64'+CRLF+CRLF+wrap(Buffer.from(a.content,'base64'));
  const richPart=inline.length?'Content-Type: multipart/related; boundary="'+related+'"'+CRLF+CRLF+'--'+related+CRLF+bodyPart+
    inline.map(imagePart).join('')+'--'+related+'--'+CRLF:bodyPart;
  const delen=[
    '--'+grens+CRLF+richPart,
    ...lijst.filter(a=>!a.cid).map(a=>{
      const inhoud=Buffer.isBuffer(a.content)?a.content:Buffer.from(String(a.content),'base64');
      const naam=clean(a.filename||'bijlage.pdf');
      return '--'+grens+CRLF+'Content-Type: '+clean(a.type||'application/pdf')+'; name="'+naam.replace(/"/g,'')+'"'+CRLF+
        'Content-Transfer-Encoding: base64'+CRLF+'Content-Disposition: attachment; filename="'+naam.replace(/"/g,'')+'"'+CRLF+CRLF+wrap(inhoud);
    }),
  ];
  return koppen.concat(['Content-Type: multipart/mixed; boundary="'+grens+'"','']).join(CRLF)+CRLF+
    delen.join('')+'--'+grens+'--'+CRLF;
}
