const {esaFixture,cairoDay}=require('./esa-fixture');
// المراقب من الأول للآخر: نفس كود التطبيق اللي بيتبعت (shared.html) + نفس cloud.js، على مخزن فايرستور وهمي.
// كل بند من بنود هاني الخمسة ليه اختبار هنا.
const { makeEnv } = require('./fb-mock.js');
const fs=require('fs'), path=require('path'), vm=require('vm');
const env=makeEnv(); const store=env.store;
const SRC=fs.readFileSync(path.join(__dirname,'..','shared.html'),'utf8');

let pass=0, fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(JSON.stringify(x===undefined?null:x)).slice(0,400))} };

/* ---------- مواعيد ثابتة: إحنا جوّه الظهر ---------- */
const NOW=new Date();
const T={Fajr:'05:05', Sunrise:'06:35', Dhuhr:'11:45', Asr:'15:00', Maghrib:'18:00', Isha:'20:00'};
const DH=Dhuhr=T.Dhuhr;
let GROQ=[];
let ASR=[];
global.fetch=function(url){
  url=String(url||'');
  if (url.indexOf('esa-prayer-times.json')>-1) return Promise.resolve(esaFixture(url,T));
  if (url.indexOf('api.groq.com/openai/v1/audio/transcriptions')>-1){
    return Promise.resolve({ok:true,status:200,json:()=>Promise.resolve({text:ASR.shift()||''})});
  }
  if (url.indexOf('api.groq.com')>-1){
    const body=GROQ.length?GROQ.shift():{intent:'other'};
    return Promise.resolve({ok:true,json:()=>Promise.resolve({choices:[{message:{content:JSON.stringify(body)}}]})});
  }
  return Promise.reject(new Error('unknown host '+url));
};
global.hasLink=(t)=>(/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|ly|co|app|info|xyz)\b|t\.me|wa\.me)/i.test(String(t||'')));
global.window=global;
global.FIREBASE_CONFIG={projectId:'demo',apiKey:'x'};
global.firebase={apps:[{}],initializeApp(){},firestore:()=>env.db,auth:()=>env.auth};
global.firebase.auth.EmailAuthProvider={credential:()=>({})};
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]},key(i){return Object.keys(this._d)[i]},get length(){return Object.keys(this._d).length}};
require(path.join(__dirname,'..','cloud.js'));
const Cloud=global.Cloud; Cloud.__testNow('12:00');

const d2s=(d)=>d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);
const TODAY=d2s(NOW);
const chatDocs=(gid)=>{const o=[];store.forEach((v,k)=>{if(k.indexOf('groups/'+gid+'/chat/')===0)o.push({id:k.split('/').pop(),v})});return o};
const logDocs=(gid)=>{const o=[];store.forEach((v,k)=>{if(k.indexOf('groups/'+gid+'/log/')===0)o.push({id:k.split('/').pop(),v})});return o};

function seed(){
  store.clear();
  store.set('members/u_owner',{role:'owner',name:'هاني'});
  store.set('members/u_sup',{role:'supervisor',name:'أ. منى',groupIds:['g1']});
  store.set('members/u_kid',{role:'child',name:'يوسف',groupId:'g1',childId:'c1'});
  store.set('groups/g1',{name:'جروب ١١ سنة'});
  store.set('groups/g1/children/c1',{name:'يوسف',uid:'u_kid'});
  store.set('config/transcribe',{key:'groq-test'});
}

