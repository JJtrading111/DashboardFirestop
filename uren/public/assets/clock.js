const companyScope=globalThis.location?.pathname.match(/^\/uren\/bedrijf\/([\w-]+)\//)?.[1];
const prefix='msgroup.dashboard.offline.'+(companyScope?companyScope+'.':'');
const keyFor=id=>prefix+'data.'+id;
const encoder=new TextEncoder();
const decoder=new TextDecoder();
const to64=bytes=>{
  let binary='';
  for(const byte of new Uint8Array(bytes))binary+=String.fromCharCode(byte);
  return btoa(binary);
};
const from64=value=>Uint8Array.from(atob(value),letter=>letter.charCodeAt(0));
function read(key){
  try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}
}
export const offlineHint=()=>read(prefix+'account');
export async function unlockOffline(pin,id,canCreate=false){
  const stored=read(keyFor(id));
  if(!stored&&!canCreate)throw new Error('Er staat geen offline sessie op dit toestel.');
  if(!canCreate&&stored?.retryAfter>Date.now())throw new Error('Te veel pogingen. Probeer het over 15 minuten opnieuw.');
  const salt=stored?from64(stored.salt):crypto.getRandomValues(new Uint8Array(16));
  const material=await crypto.subtle.importKey('raw',encoder.encode(pin),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:175000,salt},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  let data=null;
  if(stored){
    try {
      const plaintext=await crypto.subtle.decrypt({name:'AES-GCM',iv:from64(stored.iv),additionalData:encoder.encode(id)},key,from64(stored.data));
      data=JSON.parse(decoder.decode(plaintext));
    }catch{
      const count=(stored.attempts||0)+1;
      localStorage.setItem(keyFor(id),JSON.stringify({...stored,attempts:count>=5?0:count,retryAfter:count>=5?Date.now()+900000:0}));
      throw new Error('De pincode past niet bij de lokaal opgeslagen gegevens.');
    }
  }
  return {id,key,salt:to64(salt),data};
}
export async function saveOffline(unlocked,snapshot){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(unlocked.id)},unlocked.key,encoder.encode(JSON.stringify(snapshot)));
  localStorage.setItem(keyFor(unlocked.id),JSON.stringify({salt:unlocked.salt,iv:to64(iv),data:to64(encrypted)}));
  localStorage.setItem(prefix+'account',JSON.stringify({id:unlocked.id,expires:snapshot.user.expires}));
}
export function clearOffline(id){localStorage.removeItem(keyFor(id));localStorage.removeItem(prefix+'account');}
export function gps(){
  return new Promise((resolve,reject)=>{
    if(!navigator.geolocation)return reject(new Error('GPS is niet beschikbaar op dit toestel.'));
    navigator.geolocation.getCurrentPosition(({coords})=>resolve({lat:coords.latitude,lng:coords.longitude,accuracy:coords.accuracy}),
      error=>reject(new Error(error.code===1?'Geef de browser locatietoegang om te klokken.':error.code===3?'Binnen 15 seconden is geen locatie gevonden. Probeer het opnieuw.':'Je locatie is niet beschikbaar. Probeer het opnieuw.')),
      {enableHighAccuracy:true,timeout:15000,maximumAge:0});
  });
}
export function radiusDistance(a,b){
  const rad=n=>n*Math.PI/180;
  const v=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lng-a.lng)/2)**2;
  return Math.round(12742000*Math.asin(Math.min(1,Math.sqrt(v))));
}
export function withPending(data,queue){
  let open=data.open;
  let records=data.records;
  for(const event of queue){
    if(event.kind==='start'&&!open){
      const p=event.snapshot;
      open={id:event.id,project_id:p.id,project_name:p.name,project_lat:p.lat,project_lng:p.lng,radius:p.radius,work_day:new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'}).format(event.device),
        start_device:event.device,effective_start:event.device,start_lat:event.lat,start_lng:event.lng,start_address:'Adres volgt na synchronisatie',
        start_distance:radiusDistance(event,p),start_outside:event.confirm,break_minutes:0,pending:true,demo:event.simulated};
    }else if(open?.id===event.registration&&event.kind==='stop'){
      const workMinutes=Math.max(0,Math.round((event.device-open.effective_start)/60000)-Math.round(open.break_minutes));
      records=[{...open,stop_device:event.device,stop_lat:event.lat,stop_lng:event.lng,stop_outside:event.confirm,stop_address:'Adres volgt na synchronisatie',
        work_minutes:workMinutes,pending:true},...records];
      open=null;
    }
  }
  return {...data,open,records};
}
