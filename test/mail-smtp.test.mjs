import {test} from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {buildMessage,address} from '../steel/mime.mjs';
import {smtpSend,dotStuff} from '../steel/smtp.mjs';

/**
 * Een nepmailserver die het gesprek opschrijft. `antwoorden` overschrijft het
 * antwoord op een commando, zodat ook fouten te testen zijn.
 */
function nepServer(antwoorden={}){
  const gesprek=[];let bericht='',inData=false,authStap=0;
  const sockets=new Set();
  const server=net.createServer(socket=>{
    sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
    socket.setEncoding('utf8');
    socket.write('220 mail.test ESMTP\r\n');
    let buffer='';
    socket.on('data',chunk=>{
      buffer+=chunk;
      let index;
      while((index=buffer.indexOf('\r\n'))>=0){
        const regel=buffer.slice(0,index);buffer=buffer.slice(index+2);
        if(inData){
          if(regel==='.'){inData=false;socket.write((antwoorden.BODY??'250 2.0.0 Ok: queued')+'\r\n');continue;}
          bericht+=regel+'\r\n';continue;
        }
        gesprek.push(regel);
        const woord=regel.split(' ')[0].toUpperCase();
        if(antwoorden[woord]){socket.write(antwoorden[woord]+'\r\n');if(woord==='DATA'&&antwoorden[woord].startsWith('3'))inData=true;continue;}
        if(authStap===1){authStap=2;socket.write('334 UGFzc3dvcmQ6\r\n');continue;}
        if(authStap===2){authStap=0;socket.write('235 2.7.0 Welkom\r\n');continue;}
        if(woord==='EHLO')socket.write('250-mail.test\r\n250-SIZE 35882577\r\n250-AUTH LOGIN PLAIN\r\n250 8BITMIME\r\n');
        else if(woord==='AUTH'&&regel.toUpperCase().endsWith(' LOGIN')){authStap=1;socket.write('334 VXNlcm5hbWU6\r\n');}
        else if(woord==='DATA'){socket.write('354 Ga uw gang\r\n');inData=true;}
        else if(woord==='QUIT'){socket.write('221 Tot ziens\r\n');socket.end();}
        else socket.write('250 Ok\r\n');
      }
    });
  });
  return {server,gesprek,bericht:()=>bericht,
    start:()=>new Promise(r=>server.listen(0,'127.0.0.1',()=>r(server.address().port))),
    stop:()=>new Promise(r=>{for(const s of sockets)s.destroy();server.close(r);})};
}

test('een bericht met bijlage gaat compleet over de lijn', async()=>{
  const nep=nepServer();
  const port=await nep.start();
  const message=buildMessage({from:'offertes@bedrijf.nl',fromName:'Flamestop',to:'klant@example.nl',replyTo:'erwin@bedrijf.nl',
    subject:'Offerte staalbekleding – project',text:'Geachte relatie,\n\nBijgaand de offerte.',
    attachments:[{filename:'Offerte.pdf',content:Buffer.from('%PDF-1.4 inhoud')}]});
  await smtpSend({host:'127.0.0.1',port,security:'geen',username:'offertes@bedrijf.nl',password:'geheim',
    from:'offertes@bedrijf.nl',to:'klant@example.nl',message});
  await nep.stop();
  assert.ok(nep.gesprek.some(r=>r.startsWith('EHLO')));
  assert.ok(nep.gesprek.includes('MAIL FROM:<offertes@bedrijf.nl>'));
  assert.ok(nep.gesprek.includes('RCPT TO:<klant@example.nl>'));
  assert.ok(nep.gesprek.includes('QUIT'));
  const ontvangen=nep.bericht();
  assert.match(ontvangen,/^From: "Flamestop" <offertes@bedrijf\.nl>/m);
  assert.match(ontvangen,/^Reply-To: erwin@bedrijf\.nl$/m);
  assert.match(ontvangen,/^Subject: =\?UTF-8\?B\?/m);
  assert.match(ontvangen,/Content-Type: multipart\/mixed/);
  assert.match(ontvangen,/filename="Offerte\.pdf"/);
  // De bijlage komt er ongeschonden uit.
  const delen=ontvangen.split(/--msg-[0-9a-f-]+/);
  const pdf=delen.find(d=>d.includes('application/pdf')).split('\r\n\r\n')[1];
  assert.equal(Buffer.from(pdf.replace(/\r\n/g,''),'base64').toString(),'%PDF-1.4 inhoud');
  const tekst=delen.find(d=>d.includes('text/plain')).split('\r\n\r\n')[1];
  assert.equal(Buffer.from(tekst.replace(/\r\n/g,''),'base64').toString(),'Geachte relatie,\n\nBijgaand de offerte.');
});

test('AUTH PLAIN wordt gebruikt met de juiste inhoud', async()=>{
  const nep=nepServer();
  const port=await nep.start();
  await smtpSend({host:'127.0.0.1',port,security:'geen',username:'gebruiker',password:'wacht woord',
    from:'a@b.nl',to:'c@d.nl',message:buildMessage({from:'a@b.nl',to:'c@d.nl',text:'hoi'})});
  await nep.stop();
  const auth=nep.gesprek.find(r=>r.startsWith('AUTH'));
  assert.equal(Buffer.from(auth.split(' ')[2],'base64').toString(),'\0gebruiker\0wacht woord');
});