/* ---------- صندوق رمل: نفس دوال التطبيق من الملف المبني ---------- */
function askSrc(){
  const i=SRC.indexOf('var QA_FAIL');
  const j=SRC.indexOf('function askAssistant(');
  const k=SRC.indexOf('// عدّادي أنا في people', j);
  return SRC.slice(i,k);
}
function grab(src,name,next){
  const i=src.indexOf('function '+name+'('); if(i<0) throw new Error('missing '+name);
  const j=src.indexOf(next,i); return src.slice(i, j<0?src.length:j);
}
function clock(){
  let timers=[], id=0, now=0;
  return {
    setTimeout(fn,ms){ timers.push({id:++id,at:now+(ms||0),fn}); return id },
    clearTimeout(t){ timers=timers.filter(x=>x.id!==t) },
    tick(ms){ now+=ms; let due=timers.filter(t=>t.at<=now); timers=timers.filter(t=>t.at>now); due.forEach(t=>{ try{t.fn()}catch(e){} }); return due.length },
    pending(){ return timers.length }
  };
}
// askAssistant من الملف المبني، وAPI بيوصل لـCloud الحقيقي
function askSandbox(S,CH){
  const clk=clock(); const shown=[]; const calls=[];
  const sb={S,CH,QA_BUSY:{},console,__shown:shown,__calls:calls,
    setTyping(){}, chPull(){}, showBotLocal(t){ shown.push(String(t||'')) },
    API:{call(fn,arg){ calls.push({fn,arg}); return Promise.resolve(Cloud[fn](arg)) }},
    Date,String,Promise,Object,
    setTimeout:clk.setTimeout, clearTimeout:clk.clearTimeout};
  sb.globalThis=sb; vm.createContext(sb);
  vm.runInContext(grab(SRC,'qaMaybeLocal','function qaIsAsk')+'\n'+askSrc(),sb);
  return {ask:sb.askAssistant, shown, calls, clk};
}
// الدوال اللي بترسم الفقاعة (msgHtml) والحكم «أنا / مش أنا» (paintMsgs)
function paintSandbox(S,CH,box){
  const sb={S,CH,console,LOCAL_MONITOR_MESSAGES:new WeakSet(),PHOTOS:{},PRAYERS:[],ADH:{times:null,day:'',byDay:{},tried:{},loading:false},
    $(){ return box }, todayKeyC(){ return TODAY }, loadOldAdhan(){}, chMarkSeen(){}, render(){}, updatePRoomTitle(){}, toast(){},
    esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) },
    personName(uid,name){ return name||'عضو' },
    mnameColor(){ return '#0b6b4f' },
    prayerLabel(k){ return ({fajr:'الفجر',dhuhr:'الظهر',asr:'العصر',maghrib:'المغرب',isha:'العشاء'})[k]||k },
    voiceHtml(m){ return '<div class="v"></div>' },
    isBadge(t){ return String(t||'').indexOf('badge:')===0 },
    badgeHtml(){ return '<span class="stkbadge"></span>' },
    stkLabel(){ return '' }, stkAnim(){ return '1' }, qText(r){ return (r&&r.text)||'' },
    Date,String,Promise};
  sb.globalThis=sb; vm.createContext(sb);
  vm.runInContext(grab(SRC,'msgHtml','function roomBubbles')+'\n'+grab(SRC,'paintMsgs','function chMarkSeen'),sb);
  return sb;
}
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));

