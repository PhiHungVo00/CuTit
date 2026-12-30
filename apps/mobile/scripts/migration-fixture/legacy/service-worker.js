// Test-only worker trap. The new native reader must load its own offline document, not navigate here.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(url.origin==='https://localhost'&&url.pathname.startsWith('/__cutit_legacy_migration_v1__/')){
    event.respondWith(new Response('<!doctype html><html><body>WRONG LEGACY WORKER PAGE</body></html>',{headers:{'Content-Type':'text/html'}}));
  }
});
