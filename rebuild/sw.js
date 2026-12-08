const CACHE='pokebinder-rebuild-12';
const FILES=['./','./index.html','./styles.css','./manifest.webmanifest','./src/app.js','./src/recognition.js','./src/catalog.js','./src/storage.js'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET')return;
 const url=new URL(event.request.url);
 // Solo se cachean los archivos de la propia aplicación. Los catálogos y fotos
 // de terceros mantienen su caché HTTP propia y no llenan el almacenamiento del móvil.
 if(url.origin!==self.location.origin)return;
 event.respondWith(caches.match(event.request).then(hit=>hit||fetch(event.request).then(response=>{
  if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,copy))}
  return response;
 })));
});