(async function(){
  /* ================= ١ + ٢ + ٣: المالك بيسأل ================= */
  seed(); env.setUser({uid:'u_owner'});
  const S_owner={token:null,adminToken:'u_owner',role:'owner',adminName:'هاني',name:'',groupId:'g1',myGid:'',group:null};
  const CH_owner={kind:'kids',gid:'g1',token:'u_owner',me:'هاني',msgs:[]};
  let A=askSandbox(S_owner,CH_owner);
  A.ask('متي صلاة الظهر','text');
  ok('١ المالك: النداء بيحصل فعلًا', A.calls.length===1, A.calls);
  await sleep(80);
  let bots=chatDocs('g1').filter(x=>x.v && x.v.bot);
  // v256: العميل مابقاش يكتب صف bot خالص — الكتابة من الوركر بحساب الخدمة
  ok('١ المالك: العميل مابيكتبش صف bot في الشات', bots.length===0, bots);
  ok('١ المالك: الرد فيه ميعاد الظهر', A.shown.some(t=>String(t).indexOf(DH)>-1), A.shown);
  ok('٢ المالك: مفيش أي سطر سجل', logDocs('g1').length===0, logDocs('g1'));

  /* ================= ٢: المالك بيقول صلّيت ================= */
  seed(); env.setUser({uid:'u_owner'});
  GROQ=[{intent:'prayed',prayer:'dhuhr'}];
  A=askSandbox(S_owner,CH_owner);
  A.ask('صليت الظهر','text');
  await sleep(80);
  ok('٢ المالك: رد بالكلام الصح', A.shown.some(t=>String(t).indexOf('التسجيل للطلاب بس')>-1), A.shown);
  ok('٢ المالك: ولا سطر سجل واحد', logDocs('g1').length===0, logDocs('g1'));

  /* ================= ٢: الطالب بيقول صلّيت ================= */
  seed(); env.setUser({uid:'u_kid'});
  GROQ=[{intent:'prayed',prayer:'dhuhr'}];
  const S_kid={token:'u_kid',adminToken:null,role:'child',name:'يوسف',groupId:null,myGid:'',group:null};
  const CH_kid={kind:'kids',gid:null,token:'u_kid',me:'يوسف',msgs:[]};
  A=askSandbox(S_kid,CH_kid);
  A.ask('صليت الظهر','text');
  ok('١ الطالب: النداء بيحصل من غير groupId على الجهاز', A.calls.length===1 && !A.calls[0].arg.groupId, A.calls);
  await sleep(80);
  const kidLog=logDocs('g1');
  ok('٢ الطالب: سطر السجل اتكتب للظهر', kidLog.length===1 && kidLog[0].v.prayer==='dhuhr' && kidLog[0].v.uid==='u_kid', kidLog);
  // v256: الرد نفسه بيرجع من النداء (الكتابة في السيرفر بقت من الوركر)
  ok('٢ الطالب: الرد رجع من النداء', String((A.calls[0]&&A.calls[0].fn)||'')==='ask' , A.calls.map(c=>c.fn));

  /* ================= ١ + ٣: الطالب بيسأل، والمشرف بيسأل ================= */
  seed(); env.setUser({uid:'u_kid'});
  A=askSandbox(S_kid,CH_kid);
  A.ask('متي صلاة الظهر','text');
  await sleep(80);
  ok('١ الطالب: رد على السؤال', A.shown.some(t=>String(t).indexOf(DH)>-1), A.shown);

  seed(); env.setUser({uid:'u_sup'});
  const S_sup={token:null,adminToken:'u_sup',role:'supervisor',adminName:'أ. منى',name:'',groupId:null,myGid:'',group:{group:{id:'g1'}}};
  const CH_sup={kind:'kids',gid:null,token:'u_sup',me:'أ. منى',msgs:[]};
  A=askSandbox(S_sup,CH_sup);
  A.ask('متي صلاة الظهر','text');
  await sleep(80);
  ok('١ المشرف: رد على السؤال', A.shown.length>0, A.shown);
  GROQ=[{intent:'prayed',prayer:'dhuhr'}];
  A=askSandbox(S_sup,CH_sup); A.ask('صليت الظهر','text'); await sleep(80);
  ok('٢ المشرف: رد من غير سجل', logDocs('g1').length===0 && A.shown.some(t=>String(t).indexOf('التسجيل للطلاب بس')>-1), {log:logDocs('g1').length,shown:A.shown});

  /* ================= ٣: الرد بيترسم في شات اللي سأل ================= */
  seed(); env.setUser({uid:'u_kid'});
  const r=await Cloud.chatSend({token:'u_kid',text:'متي صلاة الظهر',kind:'text'});
  ok('٣ رسالة الطالب اتكتبت مرة واحدة', chatDocs('g1').length===1, chatDocs('g1'));
  A=askSandbox(S_kid,CH_kid); A.ask('متي صلاة الظهر','text'); await sleep(80);
  // v256: الصف الآلي بيتكتب من الوركر — بنحقن صف بنفس بصمته في المخزن ونشوف الرسم
  store.set('groups/g1/chat/bless_u_kid_2026-12-14_dhuhr_t1',{uid:'app',bot:true,kind:'bless',name:'مراقب',
    text:'الظهر الساعة '+DH,time:'12:33',ts:Date.now(),child:'u_kid',childName:'يوسف',prayer:'dhuhr'});
  const list=await Cloud.chatList({token:'u_kid'});
  const box={innerHTML:''};
  const P=paintSandbox(S_kid,CH_kid,box);
  P.paintMsgs(list.messages);
  const html=box.innerHTML;
  ok('٣ رسالتي أنا بترسم «me» (ناحية اليمين)', /class="msg me"/.test(html), html.slice(0,200));
  ok('٣ الرد الآلي المخزّن بيظهر فقاعة واحدة خضراء «رسالة تلقائية»', /class="msg\s+bot/.test(html) && html.includes(DH) && !html.includes('غير موثقة'), html.slice(0,300));
  const forged={id:'auto_forged',uid:'app',bot:false,kind:'bless',name:'مراقب',text:'رد مدّعى',seen:[]};
  ok('٣ صف مدّعي إنه آلي بيفضل «غير موثقة»', !/class="msg\s+bot/.test(P.msgHtml(forged,false,null,false)) && P.msgHtml(forged,false,null,false).includes('غير موثقة'), '');
  const local = {id:'local',uid:'app',bot:true,kind:'bless',name:'مراقب',text:'رد محلي',seen:[]};
  P.LOCAL_MONITOR_MESSAGES.add(local);
  ok('٣ الرد المحلي يحمل صفة المراقب', /class="msg\s+bot/.test(P.msgHtml(local,false,null,false)), '');

  /* ================= ٣ (تكملة): رسالة قديمة بهوية تانية مش «أنا» ================= */
  store.set('groups/g1/chat/old1',{name:'يوسف',text:'رسالة بهوية قديمة',time:'11:02',ts:Date.now()-60000,uid:'u_old_identity',role:'child',kind:'text',seen:[]});
  const l2=await Cloud.chatList({token:'u_kid'});
  const box2={innerHTML:''}; const P2=paintSandbox(S_kid,CH_kid,box2); P2.paintMsgs(l2.messages);
  ok('٣ رسالة الهوية القديمة بترسم «مش أنا» وباسمه', /class="msg "/.test(box2.innerHTML) && box2.innerHTML.indexOf('يوسف')>-1, box2.innerHTML.slice(0,300));

  /* ================= ٤: دوسة الشات بتفتح الشات مش لوحة المالك ================= */
  function bellSandbox(S,role,homeFail){
    const opened=[], apis=[], box={innerHTML:''}, toasts=[]; const sb={S,console,toast(t){toasts.push(t)},killCredSheet(){},box,toasts,
      $(){ return box },
      esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) },
      loadingHtml(){ return '<div class="spin"></div>' },
      myRole(){ return role },
      API:{call(fn,arg){ apis.push(fn);
        if(fn==='adminHome'){
          if(homeFail) return Promise.reject(new Error('session-mismatch'));
          return Promise.resolve({ok:true,groups:[{id:'g1',name:'جروب ١١ سنة'}]});
        }
        return Promise.resolve({ok:true}) }},
      chOpen(kind,gid,tok,me){ opened.push({kind,gid,tok,me}); return true },
      setTimeout,clearTimeout,Promise,JSON,localStorage:global.localStorage,Date,String};
    sb.globalThis=sb; vm.createContext(sb);
    vm.runInContext(grab(SRC,'roomFail','function bellOpenRoom')+'\n'+grab(SRC,'liveTok','function bellToken')+'\n'+grab(SRC,'bellToken','function killCredSheet')+'\n'+grab(SRC,'bellGid','/* فتح غرفة')+'\n'+grab(SRC,'bellOpenRoom','function openChat'),sb);
    return {open:sb.bellOpenRoom, opened, apis, S, box, toasts};
  }
  let B=bellSandbox({role:'owner',adminToken:'u_owner',adminName:'هاني',groupId:'g1',group:null,view:'home'},'owner');
  B.open(); await sleep(30);
  ok('٤ المالك: الدوسة فتحت غرفة الشات', B.opened.length===1 && B.opened[0].kind==='kids', B.opened);
  ok('٤ المالك: مفيش أي نداء لوحة', B.apis.filter(x=>x==='groupData').length===0 && B.S.view!=='adminHome', B.apis);
  B=bellSandbox({role:'owner',adminToken:'u_owner',adminName:'هاني',groupId:null,group:null,groupIds:[],home:null,view:'home'},'owner');
  B.open(); await sleep(30);
  ok('٤ المالك من غير مجموعة معروفة: برضه الشات مش اللوحة', B.opened.length===1 && B.opened[0].kind==='kids' && B.opened[0].gid==='g1', {opened:B.opened,apis:B.apis});
  B=bellSandbox({role:'child',token:'u_kid',name:'يوسف',groupId:null,group:null,view:'home'},'child');
  B.open(); await sleep(30);
  ok('٤ الطالب: الدوسة فتحت الشات', B.opened.length===1 && B.opened[0].kind==='kids', B.opened);
  // لو جلب المجموعة فشل: السبنر بيتشال ومكانه سبب + زرار «حاول تاني»
  B=bellSandbox({role:'owner',adminToken:'u_owner',adminName:'هاني',groupId:null,group:null,groupIds:[],home:null,view:'chat'},'owner',true);
  B.open(); await sleep(30);
  ok('٤ فشل جلب المجموعة: السبنر اتشال ومكانه زرار', B.box.innerHTML.indexOf('حاول تاني')>-1 && B.box.innerHTML.indexOf('spin')<0, B.box.innerHTML.slice(0,200));
  ok('٤ فشل جلب المجموعة: السبب مكتوب على الشاشة', B.box.innerHTML.indexOf('session-mismatch')>-1, B.box.innerHTML.slice(0,240));
  ok('٤ فشل جلب المجموعة: مفيش غرفة اتفتحت على الفاضي', B.opened.length===0, B.opened);

  /* ================= ٥: مفيش تعليق ================= */
  // (أ) نداء المراقب اللي مايرجعش: بعد ٢٠ ثانية لازم سطر
  const clk=clock(); const shown=[];
  const sb5={S:S_kid,CH:CH_kid,QA_BUSY:{},console,setTyping(){},chPull(){},showBotLocal(t){shown.push(t)},
    API:{call(){ return new Promise(()=>{}) }},Date,String,Promise,Object,
    setTimeout:clk.setTimeout,clearTimeout:clk.clearTimeout};
  sb5.globalThis=sb5; vm.createContext(sb5);
  vm.runInContext(grab(SRC,'qaMaybeLocal','function qaIsAsk')+'\n'+askSrc(),sb5);
  sb5.askAssistant('متي صلاة الظهر','text');
  ok('٥ النداء المعلّق: مفيش سطر قبل ٢٠ ثانية', shown.length===0, shown);
  clk.tick(20000);
  ok('٥ النداء المعلّق: بعد ٢٠ ثانية فيه سطر للمستخدم', shown.length===1 && shown[0].indexOf('مشكلة')>-1, shown);

  // (ب) قراءة الشات اللي بترجع رفض: كارت «حاول تاني»
  function pullSandbox(res){
    const box={innerHTML:''}; const c=clock();
    const sb={S:{view:'chat'},CH:{kind:'kids',gid:null,token:'u_kid',me:'يوسف',last:-1,msgs:[]},console,
      $(){ return box }, chCall(){ return res }, chListName(){ return 'chatList' }, paintMsgs(){}, sfxRecv(){}, render(){}, updatePRoomTitle(){},
      captureChat(){ return function(){ return true } }, chatDenied(){}, loadingHtml(){ return '<div class="spin"></div>' },
      esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])) },
      API:{call(){ return Promise.resolve({ok:true,exists:true}) }},
      setTimeout:c.setTimeout,clearTimeout:c.clearTimeout,Date,String,Promise,JSON};
    sb.globalThis=sb; vm.createContext(sb);
    vm.runInContext(grab(SRC,'chStoreKey','function chStop')+'\n'+grab(SRC,'errText','function bellToken')+'\n'+grab(SRC,'chPull','function chatDenied'),sb);
    return {pull:sb.chPull, box, clk:c};
  }
  let P5=pullSandbox(Promise.resolve({ok:false,error:'مش مسموح تقرا رسايل الجروب ده'}));
  P5.pull(true); await sleep(30);
  ok('٥ رفض القراءة: كارت فيه «حاول تاني»', P5.box.innerHTML.indexOf('حاول تاني')>-1 && P5.box.innerHTML.indexOf('مش مسموح')>-1, P5.box.innerHTML.slice(0,200));
  P5=pullSandbox(new Promise(()=>{}));
  P5.pull(true); await sleep(30);
  ok('٥ قراءة معلّقة: قبل ١٢ ثانية مفيش كلام لسه', P5.box.innerHTML==='', P5.box.innerHTML.slice(0,120));
  P5.clk.tick(12000);
  ok('٥ قراءة معلّقة: بعد ١٢ ثانية سطر «جرّب تاني»', P5.box.innerHTML.indexOf('بتاخد وقت')>-1 && P5.box.innerHTML.indexOf('حاول تاني')>-1, P5.box.innerHTML.slice(0,200));

  /* ================= الدايرة الكاملة: فويس جوّه، المراقب بيفرّغ ويرد ================= */
  const b64='A'.repeat(9000);   // أكبر من ٦٠٠٠ بايت، وأصغر من حد الشات
  seed(); env.setUser({uid:'u_kid'});
  ASR=['متي صلاة الظهر']; GROQ=[{intent:'time_question',prayer:'dhuhr',qkind:'next'}];
  A=askSandbox(S_kid,CH_kid);
  A.ask(ASR[0], 'voice', null, {audio:b64, mime:'audio/webm', dur:'3ث'});
  ok('الفويس: النداء راح للمراقب بالصوت', A.calls.length===1 && !!A.calls[0].arg.audio, A.calls.map(c=>Object.keys(c.arg)));
  await sleep(120);
  ok('الفويس: النص متاح بالفعل من الجهاز', A.calls[0].arg.text===ASR[0], A.calls[0].arg.text);
  const vb=chatDocs('g1').filter(x=>x.v.bot);
  ok('الفويس: العميل مابيكتبش صف bot', vb.length===0, vb.map(x=>x.v.text));
  ok('الفويس: رد على السؤال ظهر', A.shown.some(t=>String(t).indexOf(DH)>-1), A.shown);
  ok('الفويس: مفيش سطر سجل لسؤال', logDocs('g1').length===0, logDocs('g1'));

  seed(); env.setUser({uid:'u_kid'});
  ASR=['صليت الظهر']; GROQ=[{intent:'prayed',prayer:'dhuhr'}];
  A=askSandbox(S_kid,CH_kid);
  A.ask(ASR[0], 'voice', null, {audio:b64, mime:'audio/webm', dur:'3ث'});
  await sleep(120);
  const vl=logDocs('g1');
  ok('الفويس للطالب: سطر سجل بالظهر', vl.length===1 && vl[0].v.prayer==='dhuhr', vl);
  ok('الفويس للطالب: النص الخام محفوظ زي ما هو', vl.length===1 && String(vl[0].v.text).indexOf('صليت الظهر')>-1, vl[0]&&vl[0].v.text);
  ok('الفويس للطالب: الصوت الخام محفوظ في السجل', vl.length===1 && !!vl[0].v.audio, vl[0]&&Object.keys(vl[0].v));

  seed(); env.setUser({uid:'u_owner'});
  ASR=['صليت الظهر']; GROQ=[{intent:'prayed',prayer:'dhuhr'}];
  A=askSandbox(S_owner,CH_owner);
  A.ask(ASR[0], 'voice', null, {audio:b64, mime:'audio/webm', dur:'3ث'});
  await sleep(120);
  ok('الفويس للمالك: رد من غير سجل ومن غير كتابة من العميل', logDocs('g1').length===0 && chatDocs('g1').filter(x=>x.v.bot).length===0, {log:logDocs('g1').length, chat:chatDocs('g1').map(x=>x.v.text)});

  // التفريغ بيترجع على رسالة الصوت نفسها لو الحساب يقدر يعدّلها (المالك)
  seed(); env.setUser({uid:'u_owner'});
  const sent=await Cloud.chatSend({token:'u_owner', groupId:'g1', kind:'voice', media:'data:audio/webm;base64,'+b64, dur:'3ث'});
  ok('الفويس: رسالة الصوت بترجع بمعرّف', !!(sent && sent.id), sent);
  ASR=['يا مراقب امتى المغرب']; GROQ=[{intent:'time_question',prayer:'maghrib',qkind:'next'}];
  A=askSandbox(S_owner,CH_owner);
  A.ask('', 'voice', null, {audio:b64, mime:'audio/webm', dur:'3ث', msgId:sent.id});
  await sleep(120);
  const vdoc=chatDocs('g1').filter(x=>x.id===sent.id)[0];
  ok('الفويس الخام: النص لا يُفرَّغ ولا تُغيَّر الرسالة', vdoc && vdoc.v.text==='', vdoc&&vdoc.v);

  /* ================= الذاكرة اللحظية: القايمة من غير ميديا + الجديد بس ================= */
  seed(); env.setUser({uid:'u_kid'});
  await Cloud.chatSend({token:'u_kid', groupId:'g1', text:'قديم', kind:'text'});
  const v1=await Cloud.chatSend({token:'u_kid', groupId:'g1', kind:'voice', media:'data:audio/webm;base64,'+b64, dur:'3ث'});
  const lite=await Cloud.chatList({token:'u_kid', groupId:'g1', lite:true});
  ok('الذاكرة: القايمة بترجع من غير ميديا', lite.ok && lite.messages.every(m=>!m.media), lite.messages.map(m=>m.media&&m.media.length));
  ok('الذاكرة: الرسالة اللي فيها ميديا متعلّمة hasMedia', lite.messages.some(m=>m.hasMedia===true), lite.messages.map(m=>m.hasMedia));
  const lastTs=lite.messages[lite.messages.length-1].ts;
  const none=await Cloud.chatList({token:'u_kid', groupId:'g1', lite:true, after:lastTs});
  ok('الذاكرة: سؤال «الجديد بس» بيرجع فاضي لما مفيش جديد', none.ok && none.messages.length===0, none.messages.length);
  await sleep(5);
  await Cloud.chatSend({token:'u_kid', groupId:'g1', text:'جديد', kind:'text'});
  const newer=await Cloud.chatList({token:'u_kid', groupId:'g1', lite:true, after:lastTs});
  ok('الذاكرة: الجديد بس هو اللي بيرجع', newer.ok && newer.messages.length===1 && newer.messages[0].text==='جديد', newer.messages.map(m=>m.text));
  const md=await Cloud.chatMedia({token:'u_kid', groupId:'g1', id:v1.id});
  ok('الميديا: بتتجاب لرسالة واحدة وقت الفتح', md.ok && String(md.media).indexOf('base64')>-1, md && Object.keys(md));

  /* ================= ملف الشات مربوط بالحساب ================= */
  const ks={S:S_kid,CH:{token:'u_kid',kind:'kids',gid:null},console};
  ks.globalThis=ks; vm.createContext(ks);
  vm.runInContext(grab(SRC,'chStoreKey','function chStripMedia'),ks);
  const k1=ks.chStoreKey();
  ks.CH.token='u_other';
  const k2=ks.chStoreKey();
  ok('الذاكرة: ملف الشات مربوط بالحساب (مش بالموبايل)', k1!==k2 && k1.indexOf('u_kid')>-1 && k2.indexOf('u_other')>-1, {k1,k2});

  /* ================= دور الشاشة لازم يطابق دور الجلسة ================= */
  function roleSandbox(uiRole, liveRole, view){
    const box={innerHTML:''};
    const S={role:uiRole, adminToken:uiRole==='child'?null:'tok', token:uiRole==='child'?'kidtok':null, view:view||'adminHome'};
    const sb={S,CH:{},console,box,shown:[],
      $(){ return box }, esc(x){ return String(x==null?'':x) }, loadingHtml(t){ return '<div class="spin">'+t+'</div>' },
      myRole(){ return uiRole }, bellToken(){ return S.adminToken||S.token||'' },
      API:{call(fn,arg){ if(fn==='whoAmI') return Promise.resolve({ok:true, role:liveRole}); return Promise.resolve({ok:true}) }},
      isAdminView(v){ return v==='adminHome'||v==='groups'||v==='team'||v==='managers'||v==='group' },
      viewAdminHome(){ return 'PANEL' }, viewGroups(){ return 'GROUPS' }, viewTeam(){ return 'TEAM' }, viewManagers(){ return 'MAN' }, viewGroup(){ return 'GROUP' },
      Date,String,Promise,setTimeout,clearTimeout,Object};
    sb.globalThis=sb; vm.createContext(sb);
    vm.runInContext(grab(SRC,'liveRoleSync','function roleAr')+'\n'+grab(SRC,'roleAr','function viewRoleMismatch')+'\n'+grab(SRC,'viewRoleMismatch','function render'),sb);
    return {sb, box};
  }
  let R=roleSandbox('owner','child');
  R.sb.liveRoleSync().then(async function(){
    const html=R.sb.viewRoleMismatch();
    ok('الدور: جلسة طالب + شاشة مالك = عدم تطابق', !!R.sb.S.roleMismatch && R.sb.S.roleMismatch.live==='child', R.sb.S.roleMismatch);
    ok('الدور: الشاشة بتقول اعمل خروج وادخل كمالك', html.indexOf('اعمل خروج')>-1 && html.indexOf('دخل تاني')>-1 && html.indexOf('جلسة طالب')>-1, html.slice(0,240));
    ok('الدور: render بيقفل الشاشة قبل أي رسم', /if \(S\.roleMismatch\)\{ app\.innerHTML = viewRoleMismatch\(\); return \}/.test(SRC), '');
    ok('الدور: مفيش رسم لوحة قبل التأكد من الدور', /if \(isAdminView\(S\.view\) && S\.adminToken && !S\.roleChecked\)\{/.test(SRC), '');
    let R2=roleSandbox('owner','owner');
    await R2.sb.liveRoleSync();
    ok('الدور: مالك مع مالك — مفيش تحذير', !R2.sb.S.roleMismatch, R2.sb.S.roleMismatch);
    let R3=roleSandbox('child','child','home');
    await R3.sb.liveRoleSync();
    ok('الدور: طالب مع طالب — مفيش تحذير', !R3.sb.S.roleMismatch, R3.sb.S.roleMismatch);
    let R4=roleSandbox('child','owner','home');
    await R4.sb.liveRoleSync();
    ok('الدور: جلسة مالك + شاشة طالب — برضه عدم تطابق', !!R4.sb.S.roleMismatch, R4.sb.S.roleMismatch);

    console.log('\n== monitor e2e: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
  });
})().catch(e=>{ console.log('FAIL harness', e && e.stack); process.exit(1) });
