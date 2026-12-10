// باب الطالب التاني: اسم مستخدم + كلمة سر (Cloud.signInWithCredentials)
const { makeEnv } = require('./fb-mock.js');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const env = makeEnv();
global.window = global;
global.FIREBASE_CONFIG = { projectId: 'demo-salahi', apiKey: 'x' };
global.firebase = { apps: [{}], initializeApp(){}, firestore: () => env.db, auth: () => env.auth,
  auth_: null };
global.firebase.auth.EmailAuthProvider = { credential: () => ({}) };
global.localStorage = { _d:{}, getItem(k){ return (k in this._d)?this._d[k]:null }, setItem(k,v){ this._d[k]=String(v) }, removeItem(k){ delete this._d[k] }, key(i){ return Object.keys(this._d)[i] }, get length(){ return Object.keys(this._d).length } };
global.fetch = () => Promise.resolve({ ok:false, json: () => Promise.resolve({}) });
require(path.join(__dirname,'..','cloud.js'));
const Cloud = global.Cloud;
const store = env.store;

const hashName = (v) => 'sha256:' + crypto.createHash('sha256').update('slh:'+String(v).trim().toLowerCase(), 'utf8').digest('hex');

let pass=0, fail=0;
const ok = (n,c,x) => { if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,JSON.stringify(x).slice(0,200))} };

(async function(){
  store.clear();
  // طفل عنده اسم مستخدم وكلمة سر (زي ما التطبيق بيعمل في setCredentials)
  const un = 'youssef1';
  const email = 'u'+crypto.createHash('sha256').update('slh:'+un).digest('hex').slice(0,20)+'@salahi.app';
  store.set('loginmap/'+hashName(un).replace('sha256:',''), { email, uid:'u_kid', at:Date.now() });
  store.set('members/u_kid', { role:'child', name:'يوسف', groupId:'g1', childId:'c1', username:un });

  env.setUser({ uid:'u_kid', email, isAnonymous:false, providerData:[{providerId:'password'}] });
  const good = await Cloud.signInWithCredentials({ username:un, password:'123456' });
  ok('T1 child signs in with username+password', good && good.ok && good.role==='child' && good.token==='u_kid', good);

  const bad = await Cloud.signInWithCredentials({ username:un, password:'' });
  ok('T2 empty password refused', bad && bad.ok===false, bad);

  const miss = await Cloud.signInWithCredentials({ username:'nobody', password:'123456' });
  ok('T3 unknown username refused', miss && miss.ok===false && /غلط/.test(String(miss.error)), miss);

  // الشاشة: للطالب تابات (دخول بالكود / عندي حساب) + نموذج اسم المستخدم وكلمة السر
  const html = fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
  ok('T4 student gets the two-tab switch', /var mode = S\.loginMode \|\| 'new'/.test(html) && /\(isStudent\?'دخول بالكود':'حساب جديد'\)/.test(html));
  ok('T5 cred form present for students', /id="credUser"/.test(html) && /id="doCredLogin"/.test(html) && /if \(t\.id==='doCredLogin'\)/.test(html));
  ok('T6 cred login uses the existing cloud route', /API\.call\('signInWithCredentials'/.test(html) && typeof Cloud.signInWithCredentials==='function');
  ok('T7 code door stays the default', /S\.loginMode = 'new'/.test(html) && /S\.loginRole='student'/.test(html));
  ok('T8 student hint points back to the code door', /ارجع لـ«دخول بالكود»/.test(html));

  console.log('\n== student cred login: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e => { console.log('CRASH', e && e.stack || e); process.exit(2) });
