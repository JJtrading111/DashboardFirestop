export async function readInvoiceFile(file,week){
  if(!file||file.size<22||file.size>4000000)throw new Error('Kies een Excel-bestand van maximaal 4 MB.');
  const array=await file.arrayBuffer(),view=new DataView(array),bytes=new Uint8Array(array),decode=new TextDecoder();
  let end=bytes.length-22;
  const minimum=Math.max(0,bytes.length-65557);
  for(;end>=minimum;end--){
    if(view.getUint32(end,true)===0x06054b50&&end+22+view.getUint16(end+20,true)===bytes.length)break;
  }
  if(end<minimum)throw new Error('Gebruik het Excel-factuurblad (.xlsx).');
  const count=view.getUint16(end+10,true);
  let offset=view.getUint32(end+16,true);
  const entries=new Map();
  for(let i=0;i<count;i++){
    if(offset+46>bytes.length||view.getUint32(offset,true)!==0x02014b50)throw new Error('Dit Excel-bestand is beschadigd.');
    const size=view.getUint32(offset+20,true),plain=view.getUint32(offset+24,true),method=view.getUint16(offset+10,true);
    const nameLength=view.getUint16(offset+28,true),path=decode.decode(bytes.subarray(offset+46,offset+46+nameLength));
    const entry=view.getUint32(offset+42,true);
    offset+=46+nameLength+view.getUint16(offset+30,true)+view.getUint16(offset+32,true);
    if(!/^xl\/(?:worksheets\/sheet1|sharedStrings)\.xml$/.test(path))continue;
    if(plain>2000000||entry+30>bytes.length||view.getUint32(entry,true)!==0x04034b50)throw new Error('Dit Excel-bestand is te groot of beschadigd.');
    const start=entry+30+view.getUint16(entry+26,true)+view.getUint16(entry+28,true);
    if(start+size>bytes.length)throw new Error('Dit Excel-bestand is beschadigd.');
    let block=bytes.subarray(start,start+size);
    if(method===8){
      const reader=new Blob([block]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const chunks=[];
      let length=0;
      while(true){
        const {value,done}=await reader.read();
        if(done)break;
        length+=value.length;
        if(length>2000000){await reader.cancel();throw new Error('Dit Excel-bestand is te groot.');}
        chunks.push(value);
      }
      block=new Uint8Array(await new Blob(chunks).arrayBuffer());
    }else if(method!==0)throw new Error('Deze Excel-compressie wordt niet ondersteund.');
    const doc=new DOMParser().parseFromString(decode.decode(block),'text/xml');
    if(doc.querySelector('parsererror'))throw new Error('Dit Excel-bestand is beschadigd.');
    entries.set(path,doc);
  }
  const shared=Array.from(entries.get('xl/sharedStrings.xml')?.getElementsByTagNameNS('*','si')||[],x=>x.textContent);
  const sheet=entries.get('xl/worksheets/sheet1.xml');
  if(!sheet)throw new Error('Het eerste werkblad ontbreekt.');
  const rows=Array.from(sheet.getElementsByTagNameNS('*','row'),row=>{
    const cells={};
    for(const cell of row.getElementsByTagNameNS('*','c')){
      const v=cell.getElementsByTagNameNS('*','v')[0]?.textContent??'';
      const type=cell.getAttribute('t');
      const col=cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0];
      if(col)cells[col]=type==='inlineStr'?cell.getElementsByTagNameNS('*','is')[0]?.textContent:type==='s'?shared[Number(v)]:v;
    }
    return cells;
  });
  if(rows[0]?.A!=='Zzp-ID'||rows[0]?.C!=='Gefactureerde uren'||rows[0]?.D!=='Week vanaf')throw new Error('Download eerst het factuurblad van deze week.');
  return rows.slice(1).filter(row=>row.C!=null&&row.C.trim()!=='').map(row=>{
    const hours=Number(row.C.trim().replace(',','.'));
    if(row.D!==week)throw new Error('Dit bestand hoort bij een andere week.');
    if(!row.A||!Number.isFinite(hours)||hours<0||hours>168)throw new Error('Controleer de zzp-ID en uren van alle ingevulde regels.');
    return {user:row.A,minutes:Math.round(hours*60)};
  });
}
