export function polygonArea(points){
 if(!Array.isArray(points)||points.length<3||points.length>500)return null;
 if(!points.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&v>=0&&v<=100000)))return null;
 if(new Set(points.map(p=>p.join(','))).size!==points.length)return null;
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const on=(a,b,c)=>cross(a,b,c)===0&&c.every((v,i)=>v>=Math.min(a[i],b[i])&&v<=Math.max(a[i],b[i]));
 let twice=0;
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[(i+1)%points.length];
  twice+=a[0]*b[1]-b[0]*a[1];
  for(let j=i+2;j<points.length;j++){
   if(i===0&&j===points.length-1)continue;
   const c=points[j],d=points[(j+1)%points.length];
   if(cross(a,b,c)*cross(a,b,d)<0&&cross(c,d,a)*cross(c,d,b)<0||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b))return null;
  }
 }
 return Math.abs(twice)/2||null;
}
export function estimateObject(object,snapshot){
 const rate=snapshot.materials[object.material];
 if(object.treatment==='Coaten')return {amount:null,note:'Laagdikte en coatingprijs ontbreken'};
 if(object.type==='Plafond'||object.type==='Vlamscherm')return {amount:null,note:'Prijs per m² vereist'};
 if(!object.ruleId)return {amount:null,note:'Geen passende plaatdikteregel'};
 const second=object.secondThickness?snapshot.materials.find(m=>m.name===rate?.name&&m.thickness===object.secondThickness):null;
 if(object.secondThickness&&!Number.isFinite(second?.pricePerMeter))return {amount:null,note:'Prijs van tweede plaat ontbreekt'};
 return rate&&Number.isFinite(rate.pricePerMeter)?{amount:Math.round(object.length*(rate.pricePerMeter+(second?.pricePerMeter||0))*100)/100,note:'Materiaal op basis van gekozen plaat'}:{amount:null,note:'Materiaalprijs ontbreekt'};
}