test('AUTH LOGIN als de server geen PLAIN aanbiedt', async()=>{
  const nep=nepServer({EHLO:'250-mail.test\r\n250 AUTH LOGIN'});
  const port=await nep.start();
  await smtpSend({host:'127.0.0.1',port,security:'geen',username:'gebruiker',password:'geheim',
    from:'a@b.nl',to:'c@d.nl',message:buildMessage({from:'a@b.nl',to:'c@d.nl',text:'hoi'})});
  await nep.stop();
  assert.equal(nep.gesprek.filter(r=>r.startsWith('AUTH'))[0],'AUTH LOGIN');
  assert.equal(Buffer.from(nep.gesprek[2],'base64').toString(),'gebruiker');
  assert.equal(Buffer.from(nep.gesprek[3],'base64').toString(),'geheim');
});

test('een verkeerd wachtwoord geeft een duidelijke fout en geen onzekerheid', async()=>{
  const nep=nepServer({AUTH:'535 5.7.139 Authentication unsuccessful'});
  const port=await nep.start();
  const fout=await smtpSend({host:'127.0.0.1',port,security:'geen',username:'u',password:'fout',
    from:'a@b.nl',to:'c@d.nl',message:'x'}).catch(e=>e);
  await nep.stop();
  assert.match(fout.message,/Inloggen mislukt/);
  assert.match(fout.message,/535/);
  assert.equal(fout.uncertain,false);
});

test('een weigering van de ontvanger noemt het adres', async()=>{
  const nep=nepServer({RCPT:'550 5.1.1 Unknown recipient'});
  const port=await nep.start();
  const fout=await smtpSend({host:'127.0.0.1',port,security:'geen',from:'a@b.nl',to:'nietbestaand@d.nl',message:'x'}).catch(e=>e);
  await nep.stop();
  assert.match(fout.message,/Ontvanger nietbestaand@d\.nl mislukt/);
  assert.equal(fout.code,550);
});

test('valt de server uit ná DATA, dan is de uitkomst onzeker', async()=>{
  const nep=nepServer({BODY:'451 4.3.0 Tijdelijke fout'});
  const port=await nep.start();
  const fout=await smtpSend({host:'127.0.0.1',port,security:'geen',from:'a@b.nl',to:'c@d.nl',
    message:buildMessage({from:'a@b.nl',to:'c@d.nl',text:'hoi'})}).catch(e=>e);
  await nep.stop();
  assert.equal(fout.uncertain,true);
});

test('zonder STARTTLS-aanbod verstuurt de client niet onbeveiligd', async()=>{
  const nep=nepServer({EHLO:'250 mail.test'});
  const port=await nep.start();
  const fout=await smtpSend({host:'127.0.0.1',port,security:'starttls',from:'a@b.nl',to:'c@d.nl',message:'x'}).catch(e=>e);
  await nep.stop();
  assert.match(fout.message,/geen beveiligde verbinding/);
  assert.ok(!nep.gesprek.includes('MAIL FROM:<a@b.nl>'));
});

test('een server die niet bestaat geeft een nette melding', async()=>{
  const fout=await smtpSend({host:'127.0.0.1',port:9,security:'geen',from:'a@b.nl',to:'c@d.nl',message:'x',timeout:2000}).catch(e=>e);
  assert.match(fout.message,/Geen verbinding met 127\.0\.0\.1|reageert niet/);
  assert.equal(fout.uncertain,false);
});

test('punten aan het begin van een regel worden verdubbeld', ()=>{
  assert.equal(dotStuff('regel\n.punt\n..twee'),'regel\r\n..punt\r\n...twee');
  assert.equal(dotStuff('a\r\nb'),'a\r\nb');
});

test('een naam met aanhalingstekens of accenten blijft veilig in de kop', ()=>{
  assert.equal(address('a@b.nl','Jan "Hans" de Vries'),'"Jan  Hans  de Vries" <a@b.nl>');
  assert.equal(address('a@b.nl','Zoë'),'=?UTF-8?B?Wm/Dqw==?= <a@b.nl>');
  assert.equal(address('a@b.nl'),'a@b.nl');
});

test('koppen kunnen niet worden geïnjecteerd met een nieuwe regel', ()=>{
  const bericht=buildMessage({from:'a@b.nl',to:'c@d.nl',subject:'Hallo\r\nBcc: stiekem@x.nl',text:'hoi'});
  const koppen=bericht.split('\r\n\r\n')[0].split('\r\n');
  assert.ok(!koppen.some(regel=>/^bcc:/i.test(regel)),'geen aparte Bcc-kop');
  assert.ok(koppen.some(regel=>regel.startsWith('Subject: Hallo Bcc: stiekem@x.nl')));
  assert.equal(koppen.filter(regel=>regel.startsWith('To:')).length,1);
});
