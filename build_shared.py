import json, sys
cfg = json.load(open('firebase-config.json')) if len(sys.argv) < 2 else json.loads(sys.argv[1])
s = open('app.html', encoding='utf-8').read()
VER = '55'
head = (
 '<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate">\n'
 '<meta http-equiv="Pragma" content="no-cache">\n'
 '<meta http-equiv="Expires" content="0">\n'
 '<meta name="app-version" content="' + VER + '">\n'
 '<script>window.APP_VERSION="' + VER + '";</script>\n'
 '<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js"></script>\n'
 '<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js"></script>\n'
 '<script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js"></script>\n'
 '<script>window.FIREBASE_CONFIG = ' + json.dumps(cfg) + ';</script>\n'
 '<script src="cloud.js?v=' + VER + '"></script>\n'
)
s = s.replace('<script>', head + '<script>', 1)
updater = """<script>
(function(){
  var V=window.APP_VERSION;
  function check(){
    fetch("version.json?ts="+Date.now(),{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){
      if (!j || !j.v) return;
      if (String(j.v)===String(V)) return;
      var k="salah_try_"+j.v;
      try{ if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k,"1") }catch(e){}
      location.replace(location.pathname+"?v="+j.v+"&t="+Date.now());
    }).catch(function(){});
  }
  document.addEventListener("visibilitychange", function(){ if(!document.hidden) check() });
  window.addEventListener("focus", check);
  setTimeout(check, 4000);
})();
</script>
"""
s = s.replace('</body>', updater + '</body>', 1)
open('shared.html','w',encoding='utf-8').write(s)
open('version.json','w',encoding='utf-8').write('{"v":"%s"}' % VER)
print('shared.html built', len(s), 'version', VER)
