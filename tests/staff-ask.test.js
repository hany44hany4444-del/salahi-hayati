const {esaFixture,cairoDay}=require('./esa-fixture');
// المالك/المدير/المشرف بيسألوا المراقب عن مواعيد الصلاة بالفويس والنص وياخدوا رد،
// ومحاولة التسجيل منهم بترد «التسجيل للطلاب بس» من غير ما يتكتب أي سطر في السجل.
const { makeEnv } = require('./fb-mock.js');
const fs=require('fs'), path=require('path');
const env=makeEnv(), store=env.store;
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x)).slice(0,300))} };
const T={Fajr:'05:06',Sunrise:'06:39',Dhuhr:'11:47',Asr:'14:37',Maghrib:'16:55',Isha:'18:18'};
let HEARD='مواعيد الصلاة النهاردة إيه';
global.fetch=function(url){
  url=String(url||'');
  if (url.indexOf('esa-prayer-times.json')>-1) return Promise.resolve(esaFixture(url,T));
  if (url.indexOf('audio/transcriptions')>-1) return Promise.resolve({ok:true,json:()=>Promise.resolve({text:HEARD})});
  if (url.indexOf('api.groq.com')>-1){
    // موديل وهمي بيصنّف على قد اللي الاختبار بيقوله (زي الموديل الحقيقي)
    var intent = /مواعيد|امتى|إمتى|فاضل|باقي/.test(HEARD) ? 'time_question' : (/صليت|صليتُ/.test(HEARD) ? 'prayed' : 'other');
    return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:JSON.stringify({intent:intent,prayer:'fajr'})}}]})});
  }
  return Promise.reject(new Error('host'));
};
global.hasLink=(t)=>/(https?:\/\/)/i.test(String(t||''));
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]},key(i){return Object.keys(this._d)[i]},get length(){return Object.keys(this._d).length}};
global.FormData=global.FormData||function(){ this.append=function(){} };
require(path.join(__dirname,'..','cloud.js'));
const Cloud=global.Cloud;

function seed(){
  store.clear();
  store.set('members/u_owner',{role:'owner',name:'هاني'});
  store.set('members/u_mgr',{role:'manager',name:'مدير',groupIds:['g1']});
  store.set('members/u_sup',{role:'supervisor',name:'مشرف',groupIds:['g1']});
  store.set('members/u_kid',{role:'child',name:'زياد',groupId:'g1',childId:'c1'});
  store.set('groups/g1',{name:'جروب ١١ سنة',templates:{}});
  store.set('groups/g1/children/c1',{name:'زياد',code:'123456',used:true,uid:'u_kid'});
  store.set('config/transcribe',{key:'k'});
  store.set('config/ai',{key:'k'});
}
function logRows(){ var a=[]; store.forEach(function(v,k){ if (k.indexOf('groups/g1/log/')===0) a.push(k) }); return a }
const ROLES=[['owner','u_owner'],['manager','u_mgr'],['supervisor','u_sup']];

(async function(){
  // ١) سؤال مواعيد بالكتابة
  for (const [role,uid] of ROLES){
    seed(); env.setUser({uid}); HEARD='مواعيد الصلاة النهاردة إيه';
    const r=await Cloud.ask({token:uid, text:'مواعيد الصلاة النهاردة إيه؟'});
    ok(role+' كتابة: اترد عليه', r && r.handled===true && !!r.answer, r);
    ok(role+' كتابة: الرد فيه مواعيد', r && /0?5:06|11:47|16:55/.test(String(r.answer)), r&&r.answer);
    ok(role+' كتابة: مفيش سطر سجل', logRows().length===0, logRows());
  }

  // ٢) سؤال مواعيد بالفويس
  const b64=Buffer.alloc(9000,7).toString('base64');
  for (const [role,uid] of ROLES){
    seed(); env.setUser({uid}); HEARD='مواعيد الصلاة النهاردة إيه';
    const r=await Cloud.ask({token:uid, audio:b64, mime:'audio/webm',text:HEARD});
    ok(role+' فويس: اترد عليه', r && r.handled===true && !!r.answer, r);
    ok(role+' فويس: مفيش سطر سجل', logRows().length===0, logRows());
  }

  // ٣) محاولة تسجيل بالكتابة — للطلاب بس
  for (const [role,uid] of ROLES){
    seed(); env.setUser({uid}); HEARD='صليت الفجر في وقتها';
    const r=await Cloud.ask({token:uid, text:'صليت الفجر في وقتها'});
    ok(role+' تسجيل: الرد بيقول للطلاب بس', r && r.handled===true && String(r.answer).indexOf('التسجيل للطلاب بس')>-1, r);
    ok(role+' تسجيل: مفيش سطر اتكتب', logRows().length===0, logRows());
  }

  // ٤) محاولة تسجيل بالفويس
  for (const [role,uid] of ROLES){
    seed(); env.setUser({uid}); HEARD='صليت الفجر';
    const r=await Cloud.ask({token:uid, audio:b64, mime:'audio/webm',text:HEARD});
    ok(role+' فويس تسجيل: مفيش سطر اتكتب', logRows().length===0, logRows());
    ok(role+' فويس تسجيل: رد واضح', r && r.handled===true && String(r.answer).indexOf('التسجيل للطلاب بس')>-1, r);
  }

  // ٥) الطفل لسه بيسجل عادي (مالوش علاقة بالتغيير)
  seed(); env.setUser({uid:'u_kid'}); HEARD='صليت الفجر في وقتها';
  const rk=await Cloud.ask({token:'u_kid', text:'صليت الفجر في وقتها'});
  ok('الطفل: مفيش رسالة «للطلاب بس»', rk && String(rk.answer||'').indexOf('التسجيل للطلاب بس')<0, rk);
  ok('الطفل: مسار التسجيل بتاعه زي ما هو (رد من قواعد الصلاة)', rk && rk.handled===true, rk);

  console.log('\n== staff ask: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message, e && e.stack); process.exit(1) });
