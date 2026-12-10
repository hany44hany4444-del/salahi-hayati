// المشرف: حذف طفل وتغيير اسمه — الكود لازم يوافق القواعد
const { makeEnv } = require('./fb-mock.js');
const env = makeEnv();
global.window = global;
global.FIREBASE_CONFIG = { projectId:'demo-salahi', apiKey:'x' };
const _fs = () => env.db;
_fs.FieldValue = { increment: (n) => ({ __inc:n }) };
global.firebase = { apps:[{}], initializeApp(){}, firestore: _fs, auth: () => env.auth };
global.localStorage = { _d:{}, getItem(k){ return (k in this._d)?this._d[k]:null }, setItem(k,v){ this._d[k]=String(v) }, removeItem(k){ delete this._d[k] }, key(i){ return Object.keys(this._d)[i] }, get length(){ return Object.keys(this._d).length } };
global.fetch = function(){ return Promise.resolve({ ok:false, json: () => Promise.resolve({}) }) };
require(require('path').join(__dirname,'..','cloud.js'));
const Cloud = global.Cloud, store = env.store;
env.setUser({ uid:'u_sup', email:'', isAnonymous:false });
let pass=0, fail=0;
const ok=(n,c)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n)} };

(async function(){
  store.clear();
  store.set('members/u_sup', { role:'supervisor', name:'مشرف', groupIds:['g1'] });
  store.set('groups/g1', { name:'مجموعة ١', kidsCount:1, templates:{} });
  store.set('groups/g1/children/c1', { name:'يوسف', code:'123456', used:false, uid:'u_kid' });
  store.set('codes/123456', { role:'child', name:'يوسف', groupId:'g1', childId:'c1', used:false });

  // ١) حذف طفل: الكود مش بيتشال في نفس الدفعة (القواعد ما تسمحش للمشرف)
  const r1 = await Cloud.deleteChild({ token:'u_sup', groupId:'g1', childId:'c1' });
  ok('المشرف حذف الطفل', !!(r1 && r1.ok));
  ok('سطر الطفل اتشال', !store.has('groups/g1/children/c1'));

  // ٢) تغيير اسم طفل: المشرف بيقرا من children مش من members
  store.set('groups/g1/children/c2', { name:'سارة', code:'654321', used:false, uid:'u_kid2' });
  store.set('members/u_kid2', { role:'child', name:'سارة', groupId:'g1' });
  const r2 = await Cloud.renameMember({ token:'u_sup', uid:'u_kid2', name:'سارة محمد' });
  ok('المشرف غيّر الاسم', !!(r2 && r2.ok));
  const m2 = store.get('members/u_kid2');
  ok('الاسم اتغيّر في members', !!(m2 && m2.name === 'سارة محمد'));

  console.log('\n== supervisor flows: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message); process.exit(1) });
