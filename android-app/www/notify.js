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
  function calMonth(key){
    if (!window.Cloud || !Cloud.prayerCalendar) return Promise.resolve(null);
    return Cloud.prayerCalendar({month:key}).then(function(r){ return r&&r.ok?r.days:null }).catch(function(){return null});
  }
  /* ---------- ١) إشعارات الصلوات ---------- */
  function schedulePrayers(days){
    days = days || 10;
    return ready().then(function(ln){
      if (!ln) return {ok:false, why:'no-plugin'};
      var now = Date.now(), tasks = [];
      var base=window.Cloud&&Cloud.cairoClock ? new Date(Cloud.cairoClock().day+'T12:00:00Z') : null;
      for(var i=0;base && i<Math.min(days,31);i++){
        (function(d){
          var key=d.toISOString().slice(0,10);
          tasks.push(calMonth(key.slice(0,7)).then(function(map){
            if (!map || !map[key]) return [];
            var t=map[key], out=[];
            PRAYERS.forEach(function(p,idx){
              var at=Cloud.cairoInstant(key,t[p[0]]);
              if(at===null || at<=now+60000) return;
              var when=new Date(at);
              out.push({id:1000+d.getUTCDate()*10+idx,title:'وقت صلاة '+p[1],body:'ادخل سجّل صلاتك · '+t[p[0]],
                schedule:{at:when,allowWhileIdle:true},extra:{kind:'prayer',prayer:p[0],date:key},
                smallIcon:'ic_stat_icon',iconColor:'#0b6b4f'});
            });
            return out;
          }));
        })(new Date(+base+i*86400000));
      }
      return Promise.all(tasks).then(function(parts){
        var jobs = [];
        parts.forEach(function(a){ a.forEach(function(j){ jobs.push(j) }) });
        var c = cfg(), old = c.prayerIds || [];
        var cancel = old.length ? Promise.resolve(ln.cancel({notifications: old.map(function(id){ return {id:id} })}))
                                  .catch(function(){}) : Promise.resolve();
        return cancel.then(function(){
          var clean=cfg(); clean.prayerIds=[];
          Object.keys(clean).forEach(function(k){if(/^cal\d{4}-/.test(k)) delete clean[k]}); save(clean);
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
