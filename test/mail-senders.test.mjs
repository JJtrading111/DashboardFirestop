// Afzenderprofielen: opslaan, koppelen aan bedrijven en gebruikers, en bepalen
// welke afzender standaard gebruikt wordt.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createSenderStore} from '../steel/senders.mjs';

const KEY=Buffer.alloc(32,3).toString('base64url');
const opslag=(encryptionKey=KEY)=>createSenderStore({db:new DatabaseSync(':memory:'),transaction:fn=>fn(),encryptionKey,
  fail:(status,message)=>{throw Object.assign(Error(message),{status});}});
const smtp={route:'smtp',host:'smtp.bedrijf.nl',username:'offertes@bedrijf.nl',password:'geheim'};

test('een SMTP-afzender wordt opgeslagen; het wachtwoord komt nooit terug naar de browser', ()=>{
  const store=opslag();
  const sender=store.save({name:'Flamestop',email:'Offertes@Flamestop.NL',...smtp},{companyIds:['c1'],userIds:['u1']});
  assert.equal(sender.email,'offertes@flamestop.nl');
  assert.equal(sender.hasSecret,true);
  assert.equal(sender.secret,undefined);
  assert.equal(sender.password,undefined);
  assert.deepEqual(sender.companies,['c1']);
  assert.deepEqual(sender.users,['u1']);
  assert.equal(JSON.stringify(store.list()).includes('geheim'),false);
  assert.equal(store.credentials(sender.id).password,'geheim');
});

test('een bestaand wachtwoord blijft staan als je het veld leeg laat', ()=>{
  const store=opslag();
  const sender=store.save({name:'Flamestop',email:'o@b.nl',...smtp},{companyIds:['c1']});
  const bijgewerkt=store.save({id:sender.id,name:'Flamestop Offertes',email:'o@b.nl',...smtp,password:''},{companyIds:['c1','c2']});
  assert.equal(bijgewerkt.name,'Flamestop Offertes');
  assert.deepEqual(bijgewerkt.companies.sort(),['c1','c2']);
  assert.equal(store.credentials(sender.id).password,'geheim');
});

test('onvolledige of onjuiste gegevens worden geweigerd', ()=>{
  const store=opslag();
  const fout=invoer=>{try{store.save(invoer,{companyIds:['c1']});return '';}catch(e){return e.message;}};
  assert.match(fout({name:'X',email:'geen adres',...smtp}),/geldig afzenderadres/);
  assert.match(fout({name:'X',email:'o@b.nl',replyTo:'krom',...smtp}),/geldig antwoordadres/);
  assert.match(fout({name:'X',email:'o@b.nl',route:'smtp',username:'u',password:'p'}),/mailserver/);
  assert.match(fout({name:'X',email:'o@b.nl',route:'smtp',host:'smtp.b.nl',password:'p'}),/gebruikersnaam/);
  assert.match(fout({name:'X',email:'o@b.nl',route:'smtp',host:'smtp.b.nl',username:'u'}),/wachtwoord/);
  assert.match(fout({name:'X',email:'o@b.nl',route:'smtp',host:'smtp.b.nl',username:'u',password:'p',port:0}),/geldige poort/);
  assert.match(fout({name:'X',email:'o@b.nl',route:'smtp',host:'smtp.b.nl',username:'u',password:'p',port:70000}),/geldige poort/);
  assert.match(fout({name:'X',email:'o@b.nl',route:'smtp',host:'smtp.b.nl',username:'u',password:'p',port:'vijf'}),/geldige poort/);
  // Een afzender via de verzenddienst heeft geen server of wachtwoord nodig.
  assert.equal(fout({name:'X',email:'o@b.nl',route:'service'}),'');
});

test('zonder sleutel in de omgeving wordt een wachtwoord niet opgeslagen', ()=>{
  const store=opslag('');
  assert.equal(store.ready(),false);
  assert.throws(()=>store.save({name:'X',email:'o@b.nl',...smtp},{companyIds:['c1']}),/MAIL_ENCRYPTION_KEY/);
  // De route via de verzenddienst kan wel, die heeft geen wachtwoord.
  assert.ok(store.save({name:'X',email:'o@b.nl',route:'service'},{companyIds:['c1']}).id);
});

test('per bedrijf en per gebruiker is er maar één standaardafzender', ()=>{
  const store=opslag();
  const eerste=store.save({name:'Eerste',email:'een@b.nl',route:'service',defaultFor:['company:c1']},{companyIds:['c1']});
  const tweede=store.save({name:'Tweede',email:'twee@b.nl',route:'service',defaultFor:['company:c1']},{companyIds:['c1']});
  assert.deepEqual(store.get(eerste.id).defaultFor,[]);
  assert.deepEqual(store.get(tweede.id).defaultFor,['company:c1']);
  assert.equal(store.resolve({companyId:'c1',userId:'u1'}).email,'twee@b.nl');
});

