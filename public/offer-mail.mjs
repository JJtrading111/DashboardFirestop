const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const lines=value=>escape(value).replace(/\r?\n/g,'<br>');
export const reminderKinds=['ST-aanbesteding','ST-opdracht','DV-aanbesteding','DV-opdracht'];
export const defaultDesign={layout:'plain',color:'#164c73',heading:'{bedrijf}',footer:''};
export function reminderRuleKey(kind,requestType){return kind+'-'+requestType;}
export function mailText(value,project,company){
  return value.replace(/\{(project|bedrijf)\}/g,(_,key)=>key==='project'?project:company);
}
export function offerMailHtml(design,body,project,company){
  const color=/^#[0-9a-f]{6}$/i.test(design.color)?design.color:defaultDesign.color;
  const title=escape(mailText(design.heading,project,company)),footer=lines(mailText(design.footer,project,company));
  const banner=design.layout==='banner';
  const header=banner?'background:'+color+';color:#ffffff':'border-top:4px solid '+color+';color:'+color;
  if(design.layout==='plain')return '<div style="font:16px/1.5 Arial,sans-serif"><strong>'+title+'</strong><p>'+lines(body)+'</p>'+(footer?'<div style="border-top:1px solid #ddd;padding-top:12px">'+footer+'</div>':'')+'</div>';
  return '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;background:#fff;font:16px/1.5 Arial,sans-serif;color:#213545"><tr><td style="padding:18px 24px;font-size:21px;font-weight:bold;'+header+'">'+title+'</td></tr><tr><td style="padding:24px">'+lines(body)+'</td></tr>'+(footer?'<tr><td style="padding:16px 24px;border-top:1px solid #ddd;color:#455665">'+footer+'</td></tr>':'')+'</table>';
}
