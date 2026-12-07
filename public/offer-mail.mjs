const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const lines=value=>escape(value).replace(/\r?\n/g,'<br>');
export const reminderKinds=['ST-aanbesteding','ST-opdracht','DV-aanbesteding','DV-opdracht'];
export const defaultDesign={layout:'plain',color:'#164c73',heading:'{bedrijf}',footer:''};
export function reminderRuleKey(kind,requestType){return kind+'-'+requestType;}
export const mailFields={
  bedrijf:'Eigen bedrijf',project:'Projectnaam',offertenummer:'Offertenummer',
  offertebedrag:'Bedrag van de offerteversie, exclusief btw',offertesoort:'ST of DV',
  projecttype:'Aanbesteding of Opdracht',contactpersoon:'Naam bij het e-mailadres van de ontvanger, anders “relatie”',
  email_ontvanger:'E-mailadres van de ontvanger',email_afzender:'E-mailadres van de afzender',
  datum:'Datum waarop de e-mail wordt klaargezet',logo:'Bedrijfslogo',handtekening:'Afbeelding van de handtekening'
};
export function mailText(value,project,company,details={}){
  const fields={...details,project,bedrijf:company};
  return value.replace(/\{([a-z_]+)\}/g,(original,key)=>Object.hasOwn(mailFields,key)?String(fields[key]??''):original);
}
export function offerMailHtml(design,body,project,company,details={},images={},bodyTemplate=null){
  const color=/^#[0-9a-f]{6}$/i.test(design.color)?design.color:defaultDesign.color;
  const render=value=>value.split(/(\{logo\}|\{handtekening\})/g).map(part=>{
    if(part!=='{logo}'&&part!=='{handtekening}')return lines(mailText(part,project,company,details));
    const slot=part.slice(1,-1),src=images[slot];
    if(!src)return '';
    const width=slot==='logo'?160:200;
    return '<img src="'+escape(src)+'" alt="'+(slot==='logo'?'Bedrijfslogo':'Handtekening')+'" width="'+width+'" style="max-width:100%;height:auto;vertical-align:middle">';
  }).join('');
  const title=render(design.heading),footer=render(design.footer);
  const content=bodyTemplate===null?lines(body):render(bodyTemplate);
  const banner=design.layout==='banner';
  const header=banner?'background:'+color+';color:#ffffff':'border-top:4px solid '+color+';color:'+color;
  if(design.layout==='plain')return '<div style="font:16px/1.5 Arial,sans-serif"><strong>'+title+'</strong><p>'+content+'</p>'+(footer?'<div style="border-top:1px solid #ddd;padding-top:12px">'+footer+'</div>':'')+'</div>';
  return '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background:#fff;font:16px/1.5 Arial,sans-serif;color:#213545"><tr><td style="padding:18px 24px;font-size:21px;font-weight:bold;'+header+'">'+title+'</td></tr><tr><td style="padding:24px">'+content+'</td></tr>'+(footer?'<tr><td style="padding:16px 24px;border-top:1px solid #ddd;color:#455665">'+footer+'</td></tr>':'')+'</table>';
}
