const encoder=new TextEncoder();
const encodeText=value=>encoder.encode(value);
export const encode64=bytes=>{
  let binary='';
  for(const byte of new Uint8Array(bytes))binary+=String.fromCharCode(byte);
  return btoa(binary);
};
export const xml=value=>String(value??'').replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function crc32(data){
  let crc=-1;
  for(const byte of data){
    crc^=byte;
    for(let i=0;i<8;i++)crc=(crc>>>1)^(crc&1?0xedb88320:0);
  }
  return (crc^-1)>>>0;
}
export function combineBytes(parts){
  const result=new Uint8Array(parts.reduce((size,p)=>size+p.length,0));
  let offset=0;
  for(const part of parts){result.set(part,offset);offset+=part.length;}
  return result;
}
function zipFile(entries){
  const local=[],central=[];
  let offset=0;
  for(const [name,content] of Object.entries(entries)){
    const title=encodeText(name),data=encodeText(content),crc=crc32(data);
    const header=new Uint8Array(30+title.length),h=new DataView(header.buffer);
    h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(12,33,true);
    h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,title.length,true);
    header.set(title,30);local.push(header,data);
    const directory=new Uint8Array(46+title.length),d=new DataView(directory.buffer);
    d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(14,33,true);
    d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,title.length,true);d.setUint32(42,offset,true);
    directory.set(title,46);central.push(directory);
    offset+=header.length+data.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);
  e.setUint16(8,central.length,true);e.setUint16(10,central.length,true);
  e.setUint32(12,central.reduce((n,d)=>n+d.length,0),true);e.setUint32(16,offset,true);
  return combineBytes([...local,...central,end]);
}
export function excel(rows,sheetName='Urenoverzicht',additionalSheets=[]){
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg='http://schemas.openxmlformats.org/package/2006/relationships';
  const types='application/vnd.openxmlformats-officedocument.spreadsheetml.';
  const sheets=[[sheetName,rows],...additionalSheets];
  const body=sheetRows=>sheetRows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((cell,j)=>{
    const ref=String.fromCharCode(65+j)+(i+1);
    return typeof cell==='number'&&Number.isFinite(cell)?'<c r="'+ref+'"><v>'+cell+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(cell)+'</t></is></c>';
  }).join('')+'</row>').join('');
  const worksheet=(name,i)=>'/xl/worksheets/sheet'+(i+1)+'.xml';
  return zipFile({
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+types+'sheet.main+xml"/>'+sheets.map((name,i)=>'<Override PartName="'+worksheet(name,i)+'" ContentType="'+types+'worksheet+xml"/>').join('')+'</Types>',
    '_rels/.rels':'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+sheets.map(([name],i)=>'<sheet name="'+xml(name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>',
    'xl/_rels/workbook.xml.rels':'<Relationships xmlns="'+pkg+'">'+sheets.map((name,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="'+worksheet(name,i).slice(4)+'"/>').join('')+'</Relationships>',
    ...Object.fromEntries(sheets.map(([name,data],i)=>[worksheet(name,i).slice(1),
      '<worksheet xmlns="'+ns+'"><cols><col min="1" max="2" width="34" customWidth="1"/><col min="3" max="11" width="21" customWidth="1"/></cols><sheetData>'+body(data)+'</sheetData></worksheet>']))
  });
}
function pdfText(value){
  const map={'€':128,'‘':145,'’':146,'“':147,'”':148,'–':150,'—':151,'…':133};
  return [...String(value??'').replace(/\s+/g,' ')].map(c=>{
    const n=map[c]||c.codePointAt(0);
    if(n<32||n>255)return '?';
    if(n>126)return '\\'+n.toString(8).padStart(3,'0');
    return ['\\','(',')'].includes(c)?'\\'+c:c;
  }).join('');
}
export function pdfReport(title,period,header,rows,signals,additionalTable){
  const x=[36,232,414,495,576,657,738];
  const txt=(value,x,y,size=10,font='F1')=>'BT /'+font+' '+size+' Tf 1 0 0 1 '+x+' '+y+' Tm ('+pdfText(value)+') Tj ET\n';
  const pages=[];
  for(const [label,columns,items] of [['',header,rows],...(additionalTable?[additionalTable]:[])]){
    const top=label?456:482;
    for(let i=0;i<Math.max(1,items.length);i+=24){
      let page=(label?txt(label,36,491,14,'F2'):'')+'0.93 0.95 0.97 rg 34 '+top+' 774 24 re f\n0.06 0.106 0.176 rg\n'+
        columns.map((h,j)=>txt(h,x[j],top+8,10,'F2')).join('');
      items.slice(i,i+24).forEach((row,r)=>{page+=row.map((cell,j)=>txt(String(cell??'—').slice(0,j<2?30:12),x[j],top-16-r*16)).join('');});
      pages.push(page);
    }
  }
  const notes=signals.flatMap(value=>String(value).match(/.{1,132}(?:\s|$)|.{1,132}/gu)||[]);
  for(let i=0;i<notes.length;i+=30){
    let page=txt('Signalen',36,491,14,'F2');
    notes.slice(i,i+30).forEach((line,j)=>{page+=txt(line,36,470-j*13,9);});
    pages.push(page);
  }
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
  const kids=[];
  for(const [i,page] of pages.entries()){
    const content='0.06 0.106 0.176 rg\n'+txt(title,36,550,20,'F2')+txt(period,36,527,11)+txt((i+1)+' / '+pages.length,770,30,9)+page;
    const id=objects.length+1;
    kids.push(id+' 0 R');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(id+1)+' 0 R >>','<< /Length '+content.length+' >>\nstream\n'+content+'endstream');
  }
  objects[1]='<< /Type /Pages /Count '+kids.length+' /Kids ['+kids.join(' ')+'] >>';
  let output='%PDF-1.4\n';
  const offsets=['0000000000 65535 f \n'];
  for(const [i,entry] of objects.entries()){
    offsets.push(String(output.length).padStart(10,'0')+' 00000 n \n');
    output+=(i+1)+' 0 obj\n'+entry+'\nendobj\n';
  }
  const index=output.length;
  return encodeText(output+'xref\n0 '+offsets.length+'\n'+offsets.join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+index+'\n%%EOF\n');
}
