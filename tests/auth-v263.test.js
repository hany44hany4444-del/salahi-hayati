// v263: كود ١٤ يوم · اعتماد إجباري بعد الكود · باسورد ٨ للمديرين/المشرفين و٦ للطلبة · ريست المديرين للمالك
const assert=require('node:assert/strict');
const fs=require('fs');
const path=require('path');
const {makeEnv}=require('./fb-mock');
const env=makeEnv(), db=env.store;
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({providerId:'password'})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]}};
global.fetch=()=>Promise.resolve({ok:false,json:()=>Promise.resolve({})});
require(path.join(__dirname,'..','cloud.js'));
const DAY=24*60*60*1000;
let pass=0,fail=0;
const ok=(n,c,x)=>{if(c){pass++;return}fail++;console.log('FAIL',n,x===undefined?'':JSON.stringify(x).slice(0,240))};
const step=async(n,fn)=>{try{await fn();ok(n,true)}catch(e){ok(n,false,e&&e.message)}};

(async()=>{
  // ---- كود منتهي ----
  db.clear();
  db.set('members/u_kid',{role:'child',name:'يوسف',groupId:'g1',childId:'c1'});
  db.set('codes/111111',{role:'child',name:'يوسف',groupId:'g1',childId:'c1',used:false,createdAt:Date.now()-20*DAY,exp:Date.now()-DAY});
  db.set('codes/222222',{role:'child',name:'يوسف',groupId:'g1',childId:'c1',used:false,createdAt:Date.now(),exp:Date.now()+13*DAY});
  env.setUser({uid:'anon1',isAnonymous:true,providerData:[]});
  let r=await Cloud.loginWithCode({code:'111111'});
  ok('كود منتهي مرفوض', r.ok===false && /انتهى/.test(String(r.error)) && /كود جديد/.test(String(r.error)), r);
  r=await Cloud.loginWithCode({code:'222222'});
  ok('كود ساري مقبول', r.ok===true, r);

  // ---- كود دعوة مدير منتهي + needsCred ----
  db.clear();
  db.set('members/u_mgr',{role:'manager',name:'مدير',groupIds:[]});
  db.set('codes/333333',{role:'manager',name:'مدير',groupIds:[],used:false,createdAt:Date.now()-20*DAY,exp:Date.now()-DAY});
  env.setUser({uid:'anon2',isAnonymous:true,providerData:[]});
  r=await Cloud.inviteLogin({code:'333333',expect:'manager'});
  ok('كود دعوة منتهي مرفوض', r.ok===false && /انتهى/.test(String(r.error)), r);
  db.set('codes/444444',{role:'manager',name:'مدير',groupIds:[],used:false,createdAt:Date.now(),exp:Date.now()+DAY});
  r=await Cloud.inviteLogin({code:'444444',expect:'manager'});
  ok('دخول المدير بالكود شغال', r.ok===true && r.role==='manager', r);
  ok('بيطلب اعتماد بعد الكود', r.needsCred===true, r);

  // ---- أقل طول باسورد حسب الدور ----
  env.setUser({uid:'u_mgr',isAnonymous:false,providerData:[]});
  r=await Cloud.setCredentials({username:'mgr_name',password:'1234567'});
  ok('باسورد ٧ للمدير مرفوض', r.ok===false && /8|٨/.test(String(r.error)), r);
  db.set('members/u_kid',{role:'child',name:'يوسف',groupId:'g1'});
  env.setUser({uid:'u_kid',isAnonymous:false,providerData:[]});
  r=await Cloud.setCredentials({username:'kid_name',password:'123456'});
  ok('باسورد ٦ للطالب مقبول', r.ok===true, r);

  // ---- ريست كلمة السر: المدير للمالك بس ----
  db.set('members/u_mgr2',{role:'manager',name:'مدير ٢',username:'mgr2',staffId:'s2'});
  db.set('staff/s2',{role:'manager',name:'مدير ٢',code:'555555',groupIds:[]});
  env.setUser({uid:'u_mgr'});
  r=await Cloud.resetPersonPassword({token:'u_mgr',staffId:'s2'});
  ok('مدير مايعملش ريست لمدير', r.ok===false && /(ال|لل)مالك/.test(String(r.error)), r);
  db.set('members/u_own',{role:'owner',name:'المالك'});
  env.setUser({uid:'u_own'});
  r=await Cloud.resetPersonPassword({token:'u_own',staffId:'s2'});
  ok('المالك يعمل ريست لمدير', r.ok===true, r);

  // ---- الكود الجديد بيطلع بصلاحية ١٤ يوم ----
  db.set('members/u_own',{role:'owner',name:'المالك'});
  env.setUser({uid:'u_own'});
  r=await Cloud.addManager({token:'u_own',name:'مدير جديد'});
  ok('كود المدير الجديد فيه exp', r.ok===true && typeof (db.get('codes/'+r.code)||{}).exp==='number', r);
  const exp=(db.get('codes/'+r.code)||{}).exp-Date.now();
  ok('الصلاحية ١٤ يوم', exp>13*DAY && exp<=14*DAY+60000, exp/DAY);

  // ---- الشاشة: الاعتماد إجباري ومفيش «لاحقًا» ----
  const html=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
  ok('مفيش زرار لاحقًا', html.indexOf('id="crLater"')===-1);
  ok('مفيش علامة تأجيل', html.indexOf("localStorage.setItem(credLaterKey(),'1')")===-1);
  ok('الحد الأدنى من الدور', /function credMin\(\)/.test(html));
  ok('دخول الكود بيفتح الاعتماد', /if \(r\.needsCred\)/.test(html));

  console.log('\n== auth v263: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{console.log('CRASH',e&&e.stack||e);process.exit(2)});
