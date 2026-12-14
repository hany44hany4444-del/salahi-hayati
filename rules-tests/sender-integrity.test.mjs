import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc } from 'firebase/firestore';
import fs from 'node:fs';

const rules = fs.readFileSync(new URL('../firestore.rules',import.meta.url),'utf8');
const env = await initializeTestEnvironment({projectId:'demo-salahi-sender',firestore:{host:'127.0.0.1',port:8192,rules}});
const member = {name:'مشرف تجريبي',role:'supervisor',groupIds:['demoGroup']};
const other = {name:'مشرف آخر',role:'supervisor',groupIds:['otherGroup']};
const record={uid:'demoSup',name:member.name,role:member.role,kind:'text',text:'رسالة تجريبية',ts:Date.now(),seen:[]};
try {
  await env.withSecurityRulesDisabled(async c=>{
    const db=c.firestore();
    await Promise.all([setDoc(doc(db,'members/demoSup'),member), setDoc(doc(db,'members/demoOther'),other), setDoc(doc(db,'groups/demoGroup'),{name:'مجموعة اختبار'})]);
  });
  const sup=env.authenticatedContext('demoSup').firestore();
  const otherDb=env.authenticatedContext('demoOther').firestore();
  const rooms=['groups/demoGroup/supchat','groups/demoGroup/chat','staffchat','dms/demoOther__demoSup/msgs'];
  for(const room of rooms) await assertSucceeds(setDoc(doc(sup,room+'/fixture'),record));
  // After publication of the fixture, routine seen updates remain valid.
  await assertSucceeds(updateDoc(doc(sup,rooms[0]+'/fixture'),{seen:['demoSup']}));
  await assertSucceeds(updateDoc(doc(sup,rooms[1]+'/fixture'),{seen:['demoSup']}));
  await assertFails(getDoc(doc(otherDb,rooms[0]+'/fixture')));
  await assertFails(getDoc(doc(otherDb,rooms[1]+'/fixture')));
  for(const [uid,reserved] of [['demoReservedA','مراقب'],['demoReservedB','المراقب']]) {
    await env.withSecurityRulesDisabled(async c=>{
      await setDoc(doc(c.firestore(),'members/'+uid),{...member,name:reserved});
    });
    const db=env.authenticatedContext(uid).firestore();
    for(const room of rooms.slice(0,3)) {
      await assertSucceeds(setDoc(doc(db,room+'/'+uid),{...record,uid,name:'عضو'}));
    }
    const pair = ['demoOther',uid].sort().join('__');
    await assertSucceeds(setDoc(doc(db,'dms/'+pair),{members:[uid,'demoOther']}));
    await assertSucceeds(setDoc(doc(db,'dms/'+pair+'/msgs/fixture'),{...record,uid,name:'عضو'}));
    await assertSucceeds(setDoc(doc(db,'inbox/demoOther/items/'+uid),{from:uid,fromName:'عضو',kind:'dm',pair,ts:Date.now(),text:'إشعار تجريبي'}));
    const account=await assertSucceeds(getDoc(doc(db,'members/'+uid)));
    if(account.data().name !== reserved) throw Error('Membership record changed');
  }
  console.log('22 emulator checks passed using synthetic data');
} finally { await env.cleanup(); }
