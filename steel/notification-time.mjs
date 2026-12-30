// Kalenderdagen en werkuren volgen de Nederlandse klok, ook rond de zomer-/wintertijd.
const local=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export const HOUR=3600000;
export const validTime=value=>typeof value==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export const localMinute=at=>local.format(at).replace(' ','T');
const dayMs=day=>Date.parse(day+'T00:00:00Z');
const step=(day,dir)=>new Date(dayMs(day)+dir*24*HOUR).toISOString().slice(0,10);
const businessDay=day=>![0,6].includes(new Date(dayMs(day)).getUTCDay());
export function atAmsterdam(day,time){
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day)||!validTime(time))return NaN;
 const stamp=day+'T'+time,utc=Date.parse(stamp+':00Z');
 if(!Number.isFinite(utc))return NaN;
 // Een dubbele herfsttijd telt vanaf de eerste verschijning. Een niet-bestaande lentetijd is ongeldig.
 for(const offset of [2,1])if(localMinute(utc-offset*HOUR)===stamp)return utc-offset*HOUR;
 return NaN;
}
export function deadlineAt(day,time=''){
 if(time!=='')return atAmsterdam(day,time);
 if(!Number.isFinite(atAmsterdam(day,'00:00')))return NaN;
 return atAmsterdam(step(day,1),'00:00');
}
export function previousWorkday(day,time){
 let previous=day;
 do previous=step(previous,-1);while(!businessDay(previous));
 return atAmsterdam(previous,time);
}
export function afterWorkHours(at,hours){
 let day=localMinute(at).slice(0,10),remaining=hours*HOUR;
 for(;;day=step(day,1)){
  if(!businessDay(day))continue;
  const from=Math.max(at,atAmsterdam(day,'09:00')),until=atAmsterdam(day,'17:00');
  if(from>=until)continue;
  if(remaining<=until-from)return from+remaining;
  remaining-=until-from;
 }
}
