import io
p = 'app.html'
s = io.open(p, encoding='utf-8').read()

old_tpl = """function groupTplTab(g){
  var TPL_AR = {fajr:'الفجر', dhuhr:'الظهر', asr:'العصر', maghrib:'المغرب', isha:'العشاء'};
  var tpl = (g.group && g.group.templates) || {};
  return '<div class="card"><h2 style="font-size:19px;color:var(--green);margin-bottom:10px">رسايل أوقات الصلاة</h2>'+
      '<p class="hint" style="margin-bottom:6px">النص اللي بينزل في غرفة الأطفال مع كل أذان. سيبه فاضي ويرجع للافتراضي.</p>'+
      ['fajr','dhuhr','asr','maghrib','isha'].map(function(k){
        return '<div style="margin-top:8px"><div style="font-size:12px;font-weight:800;color:#0b6b4f;margin-bottom:4px">'+TPL_AR[k]+'</div>'+
          '<input class="tpl-in" data-prayer="'+k+'" type="text" value="'+esc(tpl[k]||'')+'" placeholder="حان وقت صلاة '+TPL_AR[k]+' \\u2014 صلّي وسجّل"></div>';
      }).join('')+
      '<div style="margin-top:10px"><button class="btn" id="saveTpl">حفظ القوالب</button></div>'+
      '<div id="tplMsg"></div>'+
    '</div>';
}"""

new_tpl = """var TPLD = {};
function tplListOf(tpl,k){
  var v = tpl ? tpl[k] : null;
  if (Array.isArray(v)) return v.map(function(x){ return String(x||'') }).filter(function(x){ return !!x.trim() });
  var one = String(v||'').trim();
  return one ? [one] : [];
}
function groupTplTab(g){
  var TPL_AR = {fajr:'الفجر', dhuhr:'الظهر', asr:'العصر', maghrib:'المغرب', isha:'العشاء'};
  var tpl = (g.group && g.group.templates) || {};
  var rows = ['fajr','dhuhr','asr','maghrib','isha'].map(function(k){
    var n = tplListOf(tpl,k).length;
    return '<button class="grow" data-tpl-prayer="'+k+'"><b>'+TPL_AR[k]+'</b><span>'+
      (n ? (n+' رسالة · بتتبعت في وقت '+TPL_AR[k]) : 'مفيش رسايل · يتبعت النص الافتراضي')+'</span></button>';
  }).join('');
  return '<div class="card"><h2 style="font-size:19px;color:var(--green);margin-bottom:10px">رسايل أوقات الصلاة</h2>'+
      '<p class="hint" style="margin-bottom:8px">اختار الصلاة، وضيف أو عدّل أي عدد من الرسايل. الرسايل دي هي اللي بتوصل في غرفة الأطفال في وقت الصلاة.</p>'+
      '<div class="glist">'+rows+'</div></div>';
}
function groupTplPrayerTab(g,k){
  var TPL_AR = {fajr:'الفجر', dhuhr:'الظهر', asr:'العصر', maghrib:'المغرب', isha:'العشاء'};
  var tpl = (g.group && g.group.templates) || {};
  var draft = TPLD[k];
  var list = Array.isArray(draft) ? draft.slice() : tplListOf(tpl,k);
  if (!list.length) list = [''];
  var rows = list.map(function(txt,i){
    return '<div style="display:flex;gap:6px;align-items:flex-start;margin-top:8px">'+
      '<textarea class="tplp-in" data-i="'+i+'" rows="2" style="flex:1;border:1px solid #cfe0d6;border-radius:12px;padding:10px;font:inherit;font-size:14px;background:#fff;color:#12332a;text-align:right" placeholder="حان وقت صلاة '+TPL_AR[k]+' - صلّي وسجّل">'+esc(txt)+'</textarea>'+
      '<button class="link-btn tplp-del" data-i="'+i+'" type="button" style="color:var(--miss);padding:10px 4px;font-size:12px">حذف</button></div>';
  }).join('');
  return '<div class="card"><h2 style="font-size:19px;color:var(--green);margin-bottom:6px">رسايل '+TPL_AR[k]+'</h2>'+
    '<p class="hint" style="margin-bottom:2px">لو كتبت أكتر من رسالة، بتتبعت واحدة كل يوم بالتبادل. لو سيبتها فاضية بيتبعت النص الافتراضي.</p>'+
    rows+
    '<div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">'+
      '<button class="btn sm ghost" id="tplAdd" type="button" style="width:auto;padding:9px 16px">+ أضف رسالة</button>'+
      '<button class="btn" id="tplSave" type="button" style="width:auto;padding:9px 22px">حفظ</button></div>'+
    '<div id="tplMsg"></div></div>';
}"""

old_titles = """  var titles = {sups:'المشرفون', kids:'الأطفال', log:'سجلات الصلوات', tpl:'رسايل أوقات الصلاة', rank:'المواظبة والترتيب'};
  var body = tab==='log' ? groupLogTab(g) : (tab==='rank' ? groupRankTab() : (tab==='tpl' ? groupTplTab(g) : (tab==='sups' ? groupSupsTab(g) : groupKidsTab(g))));
  return '<div class="wrap wide">'+brand()+head(titles[tab]||'الجروب')+"""

