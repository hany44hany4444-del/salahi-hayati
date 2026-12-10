/* مخزن محلي على الجهاز (IndexedDB) — الواجهة تقرا منه فورًا والسيرفر يحدّث في الخلف */
(function(){
  var DB = 'salah_local', VER = 1, openP = null;
  function open(){
    if (openP) return openP;
    openP = new Promise(function(res, rej){
      try{
        var r = indexedDB.open(DB, VER);
        r.onupgradeneeded = function(){ var db=r.result; if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv'); };
        r.onsuccess = function(){ res(r.result) };
        r.onerror = function(){ rej(r.error) };
      }catch(e){ rej(e) }
    });
    return openP;
  }
  function run(mode, fn){
    return open().then(function(db){
      return new Promise(function(res, rej){
        var t = db.transaction('kv', mode), st = t.objectStore('kv'), out;
        try{ out = fn(st) }catch(e){ rej(e); return }
        t.oncomplete = function(){ res(out && 'result' in out ? out.result : out) };
        t.onerror = function(){ rej(t.error) };
        t.onabort = function(){ rej(t.error) };
      });
    });
  }
  window.LDB = {
    lastErr: null,
    // فشل التخزين لازم يبان: بدل ما نرجّع null ونخلي اللي المستخدم فاكره محفوظ يتبخر
    get: function(k){ return run('readonly', function(st){ return st.get(k) }).catch(function(e){ LDB.lastErr = 'get:'+((e&&e.message)||e); try{ console.warn('[LDB]', LDB.lastErr) }catch(_){}; return null }) },
    put: function(k, v){ return run('readwrite', function(st){ st.put(v, k) }).catch(function(e){ LDB.lastErr = 'put:'+((e&&e.message)||e); try{ console.warn('[LDB]', LDB.lastErr) }catch(_){}; return null }) },
    del: function(k){ return run('readwrite', function(st){ st.delete(k) }).catch(function(e){ LDB.lastErr = 'del:'+((e&&e.message)||e); try{ console.warn('[LDB]', LDB.lastErr) }catch(_){} }) },
    clearPrefix: function(p, keep){
      return open().then(function(db){
        return new Promise(function(res){
          var t = db.transaction('kv','readwrite'), st = t.objectStore('kv'), q = st.openKeyCursor();
          q.onsuccess = function(){
            var c=q.result; if (!c) return res(true);
            var k=String(c.key);
            if (k.indexOf(p)===0 && !(keep && k.indexOf(keep)===0)) st.delete(c.key);
            c.continue();
          };
          t.oncomplete = function(){ res(true) };
        });
      }).catch(function(e){ LDB.lastErr = 'clearPrefix:'+((e&&e.message)||e); try{ console.warn('[LDB]', LDB.lastErr) }catch(_){} });
    },
    keys: function(p){
      return open().then(function(db){
        return new Promise(function(res){
          var out=[], t = db.transaction('kv','readonly'), st = t.objectStore('kv'), q = st.openKeyCursor();
          q.onsuccess = function(){ var c=q.result; if (!c) return; var k=String(c.key); if (!p || k.indexOf(p)===0) out.push(k); c.continue() };
          t.oncomplete = function(){ res(out) };
        });
      }).catch(function(){ return [] });
    }
  };
})();
