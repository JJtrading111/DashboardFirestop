const scope=new URL(self.registration.scope);
const prefix='msgroup-uren-shell:'+encodeURIComponent(scope.pathname)+':';
const CACHE=prefix+'v18';
const SHELL = ['/index.html', '/assets/app.css', '/assets/app.js', '/assets/clock.js', '/assets/signature.js', '/assets/invoice-file.js', '/favicon.svg', '/manifest.webmanifest', '/assets/icon-192.png', '/assets/icon-512.png'].map(file=>scope.pathname+file.slice(1));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => (key.startsWith(prefix) || scope.pathname==='/uren/' && /^msgroup-uren-shell-v\d+$/.test(key)) && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(scope.pathname) || url.pathname.startsWith(scope.pathname+'bedrijf/') || url.pathname.startsWith(scope.pathname+'api/')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(() => caches.match(scope.pathname+'index.html')));
  } else if (SHELL.includes(url.pathname)) {
    event.respondWith(fetch(event.request).catch(() => caches.match(url.pathname)));
  }
});

self.addEventListener('push',event=>{
  let message;
  try{message=event.data?.json();}catch{return;}
  if(!message)return;
  event.waitUntil(self.registration.showNotification(message.title,{body:message.body,tag:message.tag,icon:scope.pathname+'assets/icon-192.png',data:{url:message.url}}));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const target=new URL((event.notification.data?.url||'').replace(/^\//,''),scope);
  if(target.origin!==self.location.origin)return;
  event.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(async clients=>{
    const existing=clients.find(client=>client.url.startsWith(scope.href));
    if(existing){await existing.navigate(target.href);return existing.focus();}
    return self.clients.openWindow(target.href);
  }));
});
