import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

// Gebruik de echte benoemde ESM-imports van de applicatie in de kleine DOM-fixtures.
// Alleen het automatisch aanmelden en laden van de beginsituatie vervalt.
const entry=new URL('../public/app.mjs',import.meta.url);
const source=await readFile(entry,'utf8');
const imports=/^import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"];?\r?$/gm;
const bindings={};
for(const [,names,path] of source.matchAll(imports)){
 const module=await import(new URL(path,entry));
 for(const name of names.split(',').map(s=>s.trim()).filter(Boolean)){
  const [exported,local=exported]=name.split(/\s+as\s+/);
  assert.ok(Object.hasOwn(module,exported),path+' mist export '+exported);
  bindings[local]=module[exported];
 }
}
const boot=/^initialize\(\);\r?$/gm;
assert.equal([...source.matchAll(boot)].length,1);
const app=new vm.Script(source.replace(imports,'').replace(boot,''),{filename:'public/app.mjs'});

export function loadFrontend(context){
 Object.assign(context,{...bindings,URL,URLSearchParams,structuredClone});
 context.matchMedia??=()=>({matches:false,addEventListener(){},removeEventListener(){}});
 context.MutationObserver??=class{observe(){}disconnect(){}};
 const doc=context.document;
 doc.querySelector??=()=>null;
 doc.querySelectorAll??=()=>[];
 // De updater raadpleegt het document direct bij het laden van de applicatie.
 // Compileer dezelfde functie met het geïsoleerde document van deze test.
 context.dashboardUpdates=vm.runInContext('('+bindings.dashboardUpdates.toString()+')',context);
 const listen=doc.addEventListener.bind(doc);
 const events=new Map();
 doc.addEventListener=(type,listener)=>{
  if(!events.has(type)){
   events.set(type,[]);
   listen(type,event=>Promise.all(events.get(type).map(fn=>fn(event))));
  }
  events.get(type).push(listener);
 };
 app.runInContext(context);
}
