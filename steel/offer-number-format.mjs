export const defaultOfferFormat='{type}-{jaar}-{0000}';
const year=new Intl.DateTimeFormat('nl-NL',{timeZone:'Europe/Amsterdam',year:'numeric'});
export function validOfferFormat(format){
  if(typeof format!=='string'||format.length>60||(format.match(/\{0{1,9}\}/g)||[]).length!==1)return false;
  return /^[\p{L}\p{N} ._/-]*$/u.test(format.replace(/\{(?:0{1,9}|jaar|type)\}/g,''));
}
export function formatOfferNumber(format,serial,kind,at=Date.now()){
  return format.replace(/\{(0{1,9}|jaar|type)\}/g,(_,token)=>token==='jaar'?year.format(at):token==='type'?kind:String(serial).padStart(token.length,'0'));
}
