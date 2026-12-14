// عامل الخدمة: بياخد الملكية فورًا، وبيمسح أي كاش قديم لما رقم النسخة يتغير
var VER = '__VER__';
var CACHE = 'salah-' + VER;

self.addEventListener('install', function(e){
  self.skipWaiting();
});

self.addEventListener('activate', function(e){
  e.waitUntil((async function(){
    var keys = await caches.keys();
    await Promise.all(keys.filter(function(k){ return k !== CACHE }).map(function(k){ return caches.delete(k) }));
    await self.clients.claim();
  })());
});

self.addEventListener('message', function(e){
  if (e.data === 'skip') self.skipWaiting();
});

self.addEventListener('fetch', function(e){
  var req = e.request;
  if (req.method !== 'GET') return;
  var u;
  try { u = new URL(req.url) } catch(_) { return }
  if (u.origin !== location.origin) return;
  if (/\/esa-prayer-times\.json$/.test(u.pathname)) return;
  var isDoc = (req.mode === 'navigate') || /\/$/.test(u.pathname) ||
              /index\.html$/.test(u.pathname) || /version\.json$/.test(u.pathname);
  if (isDoc){
    // الصفحة ورقم النسخة: من الشبكة دايمًا، والكاش fallback بس لو النت وقع
    e.respondWith(fetch(req, {cache:'no-store'}).catch(function(){ return caches.match(req) }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(function(c){
    return c.match(req).then(function(hit){
      if (hit) return hit;
      return fetch(req).then(function(r){
        try { c.put(req, r.clone()) } catch(_) {}
        return r;
      });
    });
  }));
});
