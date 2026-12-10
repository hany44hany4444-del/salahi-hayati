// v252: مفتاح Groq مايوصلش للجهاز — البروكسي شايل المفتاح، وconfig قراءتها للإدارة بس.
const { makeEnv } = require('./fb-mock.js');
const fs=require('fs'), path=require('path');
const env=makeEnv(), store=env.store;
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x)).slice(0,300))} };
const RULES=fs.readFileSync(path.join(__dirname,'..','firestore.rules'),'utf8');
const SRC=fs.readFileSync(path.join(__dirname,'..','cloud.js'),'utf8');

// ---------- ١) القواعد ----------
const i=RULES.indexOf('match /config/{docId}');
const blk=RULES.slice(i, RULES.indexOf('}', RULES.indexOf('allow write', i)));
ok('config: القراءة للإدارة بس', /allow get:\s*if isAdmin\(\);/.test(blk), blk);
ok('config: مفيش قراءة لأي مسجل', !/allow get:\s*if signedIn\(\)/.test(blk), blk);

// ---------- ٢) البروكسي ----------
const T={Fajr:'05:06',Sunrise:'06:39',Dhuhr:'11:47',Asr:'14:37',Maghrib:'16:55',Isha:'18:18'};
const calls=[];
global.fetch=function(url, opt){
  url=String(url||''); calls.push({url:url, headers:(opt&&opt.headers)||{}, body:(opt&&opt.body)||''});
  if (url.indexOf('api.aladhan.com')>-1) return Promise.resolve({ok:true,json:()=>Promise.resolve({data:{timings:T}})});
  if (url.indexOf('https://proxy.test/asr')===0) return Promise.resolve({ok:true,json:()=>Promise.resolve({text:'مواعيد الصلاة النهاردة إيه'})});
  if (url.indexOf('https://proxy.test/chat')===0) return Promise.resolve({ok:true,json:()=>Promise.resolve({text:'{"intent":"time_question","prayer":"","qkind":"all","day":"today","rkind":""}'})});
  if (url.indexOf('api.groq.com')>-1) return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:'{"intent":"other"}'}}]})});
  return Promise.reject(new Error('host '+url));
};
global.hasLink=(t)=>/(https?:\/\/)/i.test(String(t||''));
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]}};
// نسخة من cloud.js ببروكسي مظبوط (زي ما هيبقى بعد رفع الـWorker)
const PROXY='/tmp/cloud-proxy-'+process.pid+'.js';
fs.writeFileSync(PROXY, SRC.replace("var AI_PROXY = '';","var AI_PROXY = 'https://proxy.test';")
                           .replace("var AI_PROXY_TOKEN = '';","var AI_PROXY_TOKEN = 'tok123';"));
require(PROXY);
try{ fs.unlinkSync(PROXY) }catch(e){}
const Cloud=global.Cloud;

store.set('members/u_kid',{role:'child',name:'زياد',groupId:'g1',childId:'c1'});
store.set('groups/g1',{name:'جروب',templates:{}});
store.set('groups/g1/children/c1',{name:'زياد',code:'111111',used:true,uid:'u_kid'});
store.set('config/transcribe',{key:'SECRET-GROQ-KEY'});
env.setUser({uid:'u_kid'});

(async function(){
  const b64=Buffer.alloc(9000,7).toString('base64');
  const r=await Cloud.ask({token:'u_kid', audio:b64, mime:'audio/webm'});
  const asr=calls.filter(c=>c.url.indexOf('https://proxy.test/asr')===0);
  ok('الصوت بيروح للبروكسي', asr.length===1, calls.map(c=>c.url));
  ok('البروكسي بياخد التوكن في الهيدر', asr[0] && String(asr[0].headers['x-app'])==='tok123', asr[0]&&asr[0].headers);
  ok('مفيش نداء مباشر لـGroq من الجهاز', calls.filter(c=>c.url.indexOf('api.groq.com')>-1).length===0, calls.map(c=>c.url));
  ok('مفيش مفتاح في أي body اتبعت', calls.every(c=>String(c.body).indexOf('SECRET-GROQ-KEY')<0), 'key leaked');
  ok('الرد رجع من البروكسي', r && r.handled===true && !!r.answer, r);

  // نداء الموديل كمان بيروح للبروكسي
  calls.length=0;
  await Cloud.ask({token:'u_kid', text:'هو انا صليت ايه النهاردة'});
  ok('نداء الموديل بيروح للبروكسي', calls.filter(c=>c.url.indexOf('https://proxy.test/chat')===0).length>=1, calls.map(c=>c.url));
  ok('مفيش نداء Groq مباشر في مسار الموديل', calls.filter(c=>c.url.indexOf('api.groq.com')>-1).length===0, calls.map(c=>c.url));

  console.log('\n== ai proxy + config rules: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message, e && e.stack); process.exit(1) });
