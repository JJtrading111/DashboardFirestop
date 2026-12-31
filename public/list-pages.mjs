// Slice only after access rules, search and sorting have run on the full list.
export function listPage(items, requested, size=25, count=items.length) {
  const last=Math.max(0,Math.ceil(count/size)-1);
  const number=Number.isSafeInteger(requested)?Math.max(0,Math.min(last,requested)):0;
  const offset=number*size;
  return {number,last,offset,count,rows:items.length<count?items:items.slice(offset,offset+size)};
}

export function pageControls(page,key,label) {
  if(!page.last)return '';
  const button=(to,text,disable)=>'<button type="button" class="button secondary small" data-page-key="'+key+'" data-page-to="'+to+'"'+(disable?' disabled':'')+'>'+text+'</button>';
  const {number,last,offset,count,rows}=page;
  return '<div class="list-pages" role="group" aria-label="'+label+'">'+
    '<span role="status">'+(offset+1)+'–'+(offset+rows.length)+' van '+count+'</span>'+
    button(0,'Eerste',!number)+button(number-1,'Vorige',!number)+
    '<strong>'+(number+1)+' / '+(last+1)+'</strong>'+
    button(number+1,'Volgende',number===last)+button(last,'Laatste',number===last)+'</div>';
}

export function focusPage(root) {
  const control=root?.querySelector('.list-pages button:not(:disabled)');
  if(!control)return;
  control.focus({preventScroll:true});
  control.closest('.list-pages').scrollIntoView({block:'start'});
}
