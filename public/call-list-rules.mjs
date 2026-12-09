export const callCategories = Object.freeze({offers:'Offertes',upsell:'Upsell DV',own:'Eigen opvolging',team:'Opvolging collega’s',new:'Nieuwe leads'});
export const defaultCallOrder = Object.freeze(Object.keys(callCategories));
const formatter = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Amsterdam',year:'numeric',month:'2-digit',day:'2-digit'});
export const callDay = value => formatter.format(new Date(value));
export function addWorkdays(day, count) {
  const date=new Date(day+'T12:00:00Z');
  for(let n=0;n<count;){date.setUTCDate(date.getUTCDate()+1);if(date.getUTCDay()!==0&&date.getUTCDay()!==6)n++;}
  return date.toISOString().slice(0,10);
}
export function callListConfig(value={}) {
  value=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  return {order:[...new Set([...(Array.isArray(value.order)?value.order:[]).filter(k=>defaultCallOrder.includes(k)),...defaultCallOrder])],
    waitDays:Number.isInteger(value.waitDays)&&value.waitDays>=0&&value.waitDays<=260?value.waitDays:2,
    enabled:Object.fromEntries(defaultCallOrder.map(k=>[k,value.enabled?.[k]!==false])),companies:value.companies||{}};
}
export function callbackIsDue(callback,now=Date.now()) {return !callback.done&&Number.isFinite(Date.parse(callback.dueAt))&&Date.parse(callback.dueAt)<=Number(now);}
export function callbackParticipants(callback) {return [...new Set([callback.assigneeId,...(Array.isArray(callback.sharedUserIds)?callback.sharedUserIds:[])].filter(Boolean))];}
export function callbackForUser(callback,userId,settings,now=Date.now()) {
  if(!callbackIsDue(callback,now))return null;
  if(callbackParticipants(callback).includes(userId))return 'own';
  if(!callback.assigneeId||callDay(now)>=addWorkdays(callDay(callback.dueAt),callListConfig(settings?.callList).waitDays))return 'team';
  return null;
}
export function callCategoryEnabled(config,preferences,companyId,category) {
  return config.enabled[category]!==false&&config.companies?.[companyId]?.[category]!==false&&preferences?.companies?.[companyId]?.[category]!==false;
}
