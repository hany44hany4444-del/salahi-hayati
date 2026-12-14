const {esaFixture,cairoDay}=require('./esa-fixture');
// مصفوفة المسارات: مسارات الدخول والتحميل — نفس cloud.js على مخزن وهمي
const { makeEnv } = require('./fb-mock.js');
const fs=require('fs'), path=require('path');
const env=makeEnv(); const store=env.store;
let pass=0,fail=0; const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x)).slice(0,300))} };
const T={Fajr:'05:06',Sunrise:'06:39',Dhuhr:'11:47',Asr:'14:37',Maghrib:'16:55',Isha:'18:18'};
global.fetch=function(url){ url=String(url||'');
  if (url.indexOf('esa-prayer-times.json')>-1) return Promise.resolve(esaFixture(url,T));
  if (url.indexOf('api.groq.com')>-1) return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:'{"intent":"other"}'}}]})});
  return Promise.reject(new Error('host'));
};
global.hasLink=(t)=>/(https?:\/\/)/i.test(String(t||''));
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]},key(i){return Object.keys(this._d)[i]},get length(){return Object.keys(this._d).length}};
require(path.join(__dirname,'..','cloud.js'));
const Cloud=global.Cloud;

(async function(){
  // كود غلط
  store.clear(); env.setUser({uid:'u_new',isAnonymous:true});
  let r=await Cloud.loginWithCode({code:'999999'});
  ok('دخول: كود غلط', r.ok===false && String(r.error).indexOf('مش صح')>-1, r);

  // كود مستخدم
  store.set('codes/111111',{role:'child',used:true,groupId:'g1',childId:'c1',name:'يوسف'});
  r=await Cloud.loginWithCode({code:'111111'});
  ok('دخول: كود اتستخدم قبل كده', r.ok===false && String(r.error).indexOf('اتستخدم')>-1, r);

  // كود مش كود طالب
  store.set('codes/222222',{role:'supervisor',used:false,groupId:'g1',childId:'c1',name:'منى'});
  r=await Cloud.loginWithCode({code:'222222'});
  ok('دخول: كود مش طالب', r.ok===false && String(r.error).indexOf('مش كود طالب')>-1, r);

  // كود ناقص
  store.set('codes/333333',{role:'child',used:false,name:'ناقص'});
  r=await Cloud.loginWithCode({code:'333333'});
  ok('دخول: كود ناقص', r.ok===false && String(r.error).indexOf('ناقص')>-1, r);

  // كود صالح
  store.clear(); env.setUser({uid:'u_kid2',isAnonymous:true});
  store.set('codes/444444',{role:'child',used:false,groupId:'g1',childId:'c1',name:'يوسف'});
  store.set('groups/g1',{name:'جروب'});
  store.set('groups/g1/children/c1',{name:'يوسف'});
  r=await Cloud.loginWithCode({code:'444444'});
  ok('دخول: كود صالح بيدخل وياخد توكن', r.ok===true && r.token==='u_kid2', r);
  ok('دخول: الكود بيتعلّم مستخدم', (store.get('codes/444444')||{}).used===true, store.get('codes/444444'));
  const mem=store.get('members/u_kid2')||{};
  ok('دخول: العضوية اتكتبت بدور طالب ومجموعة', mem.role==='child' && mem.groupId==='g1', mem);

  // قايمة الجروبات: نجاح
  store.set('members/u_owner',{role:'owner',name:'هاني'});
  store.set('groups/g1',{name:'جروب ١١ سنة'});
  store.set('groups/g1/children/c1',{name:'يوسف'});
  env.setUser({uid:'u_owner'});
  r=await Cloud.adminHome({token:'u_owner'});
  ok('الجروبات: تحميل ناجح بيرجّع الجروبات', r && r.ok && (r.groups||[]).length>=1, r);

  // قايمة الجروبات: عضو مش موجود (جلسة قديمة)
  env.setUser({uid:'u_ghost'});
  let ghostErr='';
  try{ r=await Cloud.adminHome({token:'u_ghost'}) }catch(e){ ghostErr=String((e&&e.message)||e) }
  ok('الجروبات: جلسة مش معروفة بترجع رفض واضح مش تعليق', ghostErr==='session-mismatch' || (r && r.ok===false), {ghostErr,r});

  // مواعيد الصلاة + بكرة
  env.setUser({uid:'u_owner'});
  r=await Cloud.prayerTimes({token:'u_owner'});
  ok('المواعيد: الخمسة راجعين', r.ok && r.times && r.times.dhuhr==='11:47', r);
  ok('المواعيد: مواعيد بكرة كمان', r.ok && r.tomorrow && !!r.tomorrow.fajr, r.tomorrow);

  // الشات: قراءة مرفوضة لعضو مش في الجروب
  env.setUser({uid:'u_ghost'});
  let chatErr='';
  try{ r=await Cloud.chatList({token:'u_ghost', groupId:'g1'}) }catch(e){ chatErr=String((e&&e.message)||e) }
  ok('الشات: عضو مش معروف — رفض واضح', chatErr==='session-mismatch' || (r && r.ok===false), {chatErr,r});

  console.log('\n== paths: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{console.log('CRASH',e&&e.stack);process.exit(2)});
