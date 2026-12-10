// المالك ما يتسجّلش قبل ما السيرفر يقول إن الجيميل متأكد (ثغرة الملكية)
const { makeEnv } = require('./fb-mock.js');
const env = makeEnv();
global.window = global;
global.FIREBASE_CONFIG = { projectId:'demo-salahi', apiKey:'x' };
global.firebase = { apps:[{}], initializeApp(){}, firestore: () => env.db, auth: () => env.auth };
global.localStorage = { _d:{}, getItem(k){ return (k in this._d)?this._d[k]:null }, setItem(k,v){ this._d[k]=String(v) }, removeItem(k){ delete this._d[k] }, key(i){ return Object.keys(this._d)[i] }, get length(){ return Object.keys(this._d).length } };
global.fetch = function(){ return Promise.resolve({ ok:false, json: () => Promise.resolve({}) }) };
require(require('path').join(__dirname,'..','cloud.js'));
const Cloud = global.Cloud;
const store = env.store;
const U = env.auth.currentUser;
U.email = 'hany44hany4444@gmail.com';
U.reload = function(){ return Promise.resolve() };
U.updateProfile = function(){ return Promise.resolve() };
U.sendEmailVerification = function(){ return Promise.resolve() };
U.getIdToken = function(){ return Promise.resolve('tok') };

let pass = 0, fail = 0;
function ok(name, cond){ if (cond){ pass++; console.log('PASS', name) } else { fail++; console.log('FAIL', name) } }

(async function(){
  // ١) جيميل مش متأكد: ممنوع يتكتب أي سطر مالك
  store.clear(); U.emailVerified = false;
  let r = await Cloud.ownerRegister({ name:'هاني', username:'hany', email:'hany44hany4444@gmail.com', password:'secret1' });
  ok('unverified -> pendingVerify', !!(r && r.pendingVerify));
  ok('unverified -> no owner member doc', !store.has('members/'+U.uid));
  ok('unverified -> no meta/owner', !store.has('meta/owner'));

  // ٢) بعد التأكيد: يتكتب عادي
  store.clear(); U.emailVerified = true;
  r = await Cloud.ownerRegister({ name:'هاني', username:'hany', email:'hany44hany4444@gmail.com', password:'secret1' });
  ok('verified -> ok', !!(r && r.ok));
  const m = store.get('members/'+U.uid);
  ok('verified -> owner member doc written', !!(m && m.role === 'owner'));

  console.log('\n== owner verify: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail ? 1 : 0);
})().catch(function(e){ console.log('FAIL crashed', e && e.message); process.exit(1) });
