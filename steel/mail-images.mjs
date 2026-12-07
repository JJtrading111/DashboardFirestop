import {createHash} from 'node:crypto';

export const imageSlots=['logo','handtekening'];
export function mailImages(db,fail){
  db.exec(`CREATE TABLE IF NOT EXISTS steel_image_files(company TEXT,hash TEXT,data TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(company,hash));
    CREATE TABLE IF NOT EXISTS steel_template_images(company TEXT,slot TEXT,hash TEXT NOT NULL,PRIMARY KEY(company,slot));`);
  const get=db.prepare('SELECT data FROM steel_image_files WHERE company=? AND hash=?');
  const refs=company=>Object.fromEntries(db.prepare('SELECT slot,hash FROM steel_template_images WHERE company=? ORDER BY slot').all(company).map(r=>[r.slot,r.hash]));
  function stage(company,data){
    if(typeof data!=='string'||data.length>61000)fail(400,'De afbeelding is te groot.');
    const m=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
    const bytes=m&&Buffer.from(m[2],'base64');
    if(!m||bytes.toString('base64')!==m[2]||!(m[1]==='png'?bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')):bytes[0]===255&&bytes[1]===216&&bytes[2]===255))fail(400,'Gebruik een PNG- of JPG-afbeelding.');
    const hash=createHash('sha256').update(bytes).digest('hex');
    db.prepare('INSERT INTO steel_image_files VALUES(?,?,?,?) ON CONFLICT(company,hash) DO UPDATE SET created=excluded.created').run(company,hash,data,Date.now());
    db.prepare('DELETE FROM steel_image_files WHERE company=? AND created<? AND NOT EXISTS(SELECT 1 FROM steel_template_images t WHERE t.company=steel_image_files.company AND t.hash=steel_image_files.hash)').run(company,Date.now()-86400000);
    return {hash};
  }
  function save(company,value){
    if(!value||Object.keys(value).some(k=>!imageSlots.includes(k)))fail(400,'Ongeldig afbeeldingsveld.');
    for(const slot of imageSlots){
      const hash=value[slot];
      if(hash!=null&&(typeof hash!=='string'||!get.get(company,hash)))fail(409,'Upload de afbeelding opnieuw.');
      if(hash)db.prepare('INSERT INTO steel_template_images VALUES(?,?,?) ON CONFLICT(company,slot) DO UPDATE SET hash=excluded.hash').run(company,slot,hash);
      else db.prepare('DELETE FROM steel_template_images WHERE company=? AND slot=?').run(company,slot);
    }
  }
  function read(company,hash){return typeof hash==='string'?get.get(company,hash)?.data:null;}
  function forMessage(company,template){
    const sources={},attachments=[];
    for(const [slot,hash] of Object.entries(refs(company))){
      if(!template.includes('{'+slot+'}'))continue;
      const data=read(company,hash);if(!data)continue;
      const type=data.slice(5,data.indexOf(';')),cid=slot+'-'+hash+'@msgroup';
      sources[slot]='cid:'+cid;
      attachments.push({cid,filename:slot+(type==='image/png'?'.png':'.jpg'),type,content:data.slice(data.indexOf(',')+1)});
    }
    return {sources,attachments};
  }
  return {refs,stage,save,read,forMessage};
}
