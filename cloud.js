/* باك إند Firebase (Firestore) — نفس واجهة الـ API بتاعة النسخة التجريبية */
(function(){
  var cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.projectId || !window.firebase) return;

  if (!firebase.apps.length) firebase.initializeApp(cfg);
  var db = firebase.firestore();
  var auth = firebase.auth();

  var TIMES = {cache:null, day:null};

  function todayKey(){
    var x=new Date();
    return x.getFullYear()+'-'+('0'+(x.getMonth()+1)).slice(-2)+'-'+('0'+x.getDate()).slice(-2);
  }
  function nowHM(){
    var x=new Date();
    return ('0'+x.getHours()).slice(-2)+':'+('0'+x.getMinutes()).slice(-2);
  }
  function signedIn(){
    return new Promise(function(res,rej){
      var u = auth.currentUser;
      if (u) return res(u);
      auth.signInAnonymously().then(function(c){ res(c.user) }).catch(rej);
    });
  }
  function memberOf(uid){
    return db.collection('members').doc(uid).get().then(function(d){ return d.exists ? d.data() : null });
  }
  function requireMember(token){
    if (!token) return Promise.reject(new Error('الجلسة انتهت'));
    return memberOf(token).then(function(m){ if (!m) throw new Error('الجلسة انتهت'); return m });
  }
  function isAdminRole(r){ return r==='owner' || r==='manager' }
  function adhanTimes(){
    if (TIMES.cache && TIMES.day===todayKey()) return Promise.resolve(TIMES.cache);
    var url='https://api.aladhan.com/v1/timingsByCity?city=Cairo&country=Egypt&method=5';
    return fetch(url).then(function(r){ return r.json() }).then(function(j){
      var t=j.data.timings;
      var m={fajr:cut(t.Fajr), sunrise:cut(t.Sunrise), dhuhr:cut(t.Dhuhr), asr:cut(t.Asr),
             maghrib:cut(t.Maghrib), isha:cut(t.Isha)};
      TIMES.cache=m; TIMES.day=todayKey();
      return m;
    }).catch(function(){
      return {fajr:'05:06', sunrise:'06:39', dhuhr:'11:47', asr:'14:37', maghrib:'16:55', isha:'18:18'};
    });
  }
  function cut(s){ return String(s||'').slice(0,5) }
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
    });
  }
  function statusOf(time, t, key){
    return (time <= windowEnd(t,key)) ? 'ontime' : 'late';
  }

  var Cloud = {};

  /* ---------- دخول الطفل ---------- */
  Cloud.loginWithCode = function(arg){
    var code = String((arg&&arg.code)||'').trim();
    return signedIn().then(function(u){
      return db.collection('codes').doc(code).get().then(function(snap){
        if (!snap.exists) return {ok:false, error:'الكود مش صح.'};
        var c = snap.data();
        if (c.role !== 'child') return {ok:false, error:'الكود ده مش كود طالب.'};
        if (c.used) return {ok:false, error:'الكود ده اتستخدم قبل كده.'};
        var childRef = db.collection('groups').doc(c.groupId).collection('children').doc(c.childId);
        var batch = db.batch();
        batch.set(db.collection('members').doc(u.uid), {
          role:'child', name:c.name, groupId:c.groupId, childId:c.childId, code:code, createdAt:Date.now()
        });
        batch.update(snap.ref, {used:true, usedBy:u.uid, usedAt:Date.now()});
        return batch.commit().then(function(){
          // بعد ما العضوية اتسجلت، نعلّم سطر الطفل (القواعد بتسمح للطفل يعدّل سطره هو بس)
          return childRef.update({used:true, uid:u.uid}).catch(function(){}).then(function(){
            return {ok:true, token:u.uid, name:c.name};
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
        var today = PRAYERS.map(function(p){
          var rec = recs[p.key];
          var st;
          if (rec) st = statusOf(rec.time, t, p.key);
          else if (now > windowEnd(t,p.key)) st = 'missing';
          else if (now < t[p.key]) st = 'notyet';
          else st = 'pending';
          return {key:p.key, label:p.label, adhan:t[p.key], recordedAt:rec?rec.time:null, status:st};
        });
        return {ok:true, name:m.name, group:g.name, today:today};
      });
    });
  };

  Cloud.submitPrayer = function(arg){
    var uid = arg && arg.token, prayer = arg && arg.prayer;
    return requireMember(uid).then(function(m){
      if (m.role !== 'child') throw new Error('مش مسموح');
      return adhanTimes().then(function(t){
        var time = nowHM();
        var id = todayKey()+'_'+prayer;
        return db.collection('groups').doc(m.groupId).collection('log').doc(uid+'_'+id).set({
          uid:uid, childId:m.childId, name:m.name, groupId:m.groupId, prayer:prayer,
          time:time, date:todayKey(), status:statusOf(time,t,prayer), audio:null, createdAt:Date.now()
        }).then(function(){ return {ok:true, time:time} });
      });
    });
  };

  Cloud.attachAudio = function(arg){
    var uid = arg && arg.token, prayer = arg && arg.prayer;
    return requireMember(uid).then(function(m){
      var ref = db.collection('groups').doc(m.groupId).collection('log').doc(uid+'_'+todayKey()+'_'+prayer);
      return ref.get().then(function(d){
        if (!d.exists) return {ok:false, error:'سجّل الصلاة الأول'};
        return ref.update({audio:arg.audio||'', mime:arg.mime||'', text:arg.text||''}).then(function(){ return {ok:true} });
      });
    });
  };

  /* ---------- غرفة الأطفال ---------- */
  Cloud.chatList = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      return db.collection('groups').doc(m.groupId).collection('chat').orderBy('ts').limitToLast(60).get()
        .then(function(q){
          var list=[];
          q.forEach(function(d){ var r=d.data(); list.push({id:d.id, name:r.name, text:r.text, time:r.time}) });
          return {ok:true, messages:list};
        });
    });
  };
  Cloud.chatSend = function(arg){
    var uid = arg && arg.token, txt=String((arg&&arg.text)||'').trim().slice(0,300);
    if (!txt) return Promise.resolve({ok:false, error:'الرسالة فاضية'});
    if (hasLink(txt)) return Promise.resolve({ok:false, error:'ممنوع تبعت روابط في الغرفة'});
    return requireMember(uid).then(function(m){
      return db.collection('groups').doc(m.groupId).collection('chat').add({
        name:m.name, text:txt, time:nowHM(), ts:Date.now(), uid:uid, role:m.role
      }).then(function(){ return {ok:true} });
    });
  };
  Cloud.chatDelete = function(arg){
    var uid = arg && arg.token, id = arg && arg.id;
    return requireMember(uid).then(function(m){
      if (!(isAdminRole(m.role) || m.role==='supervisor')) throw new Error('مش مسموح');
      return db.collection('groups').doc(m.groupId).collection('chat').doc(id).delete()
        .then(function(){ return {ok:true} });
    });
  };

  /* ---------- غرفة المشرفين لكل مجموعة ---------- */
  Cloud.supChatList = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId;
    return requireMember(uid).then(function(m){
      if (!(isAdminRole(m.role) || (m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1)))
        throw new Error('المجموعة دي مش تحت إشرافك');
      return db.collection('groups').doc(gid).collection('supchat').orderBy('ts').limitToLast(60).get()
        .then(function(q){
          var list=[];
          q.forEach(function(d){ var r=d.data(); list.push({id:d.id, name:r.name, text:r.text, time:r.time}) });
          return {ok:true, messages:list};
        });
    });
  };
  Cloud.supChatSend = function(arg){
    var uid = arg && arg.token, gid = arg && arg.groupId, txt=String((arg&&arg.text)||'').trim().slice(0,300);
    if (!txt) return Promise.resolve({ok:false, error:'الرسالة فاضية'});
    if (hasLink(txt)) return Promise.resolve({ok:false, error:'ممنوع تبعت روابط في الغرفة'});
    return requireMember(uid).then(function(m){
      if (!(isAdminRole(m.role) || (m.role==='supervisor' && (m.groupIds||[]).indexOf(gid)>-1)))
        throw new Error('المجموعة دي مش تحت إشرافك');
      return db.collection('groups').doc(gid).collection('supchat').add({
        name:m.name, text:txt, time:nowHM(), ts:Date.now(), uid:uid, role:m.role
      }).then(function(){ return {ok:true} });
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

  /* ---------- الغرفة الإدارية ---------- */
  Cloud.staffList = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      return db.collection('staffchat').orderBy('ts').limitToLast(80).get().then(function(q){
        var list=[];
        q.forEach(function(d){ var r=d.data(); list.push({id:d.id, name:r.name, role:r.role, text:r.text, time:r.time}) });
        return {ok:true, messages:list, me:m.name, role:m.role};
      });
    });
  };
  Cloud.staffSend = function(arg){
    var uid = arg && arg.token, txt=String((arg&&arg.text)||'').trim().slice(0,300);
    if (!txt) return Promise.resolve({ok:false, error:'الرسالة فاضية'});
    if (hasLink(txt)) return Promise.resolve({ok:false, error:'ممنوع تبعت روابط في الغرفة'});
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      return db.collection('staffchat').add({
        name:m.name, role:m.role, text:txt, time:nowHM(), ts:Date.now(), uid:uid
      }).then(function(){ return {ok:true} });
    });
  };
  Cloud.staffDelete = function(arg){
    var uid = arg && arg.token, id = arg && arg.id;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      return db.collection('staffchat').doc(id).delete().then(function(){ return {ok:true} });
    });
  };

  /* ---------- دخول الإدارة ---------- */
  Cloud.inviteLogin = function(arg){
    var code = String((arg&&arg.code)||'').trim(), expect = arg && arg.expect;
    return signedIn().then(function(u){
      return memberOf(u.uid).then(function(existing){
        if (existing && existing.role !== 'child'){
          return {ok:true, token:u.uid, role:existing.role, name:existing.name, groupIds:existing.groupIds||[]};
        }
        return db.collection('codes').doc(code).get().then(function(snap){
          if (!snap.exists) return {ok:false, error:'كود الدعوة مش صح.'};
          var c = snap.data();
          if (c.role === 'child') return {ok:false, error:'الكود ده كود طالب.'};
          if (c.used) return {ok:false, error:'كود الدعوة ده اتستخدم قبل كده.'};
          var okExpect = !expect || expect===c.role || (expect==='manager' && c.role==='owner');
          if (!okExpect) return {ok:false, error:'الكود ده بتاع '+(c.role==='owner'||c.role==='manager'?'مدير مشرفين':'مشرف')+'.'};
          var batch = db.batch();
          batch.set(db.collection('members').doc(u.uid), {
            role:c.role, name:c.name, groupIds:c.groupIds||[], staffId:c.staffId||null, code:code, createdAt:Date.now()
          });
          batch.update(snap.ref, {used:true, usedBy:u.uid, usedAt:Date.now()});
          return batch.commit().then(function(){
            return {ok:true, token:u.uid, role:c.role, name:c.name, groupIds:c.groupIds||[]};
          });
        });
      });
    });
  };
  Cloud.adminLogin = function(){ return Promise.resolve({ok:false, error:'ادخل بكود المدير.'}) };

  /* ---------- أول مرة: مالك التطبيق ---------- */
  Cloud.ownerExists = function(){
    return signedIn()
      .then(function(){ return db.collection('meta').doc('owner').get() })
      .then(function(d){ return {ok:true, exists:d.exists} })
      .catch(function(){ return {ok:true, exists:true} });
  };

  Cloud.setupOwner = function(arg){
    var name = String((arg&&arg.name)||'').trim();
    if (name.length < 2) return Promise.resolve({ok:false, error:'اكتب اسمك'});
    return signedIn().then(function(u){
      var batch = db.batch();
      batch.set(db.collection('members').doc(u.uid), {role:'owner', name:name, groupIds:[], code:'', createdAt:Date.now()});
      batch.set(db.collection('meta').doc('owner'), {uid:u.uid, name:name, at:Date.now()});
      return batch.commit().then(function(){
        return {ok:true, token:u.uid, role:'owner', name:name};
      });
    });
  };

  Cloud.addOwnerCode = function(arg){
    var uid = arg && arg.token, name = String((arg&&arg.name)||'المالك');
    return requireMember(uid).then(function(m){
      if (m.role !== 'owner') throw new Error('مش مسموح');
      return newCode().then(function(code){
        return db.collection('codes').doc(code).set({role:'owner', name:name, groupIds:[], used:false, createdAt:Date.now(), by:uid})
          .then(function(){ return {ok:true, code:code} });
      });
    });
  };

  /* ---------- لوحة الإدارة ---------- */
  Cloud.adminHome = function(arg){
    var uid = arg && arg.token;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var admin = isAdminRole(m.role);
      // المدير بيقرا كل المجموعات وكل الطاقم. المشرف بيقرا مجموعاته هو بس (باليـ id)
      var groupsP = admin
        ? db.collection('groups').get().then(function(q){ var a=[]; q.forEach(function(d){ a.push({id:d.id, name:d.data().name}) }); return a; })
        : Promise.all((m.groupIds||[]).map(function(gid){
            return db.collection('groups').doc(gid).get().then(function(d){
              return d.exists ? {id:d.id, name:d.data().name} : null;
            });
          })).then(function(a){ return a.filter(function(x){ return !!x }) });
      var staffP = admin
        ? db.collection('staff').get().then(function(q){ var a=[]; q.forEach(function(d){ a.push({id:d.id, s:d.data()}) }); return a; })
        : Promise.resolve([]);
      return Promise.all([groupsP, staffP]).then(function(res){
        var kids={};
        var myGroups = res[0];
        var staff=[], managers=[];
        res[1].forEach(function(row){
          var d = {id: row.id}, s = row.s;
          if (s.role==='supervisor') staff.push({id:d.id, name:s.name, code:s.code, used:!!s.used, groupIds:s.groupIds||[]});
          else if (s.role==='manager') managers.push({id:d.id, name:s.name, code:s.code, used:!!s.used});
        });
        return Promise.all(myGroups.map(function(g){
          return db.collection('groups').doc(g.id).collection('children').get().then(function(q){
            kids[g.id]=q.size;
            return q.size;
          });
        })).then(function(){
          var out = myGroups.map(function(g){
            return {id:g.id, name:g.name, kids:kids[g.id]||0,
                    sups: staff.filter(function(s){ return (s.groupIds||[]).indexOf(g.id)>-1 }).length};
          });
          return {ok:true, role:m.role, name:m.name,
            groups: out,
            supervisors: admin ? staff.map(function(s){
              return {id:s.id, name:s.name, code:s.code, used:s.used,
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
      return Promise.all([
        db.collection('groups').doc(gid).get(),
        db.collection('groups').doc(gid).collection('children').get(),
        db.collection('groups').doc(gid).collection('log').where('date','==',todayKey()).get(),
        db.collection('groups').doc(gid).collection('chat').orderBy('ts').limitToLast(60).get(),
        admin ? db.collection('staff').get() : Promise.resolve({forEach:function(){}})
      ]).then(function(res){
        var g = res[0].exists ? res[0].data() : {};
        var children=[], log=[], chat=[], supervisors=[];
        res[1].forEach(function(d){ var c=d.data(); children.push({id:d.id, name:c.name, code:c.code, used:!!c.used, last:c.last||''}) });
        res[2].forEach(function(d){ var r=d.data(); log.push({name:r.name, prayer:r.prayer, time:r.time, status:r.status, audio:r.audio||'', text:r.text||''}) });
        res[3].forEach(function(d){ var r=d.data(); chat.push({id:d.id, name:r.name, text:r.text, time:r.time}) });
        res[4].forEach(function(d){
          var s=d.data();
          if (s.role!=='supervisor') return;
          if ((s.groupIds||[]).indexOf(gid)>-1) supervisors.push({id:d.id, name:s.name, used:!!s.used});
        });
        if (sup && !supervisors.length) supervisors.push({id:'me', name:m.name, used:true});
        log.sort(function(a,b){ return a.time<b.time?1:-1 });
        return {ok:true, group:{id:gid, name:g.name||''}, children:children, log:log, chat:chat,
                supervisors:supervisors, canManage:(m.role==='owner'||m.role==='manager')};
      });
    });
  };

  /* ---------- إنشاء وإدارة ---------- */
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
    var uid = arg && arg.token, name=String((arg&&arg.name)||'').trim();
    if (name.length<2) return Promise.resolve({ok:false, error:'اكتب الاسم'});
    return requireMember(uid).then(function(m){
      if (!isAdminRole(m.role)) throw new Error('مش مسموح');
      return newCode().then(function(code){
        return db.collection('codes').doc(code).set({role:'manager', name:name, groupIds:[], used:false, createdAt:Date.now(), by:uid})
          .then(function(){
            return db.collection('staff').add({name:name, role:'manager', code:code, used:false, groupIds:[], createdAt:Date.now()})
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
        return db.collection('codes').doc(code).set({role:'supervisor', name:name, groupIds:groupIds, used:false, createdAt:Date.now(), by:uid})
          .then(function(){
            return db.collection('staff').add({name:name, role:'supervisor', code:code, used:false, groupIds:groupIds, createdAt:Date.now()})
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
          return db.collection('codes').doc(s.code).get().then(function(cd){
            if (!cd.exists) return {ok:true};
            return cd.ref.update({groupIds:ids}).then(function(){ return {ok:true} });
          });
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
        batch.set(db.collection('codes').doc(code), {role:'child', name:name, groupId:gid, childId:childRef.id, used:false, createdAt:Date.now(), by:uid});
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
      var childRef = db.collection('groups').doc(gid).collection('children').doc(childId);
      return childRef.get().then(function(d){
        if (!d.exists) throw new Error('الطفل مش موجود');
        var c = d.data();
        return newCode().then(function(code){
          var batch = db.batch();
          batch.update(d.ref, {code:code, used:false, uid:null});
          batch.set(db.collection('codes').doc(code), {role:'child', name:c.name, groupId:d.ref.parent.parent.id, childId:childId, used:false, createdAt:Date.now(), by:uid});
          return batch.commit().then(function(){ return {ok:true, name:c.name, code:code} });
        });
      });
    });
  };

  Cloud.deleteChild = function(arg){
    var uid = arg && arg.token, childId = arg && arg.childId;
    return requireMember(uid).then(function(m){
      if (m.role==='child') throw new Error('مش مسموح');
      var gid = (arg && arg.groupId) || (m.role==='supervisor' ? (m.groupIds||[])[0] : null);
      if (!gid) throw new Error('المجموعة مش محددة');
      var childRef = db.collection('groups').doc(gid).collection('children').doc(childId);
      return childRef.get().then(function(d){
        if (!d.exists) throw new Error('الطفل مش موجود');
        return d.ref.delete().then(function(){ return {ok:true} });
      });
    });
  };

  window.Cloud = Cloud;
})();
