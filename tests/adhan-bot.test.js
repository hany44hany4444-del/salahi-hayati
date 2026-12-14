const {esaFixture,cairoDay}=require('./esa-fixture');
// رسالة المراقب وقت الأذان: تتبعت للطفل في شات جروبه، مرة واحدة لكل صلاة في اليوم،
// ولو التطبيق كان مقفول بتلحق اللي فات أول ما يفتح — ومش بتروح للمشرفين.
const { makeEnv } = require('./fb-mock.js');
const fs=require('fs'), path=require('path');
const env=makeEnv(), store=env.store;
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x)).slice(0,300))} };
const T={Fajr:'05:06',Sunrise:'06:39',Dhuhr:'11:47',Asr:'14:37',Maghrib:'16:55',Isha:'18:18'};
global.SHEET_SETTINGS_ENDPOINT='https://worker.example';
// v257: صفوف الأذان بقت بتتكتب من الوركر — الستَب هنا بيحاكي الوركر ويكتب في نفس المخزن
global.fetch=function(url,opt){
  url=String(url||'');
  if (url.indexOf('esa-prayer-times.json')>-1) return Promise.resolve(esaFixture(url,T));
  if (url.indexOf('/monitorReply')>-1){
    var body=JSON.parse((opt&&opt.body)||'{}').data||{};
    var gid=String(body.groupId||'');
    var g=(store.get('groups/'+gid)||{});
    if(body.mode==='adhan'){
      var d=new Date(), day=d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);
      var list=(((g.templates||{})[body.prayer])||[]).map(function(x){return String(x||'').replace(/\s+/g,' ').trim()}).filter(Boolean);
      var txt=list.length?list[0]:'حان وقت صلاة '+body.prayer+' - صلّي وسجّل';
      var id='adhan_'+body.prayer+'_'+day;
      if(!store.get('groups/'+gid+'/chat/'+id)){
        store.set('groups/'+gid+'/chat/'+id,{uid:'app',bot:true,kind:'adhan',prayer:body.prayer,day:day,name:'صلاتي حياتي',text:txt,time:String(body.hm||''),ts:Date.now()});
      }
      return Promise.resolve({ok:true,json:function(){return Promise.resolve({result:{ok:true,text:txt}})}});
    }
    return Promise.resolve({ok:true,json:function(){return Promise.resolve({result:{ok:false,error:'mode'}})}});
  }
  return Promise.reject(new Error('host'));
};
global.hasLink=(t)=>/(https?:\/\/)/i.test(String(t||''));
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]},key(i){return Object.keys(this._d)[i]},get length(){return Object.keys(this._d).length}};
require(path.join(__dirname,'..','cloud.js'));
const Cloud=global.Cloud;
const app=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');

const TPL='تذكير: حان وقت الصلاة';
function seed(){
  store.clear();
  store.set('members/u_kid',{role:'child',name:'زياد',groupId:'g1',childId:'c1'});
  store.set('members/u_sup',{role:'supervisor',name:'مشرف',groupIds:['g1']});
  store.set('members/u_owner',{role:'owner',name:'هاني'});
  store.set('groups/g1',{name:'جروب ١١ سنة',templates:{fajr:[TPL],dhuhr:[TPL],asr:[TPL],maghrib:[TPL],isha:[TPL]}});
  store.set('groups/g1/children/c1',{name:'زياد',uid:'u_kid'});
  store.set('groups/g2',{name:'جروب تاني',templates:{}});
}
function adhanDocs(){ var a=[]; store.forEach(function(v,k){ if (/\/chat\/adhan_/.test(k)) a.push({path:k, doc:v}) }); return a }
function dueNow(){
  // الساعة بتتحسب بتوقيت القاهرة زي التطبيق، مش بتوقيت جهاز البناء (CI بيشتغل UTC)
  var hm=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
  var map={fajr:T.Fajr,dhuhr:T.Dhuhr,asr:T.Asr,maghrib:T.Maghrib,isha:T.Isha};
  return Object.keys(map).filter(function(k){ return map[k]<=hm });
}

