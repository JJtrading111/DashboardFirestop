import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createCatalog,initializeProductionCatalog,readCatalog} from '../calculator-catalog.mjs';
import {estimateObject} from '../public/calculator-model.mjs';

test('Production plate import retains a second layer and excludes ambiguous or inactive specifications', t=>{
 const db=new DatabaseSync(':memory:');
 t.after(()=>db.close());
 createCatalog(db,{});
 const source={id:1,isActive:true,profileText:'P1',productName:'Plaat',objectType:'beam',sidesCount:3,fireRatingMin:60,criticalTempC:500,thicknessMm:15,plate2ThicknessMm:12};
 initializeProductionCatalog(db,[source,{...source,id:2},{...source,id:3,profileText:'P2'},{...source,id:4,profileText:'P2',thicknessMm:20},{...source,id:5,isActive:false,profileText:'P3'}]);
 const catalog=readCatalog(db);
 assert.equal(catalog.rules.length,1);
 const rule=catalog.rules[0];
 const object={type:'Ligger',treatment:'Bekleden',ruleId:rule.id,length:3,material:0,secondThickness:rule.second};
 const materials=[{name:'Plaat',thickness:15,pricePerMeter:20}];
 assert.equal(estimateObject(object,{materials}).amount,null);
 materials.push({name:'Plaat',thickness:12,pricePerMeter:10});
 assert.equal(estimateObject(object,{materials}).amount,90);
});
