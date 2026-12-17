// بنود مراجعة كوبيلوت على v237 (bfa1406) اللي كانت لسه موجودة في v252 — كل بند هنا ليه اختبار
// بيمنع رجوعه. البنود اللي اتصلحت قبل كده مش موجودة هنا (شوف الجدول في التقرير).
const { makeEnv } = require('./fb-mock.js');
const fs=require('fs'), path=require('path');
const env=makeEnv();
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x)).slice(0,300))} };

const CLOUD=fs.readFileSync(path.join(__dirname,'..','cloud.js'),'utf8');
const APP=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');

global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]},key(i){return Object.keys(this._d)[i]},get length(){return Object.keys(this._d).length}};
global.hasLink=(t)=>/(https?:\/\/)/i.test(String(t||''));
global.fetch=function(){ return Promise.reject(new Error('no net')) };
require(path.join(__dirname,'..','cloud.js'));
const Cloud=global.Cloud;

(async function(){
  // ١) hasPassword: Firebase بتحط providerId مش providerType
  env.setUser({uid:'u1', providerData:[{providerId:'password'}]});
  let r=await Cloud.credState();
  ok('credState: providerId=password → فيه كلمة سر', r && r.ok && r.hasCred===true, r);
  env.setUser({uid:'u1', providerData:[{providerId:'google.com'}]});
  r=await Cloud.credState();
  ok('credState: حساب جوجل من غير كلمة سر', r && r.hasCred===false, r);
  env.setUser({uid:'u1', providerData:[{providerType:'password'}]});
  r=await Cloud.credState();
  ok('credState: الحقل القديم providerType لسه بيشتغل (توافق)', r && r.hasCred===true, r);

  // ٢) qaPost: الـlog بيستخدم pk مش k (k مش موجودة هناك)
  const qp=CLOUD.slice(CLOUD.indexOf('function qaPost('), CLOUD.indexOf('function qaAnswerAndPost('));
  // v256: qaPost مابقاش بيكتب في Firestore — بيسلّم للوركر
  ok('qaPost محلي: مابيكتبش ومابيبعتش', !/collection\('chat'\)/.test(qp) && !/monitorReplyPost/.test(qp) && /Promise\.resolve\(false\)/.test(qp), qp.slice(0,200));

  // ٣) زر «اسمع تسجيلي» في viewHome بيتشرط بوجود صوت
  const vh=APP.slice(APP.indexOf('function viewHome()'), APP.indexOf('function viewHome()')+3000);
  ok('viewHome: _hasA محسوبة قبل الزرار', /var _hasA = !!p\.hasAudio;/.test(vh), 'no _hasA');
  ok('viewHome: زرار السماع جوه شرط _hasA', /\(_hasA \? '<button class="playbtn"/.test(vh), 'ungated play');

  // ٤) الوضع المحلي: توليد مديرين للمالك بس
  const localAdd=APP.slice(APP.indexOf('addManager: function(arg){'), APP.indexOf('addManager: function(arg){')+400);
  ok('addManager محلي: بيشترط owner', /me\.role!=='owner'/.test(localAdd) && !/me\.role==='supervisor'/.test(localAdd), localAdd.slice(0,120));

  // ٥) حذف المالك محمي بالنوع كمان مش بالـrole بس
  const cdp=APP.slice(APP.indexOf('function canDeletePerson('), APP.indexOf('function canDeletePerson(')+420);
  ok('canDeletePerson: kind=owner محمي', /kind === 'owner'/.test(cdp), cdp.slice(0,160));

  // ٦) سجل الطفل: childId → uid → الاسم للأسطر بلا معرّف
  const vc=APP.slice(APP.indexOf('function viewChild()'), APP.indexOf('function viewChild()')+900);
  ok('viewChild: childId الأول', /c\.childId && r\.childId/.test(vc), 'no childId');
  ok('viewChild: سطر منسوب لحد تاني مايتنسبش بالاسم', /if \(r\.uid \|\| r\.childId\) return false;/.test(vc), 'name fallback leak');

  // ٧) مدة الصوت: استنى أطول وبصمة أخيرة قبل صفر
  ok('onAudioPicked: استنى ٨ ثواني مش ٢.٥', /}, 8000\)/.test(APP) && !/\}, 2500\)/.test(APP), 'timeout');

  // ٨) حارس الـSW بالنسخة مش بوليان
  ok('SW: المقارنة بالنسخة', /salah_sw_reload'\) !== String\(window\.APP_VERSION/.test(APP), 'flag');
  ok('SW: مفيش setItem(...,\'1\')', !/salah_sw_reload','1'/.test(APP), 'old flag');

  // ٩) رسالة الشات بترجع لو الإرسال فشل
  // v255: الإرسال اتقسم لبوابة توضيح (sheetClarifyGate) + sendMsgNow — السلوك زي ما هو
  const smStart=APP.indexOf('function sendMsg()');
  const smNow=APP.indexOf('function sendMsgNow(');
  const sm=APP.slice(smStart, (smNow>0?smNow:smStart)+1400);
  // v263: الخانة بقت بتتفضى بعد النجاح بس، فالإرجاع بقى على عنصر مطلوب من جديد (back/back2)
  ok('sendMsg: النص بيرجع لو الإرسال فشل', /(el|back|back2|cur)\.value=txt/.test(sm), 'no restore');
  ok('sendMsg: بوابة التوضيح قبل الإرسال', /sheetClarifyGate\(txt\)/.test(APP.slice(smStart, smStart+900)), 'no clarify gate');

  // ١٠) إشعارات الصلاة والتنبيه الأسبوعي: الدوال موجودة والنداء محمي
  const NOTIF=fs.readFileSync(path.join(__dirname,'..','notify.js'),'utf8');
  ok('notify.js: schedulePrayers موجودة', /function schedulePrayers\(/.test(NOTIF), 'missing');
  ok('notify.js: scheduleWeekly موجودة', /function scheduleWeekly\(/.test(NOTIF), 'missing');
  ok('app: النداءات محمية بـtypeof', /typeof NOTIF\.schedulePrayers==='function'/.test(APP) && /typeof NOTIF\.scheduleWeekly==='function'/.test(APP), 'unguarded');

  console.log('\n== copilot v237 regressions: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message, e && e.stack); process.exit(1) });
