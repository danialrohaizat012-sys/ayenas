// Ayenas v12 — network-first untuk HTML & data, cache-first untuk gambar/ikon.
const CACHE='ayenas-v26';
const STATIC=['./','./index.html','./crew.html','./manifest.webmanifest','./food-icons.js','./icon-192.png','./icon-512.png',
  './korean.webp','./nasi.webp','./ramen.webp','./pasta.webp','./mandy.webp','./superbox.webp','./chickenchop.webp','./snacks.webp','./drinks.webp'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(STATIC)).catch(()=>{}))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==CACHE).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const r=e.request, url=new URL(r.url);
  if(r.method!=='GET' || url.origin!==location.origin || url.pathname.startsWith('/api/')) return; // Firebase, fonts, API: terus ke network
  if(/\.(jpe?g|png|webp|gif|svg)$/i.test(url.pathname)){
    e.respondWith(caches.match(r).then(c=>c||fetch(r).then(res=>{const cp=res.clone();caches.open(CACHE).then(ca=>ca.put(r,cp));return res;})));
    return;
  }
  e.respondWith(fetch(r,{cache:'no-store'}).then(res=>{const cp=res.clone();caches.open(CACHE).then(ca=>ca.put(r,cp));return res;}).catch(()=>caches.match(r).then(c=>c||caches.match('./index.html'))));
});

/* Notifikasi status pesanan (FCM data message) */
self.addEventListener('push',e=>{
  let d={};try{const j=e.data?.json()||{};d=j.data||j}catch{d={title:'Ayenas',body:e.data?.text()||''}}
  if(!d.title)return;
  e.waitUntil(self.registration.showNotification(d.title,{body:d.body||'',tag:d.tag||'ayenas',renotify:true,icon:'./icon-192.png',badge:'./icon-192.png',vibrate:[200,100,200],data:{url:d.url||'./'}}));
});
self.addEventListener('notificationclick',e=>{
  e.notification.close();
  const url=e.notification.data?.url||'./';
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{
    for(const c of list){if(new URL(c.url).origin===location.origin&&'focus' in c){c.navigate?.(url);return c.focus()}}
    return self.clients.openWindow(url);
  }));
});
