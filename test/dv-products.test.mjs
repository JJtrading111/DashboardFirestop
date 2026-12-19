import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createDvProducts,DEFAULT_HOURLY_RATE_CENTS} from '../dv-products.mjs';

test('producten DV bewaren de artikel-ID en prijzen in centen en verbergen verwijderde artikelen',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const transaction=fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}};
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const text=(value,label,max)=>typeof value==='string'&&value.trim()&&value.trim().length<=max?value.trim():fail(400,label);
    const products=createDvProducts({db,transaction,fail,text});
    const entry={articleNumber:'DV-014',name:'Brandmanchet',unit:'stuk',purchasePrice:'12,30',salePrice:'0'};
    const saved=products.save(entry);
    assert.equal(saved.purchaseCents,1230);
    assert.equal(saved.saleCents,0);
    assert.throws(()=>products.save({...entry,articleNumber:'dv-014'}),{status:409});
    assert.throws(()=>products.save({...entry,articleNumber:'DV-015',salePrice:'2,123'}),{status:400});
    const updated=products.save({...entry,id:saved.id,version:saved.version,salePrice:''});
    assert.equal(updated.id,saved.id);
    assert.equal(updated.saleCents,null);
    assert.throws(()=>products.archive(saved.id,saved.version),{status:409});
    products.archive(updated.id,updated.version);
    assert.deepEqual(products.list(),[]);
    assert.notEqual(products.save(entry).id,saved.id);
  }finally{db.close();}
});

test('het uurtarief staat standaard op 64,50 en blijft bewaard na aanpassen',()=>{
  const db=new DatabaseSync(':memory:');
  try{
    const transaction=fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(error){db.exec('ROLLBACK');throw error;}};
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const text=(value,label,max)=>typeof value==='string'&&value.trim()&&value.trim().length<=max?value.trim():fail(400,label);
    const products=createDvProducts({db,transaction,fail,text});
    assert.equal(products.settings().hourlyRateCents,DEFAULT_HOURLY_RATE_CENTS);
    assert.equal(DEFAULT_HOURLY_RATE_CENTS,6450);
    assert.equal(products.saveSettings({hourlyRate:'71,25'}).hourlyRateCents,7125);
    assert.equal(products.settings().hourlyRateCents,7125);
    assert.equal(products.saveSettings({hourlyRate:'0'}).hourlyRateCents,0);
    assert.throws(()=>products.saveSettings({hourlyRate:''}),{status:400});
    assert.throws(()=>products.saveSettings({hourlyRate:'65,123'}),{status:400});
    // Een tweede opstart leest het tarief terug uit dezelfde database.
    assert.equal(createDvProducts({db,transaction,fail,text}).settings().hourlyRateCents,0);
  }finally{db.close();}
});

test('IFC-regels koppelen arbeid en maatbereik aan een artikel en worden atomair gewijzigd',()=>{
  const db=new DatabaseSync(':memory:');
  try {
    const transaction=fn=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
    const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
    const products=createDvProducts({db,transaction,fail,text:value=>value});
    const rule={kind:'Leiding',host:'Wand',shape:'Rond',material:'PVC',minutes:60,min:100,max:120,pipe:90,iso:0,work:25};
    const article={name:'Test',unit:'stuk',salePrice:'15,50',ifcRules:[rule]};
    const saved=products.save(article);
    assert.deepEqual(products.list()[0].ifcRules,[rule]);
    const edit={...article,id:saved.id,version:saved.version};
    assert.throws(()=>products.save({...edit,ifcRules:[{...rule,max:80}]}),{status:400});
    assert.deepEqual(products.list()[0],saved);
    assert.equal(products.save({...edit,ifcRules:[]}).ifcRules,undefined);
  }finally{db.close();}
});