(async function(){
  // ١) الطفل: بتتبعت مرة واحدة لكل صلاة وقتها عدّى
  seed(); env.setUser({uid:'u_kid'});
  const due=dueNow();
  const r1=await Cloud.postAdhan({token:'u_kid'});
  const docs1=adhanDocs();
  ok('اتنشرت رسايل', r1 && r1.ok && docs1.length===due.length, {r:r1, got:docs1.length, due:due});
  ok('كل صلاة عدّت ليها رسالة واحدة', due.every(function(k){ return docs1.filter(function(d){ return d.doc.prayer===k }).length===1 }), docs1.map(d=>d.doc.prayer));
  ok('الصلاة اللي لسه ما جاتش مفيش ليها رسالة', ['fajr','dhuhr','asr','maghrib','isha'].filter(function(k){return due.indexOf(k)<0}).every(function(k){ return docs1.filter(function(d){ return d.doc.prayer===k }).length===0 }), docs1.map(d=>d.doc.prayer));
  ok('الرسالة من قوالب الجروب', docs1.every(function(d){ return d.doc.text===TPL }), docs1.map(d=>d.doc.text));
  ok('معرّف ثابت لكل صلاة/يوم', docs1.every(function(d){ return /\/chat\/adhan_[a-z]+_\d{4}-\d{2}-\d{2}$/.test(d.path) }), docs1.map(d=>d.path));
  ok('معلّمة إنها من المراقب', docs1.every(function(d){ return d.doc.bot===true && d.doc.uid==='app' && d.doc.kind==='adhan' }), docs1[0]&&docs1[0].doc);

  // ٢) نفس اليوم تاني: مفيش تكرار
  const before=docs1.map(function(d){ return d.path }).sort().join(',');
  await Cloud.postAdhan({token:'u_kid'});
  await Cloud.postAdhan({token:'u_kid'});
  const docs2=adhanDocs();
  ok('مفيش تكرار بعد ٣ نداءات', docs2.length===docs1.length && docs2.map(function(d){ return d.path }).sort().join(',')===before, {before:docs1.length, after:docs2.length});

  // ٣) بتوصل لشات جروب الطفل مش جروب تاني
  ok('الرسايل في جروب الطفل بس', adhanDocs().every(function(d){ return d.path.indexOf('groups/g1/chat/')===0 }), adhanDocs().map(d=>d.path));

  // ٤) المشرف والمالك: مفيش رسايل
  seed(); env.setUser({uid:'u_sup'});
  const rs=await Cloud.postAdhan({token:'u_sup'});
  ok('المشرف: مفيش نشر', rs && rs.posted===0, rs);
  ok('المشرف: مفيش رسايل في الشات', adhanDocs().length===0, adhanDocs().length);
  env.setUser({uid:'u_owner'});
  const ro=await Cloud.postAdhan({token:'u_owner'});
  ok('المالك: مفيش نشر', ro && ro.posted===0, ro);
  ok('المالك: مفيش رسايل في الشات', adhanDocs().length===0, adhanDocs().length);

  // ٥) التطبيق: مؤقت بيحاول وقت الأذان وهو فاتح، ومرة واحدة بس لكل صلاة
  ok('فيه adhanTick', /function adhanTick\(/.test(app), 'missing');
  ok('المؤقت بينده adhanTick', /setInterval\(function\(\)\{[^}]*adhanTick\(\)/.test(app), 'not in interval');
  ok('adhanTick للطفل بس', /if \(!S\.token \|\| S\.role!=='child'\) return;/.test(app), 'role guard missing');
  ok('adhanTick بيسجل اللي اتبعت', /salah_adhan_posted/.test(app), 'no dedupe key');
  ok('adhanTick بيقرا مواعيد الجلسة', /S\.session\.today/.test(app), 'no session times');

  // ٦) الإشعارات: notify.js لوحده هو اللي بيجدول
  const i=app.indexOf('function notifSync(){'); const j=app.indexOf('\nfunction ', i+10);
  const syncBody=app.slice(i, j);
  ok('notifSync مابقاش بيجدول إشعارات', syncBody.indexOf('.schedule(')<0 && syncBody.indexOf('prayerTimes')<0, syncBody.slice(0,200));
  ok('notifSync بينضف الجدولة القديمة', /notifCancelAll\(\)/.test(syncBody), syncBody.slice(0,200));
  ok('الدخول لسه بيجدول من notify.js', /typeof NOTIF\.schedulePrayers==='function'/.test(app), 'login scheduling missing');

  console.log('\n== adhan bot: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message, e && e.stack); process.exit(1) });
