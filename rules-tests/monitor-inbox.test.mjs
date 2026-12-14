import {initializeTestEnvironment, assertSucceeds, assertFails} from '@firebase/rules-unit-testing';
import {doc,setDoc,getDoc,getDocs,collection,serverTimestamp,updateDoc,deleteDoc} from 'firebase/firestore';
import {readFileSync} from 'node:fs';
const roles={manager:'manager',manager2:'manager',owner:'owner',sup:'supervisor',child:'child',monitorA:'monitor',monitorB:'monitor'};
const env=await initializeTestEnvironment({projectId:'demo-salahi-monitor',firestore:{host:'127.0.0.1',port:8192,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
try {
  await env.withSecurityRulesDisabled(c=>{const seed=c.firestore();return Promise.all([setDoc(doc(seed,'monitorSettings/active'),{uid:'monitorA'}),...Object.entries(roles).map(([uid,role])=>setDoc(doc(seed,'members/'+uid),{role,name:'حساب اختباري'}))]);});
  const clients={}; const db=uid=>clients[uid] ||= (uid?env.authenticatedContext(uid):env.unauthenticatedContext()).firestore();
  const path='monitorInbox/monitorA/instructions';
  const msg=uid=>({senderUid:uid,text:'يا مراقب، تعليمات اختبار',createdAt:serverTimestamp()});
  await assertSucceeds(setDoc(doc(db('manager'),path+'/sent'),msg('manager')));
  if((await assertSucceeds(getDocs(collection(db('monitorA'),path)))).size!==1) throw Error('expected one instruction');
  // v256: المالك بقى مسموح له يبعت تعليمة زي المدير (قرار هاني)
  await assertSucceeds(setDoc(doc(db('owner'),path+'/fromOwner'),msg('owner')));
  for(const who of ['sup','child','monitorA','monitorB',null]) await assertFails(setDoc(doc(db(who),path+'/blocked'),msg(who||'')));
  await assertSucceeds(getDocs(collection(db('manager2'),path)));
  await assertSucceeds(getDocs(collection(db('owner'),path)));
  for(const who of ['sup','child','monitorB',null]) await assertFails(getDocs(collection(db(who),path)));
  await assertFails(setDoc(doc(db('manager'),'monitorInbox/sup/instructions/blocked'),msg('manager')));
  for (const text of ['تعليمات يا مراقب', ' يا مراقب تعليمات', 'يا مراقبة تعليمات', 'يا مراقب']){
    await assertFails(setDoc(doc(db('manager'),path+'/prefix'),{...msg('manager'),text}));
  }
  await assertFails(updateDoc(doc(db('monitorA'),path+'/sent'),{text:'تعديل'}));
  await assertFails(deleteDoc(doc(db('manager'),path+'/sent')));
  await assertFails(setDoc(doc(db('sup'),'dms/monitorA__sup/msgs/blocked'),{uid:'sup',role:'supervisor',name:'حساب اختباري',text:'نص',ts:Date.now()}));
  const shared='groups/demoGroup';
  await env.withSecurityRulesDisabled(async c=>{
    const seed=c.firestore();
    await setDoc(doc(seed,shared),{name:'مجموعة اختبار'});
    await Promise.all(['chat','supchat','log','children'].map(l=>setDoc(doc(seed,`${shared}/${l}/original`),{text:'سطر اختباري',media:'test-only hidden attachment'})));
    for(const scope of ['kids','supervisors']) await setDoc(doc(seed,`monitorTextRooms/demoGroup/${scope}/original`),{text:'سطر اختباري',ts:Date.now(),role:'student'});
  });
  const config=who=>doc(db(who),'monitorSettings/active');
  const setAccess=(who,kids,supervisors)=>updateDoc(config(who),{permissions:{kids,supervisors}});
  const row=(who,lane,id='original')=>doc(db(who),`${shared}/${lane}/${id}`);
  const view=(who,lane,id='original')=>doc(db(who),`monitorTextRooms/demoGroup/${lane}/${id}`);
  const id=n=>'monitor_'+String(n).padStart(20,'0');
  const reply=()=>({uid:'monitorA',role:'monitor',name:'المراقب',kind:'text',text:'رد اختباري',replyTo:'original',ts:Date.now(),createdAt:serverTimestamp(),monitorVerified:true});
  for(const lane of ['kids','supervisors']) await assertFails(getDoc(view('monitorA',lane)));
  await assertSucceeds(setAccess('owner',true,true));
  for(const who of ['sup','child','monitorA','monitorB',null]) await assertFails(setAccess(who,true,true));
  await assertFails(updateDoc(config('manager'),{uid:'monitorB'}));
  await assertFails(updateDoc(config('manager'),{permissions:{kids:true,supervisors:true,logs:true}}));
  await assertSucceeds(setAccess('manager',true,false));
  await assertFails(getDoc(row('monitorA','chat')));
  await assertFails(getDocs(collection(db('monitorA'),`${shared}/chat`)));
  await assertFails(getDoc(row('monitorA','supchat')));
  await assertFails(getDoc(row('monitorA','log')));
  await assertFails(getDoc(row('monitorA','children')));
  // Projection and link data are backend-only. A locally seeded stale row
  // cannot be listed even by the configured monitor after permission grant.
  await env.withSecurityRulesDisabled(async c=>await setDoc(doc(c.firestore(),'monitorProjectionPrivate/private-fixture'),{messageId:'original',projectionId:'opaque'}));
  for(const who of ['monitorA','manager','sup','child','monitorB',null]){
    await assertFails(getDoc(view(who,'kids')));
    await assertFails(getDocs(collection(db(who),'monitorTextRooms/demoGroup/kids')));
    await assertFails(getDoc(doc(db(who),'monitorProjectionPrivate/private-fixture')));
    await assertFails(getDocs(collection(db(who),'monitorProjectionPrivate')));
    await assertFails(getDoc(doc(db(who),'monitorProjectionOps/reconcile')));
  }
  await assertFails(updateDoc(view('monitorA','kids'),{text:'تعديل'}));
  await assertFails(setDoc(view('manager','kids','new'),{text:'نص',ts:1,role:'manager'}));
  await assertFails(setDoc(row('monitorA','chat',id(1)),reply()));
  await assertFails(setDoc(row('owner','chat',id(6)),{...reply(),uid:'owner',name:'حساب اختباري',role:'owner'}));
  await assertSucceeds(setAccess('manager2',false,true));
  await assertFails(getDoc(view('monitorA','supervisors')));
  await assertFails(getDoc(row('monitorA','supchat')));
  await assertFails(setDoc(row('monitorA','supchat',id(5)),reply()));
  await assertSucceeds(setAccess('manager2',false,false));
  console.log('Monitor-room emulator checks passed');
} finally { await env.cleanup() }
