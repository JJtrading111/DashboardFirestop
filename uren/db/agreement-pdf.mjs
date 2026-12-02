import { agreementFont, agreementFontkit, pdfLibrary } from './pdf-dependencies.mjs';

const agreementDate=new Intl.DateTimeFormat('nl-NL',{
  timeZone:'Europe/Amsterdam',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'
});

export async function filledAgreement(template,details,{signedAt,strokes}={}){
  const {PDFDocument,PDFDict,PDFName,rgb}=pdfLibrary;
  const pdf=await PDFDocument.load(template,{updateMetadata:false});
  pdf.catalog.delete(PDFName.of('OpenAction'));
  pdf.catalog.delete(PDFName.of('AA'));
  pdf.catalog.lookupMaybe(PDFName.of('Names'),PDFDict)?.delete(PDFName.of('JavaScript'));
  for(const page of pdf.getPages())page.node.delete(PDFName.of('AA'));
  pdf.registerFontkit(agreementFontkit);
  const font=await pdf.embedFont(agreementFont,{subset:true});
  const form=pdf.getForm();
  const values={
    bedrijfsnaam:details.company,vestigingsadres:details.businessAddress,kvk_nummer:details.kvk,
    ondertekenaar:details.name,datum:signedAt?agreementDate.format(signedAt):''
  };
  if(form.getFieldMaybe('project'))values.project=details.project;
  const supported=new Set(font.getCharacterSet());
  for(const [key,value] of Object.entries(values)){
    const field=form.getTextField(key);
    const widgets=field.acroField.getWidgets();
    if(!widgets.length)throw new Error('Missing widget: '+key);
    if([...value].some(letter=>!supported.has(letter.codePointAt(0))))throw new Error('Unsupported agreement text');
    const width=Math.min(...widgets.map(widget=>widget.getRectangle().width))-5;
    const atTen=font.widthOfTextAtSize(value,10);
    const size=field.isMultiline()||!atTen?10:Math.min(10,10*width/atTen);
    field.setFontSize(size);
    field.setText(value);
  }
  const [widget]=form.getTextField('handtekening').acroField.getWidgets();
  if(!widget)throw new Error('Missing signature widget');
  const page=pdf.getPages().find(item=>
    item.ref.toString()===widget.P()?.toString()||
    item.node.Annots()?.asArray().some(ref=>pdf.context.lookup(ref)===widget.dict));
  if(!page)throw new Error('Missing signature page');
  const rect=widget.getRectangle();
  if(rect.width<60||rect.height<20)throw new Error('Signature widget too small');
  form.getTextField('handtekening').setText('');
  form.updateFieldAppearances(font);
  form.flatten({updateFieldAppearances:false});
  if(strokes){
    const scale=Math.min((rect.width-6)/720,(rect.height-6)/220);
    const width=720*scale,height=220*scale;
    const originX=rect.x+(rect.width-width)/2;
    const originY=rect.y+(rect.height-height)/2;
    for(const stroke of strokes){
      const positions=stroke.map(([x,y])=>({x:originX+x*width/1000,y:originY+(1000-y)*height/1000}));
      for(let i=1;i<positions.length;i++)page.drawLine({start:positions[i-1],end:positions[i],color:rgb(.09,.16,.26),thickness:1.1});
    }
  }
  return pdf.save();
}
