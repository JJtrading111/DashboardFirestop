import {brotliDecompressSync} from 'node:zlib';
import {existsSync,readFileSync} from 'node:fs';
import path from 'node:path';

const tables=['profiles','products','sc803-rules','sc803-products','primers','topcoatings','pricing-rules'];
export function loadDesignSource(dir,env){
 if(env.CALCULATOR_DESIGN_PARTS){
  const n=Number(env.CALCULATOR_DESIGN_PARTS);
  if(!Number.isInteger(n)||n<1||n>128)throw Error('Ongeldige catalogusconfiguratie');
  const parts=Array.from({length:n},(_,i)=>env['CALCULATOR_DESIGN_'+i]);
  if(parts.some(p=>!p))throw Error('Catalogusdeel ontbreekt');
  return JSON.parse(brotliDecompressSync(Buffer.from(parts.join(''),'base64')));
 }
 if(!existsSync(path.join(dir,'production-profiles.json')))return null;
 return Object.fromEntries(tables.map(k=>[k,JSON.parse(readFileSync(path.join(dir,'production-'+k+'.json'),'utf8'))]));
}
export function designData(src,catalog,prices){
 const normalize=s=>String(s).toUpperCase().replace(/\s/g,'');
 const profiles=src.profiles.map(p=>({id:'profiel-'+p.id,name:p.name,category:p.category,type:({ligger:'Ligger',kolom:'Kolom',holle_ligger:'Ligger',holle_kolom:'Kolom'})[p.objectType]||'Beide',sourceType:p.objectType,height:p.hMm,width:p.bMm,flange:p.tfMm,web:p.twMm,factors:[1,2,3,4].map(s=>p.coatingFactors.find(x=>x.sides===s)?.factorValue??null),pi:[1,2,3,4].map(s=>p.coatingFactors.find(x=>x.sides===s)?.piValue??null)}));
 const products=src.products.filter(p=>p.isActive).map(p=>({id:'product-'+p.id,name:p.name,type:p.category==='Coaten'?'Coating':'Plaatsysteem',unit:p.category==='Coaten'?'':'m',use:p.category}));
 for(const [key,type] of [['primers','Primer'],['topcoatings','Topcoat']])for(const p of src[key])if(p.isActive)products.push({...p,id:key+'-'+p.id,type});
 const byProfile=new Map();
 for(const p of profiles){
  const key=normalize(p.name);
  byProfile.set(key,byProfile.has(key)?null:p);
 }
 const byProduct=new Map(products.map(p=>[p.name,p]));
 const rules=catalog.rules.map(r=>{
  let profile=byProfile.get(normalize(r.profile)),product=byProduct.get(r.product);
  if(!profile){profile={id:'regelprofiel-'+r.profile,name:r.profile,category:'Alleen in plaatdikteregels',type:'Beide',factors:[null,null,null,null],pi:[]};profiles.push(profile);byProfile.set(normalize(r.profile),profile);}
  if(!product){product={id:'regelproduct-'+r.product,name:r.product,type:'Plaatsysteem',use:'Alleen in plaatdikteregels'};products.push(product);byProduct.set(r.product,product);}
  return {...r,profile:profile.id,product:product.id,source:r.id.startsWith('bron-')?'Productie-import':'Catalogus'};
 });
 return {profiles,products,rules,version:catalog.version,prices,coatingRules:src['sc803-rules'].filter(r=>r.isActive),coatingProducts:src['sc803-products'],standardPrices:src['pricing-rules']};
}
