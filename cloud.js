/* باك إند Firebase (Firestore) — نفس واجهة الـ API بتاعة النسخة التجريبية */
(function(){
  var cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.projectId || !window.firebase){
    // بنسجّل سبب الخروج بدل ما نختفي في هدوء: التطبيق يستخدمها في رسالة واضحة
    try{ window.CLOUD_DOWN = !cfg ? 'no-config' : (!cfg.projectId ? 'no-project' : 'no-sdk'); }catch(e){}
    return;
  }

  if (!firebase.apps.length) firebase.initializeApp(cfg);
  var db = firebase.firestore();
  var auth = firebase.auth();

  var CAIRO='Africa/Cairo';
  var cairoFmt=new Intl.DateTimeFormat('en-GB',{timeZone:CAIRO,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function cairoParts(d){
    var x={}; cairoFmt.formatToParts(d || new Date()).forEach(function(p){ x[p.type]=p.value });
    return {day:x.year+'-'+x.month+'-'+x.day, hm:x.hour+':'+x.minute};
  }
  function todayKey(){ return cairoParts().day }
  function nextCairoDay(day,n){
    var d=new Date(day+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10);
  }
  var NOW_OVERRIDE = '';
  function nowHM(){ return NOW_OVERRIDE || cairoParts().hm }
  // جلسة فايربيز بترجع من التخزين بشكل غير متزامن لما التطبيق يفتح.
  // زمان كنا بنسأل على طول، فقبل ما الجلسة ترجع كان بيرد «مفيش مستخدم»
  // فيعمل دخول مجهول جديد ويدوس على جلسة صاحب الحساب — وده اللي كان
  // بيرجّع شاشة الدخول كل مرة مع إن الهيدر لسه شايف الاسم.
  var AUTH_READY = null;
  function authReady(){
    if (AUTH_READY) return AUTH_READY;
    AUTH_READY = new Promise(function(res){
      var done=false, t=null;
      var finish=function(u){
        if (done) return; done=true;
        if (t) { try{ clearTimeout(t) }catch(e){} }
        try{ if (un) un() }catch(e){}
        res(u || null);
      };
      var un = auth.onAuthStateChanged(function(u){ finish(u) }, function(){ finish(auth.currentUser || null) });
      // شبكة أمان: لو الحالة ما وصلتش في ٤ ثواني، منعلّقش التطبيق
      t = setTimeout(function(){ finish(auth.currentUser || null) }, 4000);
    });
    return AUTH_READY;
  }
  // على الجهاز حساب أدمن/مالك محفوظ؟
  function adminCached(){
    try{ var a = JSON.parse(localStorage.getItem('salah_admin')||'{}'); return !!(a && a.token) }catch(e){ return false }
  }
  // الجلسة المجهولة مشكلة لو الجهاز عليه حساب أدمن: الأدمن/المالك دايمًا
  // داخل بحساب حقيقي، فمجهولة = جلسة بايظة لازم تتشال مش تتستخدم.
  function dropAnon(){
    return auth.signOut().catch(function(){}).then(function(){ AUTH_READY = null; return null });
  }
  // الجهاز ده كان عليه حساب قبل كده؟
  function hadSavedAccount(){
    // لازم مفتاح حساب حقيقي — أي مفتاح بيبدأ بـ salah_ (زي الكاش أو الإعدادات) مش دليل
    var KEYS = ['salah_admin','salah_token','salah_role','salah_name','salah_kid','salah_session'];
    try{
      for (var i=0;i<KEYS.length;i++){
        if (localStorage.getItem(KEYS[i])) return true;
      }
    }catch(e){}
    return false;
  }
  function signedIn(){
    // الجلسة الحالية الأول: لو المستخدم دخل بعد ما التطبيق فتح، الكاش
    // بتاع أول تحميل (اللي ممكن يكون فاضي) مينفعش يلغيه ويدخل مجهول من جديد
    var cur = auth.currentUser;
    if (cur){
      if (cur.isAnonymous && adminCached()) return dropAnon();
      return Promise.resolve(cur);
    }
    var saved = hadSavedAccount();
    return authReady().then(function(u){
      if (u) return u;
      var c2 = auth.currentUser;
      if (c2) return c2;
      // **مهم**: على جهاز عليه حساب، الدخول المجهول بيدوس على الجلسة الحقيقية
      // اللي لسه بترجع من التخزين (بيحصل على تليفون بطيء أول ما التطبيق يفتح)،
      // وبعدها كل قراءة بتبقى بهوية مجهولة ملهاش سجل عضو = «الجلسة انتهت».
      // فبنسيب الجلسة الحقيقية تيجي بدل ما نعمل مجهولة.
      if (saved){
        return new Promise(function(res){ setTimeout(res, 2500) }).then(function(){
          if (auth.currentUser) return auth.currentUser;
          AUTH_READY = null;
          return authReady().then(function(u3){ return u3 || null });
        });
      }
      // مفيش تشغيل مجهول خالص: من غير جلسة حقيقية التطبيق يروح على شاشة الدخول.
      // الجلسة المجهولة بتتعمل بس في دخول الطالب بكود (sessionForCode).
      return null;
    });
  }
  function freshAuth(){
    return authReady().then(function(u){
      if (!u) return signedIn();
      return auth.signOut().then(function(){ AUTH_READY=null; return signedIn() });
    });
  }
  // دخول بكود (طالب/مشرف) محتاج هوية مجهولة جديدة: بعد signOut مفيش تشغيل مجهول تلقائي،
  // فكانت أي قراءة للكود بتتعمل من غير تسجيل = «Missing or insufficient permissions».
  function freshAnonymous(){
    return Promise.resolve().then(function(){ return auth.signOut() }).catch(function(){})
      .then(function(){ AUTH_READY = null; return auth.signInAnonymously() })
      .then(function(c){ AUTH_READY = null; return (c && c.user) || auth.currentUser });
  }
  function memberOf(uid){
    return db.collection('members').doc(uid).get().then(function(d){ return d.exists ? d.data() : null });
  }
  // جلسة ميتة (حساب اتمسح أو توكن بايظ) بترجّع permission-denied على أي قراءة،
  // والتطبيق كان بيفضل ماسكها فالدخول بكود يفشل برسالة «مش مسموح».
  // بنتأكد إن الجلسة شغالة، ولو مرفوضة بنعمل جلسة مجهولة جديدة ونجرب تاني.
  function isPermErr(e){
    var c = String((e && (e.code || e.message)) || '');
    return c.indexOf('permission') > -1 || c.indexOf('insufficient') > -1;
  }
  function freshAnon(){
    return auth.signOut().catch(function(){}).then(function(){ AUTH_READY = null; return signedIn() });
  }
  function liveSession(){
    return signedIn().then(function(u){
      if (!u || !u.uid) return u;
      return Promise.resolve().then(function(){ return memberOf(u.uid) })
        .then(function(){ return u })
        .catch(function(e){
          if (!isPermErr(e)) return u;
          // الجلسة المجهولة الميتة (حساب اتمسح) بس هي اللي بنستبدلها.
          // الحساب الحقيقي منمسحش جلسته بسبب قراءة فشلت — النداء نفسه هيقول المشكلة.
          var realUser = !!(u.email || (u.providerData && u.providerData.length));
          if (u.isAnonymous || !realUser) return freshAnon();
          AUTH_READY = null;
          return u;
        });
    });
  }
  // الهوية دايماً من جلسة فايربيز نفسها (request.auth.uid في القواعد)،
  // مش من توكن مخزّن ممكن يكون قديم بعد تغيير الحساب على نفس الجهاز.
  function requireMemberRaw(token){
    return liveSession().then(function(u){
      var uid = (u && u.uid) || '';
      if (!uid) throw new Error('الجلسة انتهت');
      return memberOf(uid).then(function(m){
        if (m) return m;
        // ممكن الجلسة لسه بتستقر — بنستنى شوية ونجرب تاني قبل ما نقول انتهت
        return new Promise(function(res){ setTimeout(res, 700) }).then(function(){
          return memberOf(uid);
        }).then(function(m2){
          if (m2) return m2;
          // سجل العضو مش موجود للجلسة دي. قاعدة هاني: قراءة فاشلة مش معناها خروج.
          // بنحاول تالتة بعد لحظة، ومبنمسحش الهوية من الجهاز — الشاشة بتعرض زرار «دخل تاني» بنفسه.
          return new Promise(function(res){ setTimeout(res, 1200) }).then(function(){
            return memberOf(uid);
          }).then(function(m3){
            if (m3) return m3;
            var er = new Error('session-mismatch'); er.code = 'session-mismatch'; throw er;
          });
        });
      });
    });
  }
  // كاش قصير لسجل العضو: بيوفر قراءة (رحلة شبكة) في كل نداء
  function requireMember(token){
    var now = Date.now();
    // الكاش مربوط بالـuid بتاع الجلسة نفسها — مش بكلمة ثابتة —
    // عشان تبديل الحساب على نفس الجهاز ميجيبش سجل العضو القديم
    return signedIn().then(function(u){
      var uid = (u && u.uid) || '';
      if (MEMB.id===uid && MEMB.p && (now-MEMB.at) < 120000) return MEMB.p;
      var p = requireMemberRaw(token);
      MEMB.id=uid; MEMB.at=now; MEMB.p=p;
      p.catch(function(){ if (MEMB.p===p){ MEMB.id=null; MEMB.p=null } });
      return p;
    });
  }
  function hasLink(txt){
    return /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|ly|co|app|info|xyz)\b|t\.me|wa\.me|@[a-z0-9_]{3,})/i.test(String(txt||''));
  }
  function isAdminRole(r){ return r==='owner' || r==='manager' }
  var ESA_DAILY='https://www.esa.gov.eg/praytimes.aspx', ESA_MONTH='https://www.esa.gov.eg/monthlymwaket.aspx';
  var ESA_KEYS=['fajr','sunrise','dhuhr','asr','maghrib','isha'], ESA_MEM=Object.create(null);
  var ESA_MAX_AGE=36*3600000, ESA_RECHECK=15*60000;
  function timingUnavailable(){ return {ok:false, error:'مواقيت الصلاة مش متاحة دلوقتي'} }
  function esaMonth(key,requested){
    var now=Date.now(), cacheKey=key+'|'+(requested||''), c=ESA_MEM[cacheKey];
    if (c && now<c.until && now>=c.started) return c.request;
    var base=String(window.ESA_FEED_URL||'/esa-prayer-times.json');
    if (!/^(?:https:\/\/[^\s]+|\/(?!\/)[^\s]+)$/.test(base)) return Promise.resolve(timingUnavailable());
    var url=base+(base.indexOf('?')<0?'?':'&')+'month='+key+(requested?'&day='+requested:'');
    var p=Promise.resolve().then(function(){return fetch(url,{cache:'no-store',credentials:'omit'})}).then(function(r){
      if(!r.ok) throw new Error('feed-unavailable'); return r.json();
    }).then(function(j){
      var stamp=Date.parse(j.updatedAt), now=Date.now(), today=todayKey(), days={};
      if(j.schema!==1 || j.city!=='Cairo' || j.timezone!==CAIRO || j.month!==key ||
         (j.source!==ESA_DAILY && j.source!==ESA_MONTH) || !Number.isFinite(stamp) || stamp>now+60000 || now-stamp>=ESA_MAX_AGE || !j.days)
        return timingUnavailable();
      Object.keys(j.days).forEach(function(d){
        if(!/^\d{4}-\d{2}-\d{2}$/.test(d) || d.slice(0,7)!==key || (j.source===ESA_DAILY && d!==today)) return;
        var parsed=new Date(d+'T00:00:00Z'); if(!Number.isFinite(+parsed)||parsed.toISOString().slice(0,10)!==d) return;
        var raw=j.days[d], previous='', row={};
        if(!raw || !ESA_KEYS.every(function(k){
          var hm=raw[k]; if(typeof hm!=='string' || !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(hm) || hm<=previous) return false;
          row[k]=previous=hm; return true;
        })) return;
        days[d]=row;
      });
      if(!Object.keys(days).length) return timingUnavailable();
      if(ESA_MEM[cacheKey]) ESA_MEM[cacheKey].until=Math.min(Date.now()+ESA_RECHECK,stamp+ESA_MAX_AGE);
      return {ok:true, days:days, source:j.source, updatedAt:new Date(stamp).toISOString()};
    }).catch(timingUnavailable).then(function(r){ if(!r.ok && ESA_MEM[cacheKey] && ESA_MEM[cacheKey].request===p) delete ESA_MEM[cacheKey]; return r });
    ESA_MEM[cacheKey]={started:now,until:now+20000,request:p}; return p;
  }
  function esaDay(d){
    return esaMonth(d.slice(0,7),d).then(function(r){
      if(!r.ok || !r.days[d]) return timingUnavailable();
      return {ok:true,date:d,times:r.days[d],source:r.source,updatedAt:r.updatedAt};
    });
  }
  function adhanTimes(){ return esaDay(todayKey()).then(function(r){ return r.ok?r.times:{_fb:true} }) }
  // أسماء ممكن تيجي من مستندات قديمة كـ object — بناخد النص بس
  function nm(v){
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(v);
    if (typeof v === 'object') return String(v.name || v.label || v.title || v.text || v.value || '');
    return '';
  }
  // Keep existing membership and login unchanged; only replace the reserved chat label.
  function chatSenderName(m){
    var value = m && m.name;
    return value==='مراقب' || value==='المراقب' ? 'عضو' : (value || '');
  }
  function windowEnd(t, key){
    if (key==='fajr') return t.sunrise;
    if (key==='dhuhr') return t.asr;
    if (key==='asr') return t.maghrib;
    if (key==='maghrib') return t.isha;
    return '23:59';
  }
  function newCode(){
    var code = String(Math.floor(100000 + Math.random()*900000));
    return db.collection('codes').doc(code).get().then(function(d){
      if (d.exists) return newCode();
      return code;
    }).catch(function(){
      // المشرف ما يقدرش يقرا كود مستخدم — بنكمّل بالكود والإنشاء نفسه بيرفض لو موجود
      return code;
    });
  }
  // v263: صلاحية الكود ١٤ يوم لكل الأدوار (قرار هاني). منتهي = رسالة واضحة تطلب كود جديد.
  var CODE_TTL = 14*24*60*60*1000;
  function codeExp(){ return Date.now() + CODE_TTL }
  function codeExpired(c){
    var e = Number((c && c.exp) || 0);
    return e > 0 && Date.now() > e;
  }
  // كلمة السر: ٨ للمديرين والمشرفين، ٦ للطلبة
  function pwMin(role){ return (role==='manager'||role==='owner'||role==='supervisor') ? 8 : 6 }
  function pwShortMsg(role){ return pwMin(role)===8 ? 'كلمة السر ٨ حروف أو أرقام على الأقل (مدير/مشرف)' : 'كلمة السر ٦ حروف أو أرقام على الأقل' }
  function statusOf(time, t, key){
    return (time <= windowEnd(t,key)) ? 'ontime' : 'late';
  }

  var Cloud = {};
  // للاختبارات فقط: تثبيت الساعة عشان النتيجة تبقى ثابتة
  Cloud.__testNow = function(hm){ NOW_OVERRIDE = String(hm||'') };
  // قايمة الصلوات محلية هنا عشان cloud.js مايعتمدش على متغيرات من app.html
  var PRAYER_LIST = [{key:'fajr',label:'الفجر'},{key:'dhuhr',label:'الظهر'},{key:'asr',label:'العصر'},
                     {key:'maghrib',label:'المغرب'},{key:'isha',label:'العشاء'}];
  var MEMB={id:null, at:0, p:null};
  function prayerAr(k){
    for (var i=0;i<PRAYER_LIST.length;i++) if (PRAYER_LIST[i].key===k) return PRAYER_LIST[i].label;
    return '';
  }  // كاش سجل العضو

  /* ---------- دخول الطفل ---------- */
  // دخول الطالب بكود: بيشيل أي حساب أدمن محفوظ على الجهاز (الطالب مش أدمن)،
  // وبعدها مسموح يجيب/يعمل جلسة مجهولة — الجلسة المجهولة دي هي حساب الطالب نفسه.
  function sessionForCode(){
    return signedIn().then(function(u){
      if (u) return u;
      return auth.signInAnonymously().then(function(c){ AUTH_READY = null; return c.user });
    });
  }
  Cloud.loginWithCode = function(arg){
    var code = String((arg&&arg.code)||'').trim();
    return sessionForCode().then(function(u){
      // مفيش جلسة، أو الجلسة دي عضو أصلًا (مالك/مشرف/طالب تاني) → هوية مجهولة جديدة للطالب
      return (u ? memberOf(u.uid) : Promise.resolve(null)).then(function(ex){
        // قاعدة هاني: جلسة مسجلة ممنوع تتستبدل بجلسة مجهولة.
        // فدخول كود الطفل على جهاز عليه جلسة (مالك/مشرف/طالب) بيتطلب خروج الأول.
        if (ex) return {ok:false, error:'الجهاز عليه جلسة مسجلة ('+(ex.role==='child'?'طالب':'إدارة')+'). اعمل خروج من الحساب الأول وبعدها ادخل بكود الطفل.'};
        if (!u) return freshAnonymous();
        return u;
      }).then(function(u2){
        if (u2 && u2.ok === false) return u2;
        if (!u2 || !u2.uid) return {ok:false, error:'مقدرتش أفتح جلسة — جرّب تاني'};
        return db.collection('codes').doc(code).get().catch(function(){ return {exists:false, denied:true} }).then(function(snap){
          if (!snap.exists) return {ok:false, error: snap.denied ? 'الكود ده مستخدم بالفعل — اطلب كود جديد من المشرف.' : 'الكود مش صح.'};
          var c = snap.data();
          if (c.role !== 'child') return {ok:false, error:'الكود ده مش كود طالب.'};
          if (c.used) return {ok:false, error:'الكود ده اتستخدم قبل كده.'};
          if (codeExpired(c)) return {ok:false, error:'الكود انتهى، اطلب كود جديد من المشرف'};
          // كود ناقص (مستند متعدّل بإيد) كان بيطلّع خطأ Firestore خام بالإنجليزي
          if (!c.groupId || !c.childId) return {ok:false, error:'الكود ده ناقص — اطلب كود جديد من المشرف.'};
          var childRef = db.collection('groups').doc(c.groupId).collection('children').doc(c.childId);
          var batch = db.batch();
          batch.set(db.collection('members').doc(u2.uid), {
            role:'child', name:c.name, groupId:c.groupId, childId:c.childId, code:code, createdAt:Date.now()
          });
          batch.update(snap.ref, {used:true, usedBy:u2.uid, usedAt:Date.now()});
          return batch.commit().then(function(){
            // بعد ما العضوية اتسجلت، نعلّم سطر الطفل (القواعد بتسمح للطفل يعدّل سطره هو بس)
            return childRef.update({used:true, uid:u2.uid}).catch(function(){}).then(function(){
              return {ok:true, token:u2.uid, name:nm(c.name)};
            });
          });
        });
      });
    });
  };

  Cloud.session = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role !== 'child') throw new Error('الجلسة مش جلسة طالب');
      return Promise.all([
        db.collection('groups').doc(m.groupId).get(),
        adhanTimes(),
        db.collection('groups').doc(m.groupId).collection('log')
          .where('date','==',todayKey()).where('uid','==',uid).get()
      ]).then(function(res){
        var g = res[0].exists ? res[0].data() : {name:''};
        var t = res[1];
        var recs = {};
        res[2].forEach(function(d){ var r=d.data(); recs[r.prayer]=r });
        var now = nowHM();
        var today = PRAYER_LIST.map(function(p){
          var rec = recs[p.key];
          var st;
          if (rec) st = t._fb ? (rec.status||'ontime') : statusOf(rec.time, t, p.key);
          else if (t._fb) st='timingUnavailable';
          else if (now > windowEnd(t,p.key)) st = 'missing';
          else if (now < t[p.key]) st = 'notyet';
          else st = 'pending';
          return {key:p.key, label:p.label, adhan:t[p.key], recordedAt:rec?rec.time:null, status:st,
                  hasAudio:!!(rec && rec.audio), hasText:!!(rec && rec.text)};
        });
        return {ok:true, name:nm(m.name), group:nm(g.name), today:today};
      });
    });
  };

  /* صلواتي النهاردة للمالك/المدير/المشرف — نفس شكل كروت الطفل، والمجموعة باختياره */
  Cloud.myDay = function(arg){
    var uid = arg && arg.token, want = (arg && arg.groupId) || '';
    return requireMember(uid).then(function(m){
      if (m.role === 'child') throw new Error('الجلسة دي مش للأطفال');
      var groupsP = isAdminRole(m.role)
        ? db.collection('groups').get().then(function(q){
            var a=[]; q.forEach(function(d){ var x=d.data()||{}; if (!x.archived) a.push({id:d.id, name:nm(x.name||'')}) }); return a })
        : Promise.all((m.groupIds||[]).map(function(gid){
            return db.collection('groups').doc(gid).get().then(function(d){
              return {id:gid, name:d.exists?nm((d.data()||{}).name||''):''} })
              .catch(function(){ return {id:gid, name:''} }) }));
      return groupsP.then(function(gs){
        if (!gs.length) return {ok:true, groups:[], groupId:'', today:[]};
        var gid = (want && gs.some(function(g){ return g.id===want })) ? want : gs[0].id;
        return Promise.all([
          adhanTimes(),
          db.collection('groups').doc(gid).collection('log')
            .where('date','==',todayKey()).where('uid','==',uid).get()
        ]).then(function(res){
          var t=res[0], recs={}, now=nowHM();
          res[1].forEach(function(d){ var r=d.data(); recs[r.prayer]=r });
          var today = PRAYER_LIST.map(function(p){
            var rec=recs[p.key], st;
            if (rec) st = t._fb ? (rec.status||'ontime') : statusOf(rec.time, t, p.key);
            else if (t._fb) st='timingUnavailable';
            else if (now > windowEnd(t,p.key)) st='missing';
            else if (now < t[p.key]) st='notyet';
            else st='pending';
            return {key:p.key, label:p.label, adhan:t[p.key], recordedAt:rec?rec.time:null, status:st,
                    hasAudio:!!(rec && rec.audio), hasText:!!(rec && rec.text)};
          });
          return {ok:true, groups:gs, groupId:gid, today:today};
        });
      });
    });
  };

  // تشخيص: بيرجّع سجل العضو بتاع الجلسة الحالية عشان نعرف سبب رفض الصلاحية
  // سماع صاحب السجل لتسجيله هو — سطر النهاردة بس
  Cloud.myAudio = function(arg){
    var uid = arg && arg.token, prayer = arg && arg.prayer;
    return requireMember(uid).then(function(m){
      var gid = (m.groupId) || ((m.groupIds||[])[0]) || '';
      if (!gid) return {ok:false, error:'مفيش مجموعة'};
      if (PKEYS.indexOf(prayer)<0) return {ok:false, error:'الصلاة مش محددة'};
      return db.collection('groups').doc(gid).collection('log').doc(uid+'_'+todayKey()+'_'+prayer).get()
        .then(function(d){
          var r = (d && d.exists) ? (d.data()||{}) : null;
          if (!r || !r.audio) return {ok:false, error:'مفيش تسجيل للصلاة دي'};
          return {ok:true, audio:r.audio, mime:r.mime||''};
        });
    });
  };
  Cloud.whoAmI = function(arg){
    return signedIn().then(function(u){
      var uid = (u && u.uid) || '';
      if (!uid) return {ok:false, error:'no-token'};
      return memberOf(uid).then(function(m){
        return {ok:true, uid:uid, exists:!!m, role:(m&&m.role)||'', groupId:(m&&m.groupId)||'', groupIds:(m&&m.groupIds)||[]};
      });
    }).catch(function(e){ return {ok:false, error:String((e&&e.message)||e)} });
  };
  // الهوية الحقيقية للجهاز — العميل بيزامن التوكن المخزّن عليها
  Cloud.authReady = function(){
    return authReady().then(function(u){ return {ok:true, uid:(u&&u.uid)||'', anon:!!(u&&u.isAnonymous)} })
      .catch(function(){ return {ok:false, uid:''} });
  };
  Cloud.myUid = function(){
    return signedIn().then(function(u){ return {ok:true, uid:(u&&u.uid)||''} })
      .catch(function(){ return {ok:false, uid:''} });
  };

  /* ---------- مراقب: رد على تسجيل الصلاة ---------- */
  var DEFAULT_BLESS = ['تقبل الله منك يا {name}', 'بارك الله فيك يا {name}', 'ربنا يتقبل منك يا {name}'];
  function blessPost(gid, m, prayer, uid, at, uniq, said, noAI){
    var day = todayKey();
    var dayNum = parseInt(String(day).replace(/-/g,''), 10) || 0;
    return db.collection('groups').doc(gid).get().then(function(d){
      var b = (d && d.exists && d.data() && d.data().bless) || null;
      if (b && b.on === false) return 0;
      var texts = ((b && b.texts) || []).map(function(x){ return String(x||'').trim() }).filter(function(x){ return !!x });
      if (!texts.length) texts = DEFAULT_BLESS.slice(0);
      var idx = (dayNum + (PKEYS.indexOf(prayer)+1)) % texts.length;
      var txt = String(texts[idx]).replace(/\{name\}/g, m.name||'').replace(/\s+/g,' ').trim().slice(0,180);
      var bid = 'bless_'+uid+'_'+day+'_'+prayer + (uniq ? ('_'+Math.random().toString(36).slice(2,10)) : '');
      // المساعد يرد بالموديل في نطاق المتابعة؛ لو الموديل وقع نرجع للقالب
      return Promise.resolve('').then(function(r){
        // الاسم الحقيقي بيتحط هنا على الجهاز — مش بيطلع لجروك
        var nm2 = String((m&&m.name)||'').trim();
        var out = String(r||'').trim();
        if (out && nm2){
          if (out.indexOf('{name}')<0) out = 'يا {name}، ' + out;
          out = out.replace(/\{name\}/g, nm2);
        } else if (out){
          out = out.replace(/\{name\}/g, '').replace(/^\s*يا\s*،\s*/, '');
        }
        if (!out) out = txt;
        out = out.replace(/\s+/g, ' ').trim();
        // v256: النص النهائي والكتابة بقوا في الوركر — العميل مابقاش يكتب باسم المراقب
        return monitorReplyPost(gid, {mode:'confirm', prayer:prayer})
          .then(function(r){ return r && r.ok ? 1 : 0 }).catch(function(){ return 0 });
      });
    }).catch(function(){ return 0 });
  }
  /* ---------- البروفايل: صورة + كلمة سر ---------- */
  Cloud.profileGet = function(arg){
    return requireMember(arg && arg.token).then(function(m){
      // بنستنى الجلسة تبقى جاهزة، وبعدين نشوف هل فيه كلمة سر (من الحساب نفسه أو من اسم مستخدم محفوظ)
      return signedIn().then(function(u){
        var has = hasPassword(u) || !!(m && m.username) || (m && m.role==='owner');
        return {ok:true, uid:(u&&u.uid)||'', name:nm(m.name), role:m.role||'',
                photo:String(m.photo||''), hasCred:!!has, email:String((u&&u.email)||'')};
      });
    });
  };
  Cloud.setPhoto = function(arg){
    var ph = String((arg && arg.photo) || '');
    if (ph && ph.indexOf('data:image/') !== 0) return Promise.resolve({ok:false, error:'الصورة مش مقروءة'});
    if (ph.length > 90000) return Promise.resolve({ok:false, error:'الصورة كبيرة — جرّب صورة أصغر'});
    return requireMember(arg && arg.token).then(function(m){
      var uid = String((arg&&arg.token)||'');
      return signedIn().then(function(u){
        var id = (u && u.uid) || uid;
        return db.collection('members').doc(id).update({photo:ph}).then(function(){
          var gids = isAdminRole(m.role) ? [] : ((m.role==='child') ? [m.groupId] : (m.groupIds||[]));
          return Promise.all((gids||[]).filter(function(x){ return !!x }).map(function(gid){
            var ref = db.collection('groups').doc(gid).collection('people').doc(id);
            return ref.get().then(function(pd){
              if (pd && pd.exists) return ref.update({photo:ph, ts:Date.now()});
              return ref.set({name:nm(m.name), role:m.role||'', photo:ph, ts:Date.now()}, {merge:true});
            }).catch(function(){ return null });
          })).then(function(){ Cloud.clearCache(); return {ok:true} });
        });
      });
    });
  };
  Cloud.changePassword = function(arg){
    var oldP = String((arg && arg.oldPass) || ''), newP = String((arg && arg.newPass) || '');
    if (newP.length < 6) return Promise.resolve({ok:false, error:'كلمة السر الجديدة ٦ حروف على الأقل'});
    return signedIn().then(function(u){
      if (!u) return {ok:false, error:'مفيش جلسة'};
      if (!hasPassword(u)) return {ok:false, error:'الحساب ده مفيهوش كلمة سر لسه — اعمل واحدة الأول'};
      var em = String(u.email || '');
      var cred = firebase.auth.EmailAuthProvider.credential(em, oldP);
      var pre = (oldP ? u.reauthenticateWithCredential(cred).catch(function(e){ throw new Error('كلمة السر القديمة غلط') }) : Promise.resolve());
      return pre.then(function(){ return u.updatePassword(newP) }).then(function(){ return {ok:true} });
    }).catch(function(e){ return {ok:false, error:(e&&e.message)||'مش قادر أغيّر كلمة السر'} });
  };

  /* ---------- اسم مستخدم وكلمة سر للحساب الحالي ---------- */
  function hasPassword(u){
    var pd = (u && u.providerData) || [];
    // Firebase بيسميها providerId (مش providerType) — النسخة القديمة كانت بتقرا الحقل الغلط
    return pd.some(function(x){ return x && (x.providerId || x.providerType) === 'password' });
  }
  Cloud.credState = function(){
    return signedIn().then(function(u){
      return {ok:true, hasCred:hasPassword(u), uid:(u&&u.uid)||''};
    }).catch(function(){ return {ok:false, hasCred:false, uid:''} });
  };
  Cloud.setCredentials = function(arg){
    var un = String((arg&&arg.username)||'').trim(), pw = String((arg&&arg.password)||'');
    if (!/^[A-Za-z0-9_.]{3,20}$/.test(un)) return Promise.resolve({ok:false, error:'اسم المستخدم ٣-٢٠ حرف إنجليزي أو أرقام (بدون مسافات)'});
    return signedIn().then(function(u){
      if (!u) return {ok:false, error:'مفيش جلسة — ادخل بالكود الأول'};
      return db.collection('members').doc(u.uid).get().then(function(md){
        var mem = (md && md.exists) ? (md.data()||{}) : {};
        // v263: أقل طول حسب الدور — ٨ للمديرين والمشرفين، ٦ للطلبة
        if (pw.length < pwMin(mem.role)) return {ok:false, error:pwShortMsg(mem.role)};
        var reset = Number(mem.credRev||0) > 0;
        var had = hasPassword(u);
        if (had && !reset) return {ok:false, error:'الحساب ده عليه كلمة سر بالفعل'};
        return hashName(un).then(function(h){
          return db.collection('loginmap').doc(h).get().then(function(d){
            var _dm = (d && d.exists) ? (d.data()||{}) : null;
            // المستند الموجود مش بيتعدّل من الكلاينت (مفيش قاعدة update لغير المالك).
            // المسار الصح: المالك/المدير يعمل ريست → يمسح المستند → الشخص يعمل create جديد.
            if (_dm) return {ok:false, error:'اسم المستخدم ده متسجل بالفعل — اطلب من المالك «ريست كلمة السر» وبعدها ادخل بالكود واكتب كلمة سر جديدة.'};
            var email = had ? String(u.email||'') : ('u' + h.slice(0,20) + '@salahi.app');
            var setPw = had
              ? u.updatePassword(pw).catch(function(e){
                  if (String((e&&e.code)||'') === 'auth/requires-recent-login') throw new Error('ادخل تاني بالكود وجرّب');
                  throw e;
                })
              : u.linkWithCredential(firebase.auth.EmailAuthProvider.credential(email, pw));
            return setPw.then(function(){
              var atv = reset ? Math.max(Date.now(), Number(mem.credRev||0)+1) : Date.now();
              return db.collection('loginmap').doc(h).set({e:encMail(email), u:uidTag(u.uid), uid:u.uid, at:atv}).then(function(){
                return db.collection('members').doc(u.uid).update({username:un}).catch(function(){ return null }).then(function(){
                  return {ok:true, username:un, reset:reset};
                });
              });
            });
          });
        });
      });
    }).catch(function(e){
      var c = String((e && e.code) || '');
      if (c === 'auth/email-already-in-use' || c === 'auth/credential-already-in-use') return {ok:false, error:'اسم المستخدم ده محجوز — جرّب غيره'};
      if (c === 'auth/weak-password') return {ok:false, error:'كلمة السر ضعيفة — جرّب كلمة سر أطول'};
      if (c === 'auth/requires-recent-login') return {ok:false, error:'ادخل تاني بعدين وجرّب'};
      return {ok:false, error:(e&&e.message)||'مش اتحفظ'};
    });
  };
  Cloud.signInWithCredentials = function(arg){
    var un = String((arg&&arg.username)||'').trim(), pw = String((arg&&arg.password)||'');
    if (!un || !pw) return Promise.resolve({ok:false, error:'اكتب اسم المستخدم وكلمة السر'});
    return hashName(un).then(function(h){
      return db.collection('loginmap').doc(h).get().then(function(d){
        if (!d || !d.exists) return {ok:false, error:'اسم المستخدم أو كلمة السر غلط'};
        var _dd = d.data() || {};
        var email = String(_dd.e ? decMail(_dd.e) : (_dd.email||''));
        if (!email) return {ok:false, error:'اسم المستخدم أو كلمة السر غلط'};
        return auth.signInWithEmailAndPassword(email, pw).then(function(cr){
          var u = (cr && cr.user) || auth.currentUser;
          AUTH_READY = null; MEMB = {id:null, at:0, p:null};
          return memberOf(u.uid).then(function(m){
            if (!m) return {ok:false, error:'الحساب مش مربوط بعضوية — كلّم المالك'};
            if (Number(m.credRev||0) > 0 && Number(((d.data()||{}).at)||0) < Number(m.credRev||0)){
              try{ auth.signOut() }catch(e){}
              return {ok:false, error:'المالك عمل ريست لكلمة السر — ادخل بكود الدخول الجديد واعمل كلمة سر جديدة'};
            }
            return {ok:true, token:u.uid, role:m.role, name:nm(m.name), groupIds:m.groupIds||[]};
          });
        });
      });
    }).catch(function(e){
      var c = String((e && e.code) || '');
      if (c.indexOf('auth/') === 0) return {ok:false, error:'اسم المستخدم أو كلمة السر غلط'};
      return {ok:false, error:(e&&e.message)||'مش قادر أدخل'};
    });
  };

  // ريست كلمة سر شخص من قِبل المالك/المدير: بيصدر كود دخول جديد وبيوقف كلمة السر القديمة
  Cloud.resetPersonPassword = function(arg){
    var uid = arg && arg.token, staffId = String((arg&&arg.staffId)||''), target = String((arg&&arg.uid)||'');
    return requireMember(uid).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('ريست كلمة السر للمالك والمديرين بس');
      if (!staffId && !target) return {ok:false, error:'مفيش شخص محدد'};
      var staffP = staffId
        ? db.collection('staff').doc(staffId).get().then(function(d){ return (d && d.exists) ? {id:d.id, d:d.data()||{}} : null })
        : Promise.resolve(null);
      // المشرف ممكن يتبعت بـstaffId بس من غير uid — لازم نجيب عضويته الأول عشان نعرف اسم المستخدم
      var memP = target
        ? db.collection('members').doc(target).get().then(function(d){ return (d && d.exists) ? {id:d.id, d:d.data()||{}} : null })
        : (staffId
          ? db.collection('members').where('staffId','==',staffId).limit(1).get().then(function(q){
              var hit = null; q.forEach(function(d){ if (!hit) hit = d });
              return hit ? {id:hit.id, d:hit.data()||{}} : null;
            }).catch(function(){ return null })
          : Promise.resolve(null));
      return Promise.all([staffP, memP]).then(function(res){
        var st = res[0], mem = res[1];
        if (!st && !mem) return {ok:false, error:'الشخص مش موجود'};
        var role = (st && st.d.role) || (mem && mem.d.role) || '';
        if (role === 'owner') return {ok:false, error:'حساب المالك مش بيتعمل له ريست'};
        // v263: المديرين كمان — بس المالك هو اللي يعملها، مش مدير تاني
        if (role === 'manager' && m.role !== 'owner') return {ok:false, error:'ريست حساب المدير للمالك بس'};
        if (role !== 'manager' && role !== 'supervisor' && role !== 'child') return {ok:false, error:'الريست للمديرين والمشرفين والأطفال بس'};
        var nmv = (st && st.d.name) || (mem && mem.d.name) || '';
        var groupIds = (st && (st.d.groupIds||[])) || [];
        var gid = (mem && mem.d.groupId) || '';
        var cid = (mem && mem.d.childId) || '';
        var sid = staffId || ((mem && mem.d.staffId) || '');
        var oldCode = String((st && st.d.code) || (mem && mem.d.code) || '');
        if (role === 'child' && (!gid || !cid)) return {ok:false, error:'بيانات الطفل ناقصة'};
        var nc = '';
        for (var k=0;k<20;k++){ nc = String(Math.floor(100000 + Math.random()*900000)); if (nc !== oldCode) break }
        var payload = {role:role, name:nm(nmv), used:false, createdAt:Date.now(), exp:codeExp(), by:uid, reset:true};
        if (role === 'supervisor' || role === 'manager'){ payload.groupIds = groupIds; if (sid) payload.staffId = sid; }
        else { payload.groupId = gid; payload.childId = cid; if (sid) payload.staffId = sid; }
        var batch = db.batch();
        batch.set(db.collection('codes').doc(nc), payload);
        if (st && sid) batch.update(db.collection('staff').doc(sid), {code:nc, used:false});
        if (role === 'child' && gid && cid) batch.update(db.collection('groups').doc(gid).collection('children').doc(cid), {code:nc, used:false, uid:null});
        return batch.commit().then(function(){
          var jobs = [];
          // الريست بيمسح مستند الاسم عشان الشخص يقدر يعمل create جديد بكلمة السر الجديدة
          var _uname = String((mem && mem.d && mem.d.username) || (st && st.d && st.d.username) || '');
          if (_uname){
            jobs.push(hashName(_uname).then(function(hh){
              return db.collection('loginmap').doc(hh).delete().catch(function(){});
            }).catch(function(){}));
          }
          if (oldCode) jobs.push(db.collection('codes').doc(oldCode).update({used:true, usedBy:'reset', usedAt:Date.now()}).catch(function(){}));
          if (role === 'child'){
            if (gid && cid) jobs.push(db.collection('groups').doc(gid).collection('children').doc(cid).update({code:nc, used:false, uid:null}).catch(function(){}));
            if (mem && mem.id) jobs.push(db.collection('members').doc(mem.id).delete().catch(function(){}));
            if (cid) jobs.push(db.collection('members').where('childId','==',cid).get().then(function(q){
              var jj=[]; q.forEach(function(d){ jj.push(db.collection('members').doc(d.id).delete().catch(function(){})) });
              return Promise.all(jj);
            }).catch(function(){ return null }));
          } else {
            if (mem && mem.id) jobs.push(db.collection('members').doc(mem.id).update({code:nc, credRev:Date.now()}).catch(function(){}));
            else if (sid) jobs.push(db.collection('members').where('staffId','==',sid).get().then(function(q){
              var jj=[]; q.forEach(function(d){ jj.push(db.collection('members').doc(d.id).update({code:nc, credRev:Date.now()}).catch(function(){})) });
              return Promise.all(jj);
            }).catch(function(){ return null }));
          }
          return Promise.all(jobs).then(function(){
            Cloud.clearCache();
            return {ok:true, code:nc, name:nmv, role:role};
          });
        });
      });
    }).catch(function(e){ return {ok:false, error:(e&&e.message)||'مش قادر أعمل ريست'} });
  };

  Cloud.saveBless = function(arg){
    return requireMember(arg && arg.token).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('الرد التلقائي للمالك والمديرين بس');
      var gid = String((arg&&arg.groupId)||'') || (m.groupIds||[])[0];
      if (!gid) throw new Error('مفيش مجموعة');
      var on = !(arg && arg.on === false);
      var texts = ((arg && arg.texts) || []).map(function(x){ return String(x||'').replace(/\s+/g,' ').trim().slice(0,180) })
        .filter(function(x){ return !!x }).filter(function(x,i,a){ return a.indexOf(x)===i }).slice(0,8);
      return db.collection('groups').doc(gid).set({bless:{on:on, texts:texts}}, {merge:true}).then(function(){
        Cloud.clearCache();
        return {ok:true, on:on, texts:texts};
      });
    });
  };

  Cloud.submitPrayer = function(arg){
    var uid = arg && arg.token, prayer = arg && arg.prayer;
    return requireMember(uid).then(function(m){
      // كل واحد يقدر يسجل صلاته هو (المالك والمشرف كمان) — كان مقفول على الأطفال بس.
      // المجموعة بتيجي من الشاشة المفتوحة، مش من «أول مجموعة في الحساب».
      var gid = gidFor(m, arg);
      if (!gid) return {ok:false, error:'no-group'};
      return adhanTimes().then(function(t){
        if (t._fb) return timingUnavailable();
        var time = nowHM();
        // قاعدة هاني: مينفعش تسجل صلاة لسه ما جاءش وقتها
        if (PKEYS.indexOf(prayer)>=0 && t && t[prayer] && time < t[prayer])
          return {ok:false, error:'وقت '+prayerAr(prayer)+' لسه مجاش ('+t[prayer]+')'};
        var id = todayKey()+'_'+prayer;
        var ref = db.collection('groups').doc(gid).collection('log').doc(uid+'_'+id);
        // الدوسة التانية على التسجيل مكانت بتمسح التسجيل الصوتي وتغيّر الوقت.
        // لو السجل فيه صوت خلاص، منلمسش حاجة.
        return ref.get().catch(function(){ return {exists:false, data:function(){ return null }} }).then(function(snap){
          var ex = (snap && snap.exists) ? (snap.data()||{}) : null;
          // v254b: صف missed مش «محفوظ» — الدوسة الجديدة لازم تصحّحه (كان بيرجّع kept ويفضل missed)
          if (ex && ex.status !== 'missed') return {ok:true, time:ex.time||time, kept:true};
          var data = {uid:uid, childId:m.childId||'', name:m.name, groupId:gid, prayer:prayer,
                      time:time, date:todayKey(), status:statusOf(time,t,prayer),
                      createdAt:(ex && ex.createdAt) || Date.now()};
          return ref.set(data, {merge:true}).then(function(){
            return blessPost(gid, m, prayer, uid).then(function(){ return {ok:true, time:time} });
          });
        });
      });
    });
  };

  Cloud.attachAudio = function(arg){
    var uid = arg && arg.token, prayer = arg && arg.prayer;
    return requireMember(uid).then(function(m){
      // نفس القاعدة: السطر في المجموعة المفتوحة على الشاشة (المالك مش عنده groupId)
      var gid = gidFor(m, arg);
      if (!gid) return {ok:false, error:'no-group'};
      var ref = db.collection('groups').doc(gid).collection('log').doc(uid+'_'+todayKey()+'_'+prayer);
      return ref.get().catch(function(){ return {exists:false} }).then(function(d){
        if (!d || !d.exists) return {ok:false, error:'سجّل الصلاة الأول'};
        return ref.update({audio:arg.audio||'', mime:arg.mime||'', text:arg.text||''}).then(function(){ return {ok:true} });
      });
    });
  };

  /* ================= أسئلة الشات: الموديل بيصنّف النية بس، والأرقام كلها من بيانات التطبيق ================= */
  var QA_FALLBACK = 'مواعيد الصلاة مش متاحة دلوقتي، جرّب تاني بعد شوية.';
  var QA_NODATA   = 'البيانات مش متاحة دلوقتي، جرّب تاني بعد شوية.';
  var QA_THIN     = 'لسه مفيش بيانات كفاية عن الجروب دلوقتي، جرّب تاني بعد شوية.';
  var QA_KEYS = ['fajr','dhuhr','asr','maghrib','isha'];
  var QA_WORDS = {
    fajr:['الفجر','فجر','الصبح','صبح'],
    dhuhr:['الظهر','ظهر','الضهر','ضهر'],
    asr:['العصر','عصر','العصر'],
    maghrib:['المغرب','مغرب'],
    isha:['العشاء','عشاء','العشا','عشا']
  };

  function qaNorm(v){
    return String(v||'')
      // الفاصلة اللاتينية كانت بتتشال فيتلكم المقطع الواحد ويقرا النفي على الصلاة الغلط
      .replace(/[,;]/g,'\u060C')
      .replace(/[\u064B-\u0652\u0670\u0640]/g,'')
      .replace(/[\u0623\u0625\u0622\u0671]/g,'\u0627')
      .replace(/\u0649/g,'\u064A')
      .replace(/\u0629/g,'\u0647')
      .replace(/[^\u0600-\u06FF0-9 ]/g,' ')
      .replace(/\s+/g,' ')
      .trim();
  }

  // Student and staff chat classification stays on the device; never send chat to a model.
  function aiIntent(text,cur){
    var quick=qaRegex(text);
    if(qaRecordPhrase(text) && !qaIsQuestion(text))
      return Promise.resolve({intent:qaNegated(text)?'not_prayed':'prayed',prayer:qaPrayerIn(text)||cur||''});
    return Promise.resolve(quick||{intent:'other'});
  }
  // لو الموديل وقع: بنلقط السؤال من الكلام نفسه (بديل، مش مصدر أرقام)
  function qaRegex(text){
    var n = qaNorm(text);
    if (!n) return null;
    var pk='';
    for (var i=0;i<QA_KEYS.length && !pk;i++){
      var ws=QA_WORDS[QA_KEYS[i]]||[];
      for (var j=0;j<ws.length;j++){ if (n.indexOf(qaNorm(ws[j]))>-1){ pk=QA_KEYS[i]; break } }
    }
    var day = /بكره|غدا/.test(n) ? 'tomorrow' : 'today';
    var week = /اسبوع/.test(n);
    if (/ترتيب|ترتيبي|مين قبلي|مين فوقي|قبل مني|فوقي|الاول/.test(n))
      return {intent:'rank_question', prayer:'', rkind: week?'week':'month', qkind:'', day:'today'};
    if (/سجلي|سجلت كام|سجلوا كام|صليت كام|صلوا كام|كام صلاه|فاضل كام صلاه|فاتني|فايتني/.test(n))
      return {intent:'record_question', prayer:'', rkind: week?'week':'today', qkind:'', day:'today'};
    if (/مواعيد|مواقيت/.test(n))
      return {intent:'time_question', qkind:'all', prayer:pk, day:day};
    if (/فاضل|باقي|بعد كام|كام علي|كام على/.test(n) && pk)
      return {intent:'time_question', qkind:'left', prayer:pk, day:day};
    if (/متي|امتي|امته|(?:^|\s)وقت|ساعه|الساعه|كام/.test(n) && pk)
      return {intent:'time_question', qkind:'at', prayer:pk, day:day};
    if (/الجاي|الجاية|القادمه/.test(n))
      return {intent:'time_question', qkind:'next', prayer:'', day:'today'};
    if (/دخل|عدي|فات/.test(n) && pk)
      return {intent:'time_question', qkind:'status', prayer:pk, day:'today'};
    return null;
  }

  // فعل التسجيل لازم يكون في أول الجملة. «أنا صليت الظهر ولا لأ» فيها فعل تسجيل،
  // بس دي أسئلة تأكيد مش تسجيل — والفعل في النص مش كفاية.
  // كلمة تمهيد واحدة مسموحة قبل فعل التسجيل («أنا صليت»، «الحمد لله صليت»).
  // «هصلي» مش من أفعال التسجيل — دي نية لمستقبل، مش صلاة اتعملت.
  // «خلصت» لوحدها مش تسجيل — لازم معاها اسم الصلاة، عشان «خلصت الواجب» مايبقاش صلاة.
  var QA_REC_START = /^(?:يا\s+)?(?:مراقب\s+)?(?:(?:لا|انا|احنا|الحمد\s+لله|خلاص|دلوقتي|تمام)\s+){0,2}(?:لسه\s+مصليتش|لسه\s+مصليت|لسه\s+ما\s+صليتش|لسه\s+ما\s+صليت|صليت|مصليتش|ماصليتش|مش\s+صليت|ما\s+صليت|خلصت\s+(?:صلاه\s+)?(?:ال)?(?:صلاه|فجر|ظهر|عصر|مغرب|عشاء))/;
  // كلمات بتخلّي الجملة سؤال حتى لو بدأت بفعل تسجيل
  // كل النصوص هنا بعد qaNorm: الهمزات بتبقى ا، فالكتابة لازم تكون مطبَّعة
  // «صح» مش علامة سؤال لما تيجي بعد فعل تسجيل مباشرة («صليت صح» تقرير).
  // أي جملة مش بادئة بفعل تسجيل بتتقفل أصلًا من qaRecordPhrase.
  var QA_TAIL_Q = /(مش\s+متاكد|مش\s+عارف|مش\s+فاكر|ولا\s+لا|ولا\s+لسه|ولا\s+نسيت)/;
  // «سجلت» لوحدها مش كلمة سؤال: «صليت وسجلت الظهر» تقرير مش سؤال.
  // الأسئلة عن السجل بتتكتب «سجلي» أو «سجلت كام».
  // حدود كلمة: «هل» جوه «الأهل» و«كام» جوه «كلام» مكانوش أسئلة
  var QA_ASK_WORDS = /(?:(?:^|\s)(?:امتي|امته|متي|كام|فاضل|باقي|هل|ايه|مين|ازاي|ليه)(?:\s|$)|مواعيد|مواقيت|سجلي|سجلت\s+كام|ترتيب|ترتيبي|قبل\s+مني|فوقي)/;
  // اسم الصلاة اللي في الكلام نفسه (بيتقدم على صلاة الموديل)
  function qaPrayerIn(text){
    var n = qaNorm(text);
    if (!n) return '';
    // أول صلاة بحسب موضعها في الكلام، مش بحسب ترتيب QA_KEYS
    var best = '', bestPos = -1;
    for (var i=0;i<QA_KEYS.length;i++){
      var ws = QA_WORDS[QA_KEYS[i]]||[];
      for (var j=0;j<ws.length;j++){
        var p = n.indexOf(qaNorm(ws[j]));
        if (p>=0 && (bestPos<0 || p<bestPos)){ bestPos = p; best = QA_KEYS[i]; }
      }
    }
    return best;
  }
  // كلام عن يوم فات؟ التسجيل لليوم بس
  var QA_DAYS = ['الاحد','الاتنين','الثلاثاء','الاربع','الخميس','الجمعه','السبت'];  // الأحد=0 ... السبت=6
  function qaPastDay(text){
    var n = qaNorm(text);
    if (!n) return false;
    if (/(?:^|\s)(?:امبارح|امس|اول\s+امس|بكره|بكره|غدا)(?:\s|$)/.test(n)) return true;
    // أي يوم في الأسبوع غير النهاردة: التسجيل لليوم بس
    var today = QA_DAYS[new Date(todayKey()+'T12:00:00Z').getUTCDay()];
    for (var i=0;i<QA_DAYS.length;i++){
      var d = qaNorm(QA_DAYS[i]);
      if (n.indexOf(d)<0) continue;
      if (d !== qaNorm(today)) return true;
    }
    return false;
  }
  // الجملة فيها فعل تسجيل في أي مكان؟ (حتى لو مش في الأول)
  function qaHasRecVerb(text){
    var n = qaNorm(text);
    if (!n) return false;
    return /(صليت|مصليتش|ما\s+صليت|مش\s+صليت|هصلي|خلصت)/.test(n);
  }
  // رد قصير بدل السكوت: الطفل لازم يعرف إن المايك شغال والكلام مفهمش
  var QA_HINT_REC = 'معلش مفهمتش. قول: صليت الظهر.';
  function qaNeedsHint(text){
    if (qaHasRecVerb(text)) return true;
    return qaIsQuestion(text) && !!qaPrayerIn(text);
  }
  // النفي من النص نفسه، مش من الموديل. «ما صليتش العصر» لازم تبقى missed
  // حتى لو الموديل قال «صلّى».
  // كل الصلوات المذكورة في الكلام بترتيب ظهورها
  function qaPrayerList(text){
    var n = qaNorm(text), out = [];
    for (var i=0;i<QA_KEYS.length;i++){
      var ws = (QA_WORDS[QA_KEYS[i]]||[]).map(qaNorm);
      for (var j=0;j<ws.length;j++){
        if (n.indexOf(ws[j])>-1){ out.push({key:QA_KEYS[i], at:n.indexOf(ws[j])}); break }
      }
    }
    out.sort(function(a,b){ return a.at-b.at });
    return out.map(function(x){ return x.key });
  }
  // الجملة ممكن يكون فيها أكتر من صلاة: النفي بيتحسب للمقطع بتاع الصلاة نفسها
  function qaSegments(text){
    // «و» في العربي بتبقى ملزوقة بالكلمة اللي بعدها: «الظهر ومصليتش» لازم تتقسم
    return qaNorm(text).split(/\s+و\s*|\s+ثم\s+|\s+بعدين\s+|\s+بس\s+|\s+لكن\s+|[,\u060C]/).filter(function(x){ return !!x.trim() });
  }
  // قاعدة هاني (v252): أي مقطع فيه اسم صلاة من غير فعل ماضٍ صريح ما يكتبش سطر.
  // بترجع 'pos' (صليت/خلصت) أو 'neg' (مصليتش...) أو '' (اسم صلاة لوحده → مفيش سطر).
  function qaSegState(text, key){
    var segs = qaSegments(text), words = (QA_WORDS[key]||[]).map(qaNorm);
    var allWords = [];
    QA_KEYS.forEach(function(k){ (QA_WORDS[k]||[]).forEach(function(w){ allWords.push(qaNorm(w)) }) });
    var hasPrayer = function(seg){ for (var z=0;z<allWords.length;z++){ if (seg.indexOf(allWords[z])>-1) return true } return false };
    var prevState = '';   // حالة مقطع فيه فعل تسجيل من غير أي اسم صلاة («صليت وسجلت الظهر»)
    for (var i=0;i<segs.length;i++){
      var seg = segs[i], hit = false;
      for (var j=0;j<words.length;j++){ if (seg.indexOf(words[j])>-1){ hit = true; break } }
      if (!hit){
        // التوريث بس من مقطع مفيهوش أي اسم صلاة («صليت وسجلت الظهر»).
        // مقطع فيه صلاة تانية مايورّثش حاجة — ده اللي كان بيسجل العصر في
        // «صليت الظهر وهصلي العصر» و«مصليتش الظهر وانا هصلي العصر».
        if (hasPrayer(seg)) prevState = '';
        else if (/(?:ما|مش)\s+صليت\s+غير/.test(seg)) prevState = '';
        else if (QA_NEG_RE.test(seg)) prevState = 'neg';
        else if (/(صليت|خلصت)/.test(seg)) prevState = 'pos';
        else prevState = '';
        continue;
      }
      // «ما صليت غير الظهر» معناها صليت الظهر بس — مش نفي
      if (/(?:ما|مش)\s+صليت\s+غير/.test(seg)) return 'pos';
      if (QA_NEG_RE.test(seg)) return 'neg';
      if (/(?:^|\s)لا\s*$/.test(seg)) return 'neg';   // «الظهر لا» / «بس الظهر لأ»
      if (/(صليت|خلصت)/.test(seg)) return 'pos';
      // «صليت وسجلت الظهر»: الفعل في مقطع قبله من غير اسم صلاة — بيكمل عليه.
      // لكن «صليت الظهر وهصلي العصر»: المقطع اللي قبله فيه صلاة تانية، فمفيش توريث.
      if (prevState) return prevState;
      return '';
    }
    // الكلام مافيهوش اسم صلاة خالص: الفعل الماضي لوحده هو التسجيل (صلاة الوقت)
    var whole = qaNorm(text);
    if (QA_NEG_RE.test(whole)) return 'neg';
    if (/(صليت|خلصت)/.test(whole)) return 'pos';
    return '';
  }
  function qaNegForPrayer(text, key){
    var segs = qaSegments(text), words = (QA_WORDS[key]||[]).map(qaNorm);
    var prevNeg = false;
    for (var i=0;i<segs.length;i++){
      var seg = segs[i];
      var segNeg = QA_NEG_RE.test(seg) || /(?:^|\s)لا(?:\s|$)/.test(seg);
      var segPos = /(صليت|خلصت)/.test(seg) && !QA_NEG_RE.test(seg);
      var hit = false;
      for (var j=0;j<words.length;j++){ if (seg.indexOf(words[j])>-1){ hit = true; break } }
      if (hit){
        // مقطع الصلاة مفيهوش نفي ولا فعل تسجيل موجب؟ بيورّث النفي من اللي قبله
        // («ما صليتش الظهر والعصر» → العصر missed كمان)
        if (segNeg) return true;
        if (segPos) return false;
        return prevNeg;
      }
      if (segNeg) prevNeg = true;
      else if (segPos) prevNeg = false;
    }
    return false;
  }
  var QA_NEG_RE = /(مصليتش|مصليت|ماصليتش|ماصليت|ما\s+صليت|مش\s+صليت|لسه\s+ما\s+صليت|لسه\s+ما\s+صليتش|لسه\s+مصليتش|لسه\s+مصليت)/;
  function qaNegated(text){
    var n = qaNorm(text);
    if (!n) return false;
    if (!QA_NEG_RE.test(n)) return false;
    // فيه فعل تسجيل موجب في الجملة كمان؟ الموجب بيكسب:
    // «الحمد لله صليت الظهر ومصليتش العصر» مش معناها إن الظهر missed.
    // نشيل كل النفي (مش أول واحد بس) — «مصليتش العصر ومصليتش المغرب» فيها نفيين
    var pos = n.replace(new RegExp(QA_NEG_RE.source, 'g'), ' ');
    if (/(صليت|خلصت)/.test(pos)) return false;
    return true;
  }
  // لازم فعل تسجيل صريح في أول الجملة عشان أي حاجة تتكتب في السجل
  function qaRecordPhrase(text){
    var n = qaNorm(text);
    if (!n) return false;
    if (QA_REC_START.test(n)) return true;
    // «خلصت الواجب وصليت الظهر»: بدأت بـ«خلصت» وبعدها فعل تسجيل ملاصق لاسم صلاة.
    // «خلصت المذاكرة والعصر جاي» مش تسجيل، و«هو انا صليت الظهر صح» برضه مش تسجيل
    // لأن الجملة مش بادئة بفعل تسجيل.
    if (!/^(?:يا\s+)?(?:مراقب\s+)?(?:(?:انا|احنا|الحمد\s+لله|خلاص|دلوقتي|تمام)\s+){0,2}خلصت\s/.test(n)) return false;
    return /(?:صليت|خلصت)\s+(?:صلاه\s+)?(?:ال)?(?:صلاه|فجر|ظهر|عصر|مغرب|عشاء)/.test(n);
  }
  // سؤال ولا كلام عادي؟ السؤال عمره ما يبقى تسجيل صلاة.
  // (الباج اللي هاني لقاه: فويس سؤال عن المغرب اتسجل في سجل الظهر)
  function qaIsQuestion(text){
    var raw = String(text||''), n = qaNorm(raw);
    if (/[?\u061F]/.test(raw)) return true;
    if (!n) return false;
    if (QA_TAIL_Q.test(n)) return true;
    // «هو أنا صليت الظهر» من غير «ولا لأ» — سؤال تأكيد
    if (/^هو\s/.test(n) && qaHasRecVerb(text)) return true;
    if (qaRecordPhrase(text)) return QA_ASK_WORDS.test(n);
    return QA_ASK_WORDS.test(n) || /لسه\s+ما/.test(n);
  }

  /* ---------- الوقت: من نفس مصدر مواعيد التطبيق، مفيش حساب تاني ---------- */
  function qaMin(s){ var p=String(s||'').split(':'); if (p.length<2) return -1;
    var h=parseInt(p[0],10), m=parseInt(p[1],10); if (isNaN(h)||isNaN(m)) return -1; return h*60+m }
  function qaDur(mins){
    if (mins<0) mins=0;
    var h=Math.floor(mins/60), m=mins%60;
    var hs = h<=0 ? '' : (h===1?'ساعة':(h===2?'ساعتين':h+' ساعات'));
    var ms = m<=0 ? '' : (m===1?'دقيقة':(m===2?'دقيقتين':m+' دقايق'));
    if (hs && ms) return hs+' و'+ms;
    return hs || ms || 'دقيقة';
  }
  function qaNext(t, now){
    for (var i=0;i<QA_KEYS.length;i++){ var v=qaMin(t[QA_KEYS[i]]); if (v>=0 && v>now) return QA_KEYS[i] }
    return '';
  }
  function qaAll(src, tomorrow){
    if (!src) return QA_FALLBACK;
    var parts=[];
    for (var i=0;i<QA_KEYS.length;i++){ var k=QA_KEYS[i];
      if (qaMin(src[k])<0) return QA_FALLBACK;
      parts.push(prayerAr(k)+' '+src[k]); }
    return 'مواعيد '+(tomorrow?'بكرة':'النهاردة')+': '+parts.join(' · ')+'.';
  }
  // كل رقم هنا جاي من adhanTimes/tomorrowTimes — نفس اللي شاشة المواعيد بتعرضه
  function qaAnswer(it, t, hm, tom){
    if (!t || t._fb) return QA_FALLBACK;
    var now = qaMin(hm); if (now<0) return QA_FALLBACK;
    var q = it.qkind || 'all', k = it.prayer || '';
    var tomorrow = (it.day==='tomorrow');
    if (tomorrow && !tom) return QA_FALLBACK;
    var src = tomorrow ? tom : t;
    if (q==='at'){
      if (!k) return qaAll(src, tomorrow);
      if (qaMin(src[k])<0) return QA_FALLBACK;
      return prayerAr(k)+(tomorrow?' بكرة':' النهاردة')+' الساعة '+src[k]+'.';
    }
    if (q==='left'){
      if (!k) k = qaNext(t, now);
      if (!k) return QA_FALLBACK;
      var tm = qaMin(t[k]); if (tm<0) return QA_FALLBACK;
      if (tm>=now) return 'فاضل على '+prayerAr(k)+' '+qaDur(tm-now)+' (الساعة '+t[k]+').';
      return 'ميعاد '+prayerAr(k)+' النهاردة كان '+t[k]+' وعدّى.';
    }
    if (q==='next'){
      var nk = qaNext(t, now);
      if (nk) return 'الصلاة الجاية '+prayerAr(nk)+' الساعة '+t[nk]+'، فاضل عليها '+qaDur(qaMin(t[nk])-now)+'.';
      if (tom && qaMin(tom.fajr)>=0) return 'الصلاة الجاية فجر بكرة الساعة '+tom.fajr+'.';
      return QA_FALLBACK;
    }
    if (q==='status'){
      if (!k) k = currentPrayerKey(t, hm) || '';
      if (!k) return qaAnswer({qkind:'next', prayer:'', day:'today'}, t, hm, tom);
      var st = qaMin(t[k]); if (st<0) return QA_FALLBACK;
      if (now < st) return prayerAr(k)+' لسه ما دخلش، ميعاده '+t[k]+'.';
      var en = qaMin(windowEnd(t, k));
      if (en<0 || now < en) return prayerAr(k)+' دخل الساعة '+t[k]+'.';
      return 'وقت '+prayerAr(k)+' عدّى، كان '+t[k]+'.';
    }
    return qaAll(src, tomorrow);
  }

  /* ---------- كتابة رد المراقب: من الوركر بحساب الخدمة، مش من العميل ----------
     العميل بيبعت حقائق بس (نوع الرد + الصلاة + الساعة + الدقايق)، والوركر بيكوّن النص ويكتبه. */
  function monitorReplyPost(gid, payload){
    var ep = (typeof window!=='undefined' && window.SHEET_SETTINGS_ENDPOINT) || '';
    if (!/^https:\/\/[^\s?#]+$/.test(String(ep||''))) return Promise.resolve({ok:false,error:'no-endpoint'});
    var u = (auth.currentUser) || null;
    if (!u || typeof u.getIdToken!=='function') return Promise.resolve({ok:false,error:'no-session'});
    return u.getIdToken().then(function(tk){
      // v260: الوركر بيحسب اليوم بنفسه. الوقت الوحيد اللي بيتبعت هو وقت الصلاة الرسمي لرسالة الأذان.
      var body = {groupId:gid, mode:payload.mode, prayer:payload.prayer};
      if (payload.at) body.at = payload.at;
      return fetch(String(ep)+'/monitorReply', {method:'POST', headers:{'Content-Type':'application/json','Authorization':'Bearer '+tk},
        body:JSON.stringify({data:body})}).then(function(r){ return r.json().catch(function(){ return {result:{ok:false}} }) })
        .then(function(j){ var out=(j&&j.result)||{}; return {ok:!!out.ok, text:out.text||'', error:out.error||''} });
    }).catch(function(){ return {ok:false,error:'post-failed'} });
  }
  /* ---------- الرد الآلي على السؤال: بيتكتب هنا، مش من الموديل ---------- */
  function qaPost(gid, m, uid, prayer, text){
    // v259: ردود المواعيد محلية على الجهاز — الوركر ما بياخدش وقت ولا أرقام من العميل
    return Promise.resolve(false);
  }
  function qaAnswerAndPost(gid, m, uid, it, t, hm){
    var needTom = (it.day==='tomorrow') || (it.qkind==='next');
    var p = needTom ? tomorrowTimes().catch(function(){ return null }) : Promise.resolve(null);
    return p.then(function(tom){
      var ans = qaAnswer(it, t, hm, tom) || QA_FALLBACK;
      var pk = (QA_KEYS.indexOf(it.prayer)>=0) ? it.prayer : (currentPrayerKey(t, hm) || 'fajr');
      return qaPost(gid, m, uid, pk, ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} });
    });
  }

  /* ---------- السجل والترتيب: نفس الأرقام اللي في الشاشات ---------- */
  function qaRow(d){ var r=d.data()||{};
    return {childId:r.childId||'', uid:r.uid||'', name:r.name||'', prayer:r.prayer||'',
            time:r.time||'', status:r.status||'', date:r.date||''} }
  // سطوري أنا بس (القواعد بتسمح للطفل يقرا سطوره هو)
  function qaMyRows(gid, uid){
    return db.collection('groups').doc(gid).collection('log').where('uid','==',uid).limit(2000).get()
      .then(function(q){ var a=[]; q.forEach(function(d){ a.push(qaRow(d)) }); a.sort(function(x,y){ return ((y.date||'')+(y.time||'')) < ((x.date||'')+(x.time||'')) ? -1 : (((y.date||'')+(y.time||'')) > ((x.date||'')+(x.time||'')) ? 1 : 0) }); return a })
      .catch(function(){ return null });
  }
  // سطور الجروب كلها (للمشرف/المدير بس — القواعد بتسمح لهم)
  function qaGroupRows(gid, from){
    return db.collection('groups').doc(gid).collection('log').where('date','>=',from).orderBy('date','desc').limit(2000).get()
      .then(function(q){ var a=[]; q.forEach(function(d){ a.push(qaRow(d)) }); return a })
      .catch(function(){ return null });
  }
  function qaKids(gid){
    return db.collection('groups').doc(gid).collection('children').get()
      .then(function(q){ var a=[]; q.forEach(function(d){ var x=d.data()||{};
        a.push({id:d.id, name:nm(x.name||''), gid:gid, uid:x.uid||''}) }); return a })
      .catch(function(){ return null });
  }
  // صلاة واحدة لكل (يوم/صلاة) زي buildStats بالظبط
  function qaCount(rows, from, to){
    var seen={}, n=0;
    (rows||[]).forEach(function(r){
      if (!r || r.status==='missed') return;
      var d=String(r.date||''); if (d<from || d>to) return;
      var key=d+'|'+String(r.prayer||'');
      if (seen[key]) return; seen[key]=1; n++;
    });
    return n;
  }
  // كام صلاة وقتها جه في الفترة (النهاردة بيتحسب اللي دخل وقته بس)
  function qaDue(rg, t, hm){
    var d0=new Date(rg.from+'T00:00:00'), d1=new Date(rg.to+'T00:00:00');
    var days=Math.max(1, Math.round((d1-d0)/86400000)+1);
    var now=qaMin(hm), dueToday=0;
    for (var i=0;i<QA_KEYS.length;i++){ var v=qaMin(t&&t[QA_KEYS[i]]); if (v>=0 && now>=v) dueToday++ }
    return 5*(days-1)+dueToday;
  }
  function qaRecordChild(gid, m, uid, rkind, t, hm){
    var range = (rkind==='month')?'month':((rkind==='week')?'week':'day');
    var rg = logRangeDates(range);
    return qaMyRows(gid, uid).then(function(rows){
      if (!rows) return QA_NODATA;
      var n = qaCount(rows, rg.from, rg.to);
      if (range==='day'){
        var done=[], not=[];
        for (var i=0;i<QA_KEYS.length;i++){
          var k=QA_KEYS[i], has=false;
          for (var j=0;j<rows.length;j++){ if (String(rows[j].date)===rg.to && rows[j].prayer===k){ has=true; break } }
          if (has) done.push(prayerAr(k));
          else if (t && qaMin(t[k])>=0 && qaMin(hm)>=qaMin(t[k])) not.push(prayerAr(k));
        }
        var tot = done.length+not.length;
        var s = 'النهاردة سجلت '+done.length+' من '+tot+' '+qaPrayersAr(tot);
        if (done.length) s += ': '+done.join(' و');
        if (not.length) s += '. لسه '+not.join(' و')+'.';
        else if (done.length) s += '.';
        else s += '، ولسه وقتها جاي.';
        return s;
      }
      var due = qaDue(rg, t, hm), missing = Math.max(0, due-n);
      var label = (range==='month')?'الشهر ده':'الأسبوع ده';
      if (!n) return label+' مسجلتش صلاة لسه.';
      var out = label+' سجلت '+n+' صلاة';
      if (missing>0) out += '، وفاضل '+missing+' لسه من غير تسجيل';
      return out+'.';
    }).catch(function(){ return QA_NODATA });
  }
  function qaPrayersAr(n){ return (n===1) ? 'صلاة' : ((n===2) ? 'صلاتين' : ((n<=10) ? 'صلوات' : 'صلاة')) }
  function qaKidsAr(n){ return (n===1) ? 'طفل واحد' : ((n===2) ? 'طفلين' : n+' أطفال') }
  function qaRecordStaff(gid, rkind, t, hm){
    var range = (rkind==='month')?'month':((rkind==='week')?'week':'day');
    var rg = logRangeDates(range);
    return Promise.all([qaGroupRows(gid, rg.from), qaKids(gid)]).then(function(res){
      var rows=res[0], kids=res[1];
      if (!rows || !kids) return QA_NODATA;
      if (!kids.length) return 'الجروب مفيهوش أطفال لسه.';
      var st = buildStats(kids, rows, rg), total=0;
      st.list.forEach(function(e){ total+=e.total });
      var label = (range==='month')?'الشهر ده':((range==='week')?'الأسبوع ده':'النهاردة');
      return 'الجروب فيه '+qaKidsAr(kids.length)+'، وسجلوا '+total+' صلاة '+label+'.';
    }).catch(function(){ return QA_NODATA });
  }
  // ترتيبي أنا: من العدّاد اللي كل جهاز بيكتبه لنفسه في people (مفيش قراءة لسجلات غيري)
  function qaRankChild(gid, uid, range){
    var rg = logRangeDates(range==='week'?'week':'month');
    var fld = (range==='week')?'week':'month';
    var key = (fld==='week')?'wf':'mf';
    return db.collection('groups').doc(gid).collection('people').limit(200).get().then(function(q){
      var kids=[], me=null;
      q.forEach(function(d){ var x=d.data()||{};
        if (String(x.role||'')!=='child') return;
        var tl=x.tly||null;
        var fresh = !!(tl && String(tl[key]||'')===rg.from);
        var e={uid:d.id, name:nm(x.name||''), n:fresh?(parseInt(tl[fld],10)||0):null, fresh:fresh, me:d.id===uid};
        if (e.me) me=e;
        kids.push(e);
      });
      if (!me) return QA_THIN;
      if (!me.fresh) return QA_THIN;
      if (kids.length<2) return 'الجروب فيه طفل واحد بس، فمفيش ترتيب يتقال دلوقتي.';
      var missing = kids.filter(function(k){ return !k.fresh }).length;
      // لو في طفل في الجروب معندوش عدّاد متزامن، أي رقم نقوله ممكن يطلع غلط → بنقول نسأل المشرف
      if (missing) return QA_THIN;
      kids.sort(function(a,b){ return (b.n-a.n) || (a.name<b.name?-1:1) });
      var pos=-1;
      for (var i=0;i<kids.length;i++){ if (kids[i].me){ pos=i; break } }
      if (pos<0) return QA_THIN;
      var label = (fld==='week')?'الأسبوع ده':'الشهر ده';
      var basis = ' من '+kids.length+' في جروبك';
      if (pos===0) return 'انت الأول'+basis+' '+label+'، ما شاء الله.';
      var ahead = kids.slice(0,pos).map(function(k){ return k.name }).filter(function(x){ return !!x });
      var names = ahead.slice(0,2).join(' و') + (ahead.length>2 ? ' وغيرهم' : '');
      return 'انت رقم '+(pos+1)+basis+' '+label+'، وفوقك '+names+'.';
    }).catch(function(){ return QA_NODATA });
  }
  function qaRankStaff(gid, range){
    var rg = logRangeDates(range==='week'?'week':'month');
    return Promise.all([qaGroupRows(gid, rg.from), qaKids(gid)]).then(function(res){
      var rows=res[0], kids=res[1];
      if (!rows || !kids) return QA_NODATA;
      if (!kids.length) return 'الجروب مفيهوش أطفال لسه.';
      var st = buildStats(kids, rows, rg), total=0;
      st.list.forEach(function(e){ total+=e.total });
      var label = (range==='week')?'الأسبوع ده':'الشهر ده';
      var top = st.list[0];
      return 'الجروب فيه '+qaKidsAr(kids.length)+'، وسجلوا '+total+' صلاة '+label+'. أعلى واحد فيهم '+top.name+' بـ'+top.total+'.';
    }).catch(function(){ return QA_NODATA });
  }
  // عدّادي أنا في people: نفس بيانات سجلي، ملفوفة عشان أي طفل يشوف ترتيبه
  function qaTallyWrite(gid, m, uid, rows){
    var w = logRangeDates('week'), mo = logRangeDates('month'), d = todayKey();
    var tly = {d:d, day:qaCount(rows, d, d), wf:w.from, week:qaCount(rows, w.from, w.to),
               mf:mo.from, month:qaCount(rows, mo.from, mo.to), at:Date.now()};
    return db.collection('groups').doc(gid).collection('people').doc(uid)
      .set({name:nm((m&&m.name)||''), role:'child', tly:tly, ts:Date.now()}, {merge:true})
      .then(function(){ return tly }).catch(function(){ return null });
  }
  Cloud.syncTally = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role!=='child' || !m.groupId) return {ok:true, skipped:true};
      return qaMyRows(m.groupId, uid).then(function(rows){
        if (!rows) return {ok:false};
        return qaTallyWrite(m.groupId, m, uid, rows).then(function(tly){ return {ok:true, tally:tly} });
      });
    }).catch(function(e){ return {ok:false, error:String((e&&e.message)||'')} });
  };
  // للمشرف/المدير: بيحدّث عدّادات الجروب كلها وهو فاتح شاشة الترتيب (بيقراها أصلاً)
  function qaTallyRefresh(gid, kids, rows){
    var w = logRangeDates('week'), mo = logRangeDates('month'), d = todayKey();
    return Promise.all((kids||[]).map(function(k){
      if (!k.uid) return null;
      var gg = k.gid || gid; if (!gg) return null;
      var mine = (rows||[]).filter(function(r){ return r.childId===k.id || r.uid===k.uid });
      var tly = {d:d, day:qaCount(mine, d, d), wf:w.from, week:qaCount(mine, w.from, w.to),
                 mf:mo.from, month:qaCount(mine, mo.from, mo.to), at:Date.now()};
      return db.collection('groups').doc(gg).collection('people').doc(k.uid)
        .set({name:nm(k.name||''), role:'child', tly:tly, ts:Date.now()}, {merge:true}).catch(function(){ return null });
    })).catch(function(){ return null });
  }


  var QA_HINT = 'أنا مراقب. أقدر أقولك مواعيد الصلاة وفاضل كام على الصلاة، وسجلك، وترتيبك في الجروب.';
  var QA_CANT = 'برجاء الرجوع للمشرفين.';
  function qaNamed(text){ return qaNorm(text).indexOf('مراقب')>-1 }
  // بوابة رخيصة: كلام عادي ملهوش علاقة بالصلاة ولا بينادي على مراقب = مفيش نداء موديل خالص
  function qaMaybe(text){
    var n = qaNorm(text);
    if (!n) return false;
    if (n.indexOf('مراقب')>-1) return true;
    var w = ['صلاه','صليت','صلي','خلصت','فجر','ظهر','عصر','مغرب','عشاء','فاضل','باقي','امتي','امته',
             'وقت','مواعيد','مواقيت','ساعه','سجل','ترتيب','كام','فاتني','ناقص','دخل','عدي'];
    for (var i=0;i<w.length;i++){ if (n.indexOf(w[i])>-1) return true }
    return false;
  }
  function qaSay(gid, m, uid, prayer, text){
    return qaPost(gid, m, uid, prayer, text).then(function(del){ return {ok:true, handled:true, answer:text, delivered:!!del} });
  }
  Cloud.classify = function(arg){
    var uid = arg && arg.token, text = String((arg&&arg.text)||'').trim().slice(0,300);
    if (!text) return Promise.resolve({ok:false, error:'مفيش كلام'});
    return requireMember(uid).then(function(m){
      gidFor(m, arg);
      var quick = qaRegex(text);
      if (quick && quick.intent==='time_question')
        return {ok:true, intent:quick.intent, prayer:quick.prayer||'', qkind:quick.qkind||'', day:quick.day||'today', rkind:''};
      return adhanTimes().then(function(t){
        return aiIntent(text, currentPrayerKey(t, nowHM())).then(function(it){
          if (!it) return {ok:false, error:'الموديل مش متاح'};
          return {ok:true, intent:it.intent, prayer:it.prayer, qkind:it.qkind, day:it.day, rkind:it.rkind};
        });
      });
    }).catch(function(e){ return {ok:false, error:String((e&&e.message)||'')} });
  };
  Cloud.ask = function(arg){
    var uid = arg && arg.token, text = String((arg&&arg.text)||'').trim().slice(0,300);
    // قاعدة هاني: النص والفويس بيوصلوا للمراقب، وهو اللي بيفرّغ الصوت وهو اللي بيرد.
    // التفريغ الخام بيتحفظ زي ما هو (في سطر السجل للطالب، وعلى رسالة الصوت لو الحساب يقدر يعدّلها).
    if (arg && arg.audio && !text)
      return Promise.resolve({ok:false,handled:false,skipped:'local-transcript-unavailable',error:'التسجيل الصوتي اتبعت كرسالة، لكن التفريغ على الجهاز مش متاح'});
    if (!text) return Promise.resolve({ok:true, handled:false});
    if (!qaMaybe(text)) return Promise.resolve({ok:true, handled:false});
    return requireMember(uid).then(function(m){
      var gid = '';
      try{ gid = gidFor(m, arg) }catch(e){ gid = '' }
      try{ console.log('[مراقب] ask role='+String((m&&m.role)||'?')+' kind='+String((arg&&arg.kind)||'text')+' gid='+gid+' text='+text.slice(0,40)) }catch(e){}
      if (!gid){
        // حساب إدارة من غير مجموعة (المالك مثلًا): لسه بياخد رد على مواعيد الصلاة،
        // ومحاولة التسجيل بتترفض بصراحة. مفيش شات جروب يتبعت فيه، فالرد بيرجع للتطبيق يعرضه.
        return adhanTimes().then(function(t0){
          var hm0 = nowHM(), cur0 = currentPrayerKey(t0, hm0);
          var mk = function(ans){ return {ok:true, handled:true, answer:ans, delivered:false} };
          var roleAr = (m.role==='owner') ? 'مالك' : ((m.role==='manager') ? 'مدير مشرفين' : 'مشرف');
          var refuse = 'التسجيل للطلاب بس — حسابك '+roleAr+'، فمفيش تسجيل.';
          var q0 = qaRegex(text);
          var tomP = function(it0){
            var need = (it0.day==='tomorrow') || (it0.qkind==='next');
            return (need ? tomorrowTimes().catch(function(){ return null }) : Promise.resolve(null)).then(function(tom0){
              return mk(qaAnswer(it0, t0, hm0, tom0) || QA_FALLBACK);
            });
          };
          if (qaRecordPhrase(text) && !qaIsQuestion(text)) return mk(refuse);
          if (q0 && q0.intent==='time_question') return tomP(q0);
          if (q0 && (q0.intent==='prayed' || q0.intent==='not_prayed')) return mk(refuse);
          if (q0 && (q0.intent==='record_question' || q0.intent==='rank_question'))
            return mk('اختار مجموعة من اللوحة الأول، وبعدها أقدر أجيب لك سجل الجروب.');
          return aiIntent(text, cur0).then(function(it0){
            if (it0 && it0.intent==='time_question') return tomP(it0);
            if (it0 && (it0.intent==='prayed' || it0.intent==='not_prayed')) return mk(refuse);
            if (qaHasRecVerb(text)) return mk(QA_HINT_REC);
            return {ok:true, handled:false};
          }).catch(function(){ return {ok:true, handled:false} });
        }).catch(function(){ return {ok:true, handled:false} });
      }
      var isStaff = isAdminRole(m.role) || m.role==='supervisor';
      // قاعدة هاني: التسجيل للطلاب بس. جملة تسجيل صريحة من حساب إدارة بتترد عليها بصراحة
      // قبل أي تصنيف تاني (كانت بتطلع «معلش مفهمتش»).
      if (m.role!=='child' && qaRecordPhrase(text) && !qaIsQuestion(text)){
        var roleAr1 = (m.role==='owner') ? 'مالك' : ((m.role==='manager') ? 'مدير مشرفين' : 'مشرف');
        return qaSay(gid, m, uid, 'fajr', 'التسجيل للطلاب بس — حسابك '+roleAr1+'، فمفيش تسجيل.');
      }
      return adhanTimes().then(function(t){
        var hm = nowHM(), cur = currentPrayerKey(t, hm);
        var pre = (arg && arg.cls) ? arg.cls : null;
        // سؤال مواعيد واضح في الكلام؟ بنرد من مواعيد التطبيق على طول — مش مستنيين الموديل
        var quick = qaRegex(text);
        // سؤال واضح في الكلام؟ بنرد من بيانات التطبيق على طول — مش بنوصل للموديل ولا للسجل.
        // إلا لو الجملة تسجيل صريح («صليت الظهر في وقتها») — التسجيل بيكسب على كلمة زي «وقت».
        if (!pre && quick && !qaRecordPhrase(text)){
          if (quick.intent==='time_question') return qaAnswerAndPost(gid, m, uid, quick, t, hm);
          if (quick.intent==='record_question'){
            var qk0 = quick.rkind || 'today';
            return (isStaff ? qaRecordStaff(gid, qk0, t, hm) : qaRecordChild(gid, m, uid, qk0, t, hm))
              .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} }) });
          }
          if (quick.intent==='rank_question'){
            var qr0 = (quick.rkind==='week')?'week':'month';
            return (isStaff ? qaRankStaff(gid, qr0) : qaRankChild(gid, uid, qr0))
              .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} }) });
          }
        }
        var p = pre ? Promise.resolve(pre) : aiIntent(text, cur);
        var named = qaNamed(text);
        return p.then(function(it){
          if (!it) it = qaRegex(text);
          if (!it || !it.intent){
            // من غير تصنيف: سؤال عن صلاة أو جملة فيها فعل تسجيل → رد قصير بدل السكوت
            if (!named && qaNeedsHint(text)) return qaSay(gid, m, uid, cur||'fajr', QA_HINT_REC);
            return named ? qaSay(gid, m, uid, cur||'fajr', QA_CANT) : {ok:true, handled:false};
          }
          if (it.intent==='other'){
            // سؤال تأكيد؟ الرد من السجل. جملة فيها فعل تسجيل ومفهومتش؟ رد قصير بدل السكوت
            if (!named && qaIsQuestion(text) && qaPrayerIn(text))
              return (isStaff ? qaRecordStaff(gid, 'today', t, hm) : qaRecordChild(gid, m, uid, 'today', t, hm))
                .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} }) })
                .catch(function(){ return {ok:true, handled:false} });
            if (!named && qaHasRecVerb(text)) return qaSay(gid, m, uid, cur||'fajr', QA_HINT_REC);
            // كلام عادي: سكوت، إلا لو ناداه بالاسم
            if (!named) return {ok:true, handled:false};
            var bare = qaNorm(text).replace(/مراقب/g,'').replace(/^(يا|هيا|من فضلك|لو سمحت)\s*/,'').replace(/\s+/g,' ').trim();
            var intro = (bare.length<3 || /^(انت مين|مين انت|مين حضرتك|بتعمل ايه|بتعرف تعمل ايه|تقدر تعمل ايه|عامل ايه|ازيك)$/.test(bare));
            return qaSay(gid, m, uid, cur||'fajr', intro ? QA_HINT : QA_CANT);
          }
          if (it.intent==='time_question') return qaAnswerAndPost(gid, m, uid, it, t, hm);
          if (it.intent==='record_question'){
            var rk = it.rkind || 'today';
            return (isStaff ? qaRecordStaff(gid, rk, t, hm) : qaRecordChild(gid, m, uid, rk, t, hm))
              .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} }) });
          }
          if (it.intent==='rank_question'){
            var rr = (it.rkind==='week')?'week':'month';
            return (isStaff ? qaRankStaff(gid, rr) : qaRankChild(gid, uid, rr))
              .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} }) });
          }
          if (it.intent==='prayed' || it.intent==='not_prayed'){
            // قاعدة هاني: المراقب يرد على أي حد، والتسجيل للطلاب بس
            if (m.role!=='child'){
              var notKid = 'التسجيل للطلاب بس — حسابك '+(m.role==='owner'?'مالك':(m.role==='manager'?'مدير مشرفين':'مشرف'))+'، فمفيش تسجيل.';
              return qaSay(gid, m, uid, cur||'fajr', notKid);
            }
            // اسم الصلاة اللي في النص بيتقدم على اللي الموديل قاله
            var said = qaPrayerIn(text) || ((QA_KEYS.indexOf(it.prayer)>=0) ? it.prayer : '');
            // قاعدة: السؤال مش تسجيل، والكلام لازم فيه فعل تسجيل صريح.
            // (الفويس اللي كان سؤال عن المغرب اتسجل في سجل الظهر — البوابة دي بتقفله)
            if (qaIsQuestion(text) || !qaRecordPhrase(text)){
              var q3 = qaRegex(text);
              if (q3 && q3.intent==='time_question') return qaAnswerAndPost(gid, m, uid, q3, t, hm);
              if (q3 && q3.intent==='record_question'){
                var qk3 = q3.rkind || 'today';
                return (isStaff ? qaRecordStaff(gid, qk3, t, hm) : qaRecordChild(gid, m, uid, qk3, t, hm))
                  .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} }) });
              }
              if (q3 && q3.intent==='rank_question'){
                var qr3 = (q3.rkind==='week')?'week':'month';
                return (isStaff ? qaRankStaff(gid, qr3) : qaRankChild(gid, uid, qr3))
                  .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} }) });
              }
              // سؤال تأكيد («صليت الظهر ولا لأ») → الرد من السجل، مش «معلش مفهمتش»
              if (qaIsQuestion(text))
                return (isStaff ? qaRecordStaff(gid, 'today', t, hm) : qaRecordChild(gid, m, uid, 'today', t, hm))
                  .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){ return {ok:true, handled:true, answer:ans, delivered:!!del} }) })
                  .catch(function(){ return {ok:true, handled:false} });
              // مفيش سكوت: جملة فيها فعل تسجيل ومفهومتش → رد قصير
              if (qaHasRecVerb(text)) return qaSay(gid, m, uid, cur||'fajr', QA_HINT_REC);
              return named ? qaSay(gid, m, uid, cur||'fajr', QA_CANT) : {ok:true, handled:false};
            }
            // كلام عن يوم فات: التسجيل لليوم بس
            if (qaPastDay(text)){
              var msgY = 'التسجيل لليوم بس — مش بنسجل صلاة يوم فات.';
              return qaSay(gid, m, uid, cur||'fajr', msgY);
            }
            // الصلاة اللي في وقتها مذكورة في الكلام؟ بتتسجل هي، مهما كان ترتيب باقي الكلام
            // («مصليتش العصر وصليت الظهر» → الظهر ontime، و«صليت العصر ومصليتش الظهر» → الظهر missed)
            var _mentioned = qaPrayerList(text);
            var _negRow = null;
            // تناقض: «مصليتش العصر بس صليت الظهر» — أول صلاة منفية ومعاها «بس»:
            // مش بنسجل حاجة، وبنرد على الطفل.
            var _first = _mentioned.length ? _mentioned[0] : '';
            if (_first && _first!==cur && qaNegForPrayer(text, _first) && /(?:^|\s)بس(?:\s|$)/.test(qaNorm(text))){
              var msgN = 'مش هسجل حاجة — إنت قلت ما صليتش '+prayerAr(_first)+'. سجل الصلاة اللي صليتها لوحدها.';
              return qaSay(gid, m, uid, cur||'fajr', msgN);
            }
            if (cur && _mentioned.indexOf(cur)>=0) said = cur;
            var prayer = said || cur;
            if (!prayer) return {ok:true, handled:false};
            // قاعدة هاني (v252): المقطع لازم فيه فعل ماضٍ صريح (صليت/مصليتش/خلصت).
            // اسم صلاة لوحده («صليت الظهر والعصر لسه» / «وهصلي العصر») مايكتبش أي سطر.
            var _st = qaSegState(text, prayer);
            if (!_st) return qaSay(gid, m, uid, cur||prayer, QA_HINT_REC);
            // اسم صلاة غير صلاة وقتها؟ ما بنسجلهاش على صلاة الوقت
            if (said && cur && said!==cur){
              var otherMsg = 'وقت '+prayerAr(cur)+' دلوقتي. تسجيل '+prayerAr(said)+' بيتسجل في وقته.';
              return qaSay(gid, m, uid, cur, otherMsg);
            }
            if (t._fb) return qaSay(gid,m,uid,prayer,QA_FALLBACK);
            var _negFinal = (_st === 'neg');
            return Promise.resolve(voiceLog(m, gid, t, hm, prayer, said||prayer, _negFinal,
                {token:uid, text:text, confirm:true, noAI:true, keepAudio:true,
                 audio:(arg&&arg.audio)||'', mime:(arg&&arg.mime)||''}, cur, said))
              .then(function(r){
                if (r && r.notyet){
                  // مفيش تسجيل لصلاة لسه ما جاءش وقتها — والرد لازم يتقال، مش يسكت
                  var msg = 'وقت '+prayerAr(prayer)+' لسه ما دخلش، ميعاده '+(t[prayer]||'')+'.';
                  return qaPost(gid, m, uid, prayer, msg).then(function(del){
                    return {ok:true, handled:true, notyet:true, answer:msg, delivered:!!del};
                  });
                }
                return {ok:true, handled:true, logged:true, prayer:prayer, negated:(it.intent==='not_prayed')};
              }).catch(function(){ return {ok:false, handled:false} });
          }
          return {ok:true, handled:false};
        });
      });
    }).catch(function(e){ return {ok:false, handled:false, error:String((e&&e.message)||'')} });
  };

  /* تقرير صوتي: نص الطفل بيتفهم، والسجل بيتكتب لوحده */
  var PKEYS = ['fajr','dhuhr','asr','maghrib','isha'];
  // قاعدة هاني: الصلاة صاحبة الوقت بس — أي اسم صلاة تانية بيتجاهل تمامًا
  function currentPrayerKey(t, hm){
    if (!t) return '';
    for (var i=0;i<PKEYS.length;i++){
      var k=PKEYS[i], st=t[k], en=windowEnd(t,k);
      if (st && en && hm>=st && hm<en) return k;
    }
    return '';
  }
  Cloud.voiceReport = function(arg){
    var uid = arg && arg.token, tapped = arg && arg.prayer, parsed = arg && arg.parsedPrayer;
    // عنصر قديم في الطابور جاي بصوت من غير نص؟ بنفرّغ الصوت الأول، وبعدها البوابة
    // بتحكم على الكلام نفسه — مش بنسقطه أعمى ومش بنسجله أعمى.
    var _inTxt = String((arg && arg.text)||'').trim();
    if (!_inTxt && arg && arg.audio)
      return Promise.resolve({ok:false,answered:false,skipped:'local-transcript-unavailable',error:'التفريغ على الجهاز مش متاح'});
    var heard=(PKEYS.indexOf(arg&&arg.heard)>=0)?arg.heard:'';
    var said=heard||qaPrayerIn(_inTxt)||((PKEYS.indexOf(parsed)>=0)?parsed:tapped);
    var neg=!!(arg&&arg.negated);
    if(!said) return Promise.resolve({ok:false,error:'الصلاة مش محددة'});

    return requireMember(uid).then(function(m){
      // نفس القاعدة: أي حد يسجل صلاته هو، والمجموعة هي المفتوحة على الشاشة
      var gid = gidFor(m, arg);
      var isStaff = isAdminRole(m.role) || m.role==='supervisor';
      if (!gid) return {ok:false, error:'no-group'};
      // والتسجيل للطلاب بس — غير الطالب بياخد رد من غير أي تسجيل
      if (m.role!=='child')
        return {ok:true, answered:true, answer:'التسجيل للطلاب بس — حسابك '+(m.role==='owner'?'مالك':(m.role==='manager'?'مدير مشرفين':'مشرف'))+'، فمفيش تسجيل.'};
      return adhanTimes().then(function(t){
        var time = nowHM();
        var recDay = todayKey();
        // (v252) الطابور بيرفع متأخر: الوقت المعتبر هو وقت الكلام مش وقت الرفع،
        // وإلا تسجيل اتقال في العصر واترفع في المغرب يتكتب على المغرب.
        if (arg && arg.at){
          var _ts = Number(arg.at)||0;
          if (_ts>0 && (Date.now()-_ts) < 7*24*3600*1000){
            var _d = new Date(_ts);
            time = cairoParts(_d).hm;
            recDay = cairoParts(_d).day;
          }
        }
        // قاعدة هاني: الصلاة صاحبة الوقت بس. أي اسم صلاة تانية في الكلام بيتجاهل،
        // وما بيتسألش عنه — والسطر بيتكتب على الصلاة اللي إحنا في وقتها.
        var cur = currentPrayerKey(t, time);
        var prayer = cur || said;
        // تصنيف واحد بس: نفس النداء بيقول صلّى ولا لأ، ولا ده سؤال مواعيد/سجل/ترتيب
        var pre = (arg && arg.cls) ? arg.cls : null;
        var _txt = String((arg && arg.text)||'');
        var negText = qaNegated(_txt);
        if (negText) neg = true;
        var vquick = qaRegex(_txt);
        if (!pre && vquick && !qaRecordPhrase(_txt)){
          if (vquick.intent==='time_question')
            return qaAnswerAndPost(gid, m, uid, vquick, t, time).then(function(r){
              return {ok:true, answered:true, answer:r.answer, prayer:cur||''};
            }).catch(function(){ return {ok:true, answered:false, skipped:'question'} });
          return {ok:true, answered:false, skipped:'question'};
        }
        var pcls = pre ? Promise.resolve(pre) : aiIntent(_txt, cur);
        return pcls.then(function(ai){
          if (ai && ai.intent==='time_question')
            return qaAnswerAndPost(gid, m, uid, ai, t, time).then(function(r){
              return {ok:true, answered:true, answer:r.answer, prayer:cur||''};
            }).catch(function(){ return {ok:true, answered:false, skipped:'question'} });
          // البوابة نفسها اللي في ask: السؤال مش تسجيل، ولازم فعل تسجيل في أول الجملة.
          // عناصر الطابور القديمة (نصها فاضي) بتقع هنا كمان، فمش بتتحول لسطر سجل.
          if (qaIsQuestion(_txt) || !qaRecordPhrase(_txt)){
            // سؤال تأكيد («صليت الظهر ولا لأ») → الرد من السجل زي ask بالظبط
            if (qaIsQuestion(_txt))
              return (isStaff ? qaRecordStaff(gid, 'today', t, time) : qaRecordChild(gid, m, uid, 'today', t, time))
                .then(function(ans){ return qaPost(gid, m, uid, cur||'fajr', ans).then(function(del){
                  return {ok:true, answered:true, answer:ans, delivered:!!del};
                }) })
                .catch(function(){ return {ok:true, answered:false, skipped:'question'} });
            // مفيش سكوت: جملة فيها فعل تسجيل ومفهومتش → رد قصير
            if (qaHasRecVerb(_txt))
              return qaPost(gid, m, uid, cur||'fajr', QA_HINT_REC).then(function(del){
                return {ok:true, answered:true, answer:QA_HINT_REC, delivered:!!del};
              }).catch(function(){ return {ok:true, answered:false, skipped:'not-a-record'} });
            return {ok:true, answered:false, skipped:'not-a-record'};
          }
          // كلام عن يوم فات؟ التسجيل لليوم بس
          if (qaPastDay(_txt))
            return {ok:true, answered:false, skipped:'past-day'};
          // تناقض بـ«بس»: أول صلاة منفية → مفيش كتابة، وفيه رد (نفس فرع ask)
          var _vrList0 = qaPrayerList(_txt);
          var _vrFirst = _vrList0.length ? _vrList0[0] : '';
          if (_vrFirst && _vrFirst!==cur && qaNegForPrayer(_txt, _vrFirst) && /(?:^|\s)بس(?:\s|$)/.test(qaNorm(_txt))){
            var _cMsg = 'مش هسجل حاجة — إنت قلت ما صليتش '+prayerAr(_vrFirst)+'. سجل الصلاة اللي صليتها لوحدها.';
            return qaPost(gid, m, uid, cur||'fajr', _cMsg).then(function(del){
              return {ok:true, answered:true, answer:_cMsg, delivered:!!del};
            }).catch(function(){ return {ok:true, answered:false, skipped:'contradiction'} });
          }
          // الصلاة اللي في وقتها مذكورة؟ بتتسجل هي، والنفي بيتحسب من مقطعها
          var _vrList = qaPrayerList(_txt);
          var _vrState = '';
          if (cur && _vrList.indexOf(cur)>=0){
            said = cur;
            // نفس قاعدة ask (v252): اسم صلاة من غير فعل ماضٍ في مقطعه → مفيش سطر خالص
            _vrState = qaSegState(_txt, cur);
            if (!_vrState) return {ok:true, answered:false, skipped:'no-verb'};
            neg = (_vrState === 'neg');
          }
          // صلاة غير صلاة وقتها؟ مش بنسجلها على صلاة الوقت
          if (said && cur && said!==cur)
            return {ok:true, answered:false, skipped:'other-prayer'};
          // النفي في النص بيكسب: الموديل مايقلبش «ما صليتش» لـ«صلّى».
          // ولو النفي مربوط بمقطع صلاة الوقت نفسه (_vrNegCur) برضه النص هو اللي يحكم.
          // الموديل مايقلبش النص: لو مقطع صلاة الوقت فيه فعل/نفي صريح، النص هو اللي يحكم.
          // الموديل بيحكم بس لما الكلام مفيهوش اسم صلاة (الفعل لوحده هو التسجيل).
          if (ai && !negText && _vrState === ''){
            if (ai.intent==='not_prayed') neg = true;
            else if (ai.intent==='prayed') neg = false;
            else if (ai.prayed==='no') neg = true;
            else if (ai.prayed==='yes') neg = false;
          }
          // (v252) نفس حارس ask بالحرف: النص هو اللي يحكم على الصلاة اللي هتتكتب.
          // اسم صلاة من غير فعل ماضٍ → مفيش سطر، والموديل مايقدرش يقلب موجب لـmissed.
          if (String(_txt||'').trim()){
            var _vrFin = qaSegState(_txt, prayer);
            if (!_vrFin) return {ok:true, answered:false, skipped:'no-verb'};
            neg = (_vrFin === 'neg');
          }
          if (t._fb) return qaSay(gid,m,uid,prayer,QA_FALLBACK).then(function(r){ return {ok:false,answered:true,answer:r.answer,skipped:'timing-unavailable'} });
          var aDay = Object.assign({}, arg, {recDay: recDay});
          return voiceLog(m, gid, t, time, prayer, said, neg, aDay, cur, heard);
        });
      });
    });
  };
  function voiceLog(m, gid, t, time, prayer, said, neg, arg, cur, heard){
    if (!t || t._fb) return Promise.resolve(timingUnavailable());
    var uid = arg && arg.token;
    var parsed = arg && arg.parsedPrayer;
    var logDay = (arg && arg.recDay) || todayKey();
    if (!arg || !arg.recDay){
      var _vts = Number((arg && arg.at)||0);
      if (_vts>0 && (Date.now()-_vts) < 7*24*3600*1000){
        var _vd = new Date(_vts);
        logDay = cairoParts(_vd).day;
      }
    }
    // حارس أخير: مفيش كتابة في السجل من غير جملة تسجيل صريحة، ومفيش كتابة من سؤال.
    // أي مسار جديد يستدعي voiceLog بيعدّي من هنا.
    var _guardTxt = String((arg && arg.text)||'');
    if (!qaRecordPhrase(_guardTxt) || qaIsQuestion(_guardTxt))
      return Promise.resolve({ok:false, skipped:'not-a-record'});
    {
        // نفس قاعدة submitPrayer: مينفعش تسجل صلاة لسه ما جاءش وقتها
        if (logDay === todayKey() && t && t[prayer] && time < t[prayer])
          return {ok:false, notyet:true, error:'وقت '+prayerAr(prayer)+' لسه مجاش ('+t[prayer]+')'};
        var ref = db.collection('groups').doc(gid).collection('log').doc(uid+'_'+logDay+'_'+prayer);
        return ref.get().catch(function(){ return null }).then(function(d){
          // لو الوقت نفسه محدّد الصلاة (cur) مفيش أي سؤال — بنكتب على طول.
          // السؤال بيفضل بس لو إحنا مش في وقت صلاة معروف والكلام مفيهوش صلاة.
          if (!(d && d.exists) && !cur && !heard && !(arg && arg.confirm))
            return {ok:false, needConfirm:true, suggest:prayer, error:'مفيش صلاة واضحة في الكلام'};
          var row = (d && d.exists) ? d.data() : {uid:uid, childId:m.childId||'', name:m.name, groupId:gid,
            prayer:prayer, time:time, date:logDay, status:statusOf(time,t,prayer), createdAt:Date.now()};
          // النفي بيتفهم: «ما صليتش العشاء» معناها ما صلّاش، مش صلّى
          if (neg) row.status = 'missed';
          else if (row.status === 'missed') row.status = statusOf(time,t,prayer);
          // إعادة التسجيل بتستبدل (قاعدة هاني)، إلا لو الطلب keepAudio (مايك الشات)
          // عشان رسالة صوتية في المحادثة ماتكتبش فوق تسجيل السجل الأصلي
          if (arg && arg.keepAudio){
            if (!row.audio){ row.audio = arg.audio || ''; row.mime = arg.mime || row.mime || ''; }
          } else {
            row.audio = arg.audio || row.audio || '';
            row.mime = arg.mime || row.mime || '';
          }
          // في وضع keepAudio (مايك الشات) ما نكتبش فوق النص الأصلي لو موجود
          if (arg && arg.keepAudio){ if (!row.text) row.text = arg.text || ''; }
          else { row.text = arg.text || ''; }
          row.voicePrayer = parsed || '';
          row.updatedAt = Date.now();
          return ref.set(row, {merge:true}).then(function(){
            // لو الرسالة الصوتية هتتبعت في الشات، الرد الآلي بيطلع من رسالة الشات نفسها
            // عشان مايبقاش فيه ردّين على نفس التسجيل
            if (neg || (arg && arg.noBless)) return {ok:true, prayer:prayer, time:row.time, status:row.status, negated:neg};
            return blessPost(gid, m, prayer, uid, 0, false, arg && arg.text, !!(arg && arg.noAI)).then(function(){
              return {ok:true, prayer:prayer, time:row.time, status:row.status, negated:neg};
            });
          });
        });
    }
  }

  // إعدادات التفريغ (المفتاح) — الأعضاء بس يقرأوها، والإدارة بس تعدلها
  Cloud.transcribeCfg = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(){
      return db.collection('config').doc('transcribe').get().then(function(d){
        if (!d.exists) return {ok:false, error:'إعدادات التفريغ مش موجودة'};
        var c = d.data()||{};
        return {ok:true, key:String(c.key||''), model:String(c.model||'whisper-large-v3')};
      }).catch(function(e){ return {ok:false, error:String((e&&e.message)||'مش قادر أقرا إعدادات التفريغ')} });
    });
  };

  Cloud.cairoClock = function(d){ return cairoParts(d) };
  Cloud.cairoInstant = function(day,hm){
    var utc=Date.parse(day+'T'+hm+':00Z'), guess=utc;
    if(!Number.isFinite(utc)) return null;
    for(var i=0;i<4;i++){
      var actual=cairoParts(new Date(guess)), diff=utc-Date.parse(actual.day+'T'+actual.hm+':00Z');
      if(!diff) return guess;
      guess+=diff;
    }
    return null;
  };
  Cloud.prayerCalendar = function(arg){
    var month=String((arg&&arg.month)||'');
    if(!/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month)) return Promise.resolve(timingUnavailable());
    return esaMonth(month);
  };
  Cloud.prayerTimes = function(){
    var day=todayKey(), next=nextCairoDay(day,1);
    return Promise.all([esaDay(day),esaDay(next)]).then(function(parts){
      var out=parts[0]; out.now=nowHM(); if(parts[1].ok) out.tomorrow=parts[1].times; return out;
    });
  };
  function tomorrowTimes(){ return esaDay(nextCairoDay(todayKey(),1)).then(function(r){return r.ok?r.times:null}) }

  /* ---------- الغرف ---------- */
  function cleanReply(rp){
    if (!rp || (!rp.id && !rp.text)) return null;
    return {id:String(rp.id||'').slice(0,80), name:String(rp.name||'').slice(0,40),
            text:String(rp.text||'').slice(0,140), kind:String(rp.kind||'text').slice(0,10)};
  }
  // ترجمة أخطاء فايربيز من غير ما نضيّع الكود
  function fbErr(e){
    var code = String((e && (e.code || e.message)) || e || '');
    if (code.indexOf('permission-denied') > -1 || code.indexOf('insufficient') > -1) return 'permission: السيرفر رفض العملية (permission-denied)';
    if (code.indexOf('unavailable') > -1) return 'unavailable: النت أو السيرفر مش متاح دلوقتي';
    if (code.indexOf('failed-precondition') > -1) return 'failed-precondition: العملية محتاجة خطوة قبلها (فهرس/ترتيب)';
    if (code.indexOf('unauthenticated') > -1) return 'unauthenticated: الجلسة خلصت';
    return code || 'خطأ غير معروف';
  }

  function gidFor(m, arg){
    // المشرف/المدير مش دايمًا معاه groupId واحد — بناخد أول مجموعة من مجموعاته
    var gid = (arg && arg.groupId) || m.groupId || (((m.groupIds||[])[0]) || '');
    // المالك/المدير من غير مجموعات: مفيش throw في وش المستخدم — بنرجّع فاضي والذي بينادي يقرر
    if (!gid){
      if (isAdminRole(m.role)) return '';
      throw new Error('مفيش مجموعة محددة');
    }
    if (m.role==='child' && gid !== m.groupId) throw new Error('مش مسموح');
    if (m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)<0) throw new Error('المجموعة دي مش تحت إشرافك');
    return gid;
  }

  function verifiedMonitorReply(docId,r){
    return /^monitor_[A-Za-z0-9]{20}$/.test(docId) && r.monitorVerified===true && r.role==='monitor' &&
      r.name==='المراقب' && r.uid && r.uid!=='app' && r.kind==='text' && typeof r.replyTo==='string' &&
      /^[^/]{1,200}$/.test(r.replyTo) && !!r.createdAt;
  }
  function replyPresentation(docId,r){
    return verifiedMonitorReply(docId,r) ? {id:r.replyTo,name:'رد على رسالة',text:'',kind:'text'} : (r.reply||null);
  }
  var KIDS_PAGE = 50;

  var CHAT_PAGE = 30;
  Cloud.chatList = function(arg){
    var uid = arg && arg.token;
    var before = (arg && arg.before) || 0;
    var after = (arg && arg.after) || 0;
    var lite = !!(arg && arg.lite);   // من غير ميديا: الميديا بتتجاب لما الرسالة تتفتح
    return requireMember(uid).then(function(m){
      var _cg = gidFor(m,arg);
      if (!_cg) return {ok:false, error:'no-group', messages:[]};
      var col = db.collection('groups').doc(_cg).collection('chat');
      var q = col.orderBy('ts');
      var last = 0;
      if (after){
        // الجديد بس بعد آخر رسالة محفوظة على الجهاز
        q = q.where('ts','>',after).limit(50);
        last = 0;
      } else {
        if (before) q = q.endBefore(before);
        q = q.limitToLast(CHAT_PAGE);
      }
      return q.get()
        .then(function(snap){
          var list=[];
          snap.forEach(function(d){ var r=d.data();
            if (r.dm) return; // رسايل المحادثات المباشرة (نسخ قديمة) متظهرش في غرفة المجموعة
            var hasM = !!r.media;
            list.push({id:d.id, name:r.name, text:r.text, time:r.time, ts:r.ts||0, bot:!!r.bot, kind:r.kind||'text',
                       media:(lite?'':(r.media||'')), hasMedia:(lite?hasM:false), dur:r.dur||'', fname:r.fname||'',
                       uid:r.uid||'', seen:r.seen||[], monitorVerified:!!verifiedMonitorReply(d.id,r), reply:replyPresentation(d.id,r), fwd:r.fwd||null, to:r.to||'', prayer:r.prayer||''}) });
          if (list.length) last = list[list.length-1].ts||0;
          // v254: آخر ts شافه الجهاز في الغرفة — الشات بيستخدمه عشان ما يعملش
          // رسالة ts بتاعها ورا آخر رسالة (كانت بتضيع من المزامنة التزايدية)
          // v254b: سقف ساعة — ts مزوّر أو ساعة جهاز قدّام مايرفعش آخر ts للكل
          try{ if (last && last > _lastChatTs && last <= Date.now()+3600000) _lastChatTs = last; }catch(e){}
          return {ok:true, messages:list, more:list.length===CHAT_PAGE, last:last};
        });
    });
  };
  // ميديا رسالة واحدة، وقت ما تتفتح بس
  Cloud.chatMedia = function(arg){
    var uid = arg && arg.token, id = String((arg&&arg.id)||'');
    if (!id) return Promise.resolve({ok:false, error:'مفيش رسالة'});
    return requireMember(uid).then(function(m){
      var gid = gidFor(m, arg);
      if (!gid) return {ok:false, error:'no-group'};
      return db.collection('groups').doc(gid).collection('chat').doc(id).get().then(function(d){
        if (!d || !d.exists) return {ok:false, error:'الرسالة مش موجودة'};
        var r = d.data()||{};
        return {ok:true, media:String(r.media||''), fname:String(r.fname||''), dur:String(r.dur||''), kind:String(r.kind||'text')};
      });
    }).catch(function(e){ return {ok:false, error:String((e&&e.message)||'مش قادر أجيب الملف')} });
  };
  /* ---------- مكالمة صوتية بين اتنين (WebRTC + إشارات في Firestore) ---------- */
  function callStaff(uid){
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('المكالمات للإدارة والمشرفين بس');
      return m;
    });
  }
  function myCall(id, uid){
    var ref = db.collection('calls').doc(String(id||''));
    return ref.get().then(function(d){
      if (!d.exists) throw new Error('المكالمة انتهت');
      var x = d.data()||{};
      if (x.from!==uid && x.to!==uid) throw new Error('مش مسموح');
      return {ref:ref, d:x};
    });
  }
  Cloud.callStart = function(arg){
    var uid = arg && arg.token, to = String((arg&&arg.to)||'');
    return callStaff(uid).then(function(m){
      if (!to || to===uid) return {ok:false, error:'مفيش حد محدد'};
      var offer = arg && arg.offer;
      if (!offer || !offer.sdp) return {ok:false, error:'مفيش عرض اتصال'};
      return db.collection('calls').add({from:uid, fromName:nm(m.name), to:to, toName:String((arg&&arg.toName)||'').slice(0,40),
        status:'ringing', offer:{type:String(offer.type||'offer'), sdp:String(offer.sdp)}, createdAt:Date.now()})
        .then(function(ref){ return {ok:true, id:ref.id} });
    });
  };
  Cloud.callIncoming = function(arg){
    var uid = arg && arg.token;
    return callStaff(uid).then(function(){
      return db.collection('calls').where('to','==',uid).where('status','==','ringing').limit(3).get().then(function(q){
        var best=null; q.forEach(function(d){ var x=d.data()||{}; if (Date.now()-(x.createdAt||0) < 60000 && (!best || x.createdAt>best.createdAt)) best={id:d.id, fromName:x.fromName||'', from:x.from, offer:x.offer, createdAt:x.createdAt} });
        return {ok:true, call:best};
      });
    });
  };
  Cloud.callGet = function(arg){
    var uid = arg && arg.token;
    return callStaff(uid).then(function(){ return myCall(arg.id, uid) }).then(function(r){
      return {ok:true, status:r.d.status||'', answer:r.d.answer||null};
    }).catch(function(e){ return {ok:false, gone:true, error:(e&&e.message)||'المكالمة انتهت'} });
  };
  Cloud.callAnswer = function(arg){
    var uid = arg && arg.token;
    return callStaff(uid).then(function(){ return myCall(arg.id, uid) }).then(function(r){
      if (r.d.to!==uid) throw new Error('مش مسموح');
      var a = arg.answer||{};
      return r.ref.update({status:'accepted', answer:{type:String(a.type||'answer'), sdp:String(a.sdp||'')}}).then(function(){ return {ok:true} });
    });
  };
  Cloud.callSetStatus = function(arg){
    var uid = arg && arg.token, st = String((arg&&arg.status)||'');
    if (['declined','ended'].indexOf(st)<0) return Promise.resolve({ok:false, error:'حالة غلط'});
    return callStaff(uid).then(function(){ return myCall(arg.id, uid) }).then(function(r){
      return r.ref.update({status:st}).then(function(){ return {ok:true} });
    }).catch(function(e){ return {ok:false, error:(e&&e.message)||''} });
  };
  Cloud.callCand = function(arg){
    var uid = arg && arg.token;
    return callStaff(uid).then(function(){ return myCall(arg.id, uid) }).then(function(r){
      return r.ref.collection('cand').add({from:uid, c:String(arg.c||'').slice(0,2000), ts:Date.now()}).then(function(){ return {ok:true} });
    });
  };
  Cloud.callCands = function(arg){
    var uid = arg && arg.token;
    return callStaff(uid).then(function(){ return myCall(arg.id, uid) }).then(function(r){
      return r.ref.collection('cand').orderBy('ts').get().then(function(q){
        var a=[]; q.forEach(function(d){ var x=d.data()||{}; if (x.from!==uid) a.push({id:d.id, c:x.c}) });
        return {ok:true, list:a};
      });
    }).catch(function(e){ return {ok:false, list:[], error:(e&&e.message)||''} });
  };
  Cloud.callCleanup = function(arg){
    var uid = arg && arg.token;
    return callStaff(uid).then(function(){ return myCall(arg.id, uid) }).then(function(r){
      return r.ref.collection('cand').get().then(function(q){
        var jobs=[]; q.forEach(function(d){ jobs.push(r.ref.collection('cand').doc(d.id).delete().catch(function(){})) });
        return Promise.all(jobs);
      }).then(function(){ return r.ref.delete() }).then(function(){ return {ok:true} });
    }).catch(function(e){ return {ok:false, error:fbErr(e)} });
  };

  Cloud.adhanToday = function(arg){
    return requireMember(arg && arg.token).then(function(){ return esaDay(todayKey()) });
  };
  Cloud.adhanDay = function(arg){
    var ds=String((arg&&arg.date)||'');
    return requireMember(arg && arg.token).then(function(){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(ds)) return timingUnavailable();
      return esaDay(ds);
    });
  };
  // v254: آخر ts بعتناه من الجهاز ده — عشان الساعة اللي ورا ما تعملش رسايل مش هتظهر
  var _lastChatTs = 0;
  Cloud.chatSend = function(arg){
    var uid = arg && arg.token;
    var kind = String((arg&&arg.kind)||'text');
    var txt = String((arg&&arg.text)||'').trim().slice(0,300);
    var media = String((arg&&arg.media)||'');
    if (['text','sticker','image','voice','file'].indexOf(kind) < 0) kind='text';
    if (kind==='text' && !txt) return Promise.resolve({ok:false, error:'الرسالة فاضية'});
    if (media && media.length >= 800000) return Promise.resolve({ok:false, error:'الملف كبير — جرّب حاجة أصغر'});
    if (txt && hasLink(txt)) return Promise.resolve({ok:false, error:'ممنوع تبعت روابط في الغرفة'});
    return requireMember(uid).then(function(m){
      // v254: ts من ساعة الجهاز. جهاز ساعته ورا آخر رسالة في الغرفة بيعمل رسايل
      // مش هتظهر في المزامنة التزايدية (after). فبنخلي ts دايمًا بعد آخر ts معروف.
      var _tsNow = Date.now();
      if (_lastChatTs && _tsNow <= _lastChatTs) _tsNow = _lastChatTs + 1;
      _lastChatTs = _tsNow;
      var d = {name:chatSenderName(m), text:txt, time:nowHM(), ts:_tsNow, uid:uid, role:m.role, kind:kind, seen:[]};
      if (kind==='text' && firebase.firestore.FieldValue && firebase.firestore.FieldValue.serverTimestamp) d.discoverAt=firebase.firestore.FieldValue.serverTimestamp();
      var rp = cleanReply(arg && arg.reply); if (rp) d.reply = rp;
      if (arg && arg.fwd) { var _f=arg.fwd, _o={}; if (_f.n) _o.n=String(_f.n).slice(0,40); if (_f.g) _o.g=String(_f.g).slice(0,40); if (_o.n || _o.g) d.fwd=_o; }
      if (arg && arg.to) d.to = String(arg.to).slice(0,80);
      if (arg && arg.prayer && ['fajr','dhuhr','asr','maghrib','isha'].indexOf(String(arg.prayer))>=0) d.prayer = String(arg.prayer);
      if (media) d.media = media;
      if (arg && arg.dur) d.dur = String(arg.dur).slice(0,6);
      if (arg && arg.fname) d.fname = String(arg.fname).slice(0,60);
      var gid2 = gidFor(m,arg);
      if (!gid2) return {ok:false, error:'no-group'};
      var noBless = !!(arg && arg.noBless);
      return db.collection('groups').doc(gid2).collection('chat').add(d).then(function(ref){
        var id = (ref && ref.id) || '';
        // v267: رسالة الطفل بتتفحص على قواعد المدير — الرد بيتكتب من الوركر (سكوت لو مفيش قاعدة)
        if (id && m.role==='child' && kind==='text' && !d.prayer) { try{ Cloud.childRulePing(gid2, id) }catch(e){} }
        // الصوت بيمشي للمراقب، فهو اللي بيرد — فمفيش كارت بركة تاني على نفس الرسالة
        if (d.prayer && !noBless) return blessPost(gid2, m, d.prayer, uid, 0, true).then(function(){ return {ok:true, id:id} });
        return {ok:true, id:id};
      });
    });
  };

  /* v267: بعد رسالة الطفل، الوركر بيطابق قواعد المدير المحفوظة ويرد لو فيه قاعدة.
     النداء مش بيوقف الشات: لو فشل أو مفيش شبكة، الرسالة بتبقى زي ما هي ومفيش رد. */
  Cloud.childRulePing = function(gid, messageId){
    try{
      var ep = (typeof window!=='undefined' && window.SHEET_SETTINGS_ENDPOINT) || '';
      if (!/^https:\/\/[^\s?#]+$/.test(String(ep||''))) return;
      if (!gid || !messageId) return;
      var u = auth.currentUser;
      if (!u || typeof u.getIdToken!=='function') return;
      u.getIdToken().then(function(tk){
        return fetch(String(ep)+'/childReply',{method:'POST',credentials:'omit',redirect:'error',
          headers:{'Content-Type':'application/json','Authorization':'Bearer '+tk},
          body:JSON.stringify({data:{groupId:String(gid),messageId:String(messageId)}})});
      }).catch(function(){ return null });
    }catch(e){}
  };

  // إعلان المشرف للأطفال — القواعد بتسمح للمشرف صاحب المجموعة بس بالكتابة.
  Cloud.announcementGet = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      var gid = gidFor(m, arg);
      if (!gid) return {ok:false, error:'no-group'};
      return db.collection('groups').doc(gid).collection('announcements').doc('current').get().then(function(d){
        var v = d.exists ? (d.data()||{}) : null;
        return {ok:true, text:(v && v.active!==false && v.text) ? String(v.text) : '', by:(v&&v.by)||'', updatedAt:(v&&v.updatedAt)||0};
      });
    }).catch(function(){ return {ok:false, error:'unavailable'} });
  };

  Cloud.announcementSet = function(arg){
    var uid = arg && arg.token, text = String((arg&&arg.text)||'').trim();
    if (!text) return Promise.resolve({ok:false, error:'الإعلان فاضي'});
    if (text.length > 500) return Promise.resolve({ok:false, error:'الإعلان أطول من ٥٠٠ حرف'});
    if (hasLink(text)) return Promise.resolve({ok:false, error:'ممنوع روابط في الإعلان'});
    return requireMember(uid).then(function(m){
      if (m.role !== 'supervisor') return {ok:false, error:'الإعلان للمشرف بس'};
      var gid = gidFor(m, arg);
      if (!gid || (m.groupIds||[]).indexOf(gid) < 0) return {ok:false, error:'no-group'};
      var ref = db.collection('groups').doc(gid).collection('announcements').doc('current');
      return ref.get().then(function(d){
        var now = Date.now();
        if (d.exists) return ref.update({text:text, updatedAt:now, active:true}).then(function(){ return {ok:true} });
        return ref.set({text:text, by:uid, createdAt:now, updatedAt:now, active:true}).then(function(){ return {ok:true} });
      });
    }).catch(function(){ return {ok:false, error:'unavailable'} });
  };

  Cloud.announcementClear = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role !== 'supervisor') return {ok:false, error:'الإعلان للمشرف بس'};
      var gid = gidFor(m, arg);
      if (!gid || (m.groupIds||[]).indexOf(gid) < 0) return {ok:false, error:'no-group'};
      return db.collection('groups').doc(gid).collection('announcements').doc('current').delete().then(function(){ return {ok:true} });
    }).catch(function(){ return {ok:false, error:'unavailable'} });
  };

  // معايير الشيت: المشرف بيكتب نص معاييره، والتحويل لملف إعدادات بيحصل في Worker
  // بمفتاح Gemini (المشرف بس هو اللي بيتبعت للموديل). التحقق النهائي هنا قبل أي كتابة،
  // والفهم نفسه بيحصل محلي في sheet-settings.js — من غير شبكة ولا موديل.
  function sheetEngine(){
    return (typeof globalThis !== 'undefined' && globalThis.SHEET_SETTINGS) || null;
  }

  function settingsDoc(gid){
    return db.collection('groups').doc(gid).collection('sheetSettings').doc('active');
  }

  Cloud.sheetSettingsGet = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      var gid = gidFor(m, arg);
      if (!gid) return {ok:false, error:'no-group'};
      return settingsDoc(gid).get().then(function(d){
        if (!d.exists) return {ok:true, settings:null, sourceText:'', updatedAt:0};
        var v = d.data() || {};
        var E = sheetEngine();
        if (E) {
          var chk = E.validate(v);
          if (!chk.ok) return {ok:false, error:'settings-invalid', errors:chk.errors};
          return {ok:true, settings:chk.settings, sourceText:String(v.sourceText||''), updatedAt:v.updatedAt||0};
        }
        return {ok:true, settings:v, sourceText:String(v.sourceText||''), updatedAt:v.updatedAt||0};
      });
    }).catch(function(){ return {ok:false, error:'unavailable'} });
  };

  Cloud.sheetSettingsSet = function(arg){
    var uid = arg && arg.token;
    var sourceText = String((arg && arg.sourceText) || '').trim();
    var E = sheetEngine();
    if (!E) return Promise.resolve({ok:false, error:'unavailable'});
    var chk = E.validate(arg && arg.settings);
    if (!chk.ok) return Promise.resolve({ok:false, error:'إعدادات الشيت مش مظبوطة', errors:chk.errors});
    if (!sourceText) return Promise.resolve({ok:false, error:'اكتب معايير الشيت الأول'});
    if (sourceText.length > 2000) return Promise.resolve({ok:false, error:'معايير الشيت أطول من ٢٠٠٠ حرف'});
    if (hasLink(sourceText)) return Promise.resolve({ok:false, error:'ممنوع روابط في معايير الشيت'});
    return requireMember(uid).then(function(m){
      if (m.role !== 'supervisor') return {ok:false, error:'معايير الشيت للمشرف بس'};
      var gid = gidFor(m, arg);
      if (!gid || (m.groupIds||[]).indexOf(gid) < 0) return {ok:false, error:'no-group'};
      var s = chk.settings;
      var data = {
        version: 1,
        prayers: E.PRAYER_KEYS.map(function(k){
          return {key:k, label:s.prayers[k].label, synonyms:s.prayers[k].synonyms};
        }),
        doneWords: s.doneWords,
        lateWords: s.lateWords,
        excusedWords: s.excusedWords,
        rules: {requirePrayerName: !!s.rules.requirePrayerName, allowFuture: !!s.rules.allowFuture},
        sourceText: sourceText,
        by: uid,
        updatedAt: Date.now()
      };
      return settingsDoc(gid).set(data).then(function(){ return {ok:true} });
    }).catch(function(){ return {ok:false, error:'unavailable'} });
  };

  Cloud.chatSeen = function(arg){
    var uid = arg && arg.token, ids = (arg&&arg.ids)||[];
    if (!ids.length) return Promise.resolve({ok:true});
    return requireMember(uid).then(function(m){
      var _cg = gidFor(m,arg);
      if (!_cg) return {ok:false, error:'no-group', messages:[]};
      var col = db.collection('groups').doc(_cg).collection('chat');
      return Promise.all(ids.slice(0,30).map(function(id){
        return col.doc(id).update({seen: firebase.firestore.FieldValue.arrayUnion(uid)}).catch(function(){});
      })).then(function(){ return {ok:true} });
    });
  };
  Cloud.chatDelete = function(arg){
    var uid = arg && arg.token, id = arg && arg.id;
    return requireMember(uid).then(function(m){
      var gid = gidFor(m,arg);
      if (!gid) return {ok:false, error:'no-group'};
      var ref = db.collection('groups').doc(gid).collection('chat').doc(id);
      // الحذف على مستند مش موجود بيرجع نجاح من غير ما يمسح حاجة — فبنتأكد الأول
      return ref.get().then(function(snap){
        if (!snap.exists) return {ok:false, error:'الرسالة مش موجودة في الجروب ده'};
        var mineMsg = String(((snap.data()||{}).uid)||'') === String(uid);
        if (m.role==='child' && !mineMsg) throw new Error('مش مسموح');
        return ref.delete().then(function(){ return {ok:true} });
      });
    });
  };

  /* ---------- المحادثات المباشرة (شخص لشخص) — مجموعة منفصلة ومقفولة ---------- */
  function dmPair(a,b){
    a=String(a||''); b=String(b||'');
    if (!a || !b || a===b) return '';
    return (a<b) ? (a+'__'+b) : (b+'__'+a);
  }
  // بنكتب مستند الأب على طول بـmerge من غير ما نقراه الأول:
  // القراءة كانت بتترفض لو المستند لسه مش موجود، فيفضل المحادثة مقفولة.
  function dmEnsure(uid, peer, pair){
    var ref = db.collection('dms').doc(pair);
    return ref.set({members:[uid,peer].sort(), createdAt:Date.now()}, {merge:true})
      .then(function(){ return true }).catch(function(){ return false });
  }
  Cloud.dmList = function(arg){
    var peer = String((arg&&arg.peer)||'');
    // الهوية بناخدها من جلسة فايربيز نفسها مش من توكن مخزّن،
    // عشان اسم المحادثة يبقى فيه نفس الـuid اللي القواعد بتشوفه.
    return signedIn().then(function(u){ var uid = u && u.uid;
    return requireMember(uid).then(function(m){
      var pair = dmPair(uid, peer);
      if (!pair) throw new Error('مفيش شخص');
      return dmEnsure(uid, peer, pair).then(function(made){
        if (!made) return {ok:false, error:'مش قادر أفتح المحادثة — النت أو صلاحية الحساب', messages:[], peer:peer};
        return db.collection('dms').doc(pair).collection('msgs').orderBy('ts').limitToLast(60).get()
          .then(function(snap){
            var list=[];
            snap.forEach(function(d){ var r=d.data();
              list.push({id:d.id, name:r.name||'', text:r.text||'', time:r.time||'', ts:r.ts||0, uid:r.uid||'',
                         kind:r.kind||'text', media:r.media||'', dur:r.dur||'', fname:r.fname||'', reply:r.reply||null, fwd:r.fwd||null, seen:r.seen||[]}) });
            return {ok:true, messages:list, peer:peer};
          });
      });
    });
    });
  };
  // عدد الرسايل اللي لسه متقريتش في غرفة المجموعة، مقسومة على الصلوات
  Cloud.roomUnread = function(arg){
    var uid = arg && arg.token, gid = String((arg&&arg.groupId)||'');
    return requireMember(uid).then(function(m){
      if (!gid) gid = (m.role==='child') ? (m.groupId||'') : ((m.groupIds||[])[0]||'');
      if (!gid) return {ok:false, error:'no-group', rooms:{}, total:0};
      return db.collection('groups').doc(gid).collection('chat').orderBy('ts').limitToLast(120).get()
        .then(function(q){
          var rooms={}, total=0;
          q.forEach(function(d){ var r=d.data()||{};
            if (r.uid===uid || r.uid==='app') return;
            if ((r.seen||[]).indexOf(uid)>-1) return;
            var k = String(r.prayer||'') || 'other';
            rooms[k] = (rooms[k]||0)+1; total++;
          });
          return {ok:true, rooms:rooms, total:total};
        });
    }).catch(function(){ return {ok:false, rooms:{}, total:0} });
  };
  // عدد رسايل المحادثات المباشرة اللي لسه متقريتش (للجرس والوارد)
  Cloud.dmUnread = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      return db.collection('dms').where('members','array-contains',uid).limit(20).get().then(function(q){
        var pairs=[]; q.forEach(function(d){ pairs.push({id:d.id, data:d.data()||{}}) });
        return Promise.all(pairs.map(function(p){
          return db.collection('dms').doc(p.id).collection('msgs').orderBy('ts').limitToLast(40).get().then(function(snap){
            var n=0, last=null;
            snap.forEach(function(d){ var r=d.data()||{};
              if (r.uid===uid) return;
              last = r;
              if ((r.seen||[]).indexOf(uid)<0) n++;
            });
            if (!last) return null;
            var peer = (p.data.members||[]).filter(function(x){ return x!==uid })[0] || '';
            return {peer:peer, name:nm(last.name||''), text:String(last.text||'').slice(0,80),
                    ts:last.ts||0, count:n, kind:last.kind||'text'};
          }).catch(function(){ return null });
        })).then(function(rows){
          var out = rows.filter(function(x){ return !!x && x.count>0 });
          out.sort(function(a,b){ return (b.ts||0)-(a.ts||0) });
          var total=0; out.forEach(function(x){ total+=x.count });
          return {ok:true, total:total, threads:out};
        });
      });
    }).catch(function(e){ return {ok:false, total:0, threads:[], error:(e&&e.message)||''} });
  };
  Cloud.dmSend = function(arg){
    var peer = String((arg&&arg.peer)||'');
    var kind = String((arg&&arg.kind)||'text');
    var txt = String((arg&&arg.text)||'').trim().slice(0,300);
    var media = String((arg&&arg.media)||'');
    if (['text','sticker','image','voice','file'].indexOf(kind)<0) kind='text';
    if (kind==='text' && !txt) return Promise.resolve({ok:false, error:'الرسالة فاضية'});
    if (media && media.length>=800000) return Promise.resolve({ok:false, error:'الملف كبير — جرّب حاجة أصغر'});
    if (txt && hasLink(txt)) return Promise.resolve({ok:false, error:'ممنوع تبعت روابط'});
    return signedIn().then(function(u){ var uid = u && u.uid;
    return requireMember(uid).then(function(m){
      var pair = dmPair(uid, peer);
      if (!pair) throw new Error('مفيش شخص');
      return dmEnsure(uid, peer, pair).then(function(made){
        if (!made) return {ok:false, error:'مش قادر أفتح المحادثة — النت أو صلاحية الحساب'};
        var d = {name:chatSenderName(m), text:txt, time:nowHM(), ts:Date.now(), uid:uid, role:m.role, kind:kind, seen:[]};
        var rp = cleanReply(arg && arg.reply); if (rp) d.reply = rp;
      if (arg && arg.fwd) { var _f=arg.fwd, _o={}; if (_f.n) _o.n=String(_f.n).slice(0,40); if (_f.g) _o.g=String(_f.g).slice(0,40); if (_o.n || _o.g) d.fwd=_o; }
        if (media) d.media = media;
        if (arg && arg.dur) d.dur = String(arg.dur).slice(0,6);
        if (arg && arg.fname) d.fname = String(arg.fname).slice(0,60);
        return db.collection('dms').doc(pair).collection('msgs').add(d).then(function(){
          return db.collection('inbox').doc(peer).collection('items').add({
            from:uid, fromName:chatSenderName(m), text:(txt||'رسالة').slice(0,80), ts:Date.now(), kind:'dm', pair:pair
          }).catch(function(){ return true });
        }).then(function(){ return {ok:true} });
      });
    });
    });
  };
  // المحادثات المباشرة: تعليم مقروء + مسح (المسح للمالك والمديرين، زي القواعد)
  Cloud.dmSeen = function(arg){
    var peer = String((arg&&arg.peer)||''), ids = (arg&&arg.ids)||[];
    if (!ids.length) return Promise.resolve({ok:true});
    return signedIn().then(function(u){
      var uid = u && u.uid;
      return requireMember(uid).then(function(){
        var pair = dmPair(uid, peer);
        if (!pair) throw new Error('مفيش شخص');
        var col = db.collection('dms').doc(pair).collection('msgs');
        return Promise.all(ids.slice(0,30).map(function(id){
          return col.doc(id).update({seen: firebase.firestore.FieldValue.arrayUnion(uid)}).catch(function(){});
        })).then(function(){ return {ok:true} });
      });
    });
  };
  Cloud.dmDelete = function(arg){
    var peer = String((arg&&arg.peer)||''), id = (arg&&arg.id)||'';
    return signedIn().then(function(u){
      var uid = u && u.uid;
      return requireMember(uid).then(function(m){
        var pair = dmPair(uid, peer);
        if (!pair || !id) throw new Error('مفيش رسالة');
        var ref = db.collection('dms').doc(pair).collection('msgs').doc(String(id));
        // صاحب الرسالة يقدر يمسح رسالته هو، غير كده المالك والمديرين بس
        var adminDel = isAdminRole(m.role);
        // الحذف على مستند مش موجود بيرجع نجاح — فبنتأكد الأول
        return ref.get().then(function(snap){
          if (!snap.exists) return {ok:false, error:'الرسالة مش موجودة في المحادثة دي'};
          var mineMsg = String(((snap.data()||{}).uid)||'') === String(uid);
          if (!adminDel && !mineMsg) throw new Error('مسح رسايل المحادثات للمالك والمديرين بس');
          return ref.delete().then(function(){ return {ok:true} });
        });
      });
    });
  };
  // وارد المحادثات المباشرة: كل واحد بيقرا الوارد بتاعه هو بس
  Cloud.inboxPull = function(arg){
    return signedIn().then(function(u){ var uid = u && u.uid;
    return requireMember(uid).then(function(){
      return db.collection('inbox').doc(uid).collection('items').orderBy('ts','desc').limit(30).get()
        .then(function(q){
          var a=[];
          q.forEach(function(d){ var r=d.data();
            a.push({id:d.id, from:r.from||'', fromName:r.fromName||'', text:r.text||'', ts:r.ts||0, kind:r.kind||'dm'}) });
          return {ok:true, items:a};
        });
    }).catch(function(e){ return {ok:false, error:fbErr(e), items:[]} });
    });
  };

  /* ---------- غرفة المشرفين لكل مجموعة ---------- */
  Cloud.supChatList = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId;
    return requireMember(uid).then(function(m){
      if (!(isAdminRole(m.role) || (m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1)))
        throw new Error('المجموعة دي مش تحت إشرافك');
      return db.collection('groups').doc(gid).collection('supchat').orderBy('ts').limitToLast(30).get()
        .then(function(q){
          var list=[];
          q.forEach(function(d){ var r=d.data(); list.push({id:d.id, name:r.name, text:r.text, time:r.time, bot:!!r.bot, kind:r.kind||'text', media:r.media||'', dur:r.dur||'', uid:r.uid||'', seen:r.seen||[], monitorVerified:!!verifiedMonitorReply(d.id,r), reply:replyPresentation(d.id,r), fwd:r.fwd||null, to:r.to||''}) });
          return {ok:true, messages:list};
        });
    });
  };
  Cloud.supChatSend = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId;
    var kind = String((arg&&arg.kind)||'text');
    var txt = String((arg&&arg.text)||'').trim().slice(0,300);
    var media = String((arg&&arg.media)||'');
    if (['text','sticker','image','voice','file'].indexOf(kind) < 0) kind='text';
    if (kind==='text' && !txt) return Promise.resolve({ok:false, error:'الرسالة فاضية'});
    if (media && media.length >= 800000) return Promise.resolve({ok:false, error:'الملف كبير — جرّب حاجة أصغر'});
    if (txt && hasLink(txt)) return Promise.resolve({ok:false, error:'ممنوع تبعت روابط في الغرفة'});
    return requireMember(uid).then(function(m){
      if (!(isAdminRole(m.role) || (m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1)))
        throw new Error('المجموعة دي مش تحت إشرافك');
      // (v254f) مفيش كتابة باسم المراقب من العميل: أي عميل يقدر يكتب uid:'app'،
      // فالرسالة دي بقت محلية على جهاز اللي طلب (supNote في app.html) ومش بتتخزن.
      if (arg && arg.bot === true) return Promise.resolve({ok:false, error:'رسالة المراقب محلية — مش بتتبعت للسيرفر'});
      var d = {name:chatSenderName(m), text:txt, time:nowHM(), ts:Date.now(), uid:uid, role:m.role, kind:kind, seen:[]};
      if (kind==='text' && firebase.firestore.FieldValue && firebase.firestore.FieldValue.serverTimestamp) d.discoverAt=firebase.firestore.FieldValue.serverTimestamp();
      var rp = cleanReply(arg && arg.reply); if (rp) d.reply = rp;
      if (arg && arg.fwd) { var _f=arg.fwd, _o={}; if (_f.n) _o.n=String(_f.n).slice(0,40); if (_f.g) _o.g=String(_f.g).slice(0,40); if (_o.n || _o.g) d.fwd=_o; }
      if (arg && arg.to) d.to = String(arg.to).slice(0,80);
      if (media) d.media = media;
      if (arg && arg.dur) d.dur = String(arg.dur).slice(0,6);
      if (arg && arg.fname) d.fname = String(arg.fname).slice(0,60);
      return db.collection('groups').doc(gid).collection('supchat').add(d).then(function(){ return {ok:true} });
    });
  };
  Cloud.supChatSeen = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId, ids = (arg&&arg.ids)||[];
    if (!ids.length) return Promise.resolve({ok:true});
    return requireMember(uid).then(function(m){
      if (!(isAdminRole(m.role) || (m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1))) throw new Error('مش مسموح');
      var col = db.collection('groups').doc(gid).collection('supchat');
      return Promise.all(ids.slice(0,30).map(function(id){
        return col.doc(id).update({seen: firebase.firestore.FieldValue.arrayUnion(uid)}).catch(function(){});
      })).then(function(){ return {ok:true} });
    });
  };
  Cloud.supChatDelete = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId, id = arg && arg.id;
    return requireMember(uid).then(function(m){
      if (!(isAdminRole(m.role) || m.role==='supervisor')) throw new Error('مش مسموح');
      return db.collection('groups').doc(gid).collection('supchat').doc(id).delete()
        .then(function(){ return {ok:true} });
    });
  };

  /* ---------- نسخة السجل / الغياب من غرفة المشرفين (v254) ----------
     المراقب في غرفة المشرفين: المشرف بيطلب نسخة، والسيرفر بيتأكد من صلاحيته على
     المجموعة دي تحديدًا (كل طلب) ويرجّع بيانات المجموعة دي بس. الملف بيتعمل على
     جهاز اللي طلب — مفيش نسخة بتتبعت لحد تاني ومفيش بيانات بتتحفظ في الشات. */
  var SUP_FMT = ['csv','txt'];
  var SUP_KIND = ['log','absence'];
  function supCsv(rows){
    // (v254f) حماية CSV: أي قيمة جاية من المستخدم تفضل نص في إكسل/شيتس.
    // بنشيل المسافات ومحارف التحكم اللي في الأول (بما فيها NBSP وzero-width) قبل الفحص،
    // وبنعتبر أي بداية بتتشبه بصيغة صيغةً محتملة — بما فيها الأشكال الكاملة والشرطات البديلة.
    // الأسماء العربية والأرقام العادية (زي 05:10) مابتتغيّرش.
    var CSV_HEAD = /^[=+\-@\uFF1D\uFF0B\uFF0D\uFF20\u2212\u2013\u2014\u2012\u2015]/;
    var CSV_JUNK = /^[\s\u00a0\u200b\u200c\u200d\ufeff]+/;
    var cell = function(c){
      var v = String(c==null?'':c);
      if (CSV_HEAD.test(v.replace(CSV_JUNK,''))) v = "'" + v;
      return '"' + v.replace(/"/g,'""') + '"';
    };
    var lines = [['الاسم','اليوم','الصلاة','الوقت','الحالة'].map(cell).join(',')];
    rows.forEach(function(r){
      lines.push([r.name, r.date, r.prayerAr||r.prayer||'', r.time||'', r.statusAr||r.status||''].map(cell).join(','));
    });
    return '\ufeff' + lines.join('\r\n');
  }
  function supTxt(rows, title){
    var out = [title, ''];
    rows.forEach(function(r){ out.push([r.name, r.date, r.prayerAr||r.prayer||'', r.time||'', r.statusAr||r.status||''].join(' | ')) });
    return out.join('\n');
  }
  // تحليل طلب المشرف: بيرجّع النوع/الصيغة/المدة. لو الطلب مش واضح النوع بيرجع فاضي
  // عشان ما نطلعش تقرير غلط — العميل بيسأل سؤال توضيحي بدل ما يصدّر حاجة.
  Cloud.supParseRequest = function(text){
    var n = String(text||'').replace(/\s+/g,' ').trim();
    var out = {kind:'', format:'csv', range:'day'};
    // «تقرير» لوحدها مش نوع — لازم يقول سجل ولا غياب، عشان ما نطلّعش تقرير غلط
    var hasLog = /(سجل|السجل|صلوات)/.test(n);
    var hasAbs = /(غياب|الغياب|غايب|غيابهم|ماحضروش|ما حضروش|محدش سجل)/.test(n);
    if (hasLog && !hasAbs) out.kind = 'log';
    else if (hasAbs && !hasLog) out.kind = 'absence';
    if (/(pdf|بيدي اف|بي دي اف)/i.test(n)) out.format = 'pdf';
    else if (/(txt|نص|تكست)/i.test(n)) out.format = 'txt';
    else if (/(csv|اكسل|إكسل|excel|شيت)/i.test(n)) out.format = 'csv';
    if (/(اسبوع|أسبوع|الاسبوع|الأسبوع|٧ ايام|7 ايام)/.test(n)) out.range = 'week';
    else if (/(شهر|الشهر)/.test(n)) out.range = 'month';
    return out;
  };
  Cloud.supReport = function(arg){
    var uid = arg && arg.token, gid = String((arg&&arg.groupId)||'');
    var kind = String((arg&&arg.kind)||'').toLowerCase();
    var fmt = String((arg&&arg.format)||'csv').toLowerCase();
    var range = String((arg&&arg.range)||'day').toLowerCase();
    if (!gid) return Promise.resolve({ok:false, error:'مفيش مجموعة محددة'});
    // النوع لازم يكون صريح — مفيش تخمين، عشان طلب مش واضح ما يطلعش تقرير غلط
    if (SUP_KIND.indexOf(kind) < 0) return Promise.resolve({ok:false, error:'مش فاهم المطلوب — سجل ولا غياب؟'});
    if (SUP_FMT.indexOf(fmt) < 0) return Promise.resolve({ok:false, error:'الصيغة دي مش مدعومة — المتاح csv أو txt'});
    if (['day','week','month'].indexOf(range) < 0) return Promise.resolve({ok:false,error:'الفترة مش مدعومة'});
    var epoch = authEpoch;
    if (!uid || authUid() !== uid) return Promise.resolve({ok:false,error:'session-mismatch'});
    function current(){ if (authUid() !== uid || authEpoch !== epoch) throw new Error('session-mismatch') }
    function scope(m){
      current();
      if (!m || !(isAdminRole(m.role) || (m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1)))
        throw new Error('المجموعة دي مش تحت إشرافك');
    }
    function freshScope(){ return db.collection('members').doc(uid).get({source:'server'}).then(function(d){ scope(d.exists ? d.data() : null) }) }
    return freshScope().then(function(){
      var rg = logRangeDates(range);
      return Promise.all([
        db.collection('groups').doc(gid).collection('log').where('date','>=',rg.from).orderBy('date','desc').limit(2001).get({source:'server'}),
        db.collection('groups').doc(gid).collection('children').get({source:'server'}),
        kind==='absence' ? adhanTimes().catch(function(){ return null }) : Promise.resolve(null)
      ]).then(function(res){
        return freshScope().then(function(){ return res });
      }).then(function(res){
        current();
        var rows=[], kids=[];
        res[0].forEach(function(d){ var r=d.data()||{}; rows.push(r) });
        res[1].forEach(function(d){ var c=d.data()||{}; kids.push({id:d.id, name:nm(c.name||''), uid:c.uid||''}) });
        if (rows.length > 2000) throw new Error('الفترة كبيرة، اختار مدة أقصر عشان التقرير يطلع كامل');
        var kidName = function(r){
          for (var i=0;i<kids.length;i++){ if (kids[i].id===r.childId || (r.uid && kids[i].uid===r.uid)) return kids[i].name }
          return nm(r.name||'');
        };
        var stAr = function(st){ return st==='ontime'?'في الوقت':(st==='late'?'متأخرة':(st==='missed'?'ما صلّاش':'')) };
        var out=[];
        if (kind==='log'){
          rows.forEach(function(r){
            out.push({name:kidName(r), date:r.date||'', prayer:r.prayer||'', prayerAr:prayerAr(r.prayer),
                      time:r.time||'', status:r.status||'', statusAr:stAr(r.status)});
          });
        } else {
          // الغياب = صلاة وقتها دخل ومفيش ليها سطر. الأطفال بس، والمجموعة دي بس.
          // نفس تعريف شيت التطبيق بالحرف (daySheet): «فاتت» = خرج وقت الصلاة (windowEnd)
          // ومفيش ليها سطر. فالفجر مايتحسبش غياب قبل ما يخلص وقته، زي الشيت بالظبط.
          var t = res[2];
          if (!t || t._fb) throw new Error('مواعيد الأذان مش متاحة دلوقتي — جرّب تاني');
          var ends = prayerEnds(t);
          var have = Object.create(null), byId = Object.create(null), byUid = Object.create(null), byName = Object.create(null);
          kids.forEach(function(k){
            byId[k.id]=k.id;
            if (k.uid) byUid[k.uid]=byUid[k.uid]===undefined ? k.id : null;
            if (k.name) byName[k.name]=byName[k.name]===undefined ? k.id : null;
          });
          rows.forEach(function(r){
            // Stable child ID first; only match a name on genuinely legacy rows with no identifiers.
            var id = r.childId ? byId[r.childId] : (r.uid ? byUid[r.uid] : byName[nm(r.name)]);
            if (!r.childId && !r.uid && byName[nm(r.name)]===null)
              throw new Error('في تسجيل قديم باسم مكرر، مش ممكن نحدد الغياب من غير ما نراجع السجل');
            if (id) have[JSON.stringify([id,r.date,r.prayer])]=true;
          });
          var now = nowHM(), today = todayKey(), dates=[];
          var d0=new Date(rg.from+'T00:00:00'), d1=new Date(rg.to+'T00:00:00');
          for (var dd=new Date(d0); dd<=d1; dd.setDate(dd.getDate()+1)) dates.push(ymd(dd));
          dates.forEach(function(day){
            PRAYER_LIST.forEach(function(pl){
              var end = ends ? ends[pl.key] : '';
              if (!end) return;
              if (day===today && !(now >= end)) return;   // وقته لسه ما خلصش
              kids.forEach(function(k){
                if (have[JSON.stringify([k.id,day,pl.key])]) return;
                out.push({name:k.name, date:day, prayer:pl.key, prayerAr:pl.label, time:'', status:'absent', statusAr:'مفيش تسجيل'});
              });
            });
          });
        }
        if (out.length > 10000) throw new Error('الفترة كبيرة، اختار مدة أقصر عشان التقرير يطلع كامل');
        var title = (kind==='log' ? 'سجل الصلوات' : 'الغياب') + ' — ' + rg.from + ' إلى ' + rg.to;
        var content = (fmt==='csv') ? supCsv(out) : supTxt(out, title);
        return {ok:true, gid:gid, kind:kind, format:fmt, range:range, from:rg.from, to:rg.to,
                filename:(kind==='log'?'سجل-':'غياب-')+rg.from+'_'+rg.to+'.'+fmt,
                count:out.length, content:content, title:title};
      });
    }).catch(function(e){ return {ok:false, error:(e&&e.message)||'مش قادر أجهّز النسخة'} });
  };

  /* ---------- الغرفة الإدارية ---------- */
  Cloud.staffList = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      return db.collection('staffchat').orderBy('ts').limitToLast(40).get().then(function(q){
        var list=[];
          q.forEach(function(d){ var r=d.data(); list.push({id:d.id, name:r.name, role:r.role, text:r.text, time:r.time, kind:r.kind||'text', media:r.media||'', dur:r.dur||'', uid:r.uid||'', seen:r.seen||[], reply:r.reply||null, fwd:r.fwd||null, to:r.to||''}) });
        return {ok:true, messages:list, me:m.name, role:m.role};
      });
    });
  };
  Cloud.staffSend = function(arg){
    var uid = arg && arg.token;
    var kind = String((arg&&arg.kind)||'text');
    var txt = String((arg&&arg.text)||'').trim().slice(0,300);
    var media = String((arg&&arg.media)||'');
    if (['text','sticker','image','voice','file'].indexOf(kind) < 0) kind='text';
    if (kind==='text' && !txt) return Promise.resolve({ok:false, error:'الرسالة فاضية'});
    if (media && media.length >= 800000) return Promise.resolve({ok:false, error:'الملف كبير — جرّب حاجة أصغر'});
    if (txt && hasLink(txt)) return Promise.resolve({ok:false, error:'ممنوع تبعت روابط في الغرفة'});
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var d = {name:chatSenderName(m), role:m.role, text:txt, time:nowHM(), ts:Date.now(), uid:uid, kind:kind, seen:[]};
      var rp = cleanReply(arg && arg.reply); if (rp) d.reply = rp;
      if (arg && arg.fwd) { var _f=arg.fwd, _o={}; if (_f.n) _o.n=String(_f.n).slice(0,40); if (_f.g) _o.g=String(_f.g).slice(0,40); if (_o.n || _o.g) d.fwd=_o; }
      if (arg && arg.to) d.to = String(arg.to).slice(0,80);
      if (media) d.media = media;
      if (arg && arg.dur) d.dur = String(arg.dur).slice(0,6);
      if (arg && arg.fname) d.fname = String(arg.fname).slice(0,60);
      return db.collection('staffchat').add(d).then(function(){ return {ok:true} });
    });
  };
  Cloud.staffSeen = function(arg){
    var uid = arg && arg.token, ids = (arg&&arg.ids)||[];
    if (!ids.length) return Promise.resolve({ok:true});
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      return Promise.all(ids.slice(0,30).map(function(id){
        return db.collection('staffchat').doc(id).update({seen: firebase.firestore.FieldValue.arrayUnion(uid)}).catch(function(){});
      })).then(function(){ return {ok:true} });
    });
  };
  Cloud.staffDelete = function(arg){
    var uid = arg && arg.token, id = arg && arg.id;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      return db.collection('staffchat').doc(id).delete().then(function(){ return {ok:true} });
    });
  };

  /* ---------- محادثة المديرين ---------- */
  function requireManagerRole(uid){
    return requireMember(uid).then(function(m){
      if (!(m.role==='owner' || m.role==='manager')) throw new Error('محادثة المديرين للمديرين بس');
      return m;
    });
  }
  Cloud.adminChatList = function(arg){
    var uid = arg && arg.token;
    return requireManagerRole(uid).then(function(){
      return db.collection('adminchat').orderBy('ts').limitToLast(30).get().then(function(q){
        var list=[];
        q.forEach(function(d){ var r=d.data(); list.push({id:d.id, name:r.name, role:r.role, text:r.text, time:r.time, kind:r.kind||'text', media:r.media||'', dur:r.dur||'', uid:r.uid||'', seen:r.seen||[], reply:r.reply||null, fwd:r.fwd||null, to:r.to||''}) });
        return {ok:true, messages:list};
      });
    });
  };
  Cloud.adminChatSend = function(arg){
    var uid = arg && arg.token;
    var kind = String((arg&&arg.kind)||'text');
    var txt = String((arg&&arg.text)||'').trim().slice(0,300);
    var media = String((arg&&arg.media)||'');
    if (['text','sticker','image','voice','file'].indexOf(kind) < 0) kind='text';
    if (kind==='text' && !txt) return Promise.resolve({ok:false, error:'الرسالة فاضية'});
    if (media && media.length >= 800000) return Promise.resolve({ok:false, error:'الملف كبير — جرّب حاجة أصغر'});
    if (txt && hasLink(txt)) return Promise.resolve({ok:false, error:'ممنوع تبعت روابط في الغرفة'});
    return requireManagerRole(uid).then(function(m){
      var d = {name:chatSenderName(m), role:m.role, text:txt, time:nowHM(), ts:Date.now(), uid:uid, kind:kind, seen:[]};
      var rp = cleanReply(arg && arg.reply); if (rp) d.reply = rp;
      if (arg && arg.fwd) { var _f=arg.fwd, _o={}; if (_f.n) _o.n=String(_f.n).slice(0,40); if (_f.g) _o.g=String(_f.g).slice(0,40); if (_o.n || _o.g) d.fwd=_o; }
      if (arg && arg.to) d.to = String(arg.to).slice(0,80);
      if (media) d.media = media;
      if (arg && arg.dur) d.dur = String(arg.dur).slice(0,6);
      if (arg && arg.fname) d.fname = String(arg.fname).slice(0,60);
      return db.collection('adminchat').add(d).then(function(){ return {ok:true} });
    });
  };
  Cloud.adminChatSeen = function(arg){
    var uid = arg && arg.token, ids = (arg&&arg.ids)||[];
    if (!ids.length) return Promise.resolve({ok:true});
    return requireManagerRole(uid).then(function(){
      return Promise.all(ids.slice(0,30).map(function(id){
        return db.collection('adminchat').doc(id).update({seen: firebase.firestore.FieldValue.arrayUnion(uid)}).catch(function(){});
      })).then(function(){ return {ok:true} });
    });
  };
  Cloud.adminChatDelete = function(arg){
    var uid = arg && arg.token, id = arg && arg.id;
    return requireManagerRole(uid).then(function(){
      return db.collection('adminchat').doc(id).delete().then(function(){ return {ok:true} });
    });
  };

  /* ---------- دخول الإدارة ---------- */
  Cloud.inviteLogin = function(arg){
    var code = String((arg&&arg.code)||'').trim(), expect = arg && arg.expect;
    function consume(u){
      return db.collection('codes').doc(code).get().catch(function(){ return {exists:false, denied:true} }).then(function(snap){
        if (!snap.exists) return {ok:false, error: snap.denied ? 'كود الدعوة ده اتستخدم قبل كده أو مش صح.' : 'كود الدعوة مش صح.'};
        var c = snap.data();
        if (c.role === 'child') return {ok:false, error:'الكود ده كود طالب.'};
        if (c.used) return {ok:false, error:'كود الدعوة ده اتستخدم قبل كده.'};
        if (codeExpired(c)) return {ok:false, error:'الكود انتهى، اطلب كود جديد من المشرف'};
        var okExpect = !expect || expect===c.role || (expect==='manager' && c.role==='owner');
        if (!okExpect) return {ok:false, error:'الكود ده بتاع '+(c.role==='owner'||c.role==='manager'?'مدير مشرفين':'مشرف')+'.'};
        var batch = db.batch();
        batch.set(db.collection('members').doc(u.uid), {
          role:c.role, name:c.name, groupIds:c.groupIds||[], staffId:c.staffId||null, code:code, createdAt:Date.now()
        });
        batch.update(snap.ref, {used:true, usedBy:u.uid, usedAt:Date.now()});
        return batch.commit().then(function(){
          // v263: المدير/المشرف بيكمّل على شاشة اسم المستخدم وكلمة السر قبل اللوحة
          return {ok:true, token:u.uid, role:c.role, name:c.name, groupIds:c.groupIds||[],
            needsCred:(c.role==='manager'||c.role==='supervisor') && !hasPassword(u)};
        });
      });
    }
    return liveSession().then(function(u0){ return u0 || freshAnonymous() }).then(function(u){
      return memberOf(u.uid).then(function(existing){
        var reuse = existing && existing.role!=='child' &&
          (!expect || existing.role===expect || (expect==='manager' && existing.role==='owner'));
        if (reuse) return {ok:true, token:u.uid, role:existing.role, name:existing.name, groupIds:existing.groupIds||[],
          needsCred:(existing.role==='manager'||existing.role==='supervisor') && !hasPassword(u)};
        if (existing) return freshAnonymous().then(consume);
        return consume(u);
      });
    });
  };
  Cloud.adminLogin = function(){ return Promise.resolve({ok:false, error:'ادخل بكود المدير.'}) };

  /* ---------- حساب المالك: اسم مستخدم + كلمة سر، مربوط بالجيميل ---------- */
  var OWNER_EMAIL = 'hany44hany4444@gmail.com';
  Cloud.OWNER_EMAIL = OWNER_EMAIL;

  function pendGet(){ try { return JSON.parse(localStorage.getItem('salah_pending_owner')||'null') } catch(e){ return null } }
  function pendSet(o){ try { localStorage.setItem('salah_pending_owner', JSON.stringify(o)) } catch(e){} }
  function pendClear(){ try { localStorage.removeItem('salah_pending_owner') } catch(e){} }

  function hashName(v){
    var str = 'slh:' + String(v||'').trim().toLowerCase();
    var enc = new TextEncoder().encode(str);
    return crypto.subtle.digest('SHA-256', enc).then(function(buf){
      var a = Array.prototype.slice.call(new Uint8Array(buf));
      return a.map(function(x){ return ('0'+x.toString(16)).slice(-2) }).join('');
    });
  }
  function authErrMsg(e){
    var c = (e && e.code) || '';
    if (c==='auth/wrong-password' || c==='auth/invalid-credential' || c==='auth/invalid-login-credentials' || c==='auth/user-not-found' || c==='auth/invalid-password') return 'اسم المستخدم أو كلمة السر غلط.';
    if (c==='auth/email-already-in-use') return 'الجيميل ده عليه حساب بالفعل — اضغط «نسيت كلمة السر» واسترجعها.';
    if (c==='auth/weak-password') return 'كلمة السر لازم ٦ حروف أو أرقام على الأقل.';
    if (c==='auth/invalid-email') return 'الجيميل مش مظبوط.';
    if (c==='auth/too-many-requests') return 'محاولات كتير — استنى دقيقة وجرب تاني.';
    if (c==='auth/network-request-failed') return 'النت واقع — جرب تاني.';
    if (c==='auth/operation-not-allowed') return 'دخول اسم المستخدم وكلمة السر مش مفعّل.';
    return (e && e.message) || 'حصلت مشكلة';
  }
  // loginmap مقروء من غير تسجيل دخول (عشان الدخول باسم المستخدم)، فمش بنخزّن بريد صريح
  var _MK = 'salahi-loginmap-2026';
  function encMail(e){
    var s='', i, k=_MK;
    for (i=0;i<String(e).length;i++) s += String.fromCharCode(String(e).charCodeAt(i) ^ k.charCodeAt(i % k.length));
    try{ return btoa(unescape(encodeURIComponent(s))) }catch(_){ return '' }
  }
  function decMail(t){
    try{
      var s = decodeURIComponent(escape(atob(String(t)))), o='', k=_MK;
      for (var i=0;i<s.length;i++) o += String.fromCharCode(s.charCodeAt(i) ^ k.charCodeAt(i % k.length));
      return o;
    }catch(e){ return '' }
  }
  // بصمة غير قابلة للرجوع للـuid — للتحقق إن الاسم صاحبه هو
  function uidTag(uid){
    var s=String(uid||''), h=0;
    for (var i=0;i<s.length;i++) h = (h*31 + s.charCodeAt(i)) | 0;
    return 'u'+(h>>>0).toString(36);
  }

  function emailOf(login){
    var v = String(login||'').trim();
    if (v.indexOf('@') > -1) return Promise.resolve(v.toLowerCase());
    return hashName(v).then(function(h){
      return db.collection('loginmap').doc(h).get().then(function(d){
        if (!d.exists) return '';
        var dd = d.data() || {};
        var em = dd.e ? decMail(dd.e) : String(dd.email||'');
        return String(em||'').toLowerCase();
      });
    }).catch(function(){ return '' });
  }

  Cloud.ownerState = function(){
    return signedIn().then(function(){
      var cur = auth.currentUser;
      var isMail = !!(cur && cur.email && cur.email.toLowerCase()===OWNER_EMAIL);
      return db.collection('meta').doc('owner').get().then(function(d){
        return {ok:true, hasOwner:d.exists, pending:(isMail && !d.exists), email:(isMail?cur.email:null)};
      });
    }).catch(function(e){ return {ok:false, error:fbErr(e), hasOwner:null, pending:false} });
  };

  function writeOwnerDocs(u, name, username, email){
    return hashName(username).then(function(h){
      var batch = db.batch();
      batch.set(db.collection('members').doc(u.uid), {role:'owner', name:name, username:username, email:email, groupIds:[], code:'', createdAt:Date.now()});
      batch.set(db.collection('meta').doc('owner'), {uid:u.uid, name:name, email:email, username:username, at:Date.now()});
      batch.set(db.collection('loginmap').doc(h), {e:encMail(email), u:uidTag(u.uid), uid:u.uid, at:Date.now()});
      return batch.commit().then(function(){
        pendClear();
        return {ok:true, token:u.uid, role:'owner', name:name};
      }).catch(function(e){
        return {ok:false, error:'الحساب اتعمل، بس تسجيله كمالك اترفض: '+((e&&e.message)||'')};
      });
    });
  }

  function finishOwner(u, name, username, email, fresh){
    return u.reload().then(function(){
      var verified = !!u.emailVerified;
      // ممنوع نسجّل مالك قبل ما السيرفر نفسه يقول إن الجيميل متأكد — وإلا أي حد بيعمل
      // حساب بنفس الجيميل يبقى مالك. بنبعت اللينك ونستنى التأكيد.
      if (!verified){
        try{ u.sendEmailVerification().catch(function(){}) }catch(e){}
        return {ok:false, pendingVerify:true, email:(u.email||email),
          error:'بعتنا لينك تأكيد على '+String(u.email||email)+'. افتحه، وبعدها اضغط «تحققت من الإيميل».'};
      }
      return u.getIdToken(true).then(function(){
        return writeOwnerDocs(u, name, username, email);
      });
    });
  }

  Cloud.ownerRegister = function(arg){
    arg = arg || {};
    var name = String(arg.name||'').trim();
    var username = String(arg.username||'').trim();
    var email = String(arg.email||'').trim().toLowerCase();
    var password = String(arg.password||'');
    var cur = auth.currentUser;
    var continuing = !!(cur && cur.email && cur.email.toLowerCase()===OWNER_EMAIL);
    if (continuing){
      var p = pendGet() || {};
      if (!name) name = String(p.name||'').trim();
      if (!username) username = String(p.username||'').trim();
      if (!name) name = 'المالك';
      if (!username) username = String(OWNER_EMAIL).split('@')[0].replace(/[^A-Za-z0-9_]/g,'').slice(0,20);
      return finishOwner(cur, name, username, OWNER_EMAIL, false);
    }
    if (name.length < 2) return Promise.resolve({ok:false, error:'اكتب اسمك.'});
    if (!/^[A-Za-z0-9_\.]{3,20}$/.test(username)) return Promise.resolve({ok:false, error:'اسم المستخدم ٣ حروف على الأقل، حروف إنجليزي وأرقام و_ بس.'});
    if (email !== OWNER_EMAIL) return Promise.resolve({ok:false, error:'حساب المالك مربوط بجيميل '+OWNER_EMAIL+' بس.'});
    if (password.length < 6) return Promise.resolve({ok:false, error:'كلمة السر لازم ٦ حروف أو أرقام على الأقل.'});
    return auth.createUserWithEmailAndPassword(email, password).then(function(cred){
      var u = cred.user;
      pendSet({name:name, username:username, email:email});
      return u.updateProfile({displayName:name}).catch(function(){})
        .then(function(){ return u.sendEmailVerification().catch(function(){}) })
        .then(function(){ return finishOwner(u, name, username, email, true) });
    }).catch(function(e){
      if (e && e.code === 'auth/email-already-in-use'){
        return auth.signInWithEmailAndPassword(email, password).then(function(cred){
          pendSet({name:name, username:username, email:email});
          return finishOwner(cred.user, name, username, email, false);
        }).catch(function(){
          return {ok:false, error:'الجيميل ده عليه حساب مالك بالفعل، بس كلمة السر مش مطابقة. اضغط «نسيت كلمة السر؟» وتسترجعها، وبعدها ادخل من «عندك حساب؟ ادخل».'};
        });
      }
      return {ok:false, error:authErrMsg(e)};
    });
  };

  Cloud.ownerResend = function(){
    var u = auth.currentUser;
    if (!u || !u.email) return Promise.resolve({ok:false, error:'مفيش حساب مفتوح — اكتب بياناتك تاني.'});
    return u.sendEmailVerification().then(function(){ return {ok:true, email:u.email} })
      .catch(function(e){ return {ok:false, error:authErrMsg(e)} });
  };

  Cloud.ownerSignIn = function(arg){
    var login = String((arg&&arg.login)||'').trim();
    var password = String((arg&&arg.password)||'');
    if (!login || !password) return Promise.resolve({ok:false, error:'اكتب اسم المستخدم وكلمة السر.'});
    return emailOf(login).then(function(email){
      if (!email) return {ok:false, error:'اسم المستخدم أو كلمة السر غلط.'};
      return auth.signInWithEmailAndPassword(email, password).then(function(cred){
        var u = cred.user;
        return memberOf(u.uid).then(function(m){
          if (m && m.role === 'owner') return {ok:true, token:u.uid, role:'owner', name:m.name||''};
          // داخل بالجيميل المربوط بس لسه مسجلش مالك: نكمّل بدل ما نحجزه برّه
          if (u.email && u.email.toLowerCase() === OWNER_EMAIL){
            var p = pendGet() || {};
            var nm = (m && m.name) || p.name || 'المالك';
            var un = (m && m.username) || p.username || String(OWNER_EMAIL).split('@')[0].replace(/[^A-Za-z0-9_]/g,'').slice(0,20);
            return finishOwner(u, nm, un, OWNER_EMAIL, false);
          }
          return auth.signOut().catch(function(){}).then(function(){
            return {ok:false, error:'الحساب ده مش حساب مالك.'};
          });
        });
      });
    }).catch(function(e){ return {ok:false, error:authErrMsg(e)} });
  };

  Cloud.ownerReset = function(arg){
    var login = String((arg&&arg.login)||'').trim();
    if (!login) return Promise.resolve({ok:false, error:'اكتب اسم المستخدم أو الجيميل الأول.'});
    return emailOf(login).then(function(email){
      if (!email) return {ok:false, error:'مفيش حساب بالاسم ده — جرب الجيميل.'};
      return auth.sendPasswordResetEmail(email).then(function(){
        return {ok:true, email:email};
      });
    }).catch(function(e){ return {ok:false, error:authErrMsg(e)} });
  };

  Cloud.signOutOwner = function(){
    var u = auth.currentUser;
    if (u && u.email) return auth.signOut().then(function(){ return {ok:true} }).catch(function(){ return {ok:true} });
    return Promise.resolve({ok:true});
  };

  /* ---------- رسايل أوقات الصلاة ---------- */
  var PRAYER_AR = {fajr:'الفجر', dhuhr:'الظهر', asr:'العصر', maghrib:'المغرب', isha:'العشاء'};
  var PRAYER_KEYS = ['fajr','dhuhr','asr','maghrib','isha'];

  function tplList(tpl,k){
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
      var arr = Array.isArray(v) ? v : String(v||'').split('\n');
      var out = [];
      arr.forEach(function(x){
        x = String(x||'').replace(/\s+/g,' ').trim().slice(0,200);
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
        // v254f: نصوص الأذان المسموحة — القواعد بتشترط إن نص رسالة الأذان يكون واحد منهم،
        // فمفيش عضو يكتب نص من عنده. الجروبات اللي ماحفظتش قوالب بتقع على النصوص الافتراضية في القواعد.
        var adhanOk = [];
        PRAYER_KEYS.forEach(function(k){
          // v254l: merged ممكن ييجي من old (قالب متخزن كنص) — لازم tplList
          tplList(merged, k).forEach(function(x){
            var s2 = String(x||'').replace(/\s+/g,' ').trim().slice(0,200);
            if (s2 && adhanOk.indexOf(s2) < 0 && adhanOk.length < 100) adhanOk.push(s2);
          });
        });
        return ref.update({templates:merged, adhanOk:adhanOk}).then(function(){ return {ok:true, templates:merged} });
      });
    });
  };

  // v254k: تعبئة adhanOk من القوالب — بتستخدم tplList (بتقبل نص أو مصفوفة) وبتعد النجاح الحقيقي
  function fillAdhanOk(querySnap){
    var okN = 0;
    var jobs = [];
    querySnap.forEach(function(d){
      var tpl = (d.data()||{}).templates || {};
      var arr = [];
      PRAYER_KEYS.forEach(function(k){
        tplList(tpl, k).forEach(function(x){
          var s2 = String(x||'').replace(/\s+/g,' ').trim().slice(0,200);
          if (s2 && arr.indexOf(s2) < 0 && arr.length < 100) arr.push(s2);
        });
      });
      // v254m: المقارنة الأول — لو القوالب اتفضّت لازم adhanOk يتفضّى كمان
      var cur = (d.data()||{}).adhanOk;
      if (Array.isArray(cur) && cur.length === arr.length && cur.every(function(v,i){ return v===arr[i] })){ okN++; return }
      if (!arr.length && !(cur && cur.length)) return;
      jobs.push(d.ref.update({adhanOk:arr}).then(function(){ okN++ }).catch(function(){ return null }));
    });
    return Promise.all(jobs).then(function(){ return okN });
  }
  var _ADHAN_MIGRATED = false;
  // v254g: مرة واحدة بس — بيملا adhanOk للجروبات اللي عندها قوالب قديمة (كانت هتفقد الأذان المخصص)
  Cloud.migrateAdhanOk = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role !== 'owner') throw new Error('للمالك بس');
      return db.collection('groups').get().then(function(q){
        var done = 0;
        return fillAdhanOk(q).then(function(n){ done = n; return {ok:true, groups:done} });
      });
    });
  };

  Cloud.postAdhan = function(arg){
    var uid = arg && arg.token, gidArg = arg && arg.groupId;
    return requireMember(uid).then(function(m){
      // قاعدة هاني: رسالة المراقب وقت الأذان للطفل في شات جروبه بس — مش للمشرفين والمديرين.
      if (m.role!=='child') return {ok:true, posted:0, skipped:'not-child'};
      var gid = m.groupId || gidArg || '';
      if (!gid) return {ok:true, posted:0};
      return adhanTimes().then(function(t){
        var postedAt = Date.now(), now = nowHM(), day = todayKey();
        if (t._fb) return {ok:false,posted:0,skipped:'unverified-time'};
        var due = PRAYER_KEYS.filter(function(k){ return t[k] && t[k] <= now });
        if (!due.length) return {ok:true, posted:0};
        return db.collection('groups').doc(gid).get().then(function(d){
          var tpl = (d.exists && d.data().templates) || {};
          if (todayKey() !== day) return {ok:false,posted:0,skipped:'day-changed'};
          var col = db.collection('groups').doc(gid).collection('chat');
          var dayNum = parseInt(String(day).replace(/-/g,''), 10) || 0;
          // v257: إشعار الأذان بقى بيتكتب من الوركر بحساب الخدمة — العميل بيبعت الصلاة ووقتها بس
          // v261: بنعدّ اللي رجع ok بس — الرد المرفوض مايتحسبش كمبعوت
          return Promise.all(due.map(function(k){
            return monitorReplyPost(gid, {mode:'adhan', prayer:k, at:t[k]})
              .then(function(r){ return (r && r.ok===true) ? k : null }).catch(function(){ return null });
          })).then(function(a){
            // v262: بنرجّع مفاتيح اللي اتحفظ فعلاً — العميل يعلّم دي بس
            var saved=a.filter(function(k){ return !!k });
            return {ok:true, posted:saved.length, due:due.length, saved:saved};
          });
        });
      });
    });
  };

  /* ---------- لوحة الإدارة ---------- */
  Cloud.adminHome = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var admin = isAdminRole(m.role);
      // v254k: مرة واحدة في الجلسة — الإدارة بتفتح اللوحة فبنمللا adhanOk للجروبات القديمة
      if (admin && !_ADHAN_MIGRATED){
        _ADHAN_MIGRATED = true;
        db.collection('groups').get().then(function(q){ return fillAdhanOk(q) }).catch(function(){});
      }
      // المدير بيقرا كل المجموعات وكل الطاقم. المشرف بيقرا مجموعاته هو بس (باليـ id)
      function groupRow(id, data){
        var x = data || {};
        if (x.archived) return null;
        var kc = (typeof x.kidsCount === 'number' && x.kidsCount >= 0) ? x.kidsCount : null;
        return {id:id, name:x.name, kidsCount: kc};
      }
      var groupsP = admin
        ? db.collection('groups').get().then(function(q){ var a=[]; q.forEach(function(d){ var r=groupRow(d.id, d.data()); if (r) a.push(r) }); return a; })
        : Promise.all((m.groupIds||[]).map(function(gid){
            return db.collection('groups').doc(gid).get().then(function(d){
              return d.exists ? groupRow(d.id, d.data()) : null;
            });
          })).then(function(a){ return a.filter(function(x){ return !!x }) });
      var staffP = admin
        ? db.collection('staff').get().then(function(q){ var a=[]; q.forEach(function(d){ a.push({id:d.id, s:d.data()}) }); return a; })
        : Promise.resolve([]);
      // خريطة staffId -> uid عشان كل شخص في القوائم يبقى له فتح محادثة مباشرة
      var membersP = admin
        ? db.collection('members').get().then(function(q){
            var map={}, cmap={};
            q.forEach(function(d){ var x=d.data()||{}; if (x.staffId) map[x.staffId]=d.id; if (x.code) cmap[String(x.code)]=d.id });
            return {byStaff:map, byCode:cmap};
          }).catch(function(){ return {} })
        : Promise.resolve({});
      return Promise.all([groupsP, staffP, membersP]).then(function(res){
        var mm = res[2] || {}; var mmap = mm.byStaff || {}; var mcode = mm.byCode || {};
        var kids={};
        var myGroups = res[0];
        var staff=[], managers=[];
        res[1].forEach(function(row){
          var d = {id: row.id}, s = row.s;
          if (s) s.name = nm(s.name);
          if (s.role==='supervisor') staff.push({id:d.id, name:s.name, code:s.code, used:!!s.used, groupIds:s.groupIds||[], uid:mmap[d.id]||mcode[String(s.code||'')]||s.uid||''});
          else if (s.role==='manager') managers.push({id:d.id, name:s.name, code:s.code, used:!!s.used, uid:mmap[d.id]||mcode[String(s.code||'')]||s.uid||''});
        });
        // الأعداد بقت على مستند الجروب (kidsCount) — بنقرا الأطفال بس للجروبات القديمة اللي مفيهاش عدّاد
        var needCount = myGroups.filter(function(g){ return g.kidsCount === null });
        return Promise.all(needCount.map(function(g){
          return db.collection('groups').doc(g.id).collection('children').get().then(function(q){
            kids[g.id]=q.size;
            // التصحيح التلقائي للعدّاد للمالك/المدير بس (المشرف ما يقدرش يكتبه)
            if (admin){ try{ db.collection('groups').doc(g.id).update({kidsCount:q.size}).catch(function(){}) }catch(e){} }
            return q.size;
          }).catch(function(){ kids[g.id]=kids[g.id]||0; return 0 });
        })).then(function(){
          myGroups.forEach(function(g){ if (g.kidsCount !== null) kids[g.id] = g.kidsCount });
        }).then(function(){
          var out = myGroups.map(function(g){
            return {id:g.id, name:g.name, kids:kids[g.id]||0,
                    sups: staff.filter(function(s){ return (s.groupIds||[]).indexOf(g.id)>-1 }).length};
          });
          // تصحيح ذاتي: نخزّن uid العضو على مستند الطاقم عشان أي شاشة تقدر تفتح محادثة
          if (admin){
            staff.concat(managers).forEach(function(x){
              if (!x.uid) return;
              try { db.collection('staff').doc(x.id).update({uid:x.uid}).catch(function(){}) } catch(e){}
            });
          }
          return {ok:true, role:m.role, name:m.name,
            groups: out,
            supervisors: admin ? staff.map(function(s){
              return {id:s.id, name:s.name, code:s.code, used:s.used, groupIds:(s.groupIds||[]), uid:s.uid||'',
                groupNames: out.filter(function(g){ return (s.groupIds||[]).indexOf(g.id)>-1 }).map(function(g){return g.name})};
            }) : [],
            managers: admin ? managers : []};
        });
      });
    });
  };

  Cloud.groupData = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var admin = isAdminRole(m.role);
      var sup = m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1;
      if (!admin && !sup) throw new Error('المجموعة دي مش تحت إشرافك');
      var gcol = db.collection('groups').doc(gid);
      return Promise.all([
        gcol.get(),
        gcol.collection('children').orderBy(firebase.firestore.FieldPath.documentId()).limit(KIDS_PAGE).get(),
        admin ? db.collection('staff').get() : Promise.resolve({forEach:function(){}})
      ]).then(function(res){
        var g = res[0].exists ? res[0].data() : {};
        var children=[], supervisors=[];
        res[1].forEach(function(d){ var c=d.data(); children.push({id:d.id, name:c.name, code:c.code, used:!!c.used, last:c.last||'', uid:c.uid||''}) });
        res[2].forEach(function(d){
          var s=d.data();
          if (s.role!=='supervisor') return;
          if ((s.groupIds||[]).indexOf(gid)>-1) supervisors.push({id:d.id, name:s.name, used:!!s.used, uid:s.uid||''});
        });
        if (sup && !supervisors.length) supervisors.push({id:'me', name:m.name, used:true});
        var moreKids = children.length===KIDS_PAGE;
        var kidsCount = (typeof g.kidsCount==='number') ? g.kidsCount : (moreKids ? null : children.length);
        return {ok:true, group:{id:gid, name:g.name||'', templates:(g.templates||{}), bless:(g.bless||null)}, children:children,
                kidsCount:kidsCount, moreKids:moreKids, pageSize:KIDS_PAGE,
                supervisors:supervisors, canManage:(m.role==='owner'||m.role==='manager')};
      });
    });
  };

  /* ---------- دليل الأشخاص للمحادثات المباشرة ---------- */
  // كل عضو بيسجّل نفسه في groups/{gid}/people/{uid} — اسم ودور بس، مفيش أكواد.
  // والدليل بيتبني من السجلات دي، فأي حد يقدر يفتح محادثة مع أي حد في مجموعته.
  Cloud.dmRegister = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      var admin = isAdminRole(m.role);
      var gidsP = admin
        ? db.collection('groups').get().then(function(q){ var a=[]; q.forEach(function(d){ a.push(d.id) }); return a })
        : Promise.resolve(((m.role==='child') ? [m.groupId] : (m.groupIds||[])).filter(function(x){ return !!x }));
      return gidsP.then(function(gids){
        var nmv = nm(m.name || ''), rv = m.role || '';
        return Promise.all(gids.map(function(gid){
          return db.collection('groups').doc(gid).collection('people').doc(uid)
            .set({name:nmv, role:rv, ts:Date.now()}, {merge:true}).catch(function(){ return null });
        })).then(function(){ return {ok:true, groups:gids.length} });
      });
    });
  };

  // تغيير الاسم: كل واحد بيغيّر اسمه هو بس، والمالك/المدير بيغيّر أي اسم.
  // الدور والمجموعة مش بيتلمسوا هنا خالص.
  function nameOk(v){ var x=nm(v).trim(); return (x.length>=2 && x.length<=40) ? x : '' }
  function peopleSet(gid, uid, namev, rolev){
    var ref = db.collection('groups').doc(gid).collection('people').doc(uid);
    return ref.get().then(function(pd){
      if (pd && pd.exists) return ref.update({name:namev, ts:Date.now()});
      return ref.set({name:namev, role:rolev||'', ts:Date.now()}, {merge:true});
    }).catch(function(){ return null });
  }
  Cloud.setMyName = function(arg){
    var namev = nameOk(arg && arg.name);
    if (!namev) return Promise.resolve({ok:false, error:'اكتب اسم من حرفين لـ٤٠ حرف'});
    return signedIn().then(function(u){
      var uid = u && u.uid;
      return requireMember(uid).then(function(m){
        return db.collection('members').doc(uid).update({name:namev}).then(function(){
          var gids = isAdminRole(m.role) ? [] : ((m.role==='child') ? [m.groupId] : (m.groupIds||[]));
          return Promise.all((gids||[]).filter(function(x){ return !!x }).map(function(gid){ return peopleSet(gid, uid, namev, m.role) }))
            .then(function(){ Cloud.clearCache(); return {ok:true, name:namev} });
        });
      });
    });
  };
  Cloud.renameMember = function(arg){
    var target = String((arg&&arg.uid)||''), namev = nameOk(arg && arg.name);
    if (!target) return Promise.resolve({ok:false, error:'مفيش شخص'});
    if (!namev) return Promise.resolve({ok:false, error:'اكتب اسم من حرفين لـ٤٠ حرف'});
    return requireMember(arg && arg.token).then(function(m){
      var admin = isAdminRole(m.role);
      if (!admin && m.role !== 'supervisor') throw new Error('تغيير أسماء الناس للمالك والمديرين والمشرفين بس');
      var _getT = admin
        ? db.collection('members').doc(target).get().then(function(d){
            if (!d || !d.exists) throw new Error('مفيش شخص بالرقم ده');
            return d.data() || {};
          })
        : (function(){
            // المشرف ما يقدرش يقرا members — بنجيب الطفل من children في مجموعاته
            var found = null;
            return Promise.all((m.groupIds||[]).map(function(g){
              return db.collection('groups').doc(g).collection('children').where('uid','==',target).get()
                .then(function(q){ q.forEach(function(dd){ if (!found) found = {gid:g, data:dd.data()||{}} }) })
                .catch(function(){});
            })).then(function(){
              if (!found) throw new Error('المشرف يعدّل أسماء أطفال مجموعته بس');
              return {role:'child', groupId:found.gid, name:found.data.name||''};
            });
          })();
      return _getT.then(function(t){
        if (!admin && t.role !== 'child') throw new Error('المشرف يعدّل أسماء أطفال مجموعته بس');
        return db.collection('members').doc(target).update({name:namev}).then(function(){
          Cloud.clearCache();
          var gids;
          if (t.role === 'child') gids = [t.groupId];
          else if (isAdminRole(t.role)) gids = [];
          else gids = (t.groupIds||[]);
          gids = (gids||[]).filter(function(x){ return !!x });
          if (!gids.length && admin){
            return db.collection('groups').get().then(function(q){
              var j2=[]; q.forEach(function(gd){ j2.push(peopleSet(gd.id, target, namev, t.role)) });
              return Promise.all(j2);
            }).catch(function(){ return null }).then(function(){ return {ok:true, name:namev} });
          }
          return Promise.all(gids.map(function(g){ return peopleSet(g, target, namev, t.role) }))
            .then(function(){ return {ok:true, name:namev} });
        });
      });
    });
  };
  Cloud.dmPeople = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      var admin = isAdminRole(m.role);
      var gidsP = admin
        ? db.collection('groups').get().then(function(q){ var a=[]; q.forEach(function(d){ a.push(d.id) }); return a })
        : Promise.resolve(((m.role==='child') ? [m.groupId] : (m.groupIds||[])).filter(function(x){ return !!x }));
      var staffP = admin
        ? db.collection('members').get().then(function(q){
            var a=[]; q.forEach(function(d){ var x=d.data()||{}; if (d.id!==uid) a.push({uid:d.id, name:nm(x.name||''), role:x.role||'', photo:String(x.photo||'')}) });
            return a;
          }).catch(function(){ return [] })
        : Promise.resolve([]);
      return Promise.all([gidsP, staffP]).then(function(res){
        var gids = res[0] || [], staff = res[1] || [];
        return Promise.all(gids.map(function(gid){
          return db.collection('groups').doc(gid).collection('people').limit(200).get()
            .then(function(q){ var a=[]; q.forEach(function(d){ var x=d.data()||{}; a.push({uid:d.id, name:nm(x.name||''), role:x.role||'', photo:String(x.photo||'')}) }); return a })
            .catch(function(){ return [] });
        })).then(function(parts){
          var seen={}, out=[];
          var push=function(p){ if (!p || !p.uid || p.uid===uid || seen[p.uid]) return; seen[p.uid]=1; out.push(p) };
          staff.forEach(push);
          parts.forEach(function(a){ a.forEach(push) });
          var order = {owner:0, manager:1, supervisor:2, child:3};
          out.sort(function(a,b){
            var d=(order[a.role]||9)-(order[b.role]||9);
            return d || (a.name<b.name?-1:(a.name>b.name?1:0));
          });
          return {ok:true, me:uid, people: out.slice(0,80)};
        });
      });
    });
  };

  /* صفحة أطفال واحدة في المرة، والباقي بحمل عند الطلب */
  Cloud.groupKids = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId;
    var limit = Math.min(60, Math.max(10, (arg && arg.limit) || KIDS_PAGE));
    var after = (arg && arg.after) || null;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      groupAccess(m, gid);
      var q = db.collection('groups').doc(gid).collection('children')
        .orderBy(firebase.firestore.FieldPath.documentId()).limit(limit);
      if (after) q = q.startAfter(after);
      return q.get().then(function(snap){
        var list=[];
        snap.forEach(function(d){ var c=d.data();
          list.push({id:d.id, name:c.name, code:c.code, used:!!c.used, last:c.last||'', uid:c.uid||''}) });
        return {ok:true, children:list, last:list.length?list[list.length-1].id:null, more:list.length===limit};
      });
    });
  };

  /* ---------- السجلات والإحصائيات (تحميل عند الطلب، من غير صوت) ---------- */
  function ymd(dt){ var y=dt.getFullYear(), m=('0'+(dt.getMonth()+1)).slice(-2), d=('0'+dt.getDate()).slice(-2); return y+'-'+m+'-'+d }
  function logRangeDates(range){
    var now=new Date(), from=todayKey();
    if (range==='week') from=ymd(new Date(now.getTime()-6*86400000));
    else if (range==='month') from=ymd(new Date(now.getFullYear(), now.getMonth(), 1));
    return {from:from, to:todayKey()};
  }
  function buildStats(kids, rows, rg){
    var d0=new Date(rg.from+'T00:00:00'), d1=new Date(rg.to+'T00:00:00');
    var daysTotal=Math.max(1, Math.round((d1-d0)/86400000)+1);
    var byKid={};
    kids.forEach(function(k){ byKid[k.id]={id:k.id, name:k.name, group:k.group||'', gid:k.gid||'', total:0, ontime:0, late:0, days:{}} });
    var byName={}, byUid={};
    kids.forEach(function(k){ byName[k.name]=byKid[k.id]; if (k.uid) byUid[k.uid]=byKid[k.id] });
    var kidOf=function(r){
      // المواظبة بتاعة الأطفال بس: صفوف المالك/المشرف (تجربة النظام) مش بتتحسب
      return byKid[r.childId] || byUid[r.uid] || (r.uid ? null : byName[r.name]) || null;
    };
    // صلاة واحدة لكل طفل في اليوم: لو فيه أكتر من سطر لنفس الصلاة بناخد الأحدث بس
    var seen={}, clean=[];
    rows.forEach(function(r){
      var k=kidOf(r); if (!k) return;
      var key=k.id+'|'+(r.date||'')+'|'+(r.prayer||'');
      var prev=seen[key];
      if (!prev){ seen[key]=r; clean.push(r); return }
      if (String(r.time||'') >= String(prev.time||'')){
        var ix=clean.indexOf(prev); if (ix>=0) clean[ix]=r;
        seen[key]=r;
      }
    });
    clean.forEach(function(r){
      if (r.status==='missed') return;
      var k=kidOf(r); if (!k) return;
      k.total++; if (r.status==='ontime') k.ontime++; else k.late++;
      k.days[r.date]=1;
    });
    var list=Object.keys(byKid).map(function(id){
      var k=byKid[id], dd=Object.keys(k.days).length;
      var rate=Math.min(100, Math.round((k.total/(5*daysTotal))*100));
      return {id:k.id, name:k.name, group:k.group, gid:k.gid, total:k.total, ontime:k.ontime, late:k.late,
              days:dd, missed:Math.max(0, daysTotal-dd), rate:rate};
    });
    list.sort(function(a,b){ return (b.rate-a.rate) || (b.total-a.total) || (a.name<b.name?-1:1) });
    return {list:list, daysTotal:daysTotal};
  }
  // نهاية وقت كل صلاة = وقت الصلاة اللي بعدها (الفجر بينتهي بالشروق، والعشاء بآخر اليوم)
  function prayerEnds(t){
    if (!t) return null;
    return {fajr:t.sunrise||'', dhuhr:t.asr||'', asr:t.maghrib||'', maghrib:t.isha||'', isha:'23:59'};
  }
  function daySheet(kids, rows, t, day){
    var ends = t && !t._fb && day===todayKey() ? prayerEnds(t) : null;
    var now = nowHM();
    var have = {};
    (rows||[]).forEach(function(r){
      if (!r || String(r.date||'') !== String(day||'')) return;
      var k = String(r.childId || '') || ('u:'+String(r.uid||'')) || ('n:'+String(r.name||''));
      have[k+'|'+String(r.prayer||'')] = r;
    });
    var out=[];
    (kids||[]).forEach(function(k){
      PKEYS.forEach(function(p){
        var key = String(k.id||'')+'|'+p;
        var rec = have[key] || have[('u:'+String(k.uid||''))+'|'+p] || have[('n:'+String(k.name||''))+'|'+p];
        var status, time='', text='', hasAudio=false, id='';
        if (rec){
          status = rec.status || 'ontime'; time = rec.time||''; text = rec.text||''; hasAudio = !!rec.hasAudio; id = rec.id||'';
        } else {
          var end = ends ? ends[p] : '';
          status = !end ? 'timingUnavailable' : (now >= end ? 'past' : 'pending');   // «فاتت» = خرج وقتها ومحدش سجل
        }
        out.push({id:id, childId:k.id||'', uid:k.uid||'', name:k.name||'', prayer:p,
                  time:time, status:status, text:text, hasAudio:hasAudio, date:day||'', sheet:true});
      });
    });
    return out;
  }
  function groupAccess(m, gid){
    var admin=isAdminRole(m.role), sup=m.role==='supervisor'&&(m.groupIds||[]).indexOf(gid)>-1;
    if (!admin && !sup) throw new Error('المجموعة دي مش تحت إشرافك');
    return {admin:admin};
  }
  Cloud.groupLog = function(arg){
    var uid=arg&&arg.token, gid=arg&&arg.groupId, range=(arg&&arg.range)||'day';
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      groupAccess(m, gid);
      var rg=logRangeDates(range);
      return Promise.all([
        db.collection('groups').doc(gid).collection('log').where('date','>=',rg.from).orderBy('date','desc').limit(2000).get(),
        db.collection('groups').doc(gid).collection('children').get()
      ]).then(function(res){
        var rows=[], kids=[];
        res[0].forEach(function(d){ var r=d.data();
          rows.push({id:d.id, name:r.name, prayer:r.prayer, time:r.time, status:r.status, text:r.text||'',
                     hasAudio:!!r.audio, date:r.date, childId:r.childId||'', uid:r.uid||''}) });
        res[1].forEach(function(d){ kids.push({id:d.id, name:d.data().name, gid:gid, uid:d.data().uid||''}) });
        rows.sort(function(a,b){ return ((b.date||'')+(b.time||'')) < ((a.date||'')+(a.time||'')) ? -1 : (((b.date||'')+(b.time||'')) > ((a.date||'')+(a.time||'')) ? 1 : 0) });
        var st=buildStats(kids, rows, rg);
        var out={ok:true, rows:rows, range:range, from:rg.from, to:rg.to, stats:st.list, daysTotal:st.daysTotal, children:kids};
        // قاعدة هاني: شيت اليوم فيه كل أطفال الجروب دايمًا — مين صلّى ومين ما صلّاش.
        // فاضية = لسه وقته، صلّى = فيه تسجيل، فاتت = خرج وقت الصلاة ومفيش تسجيل (من المواقيت مش من تفاعل حد).
        if (range==='day'){
          return adhanTimes().then(function(t){
            out.sheet = daySheet(kids, rows, t, rg.to);
            out.rows = out.sheet;
            return out;
          }).catch(function(){ out.sheet = daySheet(kids, rows, null, rg.to); out.rows = out.sheet; return out });
        }
        return out;
      });
    });
  };
  // ملخص الشيت للمشرف/المدير: نفس صفوف الشيت، والموديل بيرجّعها بنفس الأعمدة
  Cloud.sheetSummary = function(arg){
    var uid=arg&&arg.token, gid=arg&&arg.groupId;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      groupAccess(m, gid);
      return adhanTimes().then(function(t){
        return Promise.all([
          db.collection('groups').doc(gid).collection('log').where('date','>=',todayKey()).limit(2000).get(),
          db.collection('groups').doc(gid).collection('children').get()
        ]).then(function(res){
          var rows=[], kids=[];
          res[0].forEach(function(d){ var r=d.data(); rows.push({childId:r.childId||'', uid:r.uid||'', name:r.name||'',
            prayer:r.prayer||'', time:r.time||'', status:r.status||'', date:r.date||'', hasAudio:!!r.audio}) });
          rows.sort(function(a,b){ return ((b.date||'')+(b.time||'')) < ((a.date||'')+(a.time||'')) ? -1 : (((b.date||'')+(b.time||'')) > ((a.date||'')+(a.time||'')) ? 1 : 0) });
          res[1].forEach(function(d){ kids.push({id:d.id, name:d.data().name, gid:gid, uid:d.data().uid||''}) });
          var sheet = daySheet(kids, rows, t, todayKey());
          return {ok:true,columns:['child','prayer','time','status','note'],rows:sheet.map(function(r){
            return {child:r.name,prayer:prayerAr(r.prayer),time:r.time||'',status:
              (r.status==='ontime'||r.status==='late')?'صلّى':(r.status==='past'||r.status==='missed'?'فاتت':(r.status==='timingUnavailable'?'المواقيت مش متاحة':'لسه')),note:''};
          }),summary:'',ai:false};
        });
      });
    });
  };
  // تنضيف تسجيلات جروب تجريبي (البند ١٤): بيرجّع اللستة الأول، والمسح بعد confirm بس.
  // ممنوع أي مستند برة groups/{gid} يتلمس، وممنوع للمشرف/الطفل.
  Cloud.cleanTest = function(arg){
    var uid = arg && arg.token, gid = String((arg&&arg.groupId)||''), go = !!(arg&&arg.confirm);
    return requireMember(uid).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('تنضيف التجارب للمالك/المدير بس');
      if (!gid) throw new Error('الجروب مش محدد');
      groupAccess(m, gid);
      var gRef = db.collection('groups').doc(gid);
      // v254: التنضيف لجروب تجريبي بس — قبل كده كان بيمسح سجلات أي جروب
      return gRef.get().then(function(gd){
        var gv = (gd && gd.exists) ? (gd.data()||{}) : {};
        if (gv.isTest !== true) throw new Error('التنضيف للجروبات التجريبية بس (isTest)');
        return Promise.all([
          gRef.collection('log').get(),
          gRef.collection('chat').get()
        ]);
      }).then(function(res){
        var ids = [], logN = 0, botN = 0;
        res[0].forEach(function(d){ ids.push(['log', d.id]); logN++ });
        res[1].forEach(function(d){
          var x = d.data() || {};
          if (x.bot === true || x.uid === 'app'){ ids.push(['chat', d.id]); botN++ }
        });
        if (!go) return {ok:true, groupId:gid, logCount:logN, botCount:botN, total:ids.length};
        var chunks = [];
        for (var i=0;i<ids.length;i+=400) chunks.push(ids.slice(i, i+400));
        return chunks.reduce(function(p, ch){
          return p.then(function(){
            var b = db.batch();
            ch.forEach(function(it){ b.delete(gRef.collection(it[0]).doc(it[1])) });
            return b.commit();
          });
        }, Promise.resolve()).then(function(){
          return {ok:true, done:true, groupId:gid, deleted:ids.length, logCount:logN, botCount:botN};
        });
      });
    });
  };

  Cloud.logAudio = function(arg){
    var uid=arg&&arg.token, gid=arg&&arg.groupId, id=arg&&arg.logId;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      groupAccess(m, gid);
      return db.collection('groups').doc(gid).collection('log').doc(id).get().then(function(d){
        if (!d.exists) return {ok:false, error:'التسجيل مش موجود'};
        var r=d.data();
        return {ok:true, audio:r.audio||'', mime:r.mime||''};
      });
    });
  };
  Cloud.rank = function(arg){
    var uid=arg&&arg.token, range=(arg&&arg.range)||'month';
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var admin=isAdminRole(m.role);
      var groupsP = admin
        ? db.collection('groups').get().then(function(q){ var a=[]; q.forEach(function(d){ a.push(d.id) }); return a })
        : Promise.resolve((m.groupIds||[]).slice());
      return groupsP.then(function(ids){
        var rg=logRangeDates(range);
        return Promise.all(ids.map(function(gid){
          return Promise.all([
            db.collection('groups').doc(gid).collection('log').where('date','>=',rg.from).orderBy('date','desc').limit(2000).get(),
            db.collection('groups').doc(gid).collection('children').get(),
            db.collection('groups').doc(gid).get()
          ]).then(function(res){
            var gname = res[2].exists ? (res[2].data().name||'') : '';
            var kids=[]; res[1].forEach(function(d){ kids.push({id:d.id, name:d.data().name, gid:gid, group:gname}) });
            var rows=[]; res[0].forEach(function(d){ var r=d.data(); rows.push({childId:r.childId||'', name:r.name, status:r.status, date:r.date, uid:r.uid||'', prayer:r.prayer||'', time:r.time||''}) });
            return {kids:kids, rows:rows};
          }).catch(function(){ return {kids:[], rows:[]} });
        })).then(function(parts){
          var kids=[], rows=[];
          parts.forEach(function(p){ kids=kids.concat(p.kids); rows=rows.concat(p.rows) });
          rows.sort(function(a,b){ return ((b.date||'')+(b.time||'')) < ((a.date||'')+(a.time||'')) ? -1 : (((b.date||'')+(b.time||'')) > ((a.date||'')+(a.time||'')) ? 1 : 0) });
          var st=buildStats(kids, rows, rg);
          // الأطفال بيقروا ترتيبهم من العدّادات؛ بنحدّثها هنا وإحنا أصلاً قارين السطور
          qaTallyRefresh(null, kids, rows).catch(function(){});
          return {ok:true, range:range, from:rg.from, to:rg.to, list:st.list, daysTotal:st.daysTotal};
        });
      });
    });
  };

  /* ---------- إنشاء وإدارة ---------- */
  // تعديل اسم الجروب — للمالك والمدير بس
  Cloud.renameGroup = function(arg){
    var uid = arg && arg.token, gid = String((arg&&arg.groupId)||''), name = String((arg&&arg.name)||'').trim();
    if (name.length < 2) return Promise.resolve({ok:false, error:'اكتب اسم الجروب'});
    return requireMember(uid).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('تعديل اسم الجروب للمالك والمديرين بس');
      return db.collection('groups').doc(gid).get().then(function(d){
        if (!d || !d.exists) return {ok:false, error:'الجروب مش موجود'};
        return db.collection('groups').doc(gid).update({name:name, renamedAt:Date.now(), renamedBy:uid})
          .then(function(){ return {ok:true, name:name} });
      });
    });
  };
  // أرشفة الجروب: يختفي من القوايم والشاشات، والبيانات تفضل مكانها (مفيش حذف)
  Cloud.archiveGroup = function(arg){
    var uid = arg && arg.token, gid = String((arg&&arg.groupId)||''), back = !!(arg && arg.restore);
    return requireMember(uid).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('أرشفة الجروب للمالك والمديرين بس');
      return db.collection('groups').doc(gid).update({archived: !back, archivedAt: back?0:Date.now(), archivedBy: back?'':uid})
        .then(function(){ return {ok:true, archived:!back} });
    });
  };
  Cloud.addGroup = function(arg){
    var uid = arg && arg.token, name=String((arg&&arg.name)||'').trim();
    if (name.length<2) return Promise.resolve({ok:false, error:'اكتب اسم المجموعة'});
    return requireMember(uid).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('المشرف مش بينشئ مجموعات');
      return db.collection('groups').add({name:name, createdAt:Date.now(), by:uid})
        .then(function(ref){ return {ok:true, id:ref.id, name:name} });
    });
  };

  Cloud.addManager = function(arg){
    var uid = arg && arg.token, name = String((arg&&arg.name)||'').trim();
    return requireMember(uid).then(function(m){
      if (m.role !== 'owner') throw new Error('تعيين النواب للمالك بس');
      return newCode().then(function(code){
        return db.collection('staff').add({name:name, role:'manager', code:code, used:false, groupIds:[], createdAt:Date.now()})
          .then(function(ref){
            return db.collection('codes').doc(code).set({role:'manager', name:name, groupIds:[], used:false, createdAt:Date.now(), exp:codeExp(), by:uid, staffId:ref.id})
              .then(function(){ return {ok:true, name:name, code:code} });
          });
      });
    });
  };

  Cloud.addSupervisor = function(arg){
    var uid = arg && arg.token, name=String((arg&&arg.name)||'').trim(), gid = arg && arg.groupId;
    if (name.length<2) return Promise.resolve({ok:false, error:'اكتب اسم المشرف'});
    return requireMember(uid).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('مش مسموح');
      return newCode().then(function(code){
        var groupIds = gid ? [gid] : [];
        return db.collection('staff').add({name:name, role:'supervisor', code:code, used:false, groupIds:groupIds, createdAt:Date.now()})
          .then(function(ref){
            return db.collection('codes').doc(code).set({role:'supervisor', name:name, groupIds:groupIds, used:false, createdAt:Date.now(), exp:codeExp(), by:uid, staffId:ref.id})
              .then(function(){ return {ok:true, name:name, code:code} });
          });
      });
    });
  };

  Cloud.assignSupervisor = function(arg){
    var uid = arg && arg.token, supId = arg && arg.supervisorId, gid = arg && arg.groupId, on = !!(arg && arg.on);
    return requireMember(uid).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('مش مسموح');
      var ref = db.collection('staff').doc(supId);
      return ref.get().then(function(d){
        if (!d.exists) return {ok:false, error:'المشرف مش موجود'};
        var s = d.data(), ids = (s.groupIds||[]).slice();
        var i = ids.indexOf(gid);
        if (on && i<0) ids.push(gid);
        if (!on && i>-1) ids.splice(i,1);
        return ref.update({groupIds:ids}).then(function(){
          // لازم كمان عضويته في members تتحدّث، وإلا بيفضل شايف سجلات المجموعة اللي اتشال منها
          var jobs = [db.collection('members').where('staffId','==',supId).get().then(function(q){
            var ps=[]; q.forEach(function(d){ ps.push(d.ref.update({groupIds:ids}).catch(function(){})) }); return Promise.all(ps);
          }).catch(function(){})];
          jobs.push(db.collection('codes').doc(s.code).get().then(function(cd){
            if (!cd.exists) return null;
            return cd.ref.update({groupIds:ids}).catch(function(){});
          }).catch(function(){}));
          return Promise.all(jobs).then(function(){ return {ok:true} });
        });
      });
    });
  };

  Cloud.addChild = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId, name=String((arg&&arg.name)||'').trim();
    if (name.length<2) return Promise.resolve({ok:false, error:'اكتب اسم الطفل'});
    return requireMember(uid).then(function(m){
      var admin = isAdminRole(m.role);
      var sup = m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1;
      if (!admin && !sup) throw new Error('المجموعة دي مش تحت إشرافك');
      return newCode().then(function(code){
        var batch = db.batch();
        var childRef = db.collection('groups').doc(gid).collection('children').doc();
        batch.set(childRef, {name:name, code:code, used:false, createdAt:Date.now(), by:uid});
        batch.set(db.collection('codes').doc(code), {role:'child', name:name, groupId:gid, childId:childRef.id, used:false, createdAt:Date.now(), exp:codeExp(), by:uid});
        batch.update(db.collection('groups').doc(gid), {kidsCount: firebase.firestore.FieldValue.increment(1)});
        return batch.commit().then(function(){ return {ok:true, name:name, code:code, id:childRef.id} });
      });
    });
  };

  Cloud.newChildCode = function(arg){
    var uid = arg && arg.token, childId = arg && arg.childId;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var gid = (arg && arg.groupId) || (m.role==='supervisor' ? (m.groupIds||[])[0] : null);
      if (!gid) throw new Error('المجموعة مش محددة');
      // نفس قاعدة الحذف: المشرف مايشتغلش على مجموعة مش تحت إشرافه
      groupAccess(m, gid);
      var childRef = db.collection('groups').doc(gid).collection('children').doc(childId);
      return childRef.get().then(function(d){
        if (!d.exists) throw new Error('الطفل مش موجود');
        var c = d.data();
        return newCode().then(function(code){
          var oldCode = String(c.code || '');
          var oldUid = String(c.uid || '');
          var batch = db.batch();
          batch.update(d.ref, {code:code, used:false, uid:null});
          batch.set(db.collection('codes').doc(code), {role:'child', name:c.name, groupId:d.ref.parent.parent.id, childId:childId, used:false, createdAt:Date.now(), exp:codeExp(), by:uid});
          return batch.commit().then(function(){
            var jobs = [];
            if (oldCode && oldCode !== code){
              // v254b: المشرف مش مسموح له يعلّم الكود مستخدم (القاعدة بتطلب usedBy == auth.uid)،
              // فالرفض كان بيتبلع والكود القديم يفضل شغال. الحذف مسموح للمشرف لكود طفل جروبه.
              jobs.push(db.collection('codes').doc(oldCode).update({used:true, usedBy:'replaced', usedAt:Date.now()})
                .catch(function(){ return db.collection('codes').doc(oldCode).delete() })
                .catch(function(){}));
            }
            if (oldUid){
              jobs.push(db.collection('members').doc(oldUid).delete().catch(function(){}));
            }
            return Promise.all(jobs).then(function(){ return {ok:true, name:c.name, code:code} });
          });
        });
      });
    });
  };

  /* حذف حساب مشرف/مدير: المدير والمالك يحذفوا المشرفين، والمالك بس يحذف المديرين.
     رسايل الشخص المحذوف تفضل في الغرف باسمه (قرار هاني). */
  Cloud.deleteStaff = function(arg){
    var uid = arg && arg.token, staffId = (arg && arg.staffId) || null;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var find = staffId
        ? db.collection('staff').doc(staffId).get().then(function(d){ return d.exists ? d : null })
        : db.collection('staff').where('code','==',(m.code||'__none__')).limit(1).get().then(function(q){ return q.empty ? null : q.docs[0] });
      return find.then(function(d){
        if (!d) throw new Error('الحساب مش موجود');
        var s = d.data();
        var self = !!(m.code && s.code === m.code);
        if (s.role==='owner') throw new Error('حساب المالك مش بيتحذف');
        if (s.role==='manager' && !self && m.role!=='owner') throw new Error('حذف المديرين للمالك بس');
        if (s.role==='supervisor' && !self && !isAdminRole(m.role)) throw new Error('مش مسموح');
        var batch = db.batch();
        batch.delete(d.ref);
        if (s.code) batch.delete(db.collection('codes').doc(s.code));
        return batch.commit().then(function(){
          var jobs = [];
          if (self) {
            jobs.push(db.collection('members').doc(uid).delete().catch(function(){}));
          } else if (s.code) {
            jobs.push(db.collection('members').where('code','==',s.code).get().then(function(q){
              var b = db.batch(); q.forEach(function(x){ b.delete(x.ref) }); return b.commit();
            }).catch(function(){}));
          }
          return Promise.all(jobs);
        }).then(function(){
          Cloud.clearCache();
          return {ok:true, name:s.name||''};
        });
      });
    });
  };
  Cloud.deleteMyAccount = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role==='owner') throw new Error('حساب المالك مش بيتحذف');
      // الطفل: عضويته بس هي اللي بتتشال. سجلاته بتفضل في الجروب، ومفيش أي حاجة في جروبات تانية بتتمسح.
      if (m.role==='child') return db.collection('members').doc(uid).delete().then(function(){
        Cloud.clearCache(); return {ok:true, name:m.name||''};
      });
      // صاحب الحساب: يمسح سطره في staff وكوده وعضويته — من غير أي قراءة (القواعد بتسمح له بحذف سطره هو)
      if (!m.staffId) return Cloud.deleteStaff({token: uid});
      var batch = db.batch();
      batch.delete(db.collection('staff').doc(m.staffId));
      if (m.code) batch.delete(db.collection('codes').doc(m.code));
      return batch.commit().then(function(){
        return db.collection('members').doc(uid).delete().catch(function(){});
      }).then(function(){ Cloud.clearCache(); return {ok:true, name:m.name||''} });
    });
  };

  Cloud.deleteChild = function(arg){
    var uid = arg && arg.token, childId = arg && arg.childId;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var gid = (arg && arg.groupId) || (m.role==='supervisor' ? (m.groupIds||[])[0] : null);
      if (!gid) throw new Error('المجموعة مش محددة');
      groupAccess(m, gid);
      var childRef = db.collection('groups').doc(gid).collection('children').doc(childId);
      return childRef.get().then(function(d){
        if (!d.exists) throw new Error('الطفل مش موجود');
        var c = d.data() || {};
        var batch = db.batch();
        batch.delete(d.ref);
        // v254: العدّاد ما ينزلش تحت الصفر — increment(-1) على صفر بيرجّع -1
        // والقاعدة بترفض السالب فالدفعة كلها بتفشل (المشرف ما يقدرش يمسح طفل)
        return db.collection('groups').doc(gid).get().catch(function(){ return null }).then(function(gd){
          var kc = (gd && gd.exists) ? Number((gd.data()||{}).kidsCount||0) : 0;
          if (kc > 0) batch.update(db.collection('groups').doc(gid), {kidsCount: firebase.firestore.FieldValue.increment(-1)});
          return batch.commit();
        }).then(function(){
          // مسح الكود للمالك/المدير بس — للمشرف بيفشل بهدوء ومش بيلغي الحذف
          if (c.code) db.collection('codes').doc(String(c.code)).delete().catch(function(){});
          // من غير مسح عضويته، حسابه يفضل قادر يقرا سجلات المجموعة
          var jobs = [];
          if (c.uid) jobs.push(db.collection('members').doc(c.uid).delete().catch(function(){}));
          if (c.uid) jobs.push(db.collection('groups').doc(gid).collection('people').doc(c.uid).delete().catch(function(){}));
          return Promise.all(jobs).then(function(){ Cloud.clearCache(); return {ok:true, name:c.name||''} });
        });
      });
    });
  };

  /* نقل الطفل لمجموعة تانية — نقل مش نسخ (قرار هاني):
     مستند الطفل + الكود + العضوية + عدّاد المجموعتين في دفعة واحدة،
     وبعدها كل سجلات صلواته بتتنقل للمجموعة الجديدة وتتشال من القديمة،
     عشان تقرير المشرف القديم متبقاش فيه سجلات مكررة.
     المدير والمالك بس — المشرف شايف جروبه هو بس. */
  Cloud.moveChild = function(arg){
    var uid = arg && arg.token, fromGid = arg && arg.fromGroupId,
        toGid = arg && arg.toGroupId, childId = arg && arg.childId;
    if (!childId) return Promise.resolve({ok:false, error:'الطفل مش محدد'});
    if (!fromGid || !toGid) return Promise.resolve({ok:false, error:'اختار المجموعة الجديدة'});
    if (fromGid === toGid) return Promise.resolve({ok:false, error:'الطفل في المجموعة دي خلاص'});
    return requireMember(uid).then(function(m){
      if (m.role === 'child') throw new Error('مش مسموح');
      if (!isAdminRole(m.role)) throw new Error('نقل الطفل بين المجموعات للمدير والمالك بس');
      var srcRef = db.collection('groups').doc(fromGid).collection('children').doc(childId);
      return Promise.all([srcRef.get(), db.collection('groups').doc(toGid).get()]).then(function(res){
        var d = res[0], gd = res[1];
        if (!d.exists) throw new Error('الطفل مش موجود في المجموعة دي');
        if (!gd.exists) throw new Error('المجموعة الجديدة مش موجودة');
        var c = d.data() || {};
        var nmx = nm(c.name);
        var dstRef = db.collection('groups').doc(toGid).collection('children').doc(childId);
        var inc = firebase.firestore.FieldValue.increment;
        var b = db.batch();
        b.set(dstRef, {name:nmx, code:c.code||'', used:!!c.used, uid:c.uid||null,
                       createdAt:c.createdAt||Date.now(), by:uid, movedFrom:fromGid, movedAt:Date.now()});
        b.delete(d.ref);
        if (c.code) b.set(db.collection('codes').doc(String(c.code)),
          {role:'child', name:nmx, groupId:toGid, childId:childId, used:!!c.used,
           createdAt:c.createdAt||Date.now(), by:uid}, {merge:true});
        if (c.uid) b.set(db.collection('members').doc(c.uid), {groupId:toGid, childId:childId}, {merge:true});
        b.update(db.collection('groups').doc(fromGid), {kidsCount: inc(-1)});
        b.update(db.collection('groups').doc(toGid), {kidsCount: inc(1)});
        return b.commit().then(function(){
          // تنظيف: أي عضوية قديمة لنفس الطفل (جهاز/كود قديم بuid تاني) تتشال،
          // عشان الجلسة القديمة متبقاش قادرة تقرا أو تكتب في الجروب القديم.
          var cleanP = db.collection('members').where('childId','==',childId).get().then(function(q){
            var bb = db.batch(), n = 0;
            q.forEach(function(d){ if (c.uid && d.id === c.uid) return; bb.delete(db.collection('members').doc(d.id)); n++ });
            return n ? bb.commit() : null;
          }).catch(function(){});
          if (!c.uid) return cleanP.then(function(){ return {moved:0, days:0} });
          // دليل الأشخاص: لو الطفل مسجل في المجموعة القديمة، ننقله كمان (أفضل محاولة)
          try{
            db.collection('groups').doc(fromGid).collection('people').doc(c.uid).get().then(function(pd){
              if (!pd.exists) return null;
              var pdata = pd.data() || {}; pdata.groupId = toGid;
              return db.collection('groups').doc(toGid).collection('people').doc(c.uid).set(pdata,{merge:true})
                .then(function(){ return pd.ref.delete() });
            }).catch(function(){});
          }catch(e){}
          // بنجيب سجلات الطفل بطريقتين: بالـchildId (بتلقط السجلات اللي اتكتبت بأي uid قديم
          // لو الطفل خد كود جديد، وبالـuid بتاعه الحالي) — من غير تكرار.
          var logCol = db.collection('groups').doc(fromGid).collection('log');
          var qs = [logCol.where('childId','==',childId).get()];
          if (c.uid) qs.push(logCol.where('uid','==',c.uid).get());
          return cleanP.then(function(){ return Promise.all(qs) }).then(function(snaps){
            var rows = [], seenIds = {};
            snaps.forEach(function(q){
              q.forEach(function(x){
                if (seenIds[x.id]) return; seenIds[x.id]=1;
                var data = (typeof x.data === 'function') ? (x.data() || {}) : (x.d || {});
                rows.push({id:x.id, data:data});
              });
            });
            var moved = 0, days = {};
            var seq = Promise.resolve();
            for (var i=0;i<rows.length;i+=400){
              (function(chunk){
                seq = seq.then(function(){
                  var bb = db.batch();
                  chunk.forEach(function(x){
                    var data = x.data;
                    data.groupId = toGid;
                    bb.set(db.collection('groups').doc(toGid).collection('log').doc(x.id), data);
                    bb.delete(db.collection('groups').doc(fromGid).collection('log').doc(x.id));
                    moved++; if (data.date) days[data.date]=1;
                  });
                  return bb.commit();
                });
              })(rows.slice(i, i+400));
            }
            return seq.then(function(){ return {moved:moved, days:Object.keys(days).length} });
          });
        }).then(function(r){
          return {ok:true, name:nmx, code:c.code||'', moved:r.moved||0, days:r.days||0};
        });
      });
    });
  };

  // Text instructions are received as data only; never auto-executed.
  function monitorInbox(uid){ return db.collection('monitorInbox').doc(uid).collection('instructions') }
  function monitorSession(arg, expectedRole, run){
    var uid=authUid(), epoch=authEpoch;
    function current(){ if (!uid || authUid()!==uid || authEpoch!==epoch) throw new Error('session-mismatch') }
    return Promise.resolve().then(function(){
      current();
      if (!arg || arg.token!==uid) throw new Error('session-mismatch');
      return db.collection('members').doc(uid).get({source:'server'});
    }).then(function(d){
      current();
      var got=(d.exists && (d.data()||{}).role)||'';
      // المالك بيعمل نفس شغل مدير المشرفين في التلقين والصلاحيات
      var okRole = (got===expectedRole) || (expectedRole==='manager' && got==='owner');
      if (!okRole) throw new Error('مش مسموح');
      return run(uid,current);
    }).catch(function(e){ return {ok:false,error:(e&&e.message)||'مش مسموح'} });
  }
  function monitorConfigRef(){ return db.collection('monitorSettings').doc('active') }
  /* ===== المراقب: مش حساب عميل (v263) =====
     المراقب مش مستخدم بيدخل التطبيق. اللي بيدخل: المالك والمديرين والمشرفين والطلبة.
     ردود المراقب بتتكتب من الوركر بحساب الخدمة، والقواعد بتمنع أي عميل يكتب صف بدور monitor.
     هنا في العميل: قراءة وكتابة الشات للمالك/المدير بس. */
  Cloud.monitorAccess = function(arg){
    return monitorSession(arg,'manager',function(uid,current){
      return monitorConfigRef().get({source:'server'}).then(function(d){
        current();
        if(!d.exists) return {ok:false,error:'إعدادات المراقب لسه مش متجهزة'};
        var p=(d.data()||{}).permissions||{};
        return {ok:true,permissions:{kids:p.kids===true,supervisors:p.supervisors===true}};
      });
    });
  };
  Cloud.setMonitorAccess = function(arg){
    if(!arg || typeof arg.kids!=='boolean' || typeof arg.supervisors!=='boolean') return Promise.resolve({ok:false,error:'إعداد غير صالح'});
    return monitorSession(arg,'manager',function(uid,current){
      return monitorConfigRef().update({permissions:{kids:arg.kids,supervisors:arg.supervisors}}).then(function(){current();return {ok:true}});
    });
  };
  /* ===== غرفة التلقين القديمة: قراءة بصفحات، للمالك/المدير بس (للترحيل) ===== */
  var MON_PAGE = 25;
  function monTs(v){ return (v && typeof v.toMillis==='function') ? v.toMillis() : (Number(v)||0) }
  // الغرفة القديمة كانت monitorInbox/<uid حساب المراقب القديم>. الuid ده لسه محفوظ في
  // monitorSettings/active، فبنقراه بدل ما نخمّن مسار.
  function legacyInboxUid(){
    return monitorConfigRef().get({source:'server'}).then(function(d){
      var u=String((d && d.exists && (d.data()||{}).uid) || 'app');
      return u.indexOf('/')===-1 ? u : 'app';
    }).catch(function(){ return 'app' });
  }
  Cloud.readMonitorInstructions = function(arg){
    var before=Number((arg&&arg.before)||0);
    return monitorSession(arg,'manager',function(uid,current){
      return legacyInboxUid().then(function(target){
        current();
      // صفحة أقدم: شرط على نفس الحقل اللي بنرتب بيه (مجال واحد، مفيش فهرس مركّب مطلوب)
      var q=monitorInbox(target);
      if (before>0) q=q.where('createdAt','<',new Date(before));
      q=q.orderBy('createdAt','desc');
      return q.limit(MON_PAGE).get({source:'server'}).then(function(s){
        current();
        var rows=[];
        s.forEach(function(d){ var v=d.data()||{}; rows.push({id:d.id,senderUid:v.senderUid,text:v.text,createdAt:v.createdAt,ts:monTs(v.createdAt)}); });
        var last=rows.length?rows[rows.length-1].ts:0;
        return {ok:true,instructions:rows,nextCursor:last,hasMore:rows.length===MON_PAGE};
      });
      });
    });
  };

  /* ===== شات غرفة المراقب ===== */
  var MON_CHAT_LIMIT = 100, MON_TEXT_MAX = 2000, MON_MEDIA_MAX = 900000;
  var MON_KINDS = {text:1, photo:1, file:1, voice:1};
  function monChatCol(){ return db.collection('monitorChat') }
  function monRow(d){
    var v=d.data()||{};
    return {id:d.id, uid:v.uid||'', role:v.role||'', name:v.name||'', kind:v.kind||'text',
      text:v.text||'', media:v.media||'', fname:v.fname||'',
      bot:v.bot===true, verified:v.verified===true, migrated:v.migrated===true, originUid:v.originUid||'',
      ts:Number(v.ts)||monTs(v.createdAt), seen:Array.isArray(v.seen)?v.seen:[],
      createdAt:monTs(v.createdAt)};
  }
  Cloud.monitorChatList = function(arg){
    var after=Number((arg&&arg.after)||0), before=Number((arg&&arg.before)||0);
    return monitorSession(arg,'manager',function(uid,current){
      var col=monChatCol(), q;
      if (after>0) q=col.where('ts','>',after).orderBy('ts','asc').limit(200);
      else if (before>0) q=col.where('ts','<',before).orderBy('ts','desc').limit(50);
      else q=col.orderBy('ts','desc').limit(MON_CHAT_LIMIT);
      return q.get({source:'server'}).then(function(s){
        current();
        var rows=[]; s.forEach(function(d){ rows.push(monRow(d)) });
        if (!after) rows.reverse();
        var last=0; rows.forEach(function(r){ if (r.ts>last) last=r.ts });
        return {ok:true,rows:rows,last:last};
      });
    });
  };
  Cloud.monitorChatSend = function(arg){
    var kind=String((arg&&arg.kind)||'text'), text=String((arg&&arg.text)||''),
        media=String((arg&&arg.media)||''), fname=String((arg&&arg.fname)||'');
    if (!MON_KINDS[kind]) return Promise.resolve({ok:false,error:'نوع رسالة غير معروف'});
    if (kind==='text' && !text.trim()) return Promise.resolve({ok:false,error:'اكتب الرسالة الأول'});
    if (text.length>MON_TEXT_MAX) return Promise.resolve({ok:false,error:'الرسالة طويلة — لحد ٢٠٠٠ حرف'});
    if (kind!=='text' && !media) return Promise.resolve({ok:false,error:'الملف مش مرفوع'});
    if (media.length>MON_MEDIA_MAX) return Promise.resolve({ok:false,error:'الملف كبير — لحد ٦٠٠ كيلو'});
    return monitorSession(arg,'manager',function(uid,current){
      return memberOf(uid).then(function(m){
        current();
        var nm=String((m&&m.name)||'');
        if (nm==='مراقب' || nm==='المراقب') nm='عضو';   // نفس قاعدة memberChatName في القواعد
        var row={uid:uid, role:(m&&m.role)||'', name:nm, kind:kind,
          text:text.slice(0,MON_TEXT_MAX),
          media:(kind==='text'?'':media), fname:(kind==='file'?fname.slice(0,60):''),
          dur:(kind==='voice'?(Number(arg&&arg.dur)||0):0),
          ts:Date.now(), createdAt:firebase.firestore.FieldValue.serverTimestamp(), seen:[uid]};
        // أوفلاين: Firestore بيخزّن الكتابة في الطابور ويسكت — فبنسيبها ١٥ ثانية وبعدها بنعلّمها فشل
        var write=monChatCol().add(row).then(function(ref){ return {ok:true,id:ref.id,ts:row.ts} });
        return new Promise(function(resolve){
          var done=false;
          var t=setTimeout(function(){ if(done) return; done=true; resolve({ok:false,error:'النت بطيء — الرسالة ما اتبعتتش، جرّب تاني'}) }, 15000);
          write.then(function(v){ if(done) return; done=true; clearTimeout(t); current(); resolve(v) },
                     function(e){ if(done) return; done=true; clearTimeout(t); resolve({ok:false,error:(e&&e.message)||'مبعتتش'}) });
        });
      });
    });
  };
  Cloud.monitorChatSeen = function(arg){
    var ids=Array.isArray(arg&&arg.ids)?arg.ids.slice(0,50):[];
    if (!ids.length) return Promise.resolve({ok:true});
    return monitorSession(arg,'manager',function(uid,current){
      var col=monChatCol();
      return Promise.all(ids.map(function(id){
        return col.doc(String(id)).update({seen:firebase.firestore.FieldValue.arrayUnion(uid)}).catch(function(){ return null });
      })).then(function(){ current(); return {ok:true} });
    });
  };
  /* الرد بيتكتب من الوركر (حساب خدمة) — العميل بيطلب الرد بس، ومابيكتبش نص المراقب */
  // v271: تفضيلات عرض شخصية للغرفة — إخفاء رسالة أو مسح الغرفة من غير ما نلمس أي سجل
  function monPrefsDoc(){ return db.collection('monitorChatPrefs').doc(authUid()) }
  Cloud.monitorChatPrefs = function(){
    return monitorSession({token:authUid()},'manager',function(uid,current){
      current();
      return monPrefsDoc().get({source:'server'}).then(function(d){
        var v=(d&&d.exists&&d.data())||{};
        return {ok:true, hidden:Array.isArray(v.hidden)?v.hidden:[], clearedAt:Number(v.clearedAt||0)};
      });
    }).catch(function(e){ return {ok:false, error:(e&&e.message)||'مش قادر أجيب إعدادات الغرفة'} });
  };
  // إخفاء رسالة عند المستخدم ده بس (مش بتتمسح من قاعدة البيانات)
  Cloud.monitorChatHide = function(arg){
    var id=String((arg&&arg.id)||'');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) return Promise.resolve({ok:false,error:'رسالة غير معروفة'});
    return monitorSession({token:authUid()},'manager',function(uid,current){
      current();
      return db.runTransaction(function(tx){
        return tx.get(monPrefsDoc()).then(function(snap){
          var v=(snap&&snap.exists&&snap.data())||{};
          var hidden=(Array.isArray(v.hidden)?v.hidden:[]).slice(-199);
          if (hidden.indexOf(id)<0) hidden.push(id);
          tx.set(monPrefsDoc(), {hidden:hidden, clearedAt:Number(v.clearedAt||0), at:Date.now()});
          return {ok:true, hidden:hidden, clearedAt:Number(v.clearedAt||0)};
        });
      });
    }).catch(function(e){ return {ok:false, error:(e&&e.message)||'مش قادر أخفي الرسالة'} });
  };
  // مسح الغرفة عند المستخدم ده: بنسجّل وقت، وكل اللي قبله بيتخفي عنده — السجلات زي ما هي
  Cloud.monitorChatClear = function(){
    return monitorSession({token:authUid()},'manager',function(uid,current){
      current();
      var now=Date.now();
      return monPrefsDoc().set({hidden:[], clearedAt:now, at:now}, {merge:true}).then(function(){
        return {ok:true, clearedAt:now};
      });
    }).catch(function(e){ return {ok:false, error:(e&&e.message)||'مش قادر أمسح الغرفة'} });
  };
  Cloud.monitorChatAsk = function(arg){
    var messageId=String((arg&&arg.messageId)||'');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(messageId)) return Promise.resolve({ok:false,error:'رسالة غير معروفة'});
    var ep = (typeof window!=='undefined' && window.SHEET_SETTINGS_ENDPOINT) || '';
    if (!/^https:\/\/[^\s?#]+$/.test(String(ep||''))) return Promise.resolve({ok:false,error:'خدمة المراقب مش متاحة دلوقتي'});
    return monitorSession(arg,'manager',function(uid,current){
      var u=auth.currentUser;
      if (!u || typeof u.getIdToken!=='function') throw new Error('no-session');
      return u.getIdToken().then(function(tk){
        current();
        return fetch(String(ep)+'/monitorChatReply',{method:'POST',credentials:'omit',redirect:'error',
          headers:{'Content-Type':'application/json','Authorization':'Bearer '+tk},
          body:JSON.stringify({data:{messageId:messageId,ver:(function(){try{
            var v=(typeof window!=='undefined'&&window.APP_VERSION)?String(window.APP_VERSION):'';
            if(!v&&typeof document!=='undefined'){ var m=document.querySelector('meta[name="app-version"]'); if(m) v=String(m.getAttribute('content')||'') }
            return /^[0-9]{1,6}$/.test(v)?v:'0';
          }catch(e){ return '0' }})()}})});
      }).then(function(r){ current(); if(!r||!r.ok) throw new Error('monitor-unavailable'); return r.json() }).then(function(j){
        current();
        var out=(j&&j.result)||{};
        if (!out.ok) return {ok:false,error:out.error==='rate-limited'?'المراقب رد على الرسالة دي كفاية':'المراقب مش قادر يرد دلوقتي'};
        // v268: طلب ملف بيرجع حمولة جاهزة من السجلات، والتطبيق هو اللي بيعمل الملف
        return {ok:true,text:out.text||'',export:(out&&out.export)||null};
      });
    }).catch(function(e){ return {ok:false,error:(e&&e.message==='monitor-unavailable')?'خدمة المراقب مش متاحة دلوقتي':'المراقب مش قادر يرد دلوقتي'} });
  };
  /* ترحيل تعليمات الغرفة القديمة لرسايل في الشات. معرّف ثابت (mig_<id>) وبنكتب الناقص بس،
     فالتشغيل التاني مايكررش حاجة ومايعدلش صف موجود. */
  Cloud.monitorChatMigrate = function(arg){
    return monitorSession(arg,'manager',function(uid,current){
      return memberOf(uid).then(function(m){
        var nm=String((m&&m.name)||''); if (nm==='مراقب' || nm==='المراقب') nm='عضو';
        return legacyInboxUid().then(function(legacyUid){
          return monitorInbox(legacyUid).get({source:'server'});
        }).then(function(s){
          current();
          var docs=[]; s.forEach(function(d){ docs.push(d) });
          return monChatCol().get({source:'server'}).then(function(all){
            current();
            var have={}; all.forEach(function(d){ have[d.id]=1 });
            var todo=docs.filter(function(d){ return !have['mig_'+d.id] });
            var done=0;
            function step(i){
              if (i>=todo.length){ current(); return {ok:true,moved:done,skipped:docs.length-todo.length} }
              var d=todo[i], v=d.data()||{};
              var ts=monTs(v.createdAt)||Date.now();
              return monChatCol().doc('mig_'+d.id).set({
                uid:uid, role:(m&&m.role)||'manager', name:nm, kind:'text',
                text:String(v.text||'').slice(0,MON_TEXT_MAX), media:'', fname:'',
                ts:ts, createdAt:firebase.firestore.FieldValue.serverTimestamp(), seen:[uid],
                migrated:true, originUid:String(v.senderUid||'').slice(0,128)}, {merge:false})
                .then(function(){ done++; return step(i+1) })
                .catch(function(){ return step(i+1) });
            }
            return step(0);
          });
        });
      });
    });
  };
  window.Cloud = Cloud;
  /* ===== كاش في الميموري: التنقل جوه البرنامج من غير قراءة سيرفر كل مرة ===== */
  var CACHE = Object.create(null), cacheUid = '', authEpoch = 0;
  function authUid(){ return (auth.currentUser && auth.currentUser.uid) || '' }
  function resetAccountCache(uid){
    if (uid === cacheUid) return;
    var old = cacheUid;
    cacheUid = uid; authEpoch++; Cloud.clearCache();
    if (old && typeof window.onSalahAccountChanged==='function') window.onSalahAccountChanged(old, uid);
  }
  Cloud.currentUid = authUid;
  Cloud.accountEpoch = function(){ resetAccountCache(authUid()); return authEpoch };
  Cloud.clearCache = function(){ CACHE = Object.create(null); MEMB.id=null; MEMB.p=null; MEMB.at=0 };
  auth.onAuthStateChanged(function(u){ resetAccountCache((u && u.uid) || '') });
  function memoCall(key, ttl, fn){
    var uid = authUid(); resetAccountCache(uid);
    if (!uid) return fn();
    var store = CACHE, epoch = authEpoch;
    key = JSON.stringify([uid,key]);
    var c = store[key], now = Date.now();
    if (c && (now - c.at) < ttl) return Promise.resolve(c.v);
    return fn().then(function(v){
      if (authEpoch !== epoch || authUid() !== uid) throw new Error('session-mismatch');
      if (CACHE === store && v && v.ok !== false) store[key] = {v:v, at:Date.now()};
      return v;
    });
  }
  (function(){
    var _home = Cloud.adminHome, _group = Cloud.groupData, _log = Cloud.groupLog, _rank = Cloud.rank;
    Cloud.adminHome = function(a){ return memoCall(['home'], 120000, function(){ return _home(a) }) };
    Cloud.groupData = function(a){ return memoCall(['group',a && a.groupId], 300000, function(){ return _group(a) }) };
    Cloud.groupLog = function(a){ return memoCall(['log',a && a.groupId,a && a.range || 'day'], 60000, function(){ return _log(a) }) };
    Cloud.rank = function(a){ return memoCall(['rank',a && a.range || 'month'], 60000, function(){ return _rank(a) }) };
    // v254: أسماء الدوال الحقيقية — كان فيها delChild وmarkPrayer وexportSheet
    // اللي مش موجودة، فالكاش مكانش بيتفضّى بعد الكتابة والشاشة تفضل قديمة
    var WRITES = ['addGroup','addChild','deleteChild','moveChild','newChildCode','addSupervisor','assignSupervisor','addManager','saveTemplates','submitPrayer','attachAudio','setMyName','chatSend','dmSend','inboxPull','supChatSend','staffSend','adminChatSend','chatDelete','supChatDelete','staffDelete','adminChatDelete','postAdhan','sheetSummary','renameGroup','archiveGroup','renameMember','deleteStaff','deleteMyAccount','cleanTest'];
    WRITES.forEach(function(n){
      var f = Cloud[n]; if (typeof f !== 'function') return;
      Cloud[n] = function(a){ Cloud.clearCache(); return f(a) };
    });
    // لو التوكن المحفوظ على الجهاز بقى مش هو جلسة Firebase الحالية (بعد تبديل حساب مثلًا)
    // لا نعيد إسناد طلبات الشات والتقارير لجلسة أخرى.
    var boundCalls = /^(ask|voiceReport|supReport|adminHome|groupData|groupLog|rank|chat.*|dm.*|supChat.*|staff(List|Send|Seen|Delete)|adminChat.*)$/;
    Object.keys(Cloud).forEach(function(n){
      if (/^(cairoClock|cairoInstant)$/.test(n)) return;
      var f = Cloud[n]; if (typeof f !== 'function') return;
      Cloud[n] = function(a){
        var u = authUid(); resetAccountCache(u);
        if (u && a && typeof a === 'object' && a.token && a.token !== u){
          if (/^(supReport|readMonitorInstructions|monitorAccess|setMonitorAccess|monitorChat.*)$/.test(n)) return Promise.resolve({ok:false,error:'session-mismatch'});
          if (boundCalls.test(n)) return Promise.reject(new Error('session-mismatch'));
          a = Object.assign({}, a, {token:u});
        }
        return f(a);
      };
    });
  })();
  // مسار واحد لكل شاشات الشات (غرفة المجموعة والمحادثة المباشرة وشات المشرفين):
  // لو أول قراءة اترفضت والجلسة لسه بتستقر، بنستنى لحظة ونعيدها مرة واحدة
  // بدل ما نقول للمستخدم «الجلسة انتهت» على طول. ومبنلمسش الجلسة الحقيقية.
  (function(){
    function retryable(e){
      var s = String((e && (e.code || e.message)) || '');
      return /permission|denied|انتهت|unavailable|network|offline|timeout/i.test(s);
    }
    function retryRead(fn){
      return Promise.resolve().then(fn).catch(function(e){
        if (!retryable(e)) throw e;
        return new Promise(function(res){ setTimeout(res, 900) }).then(fn);
      });
    }
    ['chatList','dmList','supChatList','adminChatList','staffList'].forEach(function(k){
      var f = Cloud[k]; if (typeof f !== 'function') return;
      Cloud[k] = function(a){ return retryRead(function(){ return f(a) }) };
    });
  })();
})();

