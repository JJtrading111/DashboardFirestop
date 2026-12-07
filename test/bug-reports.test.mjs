import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createBugReports} from '../bug-reports.mjs';
test('bug reports validate, retain audit, and do not expose image in list',()=>{
 const db=new DatabaseSync(':memory:');try{
 const bugs=createBugReports({db,fail:(status,message)=>{throw Object.assign(Error(message),{status});}});
 const actor={id:'u1',name:'Melder',companyId:'c1'};
 assert.throws(()=>bugs.add(actor,{description:' ',priority:'normaal'}),{status:400});
 assert.throws(()=>bugs.add(actor,{description:'Test',priority:'normaal',snapshot:'data:image/svg+xml;base64,abc'}),{status:400});
 const {id}=bugs.add(actor,{description:'Knop werkt niet',route:'offers',priority:'urgent'});
 assert.equal(bugs.list()[0].status,'nieuw');assert.equal(bugs.list()[0].hasImage,false);
 bugs.update(id,actor,{status:'opgelost',priority:'urgent'});
 assert.equal(bugs.list()[0].status,'opgelost');assert.equal(bugs.list()[0].log.length,2);
 assert.equal(bugs.settings().runTime,'00:00');assert.equal(bugs.settings().enabled,false);
 }finally{db.close();}
});
