/* إشعارات محلية على الجهاز — من غير سيرفر ولا فلوس.
   - مواعيد الصلاة للطفل، والضغط عليها بيفتح التطبيق على تسجيل الصلاة
   - تنبيه المشرف بالمتأخرين النهاردة (بيتحسب وقت فتح التطبيق)
   - تنبيه أسبوعي لملخص الأسبوع (PDF من داخل التطبيق) */
window.NOTIF = (function(){
  var CFG = 'salah_notif_v1';
  var PRAYERS = [['fajr','الفجر'],['dhuhr','الظهر'],['asr','العصر'],['maghrib','المغرب'],['isha','العشاء']];

  function plug(n){
    try{ if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[n]) return window.Capacitor.Plugins[n] }catch(e){}
    return null;
  }
  function cfg(){ try{ return JSON.parse(localStorage.getItem(CFG)||'{}') }catch(e){ return {} } }
  function save(o){ try{ localStorage.setItem(CFG, JSON.stringify(o)) }catch(e){} }
  function cut(s){ return String(s||'').slice(0,5) }
  function iso(d){ return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2) }

  var readyP = null;
  function ready(){
    if (readyP) return readyP;
    readyP = new Promise(function(res){
      var ln = plug('LocalNotifications');
      if (!ln){ res(null); return }
      var done = false;
      var t = setTimeout(function(){ if (!done){ done = true; res(ln) } }, 5000);
      try{
        Promise.resolve(ln.requestPermissions()).then(function(r){
          if (done) return;
          done = true; clearTimeout(t);
          res((r && r.display && r.display !== 'granted') ? null : ln);
        }).catch(function(){ if (!done){ done = true; clearTimeout(t); res(null) } });
      }catch(e){ if (!done){ done = true; clearTimeout(t); res(null) } }
    });
    return readyP;
  }

  /* ---------- تقويم مواعيد الصلاة (القاهرة) ---------- */
  var CAL = {};
  function calMonth(year, month){
    var k = year + '-' + month;
    if (CAL[k]) return Promise.resolve(CAL[k]);
    var c = cfg();
    if (c['cal' + k]){ CAL[k] = c['cal' + k]; return Promise.resolve(CAL[k]) }
    var url = 'https://api.aladhan.com/v1/calendarByCity?city=Cairo&country=Egypt&method=5&month=' + month + '&year=' + year;
    return fetch(url).then(function(r){ return r.json() }).then(function(j){
      var out = {};
      (j.data || []).forEach(function(d){
        var g = (d && d.timings) || {}, dt = (((d || {}).date || {}).gregorian || {}).date || '';
        var p = dt.split('-');
        if (p.length !== 3) return;
        out[p[2] + '-' + p[1] + '-' + p[0]] = {fajr:cut(g.Fajr), dhuhr:cut(g.Dhuhr), asr:cut(g.Asr), maghrib:cut(g.Maghrib), isha:cut(g.Isha)};
      });
      CAL[k] = out;
      try{ var cc = cfg(); cc['cal' + k] = out; save(cc) }catch(e){}
      return out;
    }).catch(function(){ return null });
  }

  /* ---------- ١) إشعارات الصلوات ---------- */
  function schedulePrayers(days){
    days = days || 10;
    return ready().then(function(ln){
      if (!ln) return {ok:false, why:'no-plugin'};
      var now = Date.now(), tasks = [];
      var base = new Date();
      for (var i = 0; i < days; i++){
        (function(d){
          tasks.push(calMonth(d.getFullYear(), d.getMonth() + 1).then(function(map){
            if (!map) return [];
            var t = map[iso(d)];
            if (!t) return [];
            var out = [];
            PRAYERS.forEach(function(p, idx){
              var hm = t[p[0]];
              if (!hm || hm.length < 5) return;
              var when = new Date(d.getFullYear(), d.getMonth(), d.getDate(), parseInt(hm.slice(0,2),10), parseInt(hm.slice(3,5),10), 0, 0);
              if (when.getTime() <= now + 60000) return;
              out.push({
                id: 1000 + (d.getDate() * 10 + idx),
                title: 'وقت صلاة ' + p[1],
                body: 'ادخل سجّل صلاتك — ' + hm,
                schedule: {at: when, allowWhileIdle: true},
                extra: {kind: 'prayer', prayer: p[0], date: iso(d)},
                smallIcon: 'ic_stat_icon', iconColor: '#0b6b4f'
              });
            });
            return out;
          }));
        })(new Date(base.getFullYear(), base.getMonth(), base.getDate() + i));
      }
      return Promise.all(tasks).then(function(parts){
        var jobs = [];
        parts.forEach(function(a){ a.forEach(function(j){ jobs.push(j) }) });
        var c = cfg(), old = c.prayerIds || [];
        var cancel = old.length ? Promise.resolve(ln.cancel({notifications: old.map(function(id){ return {id:id} })}))
                                  .catch(function(){}) : Promise.resolve();
        return cancel.then(function(){
          if (!jobs.length) return {ok:true, scheduled:0};
          return ln.schedule({notifications: jobs}).then(function(){
            var cc = cfg(); cc.prayerIds = jobs.map(function(j){ return j.id }); save(cc);
            return {ok:true, scheduled: jobs.length};
          });
        });
      });
    }).catch(function(e){ return {ok:false, why:String((e && e.message) || e)} });
  }

  /* ---------- ٢) تنبيه المشرف بالمتأخرين ---------- */
  function setSupervisorReminder(names, hour, minute){
    return ready().then(function(ln){
      if (!ln) return {ok:false, why:'no-plugin'};
      var c = cfg(), old = c.supIds || [];
      var cancel = old.length ? Promise.resolve(ln.cancel({notifications: old.map(function(id){ return {id:id} })}))
                                .catch(function(){}) : Promise.resolve();
      return cancel.then(function(){
        var cc = cfg(); cc.supIds = []; save(cc);
        if (!names || !names.length) return {ok:true, cleared:true};
        var at = new Date();
        at.setHours((typeof hour === 'number' ? hour : 20), (typeof minute === 'number' ? minute : 30), 0, 0);
        if (at.getTime() <= Date.now()) return {ok:true, skipped:'past'};
        var body = names.slice(0,3).join('، ') + (names.length > 3 ? ' وآخرين' : '') + ' — لسه ما سجلوش صلاة النهاردة';
        return ln.schedule({notifications:[{
          id: 2001, title: 'متأخرين النهاردة', body: body,
          schedule: {at: at, allowWhileIdle: true},
          extra: {kind: 'supervisor'}, smallIcon: 'ic_stat_icon', iconColor: '#0b6b4f'
        }]}).then(function(){
          var c3 = cfg(); c3.supIds = [2001]; save(c3);
          return {ok:true, at: at.toISOString(), count: names.length};
        });
      });
    }).catch(function(e){ return {ok:false, why:String((e && e.message) || e)} });
  }

  /* ---------- ٣) ملخص الأسبوع ---------- */
  function scheduleWeekly(hour){
    return ready().then(function(ln){
      if (!ln) return {ok:false, why:'no-plugin'};
      return ln.schedule({notifications:[{
        id: 2002, title: 'ملخص الأسبوع',
        body: 'ملخص مواظبة الأطفال جاهز — اضغط يفتح ويطلعلك PDF',
        schedule: {on: {weekday: 6, hour: (typeof hour === 'number' ? hour : 19), minute: 0}, repeats: true, allowWhileIdle: true},
        extra: {kind: 'weekly'}, smallIcon: 'ic_stat_icon', iconColor: '#0b6b4f'
      }]}).then(function(){ return {ok:true} });
    }).catch(function(e){ return {ok:false, why:String((e && e.message) || e)} });
  }

  /* ---------- الضغط على الإشعار ---------- */
  function init(onTap){
    var ln = plug('LocalNotifications');
    if (!ln || !ln.addListener) return;
    try{
      ln.addListener('localNotificationActionPerformed', function(ev){
        var ex = (ev && ev.notification && ev.notification.extra) || {};
        try{ onTap(ex) }catch(e){}
      });
    }catch(e){}
  }

  function status(){
    return ready().then(function(ln){
      var c = cfg();
      return {ok:!!ln, prayers:(c.prayerIds||[]).length, sup:!!(c.supIds||[]).length, weekly:true};
    });
  }

  return {init:init, schedulePrayers:schedulePrayers, setSupervisorReminder:setSupervisorReminder,
          scheduleWeekly:scheduleWeekly, status:status, iso:iso};
})();
