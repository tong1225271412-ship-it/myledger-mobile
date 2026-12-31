/* VASCONTA v0.4.1 - preserve origin, storage and installed app identity */
const CACHE='myledger-mobile-vasconta-v0401';
const ASSETS=['./','./index.html','./receivables.js?v=0.4.1','./receivables.css?v=0.4.1','./privacy.css?v=0.3.8','./privacy.js?v=0.3.8','./face.js?v=0.3.8','./style.css?v=0.2.1','./splash.css?v=0.1.6','./splash.js?v=0.1.6','./tax.js?v=0.2.1','./app.js?v=0.4.0','./cloud.js?v=0.3.2','./analytics.js?v=0.4.0','./overseas.js?v=0.3.5','./overseas.css?v=0.3.3','./pool.js?v=0.4.0','./pool.css?v=0.3.6.4','./housing.js?v=0.4.0','./housing.css?v=0.3.6.2','./manifest.webmanifest','./assets/vasconta-splash.webp','./icons/icon-192.png','./icons/icon-512.png','./icons/icon-180.png'];
self.addEventListener('install',event=>{event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(url=>new Request(url,{cache:'reload'})))).then(()=>self.skipWaiting()));});
self.addEventListener('activate',event=>{event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('myledger-mobile-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
 const nav=event.request.mode==='navigate';
 event.respondWith(fetch(nav?new Request(event.request,{cache:'reload'}):event.request).then(response=>{
  if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy)).catch(()=>{});}
  return response;
 }).catch(async()=>{const cache=await caches.open(CACHE);return await cache.match(event.request)||(nav?await cache.match('./index.html'):undefined)||Response.error();}));
});