test('de eigen keuze van een gebruiker gaat voor die van het bedrijf', ()=>{
  const store=opslag();
  store.save({name:'Bedrijf',email:'bedrijf@b.nl',route:'service',defaultFor:['company:c1']},{companyIds:['c1']});
  store.save({name:'Eigen',email:'eigen@b.nl',route:'service',defaultFor:['user:u1']},{companyIds:['c1'],userIds:['u1']});
  assert.equal(store.resolve({companyId:'c1',userId:'u1'}).email,'eigen@b.nl');
  assert.equal(store.resolve({companyId:'c1',userId:'u2'}).email,'bedrijf@b.nl');
});

test('één afzender bij een bedrijf is vanzelf de afzender, ook zonder vinkje', ()=>{
  const store=opslag();
  store.save({name:'Enige',email:'enige@b.nl',route:'service'},{companyIds:['c1']});
  assert.equal(store.resolve({companyId:'c1',userId:'u9'}).email,'enige@b.nl');
  // Twee zonder standaard: dan kiest de gebruiker zelf en valt er niets te raden.
  store.save({name:'Tweede',email:'tweede@b.nl',route:'service'},{companyIds:['c1']});
  assert.equal(store.resolve({companyId:'c1',userId:'u9'}),null);
  assert.deepEqual(store.available({companyId:'c1',userId:'u9'}).map(s=>s.email).sort(),['enige@b.nl','tweede@b.nl']);
});

test('een gebruiker ziet alleen afzenders van zijn eigen bedrijven of van hemzelf', ()=>{
  const store=opslag();
  store.save({name:'Noord',email:'noord@b.nl',route:'service'},{companyIds:['c1']});
  store.save({name:'Zuid',email:'zuid@b.nl',route:'service'},{companyIds:['c2']});
  store.save({name:'Persoonlijk',email:'erwin@b.nl',route:'service'},{userIds:['u1']});
  assert.deepEqual(store.available({companyId:'c1',userId:'u1'}).map(s=>s.email).sort(),['erwin@b.nl','noord@b.nl']);
  assert.equal(store.allowed(store.list().find(s=>s.email==='zuid@b.nl').id,{companyId:'c1',userId:'u1'}),false);
  assert.equal(store.allowed(store.list().find(s=>s.email==='noord@b.nl').id,{companyId:'c1',userId:'u1'}),true);
});

test('eenzelfde adres kan bij meerdere gebruikers en bedrijven horen', ()=>{
  const store=opslag();
  const gedeeld=store.save({name:'Gedeeld',email:'offertes@b.nl',route:'service',defaultFor:['user:u1','user:u2','company:c2']},
    {companyIds:['c1','c2'],userIds:['u1','u2','u3']});
  assert.equal(gedeeld.users.length,3);
  for(const u of ['u1','u2','u3'])assert.equal(store.available({companyId:'c1',userId:u})[0].email,'offertes@b.nl');
  assert.equal(store.resolve({companyId:'c1',userId:'u2'}).email,'offertes@b.nl');
  assert.equal(store.resolve({companyId:'c2',userId:'u9'}).email,'offertes@b.nl');
});

test('een gewijzigde server of gebruikersnaam zet de test weer op niet-gecontroleerd', ()=>{
  const store=opslag();
  const sender=store.save({name:'X',email:'o@b.nl',...smtp},{companyIds:['c1']});
  store.markTested(sender.id);
  assert.ok(store.get(sender.id).tested);
  store.save({id:sender.id,name:'X',email:'o@b.nl',...smtp,host:'smtp.anders.nl',password:''},{companyIds:['c1']});
  assert.equal(store.get(sender.id).tested,null);
});

test('een mislukte test wordt bewaard bij de afzender', ()=>{
  const store=opslag();
  const sender=store.save({name:'X',email:'o@b.nl',route:'service'},{companyIds:['c1']});
  store.markTested(sender.id,'De verzenddienst weigert o@b.nl: is het domein al geverifieerd?');
  assert.equal(store.get(sender.id).tested,null);
  assert.match(store.get(sender.id).lastError,/geverifieerd/);
});

test('verwijderen haalt ook de koppelingen weg', ()=>{
  const store=opslag();
  const sender=store.save({name:'X',email:'o@b.nl',route:'service'},{companyIds:['c1'],userIds:['u1']});
  store.remove(sender.id);
  assert.equal(store.list().length,0);
  assert.deepEqual(store.available({companyId:'c1',userId:'u1'}),[]);
  assert.throws(()=>store.remove(sender.id),/bestaat niet meer/);
});

test('een verwijderde gebruiker of bedrijf laat geen koppeling achter', ()=>{
  const store=opslag();
  const sender=store.save({name:'X',email:'o@b.nl',route:'service'},{companyIds:['c1'],userIds:['u1']});
  store.forget('user','u1');
  assert.deepEqual(store.get(sender.id).users,[]);
  store.forget('company','c1');
  assert.deepEqual(store.get(sender.id).companies,[]);
});
