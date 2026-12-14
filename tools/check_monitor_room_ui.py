from playwright.sync_api import sync_playwright
from pathlib import Path
repo=Path(__file__).resolve().parents[1]
app=(repo/'app.html').read_text(); cloud=(repo/'cloud.js').read_text()
app=app.replace('<script>','<script src="fixture.js"></script><script src="cloud.js"></script><script>',1)
mock=(repo/'tests/fb-mock.js').read_text().replace('module.exports = { makeEnv: makeEnv };','')+'''
const scenario=new URL(location.href).searchParams.get('role')||'manager';
const demo=makeEnv(); const uid=scenario==='manager'?'m1':(scenario==='monitor'?'bot1':'s1');
const realRole=scenario==='recipient'?'supervisor':scenario;
for (const [u,role] of [['m1','manager'],['m2','manager'],['bot1','monitor'],['s1','supervisor']]) demo.store.set('members/'+u,{role,name:'حساب اختبار',groupIds:['g1']});
demo.setUser({uid}); localStorage.setItem('salah_admin',JSON.stringify({token:uid,role:realRole,name:'حساب اختبار'}));
demo.store.set('monitorSettings/active',{uid:'bot1',permissions:{kids:true,supervisors:false}});
demo.store.set('monitorRoomCatalog/g1',{label:'مجموعة اختبار'});
demo.store.set('groups/g1',{name:'مجموعة اختبار'});
demo.store.set('meta/owner',{uid:'fixture-owner'});
demo.store.set('groups/g1/chat/request1',{name:'طالب تجريبي',text:'سؤال من الطالب',ts:Date.now(),media:'test-only-original-attachment'});
demo.store.set('monitorTextRooms/g1/kids/request1',{role:'student',text:'سؤال من الطالب',ts:Date.now()});
demo.store.set('monitorInbox/bot1/instructions/one',{text:'يا مراقب، اختبار استقبال التعليمات',senderUid:'m2',createdAt:1});
window.FIREBASE_CONFIG={projectId:'demo',apiKey:'dummy'};
window.firebase={apps:[{}],initializeApp(){},firestore:()=>demo.db,auth:()=>demo.auth};
firebase.firestore.FieldValue={serverTimestamp:()=>Date.now(),arrayUnion:x=>[x]};
const opaque='0123456789abcdef0123456789abcdef';
demo.auth.currentUser.getIdToken=async()=> 'synthetic-test-token';
window.MONITOR_ROOM_ENDPOINT='https://test.invalid';
window.fetch=async (url,opts)=>{
 if(url==='https://test.invalid/monitorRoomText')return {ok:true,json:async()=>({result:{ok:true,messages:[{id:opaque,role:'student',text:'سؤال من الطالب',ts:Date.now()}]}})};
 if(url==='https://test.invalid/monitorRoomReply'){
   const payload=JSON.parse(opts.body).data;
   if(payload.projectionId!==opaque)throw Error('invalid fixture id');
   demo.store.set('groups/g1/chat/monitor_'+'a'.repeat(20),{monitorVerified:true,replyTo:'request1',text:payload.text});
   return {ok:true,json:async()=>({result:{ok:true}})};
 }

 if(!url.includes('esa-prayer-times.json')) throw Error('network disabled in fixture');
 if(location.search.includes('feed=unavailable')) return {ok:false};
 const q=new URL(url,location.href).searchParams, d=q.get('day');
 return {ok:true,json:async()=>({schema:1,month:q.get('month'),city:'Cairo',timezone:'Africa/Cairo',source:'https://www.esa.gov.eg/monthlymwaket.aspx',updatedAt:new Date().toISOString(),days:{[d]:{fajr:'05:00',sunrise:'06:30',dhuhr:'12:00',asr:'15:30',maghrib:'18:00',isha:'19:30'}}})};
};
'''
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--disable-background-networking']);
 for role in ['manager','monitor','supervisor','recipient']:
  c=b.new_context(viewport={'width':390,'height':850},timezone_id='America/Los_Angeles',service_workers='block'); page=c.new_page()
  def route(r):
   u=r.request.url
   if u.startswith('http://127.0.0.1:8181/fixture.js'): return r.fulfill(body=mock,content_type='application/javascript')
   if u.startswith('http://127.0.0.1:8181/cloud.js'): return r.fulfill(body=cloud,content_type='application/javascript')
   if u.startswith('http://127.0.0.1:8181/?'): return r.fulfill(body=app,content_type='text/html; charset=utf-8')
   return r.abort()
  c.route('**/*',route); page.set_default_timeout(5500); page.goto(f'http://127.0.0.1:8181/?role={role}'+ ('&feed=unavailable' if role=='supervisor' else ''))
  if role=='manager':
   page.wait_for_function('S.view==="adminHome" && typeof Cloud!=="undefined"'); page.locator('#openMonitorRoom').click();
   page.get_by_text('يا مراقب، اختبار استقبال التعليمات').wait_for(); page.locator('#monitorText').fill('يا مراقب، رسالة تجريبية'); page.locator('#monitorSend').click(); page.get_by_text('يا مراقب، رسالة تجريبية',exact=True).wait_for();
   page.screenshot(path='/tmp/salahi-monitor-manager.png'); page.locator('#backBtn').click(); page.locator('#openManagers').click(); page.locator('[data-room="admin"]').click(); page.locator('#loadMonitorAccess').click();
   page.locator('#monitorKids').wait_for(); assert page.locator('#monitorKids').is_checked(); assert not page.locator('#monitorSup').is_checked(); page.locator('#monitorSup').check(); page.locator('#saveMonitorAccess').click(); page.get_by_text('الصلاحيات اتحفظت').wait_for();
   page.screenshot(path='/tmp/salahi-monitor-permissions.png');
  elif role=='monitor':
   page.get_by_text('يا مراقب، اختبار استقبال التعليمات').wait_for(); assert page.locator('#monitorSend').count()==0
   page.locator('[data-monitor-lane="kids"]').click(); page.get_by_text('سؤال من الطالب').wait_for(); page.locator('[data-monitor-reply="0123456789abcdef0123456789abcdef"]').click(); page.locator('#monitorReplyText').fill('رد نصي تجريبي'); page.locator('#sendMonitorReply').click(); page.wait_for_function('Array.from(demo.store.values()).some(r=>r.monitorVerified===true && r.replyTo==="request1" && r.text==="رد نصي تجريبي")');
   page.screenshot(path='/tmp/salahi-monitor-reply.png');
  elif role=='recipient':
   page.wait_for_function('S.view==="adminHome"'); page.evaluate('''() => { const m={id:'sample',uid:'bot1',name:'المراقب',text:'رد تجريبي',monitorVerified:true,reply:{id:'request1',name:'رد على رسالة',kind:'text'}}; document.body.insertAdjacentHTML('afterbegin',msgHtml(m,false,null,true)); }''');
   page.get_by_text('رد على رسالة',exact=True).wait_for(); assert page.get_by_text('اسمع الرد',exact=True).count()==0; page.screenshot(path='/tmp/salahi-monitor-recipient.png');
  else:
   page.wait_for_function('S.view==="adminHome"'); assert page.locator('#openMonitorRoom').count()==0; page.wait_for_function('PBAR.unavailable===true'); page.get_by_text('مواقيت الهيئة المصرية العامة للمساحة مش متاحة دلوقتي').wait_for();
   page.screenshot(path='/tmp/salahi-esa-unavailable.png');
  print(role,'UI checks passed'); c.close()
 b.close()
