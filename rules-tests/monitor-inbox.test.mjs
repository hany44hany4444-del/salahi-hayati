// v263: الغرفة القديمة اتقفلت — قراءة للمالك/المدير بس (للترحيل)، ومفيش كتابة من أي عميل.
import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDocs,collection,serverTimestamp,updateDoc,deleteDoc} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
const roles={manager:'manager',manager2:'manager',owner:'owner',sup:'supervisor',child:'child',monitorA:'monitor'};
const env=await initializeTestEnvironment({projectId:'demo-salahi-monitor',firestore:{host:'127.0.0.1',port:8192,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
try {
  await env.withSecurityRulesDisabled(c=>{
    const seed=c.firestore();
    return Promise.all([
      setDoc(doc(seed,'monitorSettings/active'),{monitorId:'monitor'}),
      setDoc(doc(seed,'monitorInbox/app/instructions/old1'),{senderUid:'manager',text:'يا مراقب، تعليمة قديمة',createdAt:serverTimestamp()}),
      ...Object.entries(roles).map(([uid,role])=>setDoc(doc(seed,'members/'+uid),{role,name:'حساب اختباري'}))
    ]);
  });
  const clients={}; const db=uid=>clients[uid] ||= (uid?env.authenticatedContext(uid):env.unauthenticatedContext()).firestore();
  const path='monitorInbox/app/instructions';
  const msg=uid=>({senderUid:uid,text:'يا مراقب، تعليمات اختبار',createdAt:serverTimestamp()});
  // القراءة: المالك والمدير بس
  await assertSucceeds(getDocs(collection(db('manager'),path)));
  await assertSucceeds(getDocs(collection(db('owner'),path)));
  await assertSucceeds(getDocs(collection(db('manager2'),path)));
  for(const who of ['sup','child','monitorA',null]) await assertFails(getDocs(collection(db(who),path)));
  // مفيش كتابة من أي عميل — ولا حتى المدير أو المراقب
  for(const who of ['manager','owner','monitorA','sup','child',null])
    await assertFails(setDoc(doc(db(who),path+'/new'+String(who)),msg(who||'x')));
  await assertFails(updateDoc(doc(db('manager'),path+'/old1'),{text:'تعديل'}));
  await assertFails(deleteDoc(doc(db('manager'),path+'/old1')));
  // إعدادات المراقب: قراءة للمالك/المدير، والمراقب ممنوع، والتعديل على permissions بس
  await assertSucceeds(updateDoc(doc(db('manager'),'monitorSettings/active'),{permissions:{kids:true,supervisors:true}}));
  await assertFails(updateDoc(doc(db('manager'),'monitorSettings/active'),{uid:'someone'}));
  await assertFails(updateDoc(doc(db('monitorA'),'monitorSettings/active'),{permissions:{kids:true,supervisors:true}}));
  // كتالوج الغرف مقفول على الكل
  await assertFails(getDocs(collection(db('manager'),'monitorRoomCatalog')));
  await assertFails(getDocs(collection(db('monitorA'),'monitorRoomCatalog')));
  console.log('monitor-inbox rules: all assertions passed');
} finally { await env.cleanup(); }
