import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {createApp} from '../server.mjs';

test('dashboard en nieuwe gebruikerspagina kunnen alle directe ES-modules via HTTP laden',async t=>{
 const origin='https://modules.example.test';
 const app=createApp({dataDir:':memory:',publicOrigin:origin,publicOriginAliases:'',secureCookies:false,adminEmail:'admin@example.test',adminName:'Testbeheerder',adminPassword:'Testbeheerder-2026!',seedDemoData:false});
 t.after(()=>app.close());
 async function get(url){
  const req=Object.assign(Readable.from([]),{url,method:'GET',socket:{remoteAddress:'127.0.0.1'},headers:{host:new URL(origin).host}});
  const res={headers:{},setHeader(name,value){this.headers[name.toLowerCase()]=String(value);},writeHead(status,headers={}){this.status=status;this.headersSent=true;for(const [name,value] of Object.entries(headers))this.setHeader(name,value);},end(value){this.bytes=Buffer.from(value||'');}};
  await app.handler(req,res);
  assert.equal(res.status,200,url+' is niet beschikbaar');
  assert.match(res.headers['content-type'],/^text\/javascript/,url+' heeft geen JavaScript-contenttype');
  return res.bytes.toString();
 }
 const checked=new Set();
 async function load(url){
  if(checked.has(url))return;
  checked.add(url);
  const source=await get(url);
  // Static imports must be publicly served before even the login page can render.
  const imports=[...source.matchAll(/^\s*(?:import|export)\s+(?:[^\n]*?\s+from\s+)?['"](\.\/[^'"]+\.mjs)['"]/gm)];
  for(const [,dependency] of imports)await load(new URL(dependency,origin+url).pathname);
 }
 await load('/app.mjs');
 assert.ok(checked.has('/users-page.mjs'));
 assert.ok(checked.has('/model.mjs'));
});
