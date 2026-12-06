// Kleine SMTP-client: genoeg om één bericht met bijlage te versturen via de
// mailserver van een bedrijf. Geen extra pakketten, zoals de rest van deze
// repo. Ondersteunt STARTTLS (poort 587), directe TLS (465) en AUTH
// PLAIN/LOGIN.
import net from 'node:net';
import tls from 'node:tls';

const CRLF='\r\n';
/** Punten aan het begin van een regel verdubbelen, anders eindigt het bericht te vroeg. */
export const dotStuff=message=>message.replace(/\r\n/g,'\n').replace(/\n/g,CRLF).replace(/^\./gm,'..');

class SmtpError extends Error{
  constructor(message,{code=0,uncertain=false}={}){super(message);this.code=code;this.uncertain=uncertain;}
}

/** Leest antwoorden regel voor regel; meerdere regels horen bij één code. */
function reader(socket){
  let buffer='',wachtenden=[];
  const verwerk=()=>{
    while(wachtenden.length){
      const einde=buffer.match(/^(\d{3})(?: [^\n]*)?\r?\n/m);
      if(!einde)return;
      const regels=buffer.split(/\r?\n/);
      let compleet=-1;
      for(let i=0;i<regels.length;i++)if(/^\d{3} /.test(regels[i])){compleet=i;break;}
      if(compleet<0)return;
      const antwoord={code:Number(regels[compleet].slice(0,3)),lines:regels.slice(0,compleet+1)};
      buffer=regels.slice(compleet+1).join('\n');
      wachtenden.shift().resolve(antwoord);
    }
  };
  socket.setEncoding('utf8');
  socket.on('data',chunk=>{buffer+=chunk;verwerk();});
  return {
    next:()=>new Promise((resolve,reject)=>{wachtenden.push({resolve,reject});verwerk();}),
    fail:error=>{while(wachtenden.length)wachtenden.shift().reject(error);},
  };
}

/**
 * Verstuurt één bericht. Gooit een SmtpError; `uncertain` betekent dat het
 * bericht misschien tóch verstuurd is en niet zomaar opnieuw moet.
 */
export async function smtpSend({host,port,security='starttls',username='',password='',from,to,message,timeout=20000,servername}){
  const ontvangers=(Array.isArray(to)?to:[to]).filter(Boolean);
  if(!host)throw new SmtpError('Er is geen mailserver ingesteld.');
  if(!ontvangers.length)throw new SmtpError('Er is geen ontvanger.');
  const poort=Number(port)||(security==='tls'?465:587);
  let socket=security==='tls'
    ? tls.connect({host,port:poort,servername:servername||host})
    : net.connect({host,port:poort});
  socket.setTimeout(timeout);
  let dataGeaccepteerd=false;
  const mislukt=(bericht,extra)=>new SmtpError(bericht,{...extra,uncertain:extra?.uncertain??dataGeaccepteerd});
  let lees=reader(socket);
  const verbonden=new Promise((resolve,reject)=>{
    socket.once(security==='tls'?'secureConnect':'connect',resolve);
    socket.once('error',e=>reject(mislukt('Geen verbinding met '+host+': '+e.message)));
    socket.once('timeout',()=>reject(mislukt('De mailserver '+host+' reageert niet.')));
  });
  const schrijf=regel=>new Promise((resolve,reject)=>socket.write(regel+CRLF,e=>e?reject(mislukt('De verbinding met '+host+' is verbroken.')):resolve()));
  const verwacht=async(verwachteCode,wat)=>{
    const antwoord=await lees.next();
    const reeks=Math.floor(antwoord.code/100);
    if(reeks!==verwachteCode)throw mislukt(wat+' mislukt: '+antwoord.lines.join(' ').slice(0,200),{code:antwoord.code,uncertain:dataGeaccepteerd||reeks===4});
    return antwoord;
  };
  const stap=async(regel,code,wat)=>{await schrijf(regel);return verwacht(code,wat);};
  try{
    await verbonden;
    socket.on('error',e=>lees.fail(mislukt('De verbinding met '+host+' is verbroken: '+e.message)));
    socket.on('timeout',()=>{lees.fail(mislukt('De mailserver '+host+' reageert niet.'));socket.destroy();});
    await verwacht(2,'Verbinden');
    let mogelijkheden=(await stap('EHLO '+(servername||'localhost'),2,'Aanmelden')).lines.join(' ').toUpperCase();
    if(security==='starttls'){
      if(!mogelijkheden.includes('STARTTLS'))throw mislukt('De mailserver '+host+' biedt geen beveiligde verbinding (STARTTLS).');
      await stap('STARTTLS',2,'Beveiligde verbinding');
      socket.removeAllListeners('data');
      socket=tls.connect({socket,servername:servername||host});
      await new Promise((resolve,reject)=>{
        socket.once('secureConnect',resolve);
        socket.once('error',e=>reject(mislukt('Beveiligde verbinding met '+host+' mislukt: '+e.message)));
      });
      socket.setTimeout(timeout);
      socket.on('error',e=>lees.fail(mislukt('De verbinding met '+host+' is verbroken: '+e.message)));
      socket.on('timeout',()=>{lees.fail(mislukt('De mailserver '+host+' reageert niet.'));socket.destroy();});
      lees=reader(socket);
      mogelijkheden=(await stap('EHLO '+(servername||'localhost'),2,'Aanmelden')).lines.join(' ').toUpperCase();
    }
    if(username){
      if(mogelijkheden.includes('AUTH')&&mogelijkheden.includes('PLAIN')){
        await stap('AUTH PLAIN '+Buffer.from('\0'+username+'\0'+password,'utf8').toString('base64'),2,'Inloggen');
      }else if(mogelijkheden.includes('LOGIN')){
        await stap('AUTH LOGIN',3,'Inloggen');
        await stap(Buffer.from(username,'utf8').toString('base64'),3,'Inloggen');
        await stap(Buffer.from(password,'utf8').toString('base64'),2,'Inloggen');
      }else{
        throw mislukt('De mailserver '+host+' accepteert geen gebruikersnaam en wachtwoord.');
      }
    }
    await stap('MAIL FROM:<'+from+'>',2,'Afzender');
    for(const ontvanger of ontvangers)await stap('RCPT TO:<'+ontvanger+'>',2,'Ontvanger '+ontvanger);
    await stap('DATA',3,'Bericht aankondigen');
    dataGeaccepteerd=true;
    await schrijf(dotStuff(message)+CRLF+'.');
    await verwacht(2,'Bericht versturen');
    dataGeaccepteerd=false;
    // Netjes afsluiten: QUIT en kort wachten op de bevestiging. Lukt dat niet,
    // dan is het bericht al aangenomen en maakt het verder niet uit.
    try{
      await schrijf('QUIT');
      await Promise.race([lees.next(),new Promise(resolve=>setTimeout(resolve,2000).unref?.())]);
    }catch{/* het bericht is al bevestigd */}
  }finally{
    socket.destroy();
  }
}