new_titles = """  var TPL_AR2 = {fajr:'الفجر', dhuhr:'الظهر', asr:'العصر', maghrib:'المغرب', isha:'العشاء'};
  var pk = (tab && tab.indexOf('tpl')===0 && tab.length>3) ? tab.slice(3) : '';
  var titles = {sups:'المشرفون', kids:'الأطفال', log:'سجلات الصلوات', tpl:'رسايل أوقات الصلاة', rank:'المواظبة والترتيب'};
  var body = pk ? groupTplPrayerTab(g, pk) : (tab==='log' ? groupLogTab(g) : (tab==='rank' ? groupRankTab() : (tab==='tpl' ? groupTplTab(g) : (tab==='sups' ? groupSupsTab(g) : groupKidsTab(g)))));
  return '<div class="wrap wide">'+brand()+head((pk ? ('رسايل '+TPL_AR2[pk]) : (titles[tab]||'الجروب')))+"""

old_click = """    var e1=near('[data-gtab]'); if (e1){ var gt=e1.getAttribute('data-gtab');"""

new_click = """    var e0=near('[data-tpl-prayer]'); if (e0){ var tp=e0.getAttribute('data-tpl-prayer'); TPLD[tp]=null; S.gtab='tpl'+tp; S.view='group'; render(); return }
    if (t.id==='tplAdd'){ tplDraftCollect(); var dk=tplKey(); var dd=TPLD[dk]||tplListOf((S.group&&S.group.group&&S.group.group.templates)||{},dk); if(!dd.length) dd=['']; dd.push(''); TPLD[dk]=dd; render(); return }
    if (t.id==='tplSave'){ saveTplPrayer(); return }
    if (t.className && String(t.className).indexOf('tplp-del')>=0){ tplDraftCollect(); var dk2=tplKey(); var dd2=(TPLD[dk2]||[]).slice(); var ix=parseInt(t.getAttribute('data-i'),10)||0; dd2.splice(ix,1); if(!dd2.length) dd2=['']; TPLD[dk2]=dd2; render(); return }
    var e1=near('[data-gtab]'); if (e1){ var gt=e1.getAttribute('data-gtab');"""

old_save = """function saveTemplates(){
  var box=$('tplMsg'); var t={};
  [].slice.call(document.querySelectorAll('.tpl-in')).forEach(function(i){ t[i.getAttribute('data-prayer')]=(i.value||'').trim() });
  if (box) box.innerHTML='<div class="hint">لحظة...</div>';
  API.call('saveTemplates',{token:S.adminToken, groupId:S.group.group.id, templates:t}).then(function(r){
    if (box) box.innerHTML = (r&&r.ok) ? '<div class="ok">اتحفظت</div>' : '<div class="err">'+esc((r&&r.error)||'مش اتحفظت')+'</div>';
  }).catch(function(e){ if (box) box.innerHTML='<div class="err">'+esc(e.message)+'</div>' });
}"""

new_save = """function tplKey(){ return (S.gtab && S.gtab.length>3) ? S.gtab.slice(3) : '' }
function tplDraftCollect(){
  var k = tplKey();
  if (!k) return;
  TPLD[k] = [].slice.call(document.querySelectorAll('.tplp-in')).map(function(i){ return i.value||'' });
}
function saveTplPrayer(){
  var box=$('tplMsg');
  var k = tplKey();
  if (!k) return;
  var vals = [].slice.call(document.querySelectorAll('.tplp-in')).map(function(i){ return (i.value||'').trim() }).filter(function(v){ return !!v });
  if (box) box.innerHTML='<div class="hint">لحظة...</div>';
  var t={}; t[k]=vals;
  API.call('saveTemplates',{token:S.adminToken, groupId:S.group.group.id, templates:t}).then(function(r){
    if (r && r.ok){
      try{ if (S.group && S.group.group){ S.group.group.templates = r.templates || S.group.group.templates; } }catch(e){}
      TPLD[k]=null;
      render();
      var b2=$('tplMsg'); if (b2) b2.innerHTML='<div class="ok">اتحفظت · '+(vals.length||0)+' رسالة</div>';
    } else if (box) box.innerHTML='<div class="err">'+esc((r&&r.error)||'مش اتحفظت')+'</div>';
  }).catch(function(e){ if (box) box.innerHTML='<div class="err">'+esc(e.message)+'</div>' });
}"""

checks = [old_tpl, old_titles, old_click, old_save]
for i, c in enumerate(checks):
    if c not in s:
        raise SystemExit('anchor %d not found' % i)

s = s.replace(old_tpl, new_tpl, 1)
s = s.replace(old_titles, new_titles, 1)
s = s.replace(old_click, new_click, 1)
s = s.replace(old_save, new_save, 1)
s = s.replace("rows += row('data-gtab','tpl','رسايل أوقات الصلاة','النص اللي بينزل مع الأذان');",
              "rows += row('data-gtab','tpl','رسايل أوقات الصلاة','رسايل بتوصل في غرفة الأطفال وقت كل صلاة');", 1)

io.open(p, 'w', encoding='utf-8').write(s)
print('app.html patched OK')
