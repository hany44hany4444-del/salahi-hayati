// v263: شات غرفة المراقب — المراقب مش حساب عميل.
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDocs,collection,serverTimestamp,updateDoc,deleteDoc,arrayUnion} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
const roles={manager:'manager',manager2:'manager',owner:'owner',sup:'supervisor',child:'child',monitorA:'monitor'};
const env=await initializeTestEnvironment({projectId:'demo-salahi-monitorchat',firestore:{host:'127.0.0.1',port:8192,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
try {
  await env.withSecurityRulesDisabled(c=>{
    const seed=c.firestore();
    return Promise.all([
      setDoc(doc(seed,'monitorSettings/active'),{monitorId:'monitor',permissions:{kids:false,supervisors:false}}),
      ...Object.entries(roles).map(([uid,role])=>setDoc(doc(seed,'members/'+uid),{role,name:'حساب اختباري'}))
    ]);
  });
  const clients={}; const db=uid=>clients[uid] ||= (uid?env.authenticatedContext(uid):env.unauthenticatedContext()).firestore();
  const col='monitorChat';
  const row=(uid,extra={})=>({uid,role:roles[uid]||'manager',name:'حساب اختباري',kind:'text',text:'رسالة اختبار',
    media:'',fname:'',ts:Date.now(),createdAt:serverTimestamp(),seen:[uid],...extra});
  // المالك والمدير: قراءة وكتابة
  await assertSucceeds(setDoc(doc(db('manager'),col+'/m1'),row('manager')));
  await assertSucceeds(setDoc(doc(db('owner'),col+'/o1'),row('owner')));
  for (const who of ['manager','manager2','owner']) await assertSucceeds(getDocs(collection(db(who),col)));
  // المشرف/الطالب/المجهول/حساب المراقب: ممنوعين تمامًا
  for (const who of ['sup','child','monitorA',null]) await assertFails(getDocs(collection(db(who),col)));
  for (const who of ['sup','child','monitorA',null]) await assertFails(setDoc(doc(db(who),col+'/x'+String(who)),row(who||'x')));
  // منع الانتحال: صف بدور المراقب مرفوض حتى من المالك والمدير
  await assertFails(setDoc(doc(db('manager'),col+'/fake1'),row('manager',{role:'monitor'})));
  await assertFails(setDoc(doc(db('owner'),col+'/fake2'),row('owner',{uid:'monitor',role:'monitor'})));
  await assertFails(setDoc(doc(db('manager'),col+'/fake3'),row('manager',{bot:true})));
  await assertFails(setDoc(doc(db('manager'),col+'/fake4'),row('manager',{verified:true})));
  await assertFails(setDoc(doc(db('manager'),col+'/fake5'),row('manager',{source:'worker'})));
  // انتحال هوية مدير تاني
  await assertFails(setDoc(doc(db('manager'),col+'/spoof1'),row('owner')));
  await assertFails(setDoc(doc(db('manager'),col+'/spoof2'),row('manager',{role:'owner'})));
  // حقول/أنواع ممنوعة
  await assertFails(setDoc(doc(db('manager'),col+'/k1'),row('manager',{kind:'bless'})));
  await assertFails(setDoc(doc(db('manager'),col+'/k2'),row('manager',{kind:'voice'})));
  await assertFails(setDoc(doc(db('manager'),col+'/l1'),row('manager',{text:'ا'.repeat(2001)})));
  await assertFails(setDoc(doc(db('manager'),col+'/b1'),row('manager',{kind:'file',media:'x'.repeat(900001)})));
  await assertFails(setDoc(doc(db('manager'),col+'/t1'),row('manager',{ts:'123'})));
  await assertFails(setDoc(doc(db('manager'),col+'/extra'),row('manager',{replyTo:'m1'})));
  // التعديل على «مقروء» بس، ومفيش حذف
  await assertSucceeds(updateDoc(doc(db('manager'),col+'/o1'),{seen:arrayUnion('manager')}));
  await assertFails(updateDoc(doc(db('manager'),col+'/o1'),{text:'تعديل نص'}));
  await assertFails(deleteDoc(doc(db('manager'),col+'/o1')));
  // الترحيل: المدير بيكتب صف معلّم migrated باسمه، والمراقب مايقدرش
  await assertSucceeds(setDoc(doc(db('manager'),col+'/mig_1'),row('manager',{migrated:true,originUid:'manager'})));
  await assertFails(setDoc(doc(db('monitorA'),col+'/mig_2'),row('monitorA',{migrated:true,originUid:'monitorA'})));
  await assertFails(setDoc(doc(db('manager'),col+'/mig_3'),row('manager',{migrated:'yes'})));
  console.log('monitor-chat rules: all assertions passed');
} finally { await env.cleanup(); }
