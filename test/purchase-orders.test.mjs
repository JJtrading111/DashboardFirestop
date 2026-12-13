import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {createPurchaseOrders} from '../steel/purchase-orders.mjs';
import {navigationSections,hasRouteAccess} from '../public/model.mjs';
test('Inkooporder accepteert 10 MB, bewaart bytes exact, valideert grenzen en voorkomt overschrijven',()=>{
 const db=new DatabaseSync(':memory:');
 try{
  db.exec('CREATE TABLE steel_jobs(id TEXT PRIMARY KEY,won INTEGER,company TEXT);CREATE TABLE steel_project_status(job TEXT PRIMARY KEY,status TEXT)');
  db.exec("INSERT INTO steel_jobs VALUES('one',1,'c'),('two',1,'c');INSERT INTO steel_project_status VALUES('one','Wachten op order'),('two','Wachten op order')");
  const u={id:'u',role:'hoofdbeheerder',name:'Test'},jobs=db.prepare('SELECT * FROM steel_jobs').all();
  const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
  const events=[];
  const orders=createPurchaseOrders({db,transaction:fn=>{db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}},fail,state:()=>({jobs}),allowed:()=>true,context:(u,c,route)=>{if(!hasRouteAccess(u,route))fail(403,'Geen toegang');},event:(...args)=>events.push(args)});
  const request={action:'purchaseOrderUpload',fileId:randomUUID(),name:'../order.html',content:Buffer.alloc(10000000,97).toString('base64')};
  orders.action(u,jobs[0],request);
  assert.equal(orders.files('one')[0].size,10000000);assert.equal(orders.files('one')[0].name,'.._order.html');
  assert.equal(orders.attachment(u,'one',request.fileId).bytes.compare(Buffer.alloc(10000000,97)),0);
  assert.equal(orders.action(u,jobs[0],request).files.length,1);
  assert.throws(()=>orders.action(u,jobs[1],request),e=>e.status===404);
  assert.throws(()=>orders.action(u,jobs[0],{...request,content:Buffer.alloc(10000001,97).toString('base64')}),e=>e.status===400);
  assert.throws(()=>orders.action(u,jobs[0],{...request,content:'YQ='}),e=>e.status===400);
  assert.throws(()=>orders.action(u,jobs[0],{...request,content:'YR=='}),e=>e.status===400);
  assert.equal(orders.files('one').length,1);assert.equal(events.length,1);
  const blocked={...u,menuAccess:{'waiting-orders':false}};
  assert.throws(()=>orders.action(blocked,jobs[0],{action:'purchaseOrderDetail'}),e=>e.status===403);
 }finally{db.close();}
});
test('Wachten op order staat onder Projecten en volgt de projectrechten',()=>{
 const group=navigationSections.find(s=>s.key==='projects');
 assert.ok(group.items.some(([id])=>id==='waiting-orders'));assert.equal(group.directRoute,undefined);
 const seller={id:'person',role:'verkoper'};
 assert.equal(hasRouteAccess(seller,'waiting-orders'),true);
 assert.equal(hasRouteAccess({...seller,menuAccess:{projects:false}},'waiting-orders'),false);
 assert.equal(hasRouteAccess({...seller,menuAccess:{'waiting-orders':false}},'projects'),true);
 assert.equal(hasRouteAccess({...seller,menuAccess:{'waiting-orders':false}},'waiting-orders'),false);
});
