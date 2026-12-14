const assert=require('node:assert/strict');
const {makeEnv}=require('./fb-mock');
const env=makeEnv(), db=env.store;
for(const [uid,role] of [['m1','manager'],['m2','manager'],['bot','monitor'],['s1','supervisor'],['p1','child']]) db.set('members/'+uid,{role,name:'اختبار'});
db.set('monitorSettings/active',{uid:'bot',permissions:{kids:false,supervisors:false}});
db.set('monitorRoomCatalog/group1',{label:'اختبار'});
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'dummy'};
global.firebase={apps:[{}],firestore:()=>env.db,auth:()=>env.auth};
firebase.firestore.FieldValue={serverTimestamp:()=>1};
global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
require('../cloud');
(async()=>{
  const login=uid=>{env.setUser({uid});return {token:uid}};
  const text='يا مراقب، اختبر';
  const a=login('m1'); const t=await Cloud.monitorRoomTarget(a); assert.equal(t.monitorUid,'bot');
  assert.equal((await Cloud.sendMonitorInstruction({...a,monitorUid:t.monitorUid,text})).ok,true);
  for(const uid of ['s1','p1','bot']){
    const b=login(uid);
    assert.equal((await Cloud.sendMonitorInstruction({...b,monitorUid:'bot',text})).ok,false);
    assert.equal((await Cloud.setMonitorAccess({...b,kids:true,supervisors:true})).ok,false);
  }
  assert.equal((await Cloud.readMonitorInstructions(login('bot'))).instructions[0].text,text);
  assert.equal((await Cloud.readMonitorInstructions({...login('m2'),monitorUid:'bot'})).instructions[0].text,text);
  assert.equal((await Cloud.readMonitorInstructions({...login('s1'),monitorUid:'bot'})).ok,false);
  assert.deepEqual(await Cloud.readMonitorInstructions({token:'bot'}),{ok:false,error:'session-mismatch'});
  const req=Cloud.readMonitorInstructions(login('bot'));
  login('s1'); assert.equal((await req).ok,false);
  console.log('Monitor room client checks passed');
})().catch(err=>{console.error(err);process.exitCode=1});
