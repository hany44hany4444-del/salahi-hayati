import io, re
p = 'cloud.js'
s = io.open(p, encoding='utf-8').read()

old_save = """  Cloud.saveTemplates = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId, t = (arg && arg.templates) || {};
    var clean = {};
    PRAYER_KEYS.forEach(function(k){
      var v = String(t[k]||'').trim().slice(0,120);
      if (v) clean[k] = v;
    });
    return requireMember(uid).then(function(m){
      var admin = isAdminRole(m.role);
      var sup = m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1;
      if (!admin && !sup) throw new Error('مش مسموح');
      return db.collection('groups').doc(gid).update({templates:clean})
        .then(function(){ return {ok:true} });
    });
  };"""

new_save = """  function tplList(tpl,k){
    var v = tpl ? tpl[k] : null;
    if (Array.isArray(v)) return v.map(function(x){ return String(x||'').trim() }).filter(function(x){ return !!x }).slice(0,20);
    var one = String(v||'').trim();
    return one ? [one] : [];
  }
  Cloud.saveTemplates = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId, t = (arg && arg.templates) || {};
    var clean = {};
    PRAYER_KEYS.forEach(function(k){
      if (!(k in t)) return;
      var v = t[k];
      var arr = Array.isArray(v) ? v : String(v||'').split('\\n');
      var out = [];
      arr.forEach(function(x){
        x = String(x||'').replace(/\\s+/g,' ').trim().slice(0,200);
        if (x && out.indexOf(x) < 0 && out.length < 20) out.push(x);
      });
      clean[k] = out;
    });
    return requireMember(uid).then(function(m){
      var admin = isAdminRole(m.role);
      var sup = m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1;
      if (!admin && !sup) throw new Error('مش مسموح');
      var ref = db.collection('groups').doc(gid);
      return ref.get().then(function(d){
        var old = (d.exists && d.data().templates) || {};
        var merged = {};
        PRAYER_KEYS.forEach(function(k){
          if (k in clean) merged[k] = clean[k];
          else if (old[k] != null) merged[k] = old[k];
        });
        return ref.update({templates:merged}).then(function(){ return {ok:true, templates:merged} });
      });
    });
  };"""

old_anchor = """          var tpl = (d.exists && d.data().templates) || {};
          var col = db.collection('groups').doc(gid).collection('chat');"""

new_anchor = """          var tpl = (d.exists && d.data().templates) || {};
          var col = db.collection('groups').doc(gid).collection('chat');
          var dayNum = parseInt(String(day).replace(/-/g,''), 10) || 0;"""

old_txt = re.compile(r"\n            var txt = String\(tpl\[k\]\|\|''\)\.trim\(\) \|\| \([^\n]*\);")
new_txt = """
            var list = tplList(tpl,k);
            var txt = (list.length ? list[dayNum % list.length] : '') || ('حان وقت صلاة '+PRAYER_AR[k]+' - صلّي وسجّل');"""

if old_save not in s:
    raise SystemExit('saveTemplates anchor missing')
if old_anchor not in s:
    raise SystemExit('postAdhan anchor missing')
if not old_txt.search(s):
    raise SystemExit('txt line missing')

s = s.replace(old_save, new_save, 1)
s = s.replace(old_anchor, new_anchor, 1)
s = old_txt.sub(new_txt, s, count=1)

io.open(p, 'w', encoding='utf-8').write(s)
print('cloud.js patched OK')
