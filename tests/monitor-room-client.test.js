// v263: المراقب مش حساب عميل. الشات والغرفة للمالك/المدير بس،
// وأي محاولة كتابة بدور المراقب من العميل مرفوضة.
const assert=require('node:assert/strict');
const {makeEnv}=require('./fb-mock');
const env=makeEnv(), db=env.store;
for(const [uid,role] of [['m1','manager'],['m2','manager'],['o1','owner'],['bot','monitor'],['s1','supervisor'],['p1','child']])
  db.set('members/'+uid,{role,name:'اختبار'});
db.set('monitorSettings/active',{monitorId:'monitor',permissions:{kids:false,supervisors:false}});
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'dummy'};
global.firebase={apps:[{}],firestore:()=>env.db,auth:()=>env.auth};
firebase.firestore.FieldValue={serverTimestamp:()=>1,arrayUnion:v=>v};
global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
require('../cloud');
(async()=>{
  const login=uid=>{env.setUser({uid});return {token:uid}};
  const text='يا مراقب، اختبر';
  for (const gone of ['monitorSignIn','sendMonitorInstruction','isMonitorInstruction','monitorRoomTarget','monitorRoomCatalog','monitorGroupRead','monitorGroupReply'])
    assert.equal(typeof Cloud[gone],'undefined', gone+' لازم تكون اتشالت');
  const a=login('m1');
  const sent=await Cloud.monitorChatSend({...a,kind:'text',text});
  assert.equal(sent.ok,true);
  assert.equal((await Cloud.monitorChatSend({...login('o1'),kind:'text',text:'من المالك'})).ok,true);
  for(const uid of ['s1','p1','bot']){
    const b=login(uid);
    assert.equal((await Cloud.monitorChatSend({...b,kind:'text',text})).ok,false, uid+' مايصحش يكتب');
    assert.equal((await Cloud.monitorChatList({...b})).ok,false, uid+' مايصحش يقرا');
    assert.equal((await Cloud.setMonitorAccess({...b,kids:true,supervisors:true})).ok,false, uid+' مايصحش يعدل الصلاحيات');
  }
  const spoof=await Cloud.monitorChatSend({...login('m1'),kind:'text',text:'انتحال',role:'monitor',uid:'monitor',bot:true,verified:true});
  assert.equal(spoof.ok,true);
  const row=db.get('monitorChat/'+spoof.id);
  assert.equal(row.role,'manager'); assert.equal(row.uid,'m1');
  assert.equal('bot' in row,false); assert.equal('verified' in row,false);
  const list=await Cloud.monitorChatList({...login('m2')});
  assert.equal(list.ok,true); assert.ok(list.rows.length>=2);
  assert.deepEqual(await Cloud.monitorChatList({token:'bot'}),{ok:false,error:'session-mismatch'});
  const req=Cloud.monitorChatList(login('m1'));
  login('s1'); assert.equal((await req).ok,false);
  db.set('monitorInbox/app/instructions/i1',{senderUid:'m1',text:'يا مراقب، تعليمة قديمة',createdAt:500});
  const mig=await Cloud.monitorChatMigrate({...login('m1')});
  assert.equal(mig.ok,true); assert.equal(mig.moved,1);
  const migRow=db.get('monitorChat/mig_i1');
  assert.equal(migRow.migrated,true); assert.equal(migRow.uid,'m1'); assert.equal(migRow.originUid,'m1');
  const again=await Cloud.monitorChatMigrate({...login('m1')});
  assert.equal(again.moved,0); assert.equal(again.skipped,1);
  console.log('Monitor room client checks passed (no monitor account)');
})().catch(err=>{console.error(err);process.exitCode=1});
