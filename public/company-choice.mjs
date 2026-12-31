const key='msgroup-bedrijf';
const colors={hestia:'#B42318',flameguard:'#6A4CE2',flamestop:'#E0570F',flameseal:'#00A383',firestop:'#257DE0'};
export const companyColor=name=>colors[String(name).toLowerCase()]||'#56606E';
const esc=value=>String(value??'').replace(/[<>&"']/g,k=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[k]));
export function rememberedCompany(viewer){
  try{return window.localStorage.getItem(key)||window.localStorage.getItem('msgroup-onderhoud-bedrijf:'+viewer)||'alle';}
  catch{return 'alle';}
}
export function selectCompany(id){
  const next=id||'alle';
  try{window.localStorage.setItem(key,next);}catch{/* Ook zonder opslag werkt het filter. */}
  window.dispatchEvent(new window.CustomEvent(key,{detail:next}));
}
export function watchCompany(apply){
  const changed=e=>apply(e.detail||'alle');
  const stored=e=>{if(e.key===key)window.dispatchEvent(new window.CustomEvent(key,{detail:e.newValue||'alle'}));};
  window.addEventListener(key,changed);
  window.addEventListener('storage',stored);
  return ()=>{window.removeEventListener(key,changed);window.removeEventListener('storage',stored);};
}
export function companyChoice(companies,selected,count){
  const names=Object.keys(colors),rank=c=>{const i=names.indexOf(c.name.toLowerCase());return i<0?names.length:i;};
  const items=[{id:'alle',name:'Alle bedrijven'},...[...companies].sort((a,b)=>rank(a)-rank(b))];
  return `<div class="mt-companies" role="group" aria-label="Bedrijf waar we mee bezig zijn"><span class="muted">Bedrijf</span>
    ${items.map(c=>`<button type="button" class="mt-chip${selected===c.id?' is-on':''}" aria-pressed="${selected===c.id}" data-company="${esc(c.id)}">
    <span class="mt-dot" style="background:${c.id==='alle'?'currentColor':companyColor(c.name)}"></span>${esc(c.name)} <span class="mt-count">${count(c.id)}</span></button>`).join('')}</div>`;
}
