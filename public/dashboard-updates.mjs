export function dashboardUpdates({beforeRefresh}={}){
 const versionPattern=/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/;
 const running=document.querySelector('meta[name="dashboard-version"]')?.content;
 const dialog=document.querySelector('#dashboard-update');
 if(!dialog||!versionPattern.test(running??''))return {mount(){}};

 const refresh=dialog.querySelector('[data-update-reload]');
 const badge=document.createElement('button');
 badge.type='button';
 badge.className='button secondary dashboard-update-button';
 badge.hidden=true;
 badge.innerHTML='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></svg><span>Update beschikbaar</span>';
 badge.setAttribute('aria-label','Update beschikbaar');
 badge.title='Update beschikbaar';

 let viewer, latest, dismissed, request, reloadRequest;
 function show(){
  if(viewer&&latest&&!dialog.open)dialog.showModal();
 }
 function later(){
  dismissed=latest;
  reloadRequest=null;
  refresh.disabled=false;
  dialog.close();
 }
 async function check(){
  if(!viewer||document.hidden||request)return;
  const controller=new AbortController();
  request=controller;
  const timeout=setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch('/api/version',{cache:'no-store',signal:controller.signal});
   if(!response.ok)return;
   const {version}=await response.json();
   if(request!==controller||!viewer||typeof version!=='string'||!versionPattern.test(version))return;
   if(running===version){
    latest=null;
    badge.hidden=true;
    if(dialog.open)later();
    return;
   }
   latest=version;
   badge.hidden=false;
   if(dismissed!==latest&&!document.hidden)show();
  }catch{
   // De volgende controle probeert het opnieuw wanneer de verbinding terug is.
  }finally{
   clearTimeout(timeout);
   if(request===controller)request=null;
  }
 }

 badge.addEventListener('click',show);
 dialog.querySelector('[data-update-later]').addEventListener('click',later);
 dialog.addEventListener('cancel',event=>{event.preventDefault();later();});
 dialog.addEventListener('keydown',event=>event.stopPropagation());
 refresh.addEventListener('click',async()=>{
  if(reloadRequest)return;
  const action={};
  reloadRequest=action;
  refresh.disabled=true;
  await beforeRefresh?.();
  if(reloadRequest===action)window.location.reload();
 });
 document.addEventListener('visibilitychange',check);
 window.addEventListener('focus',check);
 setInterval(check,60000);

 return {
  get open(){return dialog.open;},
  mount(user,toolbar){
   if(viewer!==user){
    viewer=user;
    request?.abort();
    request=null;
    latest=null;
    badge.hidden=true;
    if(dialog.open)later();
    dismissed=null;
    if(user)void check();
   }
   if(toolbar&&badge.parentElement!==toolbar)toolbar.prepend(badge);
  }
 };
}
