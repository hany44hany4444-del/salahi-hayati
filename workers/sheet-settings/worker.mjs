/* Worker معايير الشيت — بيحوّل كلام المشرف لإعدادات منظمة بمفتاح Gemini.
   اللي بيتبعت للموديل: نص المشرف بس (وبس). مفيش نص أطفال، ومفيش قراءة ولا كتابة لبيانات الأطفال هنا.
   الحماية: توكن Firebase متأكد منه، وبعدها لازم يكون مشرف على نفس المجموعة. */
import {firestoreRest,googleToken,verifiedFirebaseUid} from './firestore-rest.mjs';
import {convert} from './convert.mjs';
import {understandChild} from './understand.mjs';
import {convertFile} from './fileconvert.mjs';
import {compose,PRAYER_AR,PRAYER_KEYS} from './monitor-reply.mjs';
import {chatReply as chatReplyDefault, MODEL} from './monitor-chat.mjs';
import {cityFromText,isPrayerQuestion,isCitySaveRequest,isCityStatement,fetchTimes,geocode,renderTimes} from './monitor-prayer.mjs';
import {planQuestion,loadScope,sanitizeNames,maskNames,restoreNames,scrubGroupLabels,guardGroupNames,eachDoc,scopeGroups,isReportRequest,renderReport,readPeople,isAuditQuestion,readAudit,renderAudit,isExportRequest,isExportFollowUp,buildExport,isNamesQuestion,renderNames} from './monitor-data.mjs';
import {buildChangeRequest,readChange,validateChange,applyChange,renderProposal,renderApplied,looksLikeChange,looksLikeNotify,isConfirm,isCancel,PENDING_TTL,logChange} from './monitor-write.mjs';
import {parseRuleRequest,isRuleList,isRuleDelete,ruleDeleteTarget,checkRuleReply,renderRulesList,renderRuleProposal,renderRuleSaved,renderRuleDeleted,normPhrase,isRuleConfirm,matchRule,RULE_MAX_PER_GROUP} from './monitor-rules.mjs';
import {speak,wantsVoice,voiceOff,TTS_MODEL} from './monitor-tts.mjs';

const PATH='/sheetSettingsFromCriteria';
const UNDERSTAND_PATH='/understandChildMessage';
const FILE_PATH='/sheetSettingsFromFile';
const REPLY_PATH='/monitorReply';
const CHAT_PATH='/monitorChatReply';
const CHILD_PATH='/childReply';
const GID_RE=/^[A-Za-z0-9_-]{1,64}$/;

const FEED_DEFAULT='https://salahi-prayer-feed.hany44hany4444.workers.dev/esa-prayer-times.json';
const FEED_TTL=15*60*1000;
const FEED_TIMEOUT=10000;
const FEED_TRIES=2;
const feedCache=new Map();
function feedLog(ev,extra){ try{ console.log(JSON.stringify(Object.assign({ev:ev},extra||{}))) }catch{} }
// مواقيت اليوم من الوركر الرسمي (salahi-prayer-feed) — كاش ١٥ دقيقة لكل شهر.
// محاولتين بمهلة ١٠ ثواني، ولو الفيد فشل بنرجع آخر نسخة ناجحة محفوظة في Firestore
// (الوركر بيكتبها ويقراها بالservice account، فمفيش أي اعتماد على صلاحيات العميل).
async function feedTimes(env,day,db,send=fetch){
  const base=String((env&&env.PRAYER_FEED_URL)||FEED_DEFAULT);
  const month=String(day).slice(0,7);
  const hit=feedCache.get(month);
  if(hit && Date.now()-hit.at<FEED_TTL && hit.days) return hit.days[day]||null;
  let why='';
  for(let i=0;i<FEED_TRIES;i++){
    try{
      const r=await send(base+'?month='+month+'&day='+day,{signal:AbortSignal.timeout(FEED_TIMEOUT)});
      if(!r||!r.ok){ why='http-'+String((r&&r.status)||'none'); continue }
      const j=await r.json();
      const days=(j&&j.days)||{};
      if(!days[day]){ why='no-day'; continue }
      feedCache.set(month,{at:Date.now(),days});
      try{ if(db) await db.doc('feedLastGood/'+month).set({days:days,at:Date.now(),day:day}) }catch{}
      return days[day];
    }catch(e){ why=((e&&e.name)==='TimeoutError')?'timeout':'fetch-failed' }
  }
  feedLog('feed-fail',{why:why,month:month});
  try{
    if(db){
      const doc=await db.doc('feedLastGood/'+month).get();
      const days=(doc&&doc.exists&&(doc.data()||{}).days)||null;
      if(days&&days[day]){ feedLog('feed-fallback',{month:month}); feedCache.set(month,{at:Date.now(),days}); return days[day] }
    }
  }catch{}
  return null;
}

// خطاف للاختبار: تفريغ كاش المواقيت
export function clearFeedCache(){feedCache.clear()}

function cairoParts(ms){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(ms));
  const get=t=>parts.find(x=>x.type===t)?.value||'';
  const day=get('year')+'-'+get('month')+'-'+get('day');
  return {day,hm:get('hour')+':'+get('minute'),dayNum:Number(day.replace(/-/g,''))||0};
}

export const VOICE_DAY_CAP=20;
export function createWorker({token=googleToken,connect=firestoreRest,uid=verifiedFirebaseUid,convertFn=convert,understandFn=understandChild,fileFn=convertFile,chatFn=chatReplyDefault,ttsFn=speak}={}){
  const fetchHandler=async(req,env,ctx)=>{
    const adr=new URL(req.url),origin=req.headers.get('Origin');
    const allow=(env.CLIENT_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean);
    const headers={'Cache-Control':'no-store','Vary':'Origin'};
    if(origin&&allow.includes(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'});
    const response=(result,status=200)=>Response.json({result},{status,headers});
    if(![PATH,UNDERSTAND_PATH,FILE_PATH,REPLY_PATH,CHAT_PATH,CHILD_PATH].includes(adr.pathname)||(origin&&!allow.includes(origin)))return response({ok:false},404);
    if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
    if(req.method!=='POST')return response({ok:false},405);
    const isFile=adr.pathname===FILE_PATH;
    const cap=isFile?6*1024*1024:8192;
    if(env.ENABLE_SHEET_SETTINGS!=='true')return response({ok:false},503);
    if(Number(req.headers.get('content-length'))>cap)return response({ok:false},413);
    try{
      const raw=await req.text(); if(raw.length>cap)return response({ok:false},413);
      const p=JSON.parse(raw).data;
      if(!p||typeof p!=='object')return response({ok:false},400);
      const isUnderstand=adr.pathname===UNDERSTAND_PATH;
      const isReply=adr.pathname===REPLY_PATH;
      const isChat=adr.pathname===CHAT_PATH;
      const isChild=adr.pathname===CHILD_PATH;
      const keys=Object.keys(p);
      if(isFile){
        if(keys.length!==4||typeof p.groupId!=='string'||typeof p.fileName!=='string'||typeof p.mimeType!=='string'||typeof p.dataBase64!=='string')return response({ok:false},400);
      } else if(isReply){
        // رد المراقب: العميل بيبعت حقائق بس، والنص بيتكوّن هنا، والكتابة بمفتاح الخدمة
        // v260: المفاتيح الزيادة بتتطنّش بدل ما ترفض الطلب
        if(typeof p.groupId!=='string'||typeof p.mode!=='string')return response({ok:false},400);
      } else if(isChat){
        // شات الغرفة: العميل بيبعت معرّف الرسالة بس. النص بيتكتب هنا بمفتاح الخدمة.
        if(typeof p.messageId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(p.messageId))return response({ok:false},400);
      } else if(isChild){
        // رد على رسالة طفل: المجموعة ومعرّف الرسالة بس. النص بيتكتب هنا بعد مطابقة قاعدة محفوظة.
        if(typeof p.groupId!=='string'||!GID_RE.test(p.groupId)||typeof p.messageId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(p.messageId))return response({ok:false},400);
      } else if(isUnderstand){
        if(keys.length!==2||typeof p.groupId!=='string'||typeof p.text!=='string')return response({ok:false},400);
      } else if(keys.length!==2||typeof p.groupId!=='string'||typeof p.criteria!=='string')return response({ok:false},400);
      const sub=await uid(env.FIRESTORE_PROJECT,env.FIREBASE_WEB_KEY,req);
      if(!sub)return response({ok:false},401);
      const db=connect(env.FIRESTORE_PROJECT,await token(env));
      const member=await db.doc('members/'+sub).get();
      if(!member.exists)return response({ok:false},403);
      const m=member.data()||{};
      const groups=Array.isArray(m.groupIds)?m.groupIds:[];
      if(isChat){
        // مالك أو مدير بس — المشرف والطالب والمراقب ممنوعين
        if(m.role!=='owner'&&m.role!=='manager')return response({ok:false},403);
        const msg=await db.doc('monitorChat/'+p.messageId).get();
        if(!msg.exists)return response({ok:false,error:'no-message'},404);
        const row=msg.data()||{};
        // الرسالة لازم تكون من نفس اللي بيطلب الرد، ومش صف مراقب
        if(String(row.uid||'')!==sub)return response({ok:false},403);
        if(row.role==='monitor'||row.bot===true)return response({ok:false},403);
        const cairo=cairoParts(Date.now());
        // فويس من غير نص مفهوم: بنقول الحقيقة بدل ما نبعت سؤال فاضي للموديل
        if(String(row.kind||'')==='voice'&&!String(row.text||'').trim()){
          const midv='mon_'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
          const tv=Date.now();
          const tmsg='وصلني الصوت بس مش قادر أفرّغه. اكتب اللي قلته وأنا أرد عليك.';
          await db.doc('monitorChat/'+midv).set({uid:'monitor',role:'monitor',bot:true,verified:true,source:'worker',name:'المراقب',kind:'text',text:tmsg,media:'',fname:'',ts:tv,createdAt:tv,seen:[],replyTo:p.messageId,forUid:sub,model:''});
          return response({ok:true,text:tmsg,id:midv});
        }
        // حد الردود: ٣ على الرسالة الواحدة، و٤٠ في اليوم لكل مدير — في معاملة واحدة
        const limPath='monitorChatReplyLimit/'+p.messageId;
        const dayPath='monitorChatReplyDaily/'+sub+'_'+cairo.day;
        let allowed=false;
        for(let attempt=0;attempt<3&&!allowed;attempt++){
          try{
            await db.runTransaction(async tx=>{
              const a=await tx.get(db.doc(limPath)), b=await tx.get(db.doc(dayPath));
              const n=Number((a.exists&&(a.data()||{}).n)||0);
              const d=Number((b.exists&&(b.data()||{}).n)||0);
              if(n>=3)throw new Error('rate-limited');
              if(d>=40)throw new Error('rate-limited-day');
              tx.set(db.doc(limPath),{n:n+1,day:cairo.day});
              tx.set(db.doc(dayPath),{n:d+1,day:cairo.day});
            });
            allowed=true;
          }catch(e){
            const msg=String((e&&e.message)||e||'');
            if(msg==='rate-limited'||msg==='rate-limited-day')return response({ok:false,error:'rate-limited'},429);
            const aborted=/ABORTED|aborted|conflict/.test(msg);
            if(!aborted||attempt===2)throw e;
            await new Promise(r=>setTimeout(r,60*(attempt+1)));
          }
        }
        // سياق: آخر رسايل الغرفة + حقائق التطبيق (المواقيت الرسمية والساعة)
        // v265: النصف الكتابي لغرفة المراقب — مقفول بمفتاح ENABLE_MONITOR_WRITE لحد ما هاني يوافق.
        // مفيش كتابة من جملة واحدة: اقتراح بالعربي، وبعدها كلمة تأكيد صريحة، وبعدها إعادة تحقق وكتابة.
        const postMonitor=async(text)=>{
          const mid='mon_'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
          const tnow=Date.now();
          await db.doc('monitorChat/'+mid).set({uid:'monitor',role:'monitor',bot:true,verified:true,source:'worker',name:'المراقب',kind:'text',text:String(text).slice(0,2000),media:'',fname:'',ts:tnow,createdAt:tnow,seen:[],replyTo:p.messageId,forUid:sub,model:''});
          return {ok:true,text:String(text),id:mid};
        };
        if(env.ENABLE_MONITOR_WRITE==='true'&&(m.role==='owner'||m.role==='manager')){
          try{
            const wtext=String(row.text||'');
            const pendPath='monitorPendingChange/'+sub;
            let pend=null;
            try{ const pd=await db.doc(pendPath).get(); pend=(pd&&pd.exists)?(pd.data()||{}):null }catch{ pend=null }
            const fresh=!!(pend&&Number(pend.at||0)>0&&(Date.now()-Number(pend.at))<PENDING_TTL&&pend.raw);
            const wgroups=await scopeGroups(db,m);
            const labelled=wgroups.map((g,i)=>({id:g.id,name:g.name,label:'G'+(i+1)}));
            const labelToGid={}; labelled.forEach(g=>{labelToGid[g.label]=g.id});
            // ---- القواعد: تعليم المراقب (v266) ----
            // المدير بيقترح، المراقب بيعيد الصيغة، والحفظ بعد «أيوه» بس. الرد نص المدير نفسه.
            const rtext=String(row.text||'');
            const pendRulePath='monitorPendingRule/'+sub;
            let rpend=null;
            try{ const rd=await db.doc(pendRulePath).get(); rpend=(rd&&rd.exists)?(rd.data()||{}):null }catch{ rpend=null }
            const rFresh=!!(rpend&&Number(rpend.at||0)>0&&(Date.now()-Number(rpend.at))<PENDING_TTL&&rpend.action);
            const pickGroup=(txt)=>{
              const n=normPhrase(txt);
              if(!n) return labelled.length===1?labelled[0]:null;
              // أطول اسم بيتطابق هو اللي يكسب، ولو أكتر من مجموعة اتطابقت نسأل بدل ما نخمّن
              let best=null, bestLen=0, ties=0;
              for(const g of labelled){
                const gn=normPhrase(g.name);
                if(!gn||gn.length<2) continue;
                if(!n.includes(gn)) continue;
                if(gn.length>bestLen){ best=g; bestLen=gn.length; ties=1 }
                else if(gn.length===bestLen){ ties+=1 }
              }
              if(best&&ties===1) return best;
              return labelled.length===1?labelled[0]:null;
            };
            const logRule=async(obj)=>{ try{ await db.doc('monitorSettingsLog/'+sub+'/items/'+('rule_'+crypto.randomUUID().replace(/-/g,'').slice(0,16))).set(Object.assign({at:Date.now(),by:sub,messageId:p.messageId},obj)) }catch(_){} };
            if(rFresh&&isCancel(wtext)){
              await db.doc(pendRulePath).set({at:0});
              return response(await postMonitor('تمام، مفيش قاعدة اتكتبت.'));
            }
            if(rFresh&&isRuleConfirm(wtext)){
              let claimed=null;
              try{
                await db.runTransaction(async tx=>{
                  const cur=await tx.get(db.doc(pendRulePath));
                  const d=(cur&&cur.exists)?(cur.data()||{}):null;
                  if(!d||!Number(d.at||0)||(Date.now()-Number(d.at))>=PENDING_TTL)throw new Error('no-pending');
                  // نفس رسالة التأكيد ما تأكّدش مرتين (إعادة معالجة الرسالة)
                  if(String(d.usedBy||'')===String(p.messageId))throw new Error('already-used');
                  // التأكيد لازم يكون بعد الاقتراح نفسه
                  if(Number(p.ts||0)&&Number(p.ts)<Number(d.at||0))throw new Error('stale');
                  tx.set(db.doc(pendRulePath),{at:0,claimed:true,usedBy:String(p.messageId)});
                  claimed=d;
                });
              }catch(e){
                try{console.log(JSON.stringify({ev:'monitor-claim-fail',why:String((e&&e.message)||e).slice(0,60)}))}catch(_){}
                claimed=null;
              }
              if(!claimed)return response(await postMonitor('مفيش قاعدة معلّقة دلوقتي.'));
              const gid=String(claimed.gid||'');
              const g=labelled.find(x=>x.id===gid);
              if(!g)return response(await postMonitor('المجموعة دي مش من مجموعاتك، فمش هحفظ حاجة.'));
              if(claimed.action==='delete'){
                const rid=String(claimed.ruleId||'');
                if(!/^[A-Za-z0-9_-]{1,64}$/.test(rid))return response(await postMonitor('مش لاقي القاعدة دي.'));
                // merge: بنسيب نص القاعدة في المستند كأثر، بنغيّر الحالة بس
                await db.doc('groups/'+gid+'/rules/'+rid).set({active:false,deletedAt:Date.now(),deletedBy:sub},{merge:true});
                await logRule({kind:'rule-delete',gid:gid,trigger:String(claimed.trigger||'')});
                return response(await postMonitor(renderRuleDeleted({trigger:String(claimed.trigger||'')})));
              }
              const chk=checkRuleReply(String(claimed.reply||''));
              if(!chk.ok)return response(await postMonitor('نص الرد فيه حاجة ممنوعة ('+chk.error+')، فمش هحفظ القاعدة.'));
              // معرّف ثابت من رسالة الاقتراح: إعادة المحاولة ما بتعملش قاعدة مكررة
              const rid='rule_'+String(claimed.messageId||'').replace(/[^A-Za-z0-9_-]/g,'').slice(0,40);
              // الحد الأقصى للقواعد النشطة لكل مجموعة
              let activeCount=0;
              try{
                const cq=await db.collection('groups/'+gid+'/rules').where('active','==',true).limit(RULE_MAX_PER_GROUP+1).get();
                eachDoc(cq,()=>{activeCount+=1});
              }catch(_){ activeCount=0 }
              if(activeCount>=RULE_MAX_PER_GROUP)return response(await postMonitor('وصلت للحد الأقصى ('+RULE_MAX_PER_GROUP+' قاعدة) في المجموعة دي. امسح قاعدة قديمة الأول.'));
              await db.doc('groups/'+gid+'/rules/'+rid).set({trigger:String(claimed.trigger||''),reply:String(claimed.reply||''),by:sub,byName:String(m.name||''),at:Date.now(),active:true});
              await logRule({kind:'rule-save',gid:gid,trigger:String(claimed.trigger||''),reply:String(claimed.reply||'')});
              return response(await postMonitor(renderRuleSaved({trigger:String(claimed.trigger||''),reply:String(claimed.reply||''),groupName:g.name})));
            }
            if(labelled.length&&isRuleList(rtext)){
              const all=[];
              for(const g of labelled){
                try{
                  const q=await db.collection('groups/'+g.id+'/rules').limit(RULE_MAX_PER_GROUP).get();
                  eachDoc(q,d=>{const v=d.data()||{}; if(v.active===false)return; all.push({id:d.id,trigger:String(v.trigger||''),reply:String(v.reply||''),groupName:g.name})});
                }catch(_){}
              }
              return response(await postMonitor(renderRulesList(all)));
            }
            if(labelled.length&&isRuleDelete(rtext)){
              const target=ruleDeleteTarget(rtext);
              const g=pickGroup(rtext);
              if(!g)return response(await postMonitor('قول لي القاعدة في أنهي مجموعة بالاسم، وأنا أمسحها.'));
              let found=null;
              try{
                const q=await db.collection('groups/'+g.id+'/rules').limit(RULE_MAX_PER_GROUP).get();
                const want=normPhrase(target);
                eachDoc(q,d=>{
                  const v=d.data()||{};
                  if(v.active===false||found)return;
                  const trig=normPhrase(v.trigger);
                  if(!want||trig.includes(want)||want.includes(trig))found={id:d.id,trigger:String(v.trigger||'')};
                });
              }catch(_){}
              if(!found)return response(await postMonitor('مفيش قاعدة بالشرط ده. اكتب «قواعدي» تشوف القواعد المحفوظة.'));
              await db.doc(pendRulePath).set({action:'delete',gid:g.id,ruleId:found.id,trigger:found.trigger,at:Date.now(),messageId:p.messageId});
              return response(await postMonitor(renderRuleProposal({trigger:found.trigger,action:'delete',groupName:g.name})));
            }
            const ruleReq=parseRuleRequest(rtext);
            if(ruleReq&&labelled.length){
              const g=pickGroup(rtext);
              if(!g)return response(await postMonitor('عندك أكتر من مجموعة — قول لي القاعدة لمجموعة أنهي واحدة بالاسم.'));
              const chk=checkRuleReply(ruleReq.reply);
              if(!chk.ok)return response(await postMonitor('الرد فيه حاجة ممنوعة ('+chk.error+')، فمش هحفظ القاعدة. ممنوع روابط أو أرقام تواصل.'));
              await db.doc(pendRulePath).set({action:'save',gid:g.id,trigger:ruleReq.trigger,reply:ruleReq.reply,at:Date.now(),messageId:p.messageId});
              return response(await postMonitor(renderRuleProposal({trigger:ruleReq.trigger,reply:ruleReq.reply,groupName:g.name,action:'save'})));
            }
            if(!fresh&&isConfirm(wtext))return response(await postMonitor('مفيش اقتراح معلّق دلوقتي، فمفيش حاجة اتنفّذت. لو عايز تعديل ابعته بالتفصيل.'));
            if(fresh&&isCancel(wtext)){
              await db.doc(pendPath).set({at:0});
              return response(await postMonitor('تمام، مفيش أي تغيير اتكتب.'));
            }
            if(fresh&&isConfirm(wtext)){
              // ١) الاستحواذ على الاقتراح في معاملة واحدة: تأكيدين متزامنين = واحد بس يكمّل
              let claimed=null;
              try{
                await db.runTransaction(async tx=>{
                  const cur=await tx.get(db.doc(pendPath));
                  const d=(cur&&cur.exists)?(cur.data()||{}):null;
                  if(!d||!Number(d.at||0)||(Date.now()-Number(d.at))>=PENDING_TTL)throw new Error('no-pending');
                  tx.set(pendPath,{at:0,claimed:true,kind:d.kind,gid:d.gid,messageId:d.messageId,raw:d.raw,scope:d.scope,targets:d.targets||[]});
                  claimed=d;
                });
              }catch{ claimed=null }
              if(!claimed)return response(await postMonitor('مفيش اقتراح معلّق صالح (اتنفّذ خلاص أو انتهت مدته). ابعته من الأول لو لسه عايزه.'));
              const stored=String(claimed.gid||'');
              if(labelled.findIndex(g=>g.id===stored)<0)return response(await postMonitor('المجموعة دي مش في صلاحيتك دلوقتي، مفيش أي تغيير اتكتب.'));
              let change=null;
              if(String(claimed.kind||'')==='notify'){
                // ٢) المستلمين بالـuid اللي اتخزنوا وقت الاقتراح — مش بإعادة ترقيم العلامات
                const wanted=Array.isArray(claimed.targets)?claimed.targets:[];
                let live=[];
                try{ live=await readPeople(db,stored) }catch{ live=[] }
                const allowed={};
                live.forEach(pp=>{ if(pp.role!=='child'&&pp.name)allowed[pp.id]={uid:pp.id,name:pp.name} });
                const targets=wanted.filter(t=>allowed[String(t.uid)]).map(t=>({uid:String(t.uid),name:allowed[String(t.uid)].name}));
                const scope=(claimed.scope==='group')?'group':'people';
                if(scope==='people'&&!targets.length)return response(await postMonitor('المستلمين مش في المجموعة خلاص، مفيش أي حاجة اتبعتت.'));
                change={kind:'notify',gid:stored,scope:scope,targets:scope==='group'?[]:targets,text:String((claimed.raw||{}).notifyText||''),summary:String((claimed.raw||{}).summary||''),idem:String(claimed.messageId||'')};
                if(!change.text)return response(await postMonitor('نص الإشعار مش موجود في الاقتراح. ابعته من الأول.'));
              } else {
                const idx=labelled.findIndex(g=>g.id===stored);
                const raw2=Object.assign({},claimed.raw,{group:'G'+(idx+1)});
                const again=validateChange({raw:raw2,groups:labelled,labelToGid:labelToGid,sender:{uid:sub,name:String(m.name||'')}});
                if(!again.ok)return response(await postMonitor('الاقتراح مش صالح خلاص ('+again.error+'). ابعته من الأول لو لسه عايزه.'));
                change=again.change;
              }
              change.key=env.GEMINI_API_KEY;
              const applied=await applyChange({db:db,change:change,uid:sub,sender:{uid:sub,name:String(m.name||''),role:String(m.role||'')},now:Date.now(),convertFn:convert});
              if(!applied.ok)return response(await postMonitor('ما قدرتش أنفّذ: '+(applied.error||'unknown')+'. مفيش حاجة اتغيرت.'));
              let auditOk=true;
              try{ await logChange(db,{uid:sub,change:change,groups:labelled,at:Date.now(),messageId:p.messageId,applied:applied}) }catch{ auditOk=false }
              let line=renderApplied(change,labelled);
              if(applied.expected&&applied.delivered<applied.expected){
                const missed=(applied.failed||[]).map(f=>f.name).filter(Boolean);
                line+=' — بس '+(applied.expected-applied.delivered)+' من '+applied.expected+' ماوصلوش'+(missed.length?(': '+missed.join('، ')):'')+'.';
              }
              if(!auditOk)line+=' — تنبيه: تسجيل العملية في السجل فشل.';
              return response(await postMonitor(line));
            }
            const wantsNotify=looksLikeNotify(wtext);
            if((looksLikeChange(wtext)||wantsNotify)&&labelled.length){
              const current={}, memberByLabel={}, memberList=[];
              for(const g of labelled){
                let v={},s={};
                try{ const d=await db.doc('groups/'+g.id).get(); v=(d&&d.exists&&d.data())||{} }catch{}
                try{ const sd=await db.doc('groups/'+g.id+'/sheetSettings/active').get(); s=(sd&&sd.exists&&sd.data())||{} }catch{}
                current[g.label]={templates:v.templates||{},bless:v.bless||null,criteria:String(s.sourceText||'').slice(0,300)};
                if(wantsNotify){
                  try{
                    const ppl=await readPeople(db,g.id);
                    ppl.forEach(pp=>{
                      if(pp.role==='child'||!pp.name)return;
                      const lbl='#'+(memberList.length+1);
                      memberByLabel[lbl]={uid:pp.id,name:pp.name,gid:g.id,role:pp.role};
                      memberList.push({label:lbl,role:pp.role,groupLabel:g.label});
                    });
                  }catch{}
                }
              }
              const memberNames=Object.keys(memberByLabel).map(k=>({label:k,name:memberByLabel[k].name}));
              const safeW=sanitizeNames(wtext,memberNames);
              const req=buildChangeRequest({text:safeW,groups:labelled,current:current,members:memberList,key:env.GEMINI_API_KEY});
              let raw=null;
              try{
                const r=await fetch(req.url,Object.assign({},req.init,{signal:AbortSignal.timeout(20000)}));
                if(r&&r.ok)raw=readChange(await r.json());
              }catch{ raw=null }
              if(!raw||!raw.ok)return response(await postMonitor('مش قادر أفهم الطلب ده. اكتبه أوضح: أي مجموعة، وإيه اللي يتغير أو يتبعت، والنص بالظبط.'));
              const checked=validateChange({raw:raw.raw,groups:labelled,labelToGid:labelToGid,memberByLabel:memberByLabel,sender:{uid:sub,name:String(m.name||'')}});
              if(!checked.ok)return response(await postMonitor('مش هقدر أنفّذ كده ('+checked.error+'). المسموح: قوالب الأذان، الرد التلقائي، معايير الشيت، أو إشعار لمجموعة/أعضاء فيها.'));
              const change=checked.change;
              let settings=null;
              if(change.kind==='criteria'){
                const conv=await convert({criteria:change.criteria,key:env.GEMINI_API_KEY});
                if(!conv||!conv.ok)return response(await postMonitor('معايير الشيت مش واضحة كفاية، اكتبها بتفصيل أكتر. مفيش حاجة اتكتبت.'));
                settings=conv.settings;
              }
              await db.doc(pendPath).set({raw:raw.raw,at:Date.now(),gid:change.gid,kind:change.kind,messageId:p.messageId,scope:change.scope||'',targets:(change.targets||[]).map(t=>({uid:t.uid,name:t.name}))});
              return response(await postMonitor(renderProposal(change,labelled,settings)));
            }
          }catch(e){
            try{console.log(JSON.stringify({ev:'monitor-write-fail',why:String((e&&e.message)||e).slice(0,80)}))}catch{}
            // الكتابة فشلت: ممنوع النص يكمّل للموديل، لأنه هيقول «اتحفظت» وهي مش محفوظة
            try{
              if(isRuleConfirm(wtext)||isCancel(wtext)||parseRuleRequest(wtext)||isRuleDelete(wtext)){
                return response(await postMonitor('حصلت مشكلة ومفيش حاجة اتحفظت. جرّب تاني بعد شوية.'));
              }
            }catch(_){}
          }
        }
        let history=[];
        try{
          // الخصوصية: تاريخ الغرفة بيتقرا لصاحبه بس. ردود المراقب مربوطة بـforUid،
          // ورسايل أي مدير تاني ما بتوصلش للموديل خالص.
          const recent=await db.collection('monitorChat').orderBy('ts','desc').limit(24).get();
          const rows=[]; eachDoc(recent,d=>{const v=d.data()||{};
            const mine=(String(v.uid||'')===sub)||(v.role==='monitor'&&String(v.forUid||'')===sub);
            if(!mine)return;
            rows.push({role:v.role==='monitor'?'monitor':'manager',text:String(v.text||'').slice(0,400)});
          });
          history=rows.reverse().slice(-12);
        }catch{ history=[] }
        const times=await feedTimes(env,cairo.day,db);
        // مفيش سطر مواقيت خالص لو المصدر رجع فاضي — عشان الموديل ما يكررش «مش متاحة»
        // (أسئلة المواقيت نفسها بتتجاب من المصدر مباشرة قبل الموديل).
        const timesLine = times
          ? ('مواقيت النهارده: ' + PRAYER_KEYS.map(k => PRAYER_AR[k] + ' ' + String(times[k] || '')).join(' · '))
          : '';
        const facts = 'تطبيق تسجيل صلوات أطفال. الغرفة دي للمديرين والمراقب بس.' + String.fromCharCode(10)
          + 'اليوم ' + cairo.day + ' والساعة دلوقتي ' + cairo.hm + ' بتوقيت القاهرة.' + String.fromCharCode(10)
          + timesLine;
        // v265: بيانات التطبيق — قراءة ضيقة بمفتاح الخدمة، مقصورة على مجموعات المدير اللي بيسأل.
        // الأسماء بتفضل هنا: الموديل بياخد علامات، وبعد الرد بنرجّع الأسماء في مكانها.
        let dataFacts='', kids=[], wscopeGroups=[], plan=null;
        let kidsByGroupRef={}, rowsByDayRef={}, daysRef=[];
        try{ plan=planQuestion(String(row.text||''),cairo.day) }catch(_){ plan=null }
        // سؤال أسماء: لازم نقرا الأعضاء حتى لو المصنّف ما شافش كلمة بيانات،
        // وإلا الرد يطلع «مش عندي» وهو في الحقيقة في السجل
        try{ if(isNamesQuestion(String(row.text||'')) && (!plan || plan.kind!=='data')) plan={kind:'data',days:[cairo.day],wantMembers:true,wantSettings:false} }catch(_){}
        try{
          // طلب ملف (PDF/إكسل/سجل): بيتعمل من السجلات نفسها، مش من الموديل
          if(isExportRequest(String(row.text||''))||isExportFollowUp(String(row.text||''))){
            const exp=await buildExport({db:db,member:m,today:cairo.day,plan:planQuestion(String(row.text||''),cairo.day)});
            // v269 بيعمل الملف بنفسه من البيانات: ممنوع نعلن عن ملف قبل ما يتعمل،
            // فبنرجّع البيانات بس والتطبيق هو اللي يقول نتيجته.
            // النسخ القديمة (v268 وأقدم) مش بتفهم الـexport، فبترد بالشكل القديم:
            // نفس الأرقام الحقيقية في كلام، والتطبيق القديم بيكمّل مساره زي ما كان.
            const cv=Number(p.ver||0)||0;
            if(cv<269){
              const label=(exp.kind==='range')?('من '+exp.from+' إلى '+exp.to):('يوم '+exp.from);
              const txt=exp.totals.rows
                ? ('سجل '+label+': '+exp.totals.groups+' مجموعة · '+exp.totals.rows+' تسجيل.')
                : ('سجل '+label+' — مفيش أي تسجيل في الفترة دي.');
              // زي المسار القديم بالظبط: بنكتب صف في الغرفة ونرجّع الـid،
              // عشان النسخة القديمة تعرض الرد من Firestore زي أي رد تاني.
              const mid=await postMonitor(txt);
              return response({ok:true,text:txt,id:(mid&&mid.id)||'',export:exp});
            }
            return response({ok:true,text:'',export:exp});
          }

          // ---- مواقيت الصلاة (v270): مصدر حقيقي + المدينة محفوظة على العضو ----
          try{
            const ptext=String(row.text||'');
            const cityIn=cityFromText(ptext);
            let saved=null;
            try{ const md=await db.doc('members/'+sub).get(); saved=(md&&md.exists)?(md.data()||{}):null }catch(_){}
            const savedCity=(saved&&saved.city)?{name:String(saved.city),lat:saved.lat,lon:saved.lon,tz:saved.tz}:null;
            // الحفظ لما يكون بيدّي مدينته بجد (رسالة قصيرة صريحة) أو بيسأل عن مواقيت ومفيش مدينة محفوظة
            let savedOk=false;
            if(cityIn&&(isCityStatement(ptext)||(isPrayerQuestion(ptext)&&!savedCity))){
              try{ await db.doc('members/'+sub).set({city:cityIn.name,lat:cityIn.lat,lon:cityIn.lon,tz:cityIn.tz},{merge:true}); savedOk=true }catch(_){ savedOk=false }
            }
            const useCity=cityIn||savedCity;
            if(isPrayerQuestion(ptext)){
              if(!useCity){
                const t0='مدينتك إيه؟ عشان أجيب مواقيت النهارده.';
                const mid0=await postMonitor(t0);
                return response({ok:true,text:t0,id:(mid0&&mid0.id)||''});
              }
              let co={name:useCity.name,lat:useCity.lat,lon:useCity.lon,tz:useCity.tz};
              if(!Number.isFinite(Number(co.lat))){ const g=await geocode(useCity.name); if(g) co={name:g.name,lat:g.lat,lon:g.lon,tz:g.tz} }
              // المصدر: Aladhan (طريقة الهيئة المصرية) — الفيد القديم ما ينفعش من الوركر
              // (Cloudflare بترفض نداء وركر لوركر على نفس الحساب: خطأ 1042).
              const got=await fetchTimes({lat:co.lat,lon:co.lon,tz:co.tz,date:cairo.day});
              const txt=got.ok
                ? renderTimes({city:{name:useCity.name},date:cairo.day,times:got.times})
                : 'مش قادر أجيب المواقيت دلوقتي. جرّب تاني بعد شوية.';
              const mid=await postMonitor(txt);
              return response({ok:true,text:txt,id:(mid&&mid.id)||''});
            }
            // «القاهرة لو سمحت» / «أنا في الجيزة» = بيدّي مدينته، مش بيسأل سؤال:
            // بنحفظها ونرد بالمواقيت على طول، من غير سؤال راجع.
            if(cityIn&&!isPrayerQuestion(ptext)&&isCityStatement(ptext)){
              let co={name:cityIn.name,lat:cityIn.lat,lon:cityIn.lon,tz:cityIn.tz};
              if(!Number.isFinite(Number(co.lat))){ const g=await geocode(cityIn.name); if(g) co={name:g.name,lat:g.lat,lon:g.lon,tz:g.tz} }
              const got=await fetchTimes({lat:co.lat,lon:co.lon,tz:co.tz,date:cairo.day});
              // «سجلت» بتتقال بس لو الحفظ نجح فعلاً
              const head=savedOk?('تمام، سجلت '+cityIn.name+'.'):('مدينتك '+cityIn.name+'.');
              const txt=got.ok ? (head+' '+renderTimes({city:cityIn,date:cairo.day,times:got.times})) : head;
              const mid=await postMonitor(txt);
              return response({ok:true,text:txt,id:(mid&&mid.id)||''});
            }
            if(cityIn&&isCitySaveRequest(ptext)){
              const got=await fetchTimes({lat:cityIn.lat,lon:cityIn.lon,tz:cityIn.tz,date:cairo.day});
              const txt=got.ok
                ? ('تمام، سجلت '+cityIn.name+'. '+renderTimes({city:cityIn,date:cairo.day,times:got.times}))
                : ('تمام، سجلت '+cityIn.name+'.');
              const mid=await postMonitor(txt);
              return response({ok:true,text:txt,id:(mid&&mid.id)||''});
            }
          }catch(e){ try{console.log('monitorPrayerErr', String((e&&e.message)||e).slice(0,60))}catch(_){} }
          // سجل الإجراءات: إيه اللي اتبعت أو اتغير، لمين، وامتى
          if(isAuditQuestion(String(row.text||''))){
            let items=[];
            try{ items=await readAudit(db,sub) }catch{ items=[] }
            return response(await postMonitor(renderAudit(items)));
          }
          plan=planQuestion(String(row.text||''),cairo.day);
          // سؤال مش بيانات ما بيدفعش تمن قراءة كاملة: مفيش scope خالص
          const scope=(plan&&plan.kind==='data')
            ? await loadScope({db:db,member:m,today:cairo.day,plan:plan})
            : {groups:[],kids:[],labels:{kids:{}},days:[],rowsByDay:{},kidsByGroup:{},peopleByGroup:{},facts:'',reads:[],truncated:false};
          kids=scope.kids||[];
          kidsByGroupRef=scope.kidsByGroup||{}; rowsByDayRef=scope.rowsByDay||{}; daysRef=scope.days||[];
          wscopeGroups=scope.groups||[];
          // تشخيص: بنسجّل ملخص الحقائق في Workers Logs (من غير أسماء أطفال)
          try{
            console.log('monitorReads', JSON.stringify({role:String(m.role||''), gids:(Array.isArray(m.groupIds)?m.groupIds.length:-1), days:(scope.days||[]), reads:(scope.reads||[])}));
            if(env.MONITOR_DEBUG==='true')console.log('monitorFacts', String(scope.facts||''));
          }catch(_){}
          // مفيش مجموعات = مفيش حقائق: ممنوع الموديل يخمّن، بنرد إحنا
          if(!wscopeGroups.length && plan && plan.kind!=='none'){
            return response(await postMonitor('مفيش مجموعات مرتبطة بحسابك، فمفيش بيانات أرد منها.'));
          }
          if(scope.facts)dataFacts=String.fromCharCode(10)+scope.facts;
          // الأسماء بتترد من السجل نفسه (مفيش موديل، ومفيش أسماء بتتبعت لأي خدمة)
          if(isNamesQuestion(String(row.text||''))){
            return response(await postMonitor(renderNames({scope:scope})));
          }
          // التقرير بيتكتب هنا من البيانات نفسها (مفيش موديل، مفيش أرقام مخترعة)
          if(isReportRequest(String(row.text||''))){
            const kind=(plan.days&&plan.days.length>1)?'week':'day';
            return response(await postMonitor(renderReport({scope:scope,kind:kind})));
          }
        }catch(e){
          dataFacts=''; kids=[]; wscopeGroups=[];
          try{console.log('monitorScopeError', String((e&&e.message)||e))}catch(_){}
          // فشل القراءة بيقفل السؤال اللي محتاج البيانات بس؛ أي سؤال تاني بيكمّل عادي
          if(plan && plan.kind!=='none'){
            try{ return response(await postMonitor('حصلت مشكلة في قراءة بيانات مجموعاتك، ومش هخمّن. جرّب تاني.')) }catch(_){ return response({ok:false,error:'scope-failed'},502) }
          }
        }
        const fullFacts=facts+dataFacts;
        // الملف اللي المدير رفعه بيتقرا ويتحط في السياق (PDF أو صورة)
        let file=null;
        const media=String(row.media||'');
        const m2=/^data:([a-z0-9.+\/-]+);base64,(.+)$/i.exec(media);
        if((row.kind==='file'||row.kind==='photo')&&m2)file={mimeType:m2[1],dataBase64:m2[2]};
        const askText=kids.length?sanitizeNames(String(row.text||''),kids):String(row.text||'');
        const askHistory=history.map(h=>({role:h.role,text:scrubGroupLabels(kids.length?sanitizeNames(h.text,kids):h.text)}));
        const out=await chatFn({facts:fullFacts,history:askHistory,text:askText,file,key:env.GEMINI_API_KEY});
        if(!out||!out.ok)return response({ok:false,error:(out&&out.error)||'model-failed'},502);
        let replyText=(kids.length||wscopeGroups.length)?restoreNames(out.text,kids,wscopeGroups):out.text;
        // v268: لو الحقائق موجودة والموديل رد «البيانات دي مش عندي»، بنرد من السجلات نفسها
        // بدل رفض بيوهم إن البيانات ضايعة.
        try{
          if(/البيانات دي مش عندي|مفيش أي تعديل أو إرسال مسجل/.test(String(replyText)) && wscopeGroups.length && String(dataFacts||'').trim()){
            replyText=renderReport({scope:{groups:wscopeGroups,kidsByGroup:kidsByGroupRef,rowsByDay:rowsByDayRef,days:daysRef},kind:(daysRef&&daysRef.length>1)?'week':'day'});
          }
        }catch(_){}

        try{ if(wscopeGroups.length){ const guarded=guardGroupNames(replyText, wscopeGroups); if(guarded!==replyText){ console.log('monitorBogusNames'); replyText=guarded } } }catch(_){}
        try{ if(env.MONITOR_DEBUG==='true')console.log('monitorReply', String(replyText).slice(0,600)) }catch(_){}
        // ---- الرد النصي بيتكتب الأول (v269) ----
        // الترتيب مهم: لو الـTTS اتأخر أو فشل، النص بيوصل للمدير على طول،
        // والفقاعة ما تفضلش «بيفكّر» معلّقة.
        const id='mon_'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
        const now=Date.now();
        await db.doc('monitorChat/'+id).set({
          uid:'monitor',role:'monitor',bot:true,verified:true,source:'worker',name:'المراقب',
          kind:'text',text:replyText,media:'',fname:'',ts:now,createdAt:now,seen:[],
          replyTo:p.messageId,model:out.model||''
        });
        // ---- رد صوتي (v269): بعد النص، وبأسماء بديلة ----
        // الشغل ده بيتم في الخلفية (waitUntil) عشان رد الـHTTP ما يتأخرش،
        // وما يحصلش retry من التطبيق يطلع رد مكرر ويحرق سقف الصوت.
        const runVoice=async()=>{
          try{
            const prefPath='monitorVoicePref/'+sub;
            const said=String(row.text||'');
            if(wantsVoice(said)){ try{ await db.doc(prefPath).set({on:true,at:Date.now()}) }catch(_){} }
            else if(voiceOff(said)){ try{ await db.doc(prefPath).set({on:false,at:Date.now()}) }catch(_){} }
            let pref=null;
            try{ const pd=await db.doc(prefPath).get(); pref=(pd&&pd.exists)?(pd.data()||{}):null }catch(_){}
            if(!(pref&&pref.on===true)) return;
            // النص اللي بيروح لجوجل: نسخة الرد قبل ما الأسماء الحقيقية ترجع —
            // يعني بالعلامات (#1، #2). وبنقنّع أسماء المجموعات كمان.
            let ttsText='';
            try{
              const restored=(kids.length||wscopeGroups.length)?restoreNames(out.text,kids,wscopeGroups):out.text;
              const src=(String(replyText)===String(restored))?String(out.text||replyText):String(replyText);
              ttsText=maskNames(src,kids,wscopeGroups);
            }catch(_){ ttsText='' }
            if(!ttsText||!ttsText.trim()) return;
            const qPath='monitorVoiceQuota/'+sub+'_'+cairo.day;
            // السقف: بنقرأ ونقارن، والزيادة بتحصل **بعد** ما الصف الصوتي يتكتب.
            // كده لو الـworker اتقتل وسط النداء، مفيش حصة بتتحرق على صوت ما اتبعتش.
            let qn=0, qTold=false;
            try{ const qd=await db.doc(qPath).get(); const q=(qd&&qd.exists)?(qd.data()||{}):{}; qn=Number(q.n||0)||0; qTold=q.told===true }catch(_){}
            if(qn>=VOICE_DAY_CAP){
              if(!qTold){
                try{ await db.doc(qPath).set({n:qn,told:true,day:cairo.day}) }catch(_){}
                try{
                  const nid='mon_'+crypto.randomUUID().replace(/-/g,'').slice(0,20); const nts=Date.now();
                  await db.doc('monitorChat/'+nid).set({uid:'monitor',role:'monitor',bot:true,verified:true,source:'worker',name:'المراقب',kind:'text',text:'الرد الصوتي مش متاح النهاردة (خلص حد الاستخدام المجاني). الردود هتيجي مكتوبة لحد بكره.',media:'',fname:'',ts:nts,createdAt:nts,seen:[],replyTo:p.messageId,forUid:sub,model:''});
                }catch(_){}
              }
              return;
            }
            let delivered=false;
            try{
              const sp=await ttsFn({text:ttsText,key:env.GEMINI_API_KEY});
              if(sp&&sp.ok){
                const vid='mon_'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
                const vts=Date.now();
                // الفقاعة المعروضة فيها الاسم الحقيقي؛ اللي اتبعت لجوجل كان بالعلامات
                await db.doc('monitorChat/'+vid).set({uid:'monitor',role:'monitor',bot:true,verified:true,source:'worker',name:'المراقب',kind:'voice',text:String(replyText).slice(0,2000),media:sp.dataUrl,fname:'',dur:Number(sp.sec)||0,ts:vts,createdAt:vts,seen:[],replyTo:p.messageId,forUid:sub,model:TTS_MODEL});
                delivered=true;
              }else{
                try{console.log('monitorTtsFail', String((sp&&sp.error)||'unknown'))}catch(_){}
              }
            }catch(e){
              try{console.log('monitorTtsErr', String((e&&e.message)||e).slice(0,80))}catch(_){}
            }
            if(delivered){
              // بنزوّد بعد التسليم بس
              try{
                await db.runTransaction(async tx=>{
                  const snap=await tx.get(db.doc(qPath));
                  const q=(snap.exists&&(snap.data()||{}))||{};
                  const n=Number(q.n||0)||0;
                  tx.set(db.doc(qPath),{n:n+1,told:q.told===true,day:cairo.day});
                });
              }catch(_){}
            }
          }catch(e){ try{console.log('monitorTtsErr', String((e&&e.message)||e).slice(0,80))}catch(_){} }
        };
        try{
          if(ctx&&typeof ctx.waitUntil==='function') ctx.waitUntil(runVoice());
          else await runVoice();
        }catch(_){}
        return response({ok:true,text:replyText,id});
      }
      if(isChild){
        // رد المراقب على رسالة طفل — قواعد المدير المحفوظة بس، من غير أي موديل.
        // مفيش قاعدة مطابقة = مفيش رد (سكوت، مش تخمين).
        if(env.ENABLE_CHILD_REPLY!=='true')return response({ok:true,skipped:'off'});
        if(m.role!=='child')return response({ok:false},403);
        if(String(m.groupId||'')!==p.groupId)return response({ok:false},403);
        const cm=await db.doc('groups/'+p.groupId+'/chat/'+p.messageId).get();
        if(!cm.exists)return response({ok:false,error:'no-message'},404);
        const crow=cm.data()||{};
        if(String(crow.uid||'')!==sub||crow.bot===true)return response({ok:false},403);
        if(String(crow.kind||'text')!=='text')return response({ok:true,skipped:'not-text'});
        // رسالة قديمة ما تتحسبش: الرد على رسايل عمرها ساعات مالهاش معنى
        const age=Date.now()-Number(crow.ts||0);
        if(!(age>=0&&age<120000))return response({ok:true,skipped:'stale'});
        const ctext=String(crow.text||'');
        if(!ctext.trim())return response({ok:true,skipped:'empty'});
        // القاعدة الأول: مفيش قاعدة = مفيش استهلاك لحد ولا كتابة
        let crules0=[];
        try{
          const q0=await db.collection('groups/'+p.groupId+'/rules').limit(RULE_MAX_PER_GROUP).get();
          eachDoc(q0,d=>{const v=d.data()||{}; if(v.active===false)return; crules0.push({trigger:String(v.trigger||''),reply:String(v.reply||''),active:true})});
        }catch(_){ crules0=[] }
        const hit0=matchRule(crules0,ctext);
        if(!hit0)return response({ok:true,skipped:'no-rule'});
        // حد الردود: واحد لكل رسالة، و٢٠ في اليوم لكل طفل
        const cairo2=cairoParts(Date.now());
        const cLim='childReplyLimit/'+p.messageId;
        const cDay='childReplyDaily/'+sub+'_'+cairo2.day;
        let cAllowed=false;
        for(let attempt=0;attempt<3&&!cAllowed;attempt++){
          try{
            await db.runTransaction(async tx=>{
              const a=await tx.get(db.doc(cLim)), b=await tx.get(db.doc(cDay));
              const n=Number((a.exists&&(a.data()||{}).n)||0);
              const d=Number((b.exists&&(b.data()||{}).n)||0);
              if(n>=1)throw new Error('rate-limited');
              if(d>=20)throw new Error('rate-limited-day');
              tx.set(db.doc(cLim),{n:n+1,day:cairo2.day});
              tx.set(db.doc(cDay),{n:d+1,day:cairo2.day});
            });
            cAllowed=true;
          }catch(e){
            const em=String((e&&e.message)||e||'');
            if(em==='rate-limited'||em==='rate-limited-day')return response({ok:false,error:'rate-limited'},429);
            if(!/ABORTED|aborted|conflict/.test(em)||attempt===2)throw e;
            await new Promise(r=>setTimeout(r,60*(attempt+1)));
          }
        }
        const hit=hit0;
        const chk=checkRuleReply(hit.reply);
        if(!chk.ok)return response({ok:true,skipped:'rule-refused'});
        const rid2='chr_'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
        const tnow2=Date.now();
        await db.doc('groups/'+p.groupId+'/chat/'+rid2).set({
          name:'المراقب',uid:'app',bot:true,role:'monitor',kind:'text',
          text:String(hit.reply).slice(0,240),time:cairo2.hm,ts:tnow2,seen:[],
          replyTo:p.messageId,source:'rule',via:'worker'
        });
        try{ await db.doc('monitorSettingsLog/'+sub+'/items/'+('rulehit_'+crypto.randomUUID().replace(/-/g,'').slice(0,16))).set({kind:'rule-hit',gid:p.groupId,trigger:hit.trigger,at:tnow2,messageId:p.messageId}) }catch(_){}
        return response({ok:true,text:String(hit.reply),id:rid2});
      }
      if(isReply){
        // الطفل في جروبه بس، أو مشرف/إدارة على نفس الجروب
        // الصلاة لازم تكون من الخمس — أي قيمة تانية بترجع 400 قبل أي كتابة
        if(!PRAYER_KEYS.includes(String(p.prayer||'')))return response({ok:false,error:'prayer'},400);
        const admin=(m.role==='supervisor'||m.role==='owner'||m.role==='manager');
        const memberChild=(m.role==='child'&&m.groupId===p.groupId);
        const adminOfGroup=admin&&(m.role!=='supervisor'||(Array.isArray(m.groupIds)&&m.groupIds.includes(p.groupId)));
        if(!memberChild&&!adminOfGroup)return response({ok:false},403);
        const gdoc=await db.doc('groups/'+p.groupId).get();
        if(!gdoc.exists)return response({ok:false},404);
        const bless=(gdoc.data()||{}).bless||{};
        if(bless.on===false)return response({ok:false,error:'bless-off'},200);
        const cairo=cairoParts(Date.now());
        const pk=String(p.prayer);
        if(p.mode==='adhan'){
          // إشعار الأذان: النص من قوالب الجروب أو الافتراضي، والمعرّف ثابت لكل صلاة/يوم
          const tpl=(gdoc.data()||{}).templates||{};
          const list=(Array.isArray(tpl[pk])?tpl[pk]:[]).map(x=>String(x||'').replace(/\s+/g,' ').trim()).filter(Boolean);
          const text=(list.length?list[cairo.dayNum%list.length]:('حان وقت صلاة '+PRAYER_AR[pk]+' - صلّي وسجّل')).slice(0,300);
          // وقت الرسالة = وقت الصلاة الرسمي: بنقارن بجدول الوركر الرسمي (كاش ١٥ دقيقة)،
          // ولو الخدمة واقعة بنرجع لحد ±٣ ساعات من ساعة السيرفر.
          const at=String(p.at||'');
          if(!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(at))return response({ok:false,error:'time'},400);
          // v262: صلاة لسه ما جاش وقتها مش تتقبل
          if(at>cairo.hm)return response({ok:false,error:'time-future'},400);
          const real=await feedTimes(env,cairo.day);
          const want=real?String(real[pk]||''):'';
          if(want){
            if(at!==want)return response({ok:false,error:'time-mismatch'},409);
          }else{
            const toMin=x=>Number(x.slice(0,2))*60+Number(x.slice(3,5));
            const diff=Math.abs(toMin(at)-toMin(cairo.hm));
            if(Math.min(diff,1440-diff)>180)return response({ok:false,error:'time'},400);
          }
          const aid='adhan_'+pk+'_'+cairo.day;
          const exist=await db.doc('groups/'+p.groupId+'/chat/'+aid).get();
          if(exist.exists)return response({ok:true,text,skipped:'already'});
          await db.doc('groups/'+p.groupId+'/chat/'+aid).set({
            uid:'app',bot:true,kind:'adhan',prayer:pk,day:cairo.day,name:'صلاتي حياتي',
            text,time:at,ts:Date.now(),via:'worker'
          });
          return response({ok:true,text});
        }
        if(p.mode!=='confirm')return response({ok:false,error:'mode'},400);
        let childName='';
        const cid=String(m.childId||'');
        if(cid){
          const kid=await db.doc('groups/'+p.groupId+'/children/'+cid).get();
          if(kid.exists) childName=String((kid.data()||{}).name||'').slice(0,40);
        }
        const out=compose({mode:'confirm',prayer:pk,name:childName,dayNum:cairo.dayNum,texts:bless.texts});
        if(!out.ok)return response({ok:false,error:out.error},400);
        const log=await db.doc('groups/'+p.groupId+'/log/'+sub+'_'+cairo.day+'_'+pk).get();
        if(!log.exists)return response({ok:false,error:'no-log'},409);
        const limPath='groups/'+p.groupId+'/monitorReplyLimit/'+sub+'_'+cairo.day+'_'+pk;
        // v260: الزيادة على العدّاد في معاملة واحدة
        // v261: إعادة محاولة صغيرة لو المعاملة اتلغت بسبب التزامن (ABORTED)
        let done=false;
        for(let attempt=0;attempt<3 && !done;attempt++){
          try{
            await db.runTransaction(async tx=>{
              const snap=await tx.get(db.doc(limPath));
              const n=Number((snap.exists&&(snap.data()||{}).n)||0);
              if(n>=3) throw new Error('rate-limited');
              tx.set(db.doc(limPath),{n:n+1,day:cairo.day,prayer:pk});
            });
            done=true;
          }catch(e){
            const msg=String((e&&e.message)||e||'');
            if(msg==='rate-limited')return response({ok:false,error:'rate-limited'},429);
            const aborted=/ABORTED|aborted|conflict/.test(msg);
            if(!aborted||attempt===2) throw e;
            await new Promise(r=>setTimeout(r,60*(attempt+1)));
          }
        }
        const id='bless_'+sub+'_'+cairo.day+'_'+pk+'_'+Math.random().toString(36).slice(2,10);
        await db.doc('groups/'+p.groupId+'/chat/'+id).set({
          uid:'app',bot:true,kind:'bless',name:'مراقب',text:out.text,
          time:cairo.hm,ts:Date.now(),child:sub,childName,prayer:pk,via:'worker'
        });
        return response({ok:true,text:out.text});
      }
      if(isFile){
        // ملف المشرف: مشرف على نفس المجموعة بس
        if(m.role!=='supervisor'||!groups.includes(p.groupId))return response({ok:false},403);
        const out=await fileFn({fileName:p.fileName,mimeType:p.mimeType,dataBase64:p.dataBase64,key:env.GEMINI_API_KEY});
        if(!out.ok)return response({ok:false,error:out.error});
        return response({ok:true,settings:out.settings,model:out.model});
      }
      if(isUnderstand){
        // الطفل: لازم يكون عضو في نفس المجموعة. النص لوحده هو اللي بيتبعت للموديل.
        if(m.role!=='child'||m.groupId!==p.groupId)return response({ok:false},403);
        const settingsDoc=await db.doc('groups/'+p.groupId+'/sheetSettings/active').get();
        const saved=settingsDoc.exists?(settingsDoc.data()||{}):{};
        const criteria=typeof saved.sourceText==='string'?saved.sourceText:'';
        const out=await understandFn({text:p.text,criteria,key:env.GEMINI_API_KEY});
        if(!out.ok)return response({ok:false,error:out.error});
        return response({ok:true,decision:out.decision,model:out.model});
      }
      if(m.role!=='supervisor'||!groups.includes(p.groupId))return response({ok:false},403);
      const out=await convertFn({criteria:p.criteria,key:env.GEMINI_API_KEY});
      if(!out.ok)return response({ok:false,error:out.error,errors:out.errors||[]});
      return response({ok:true,settings:out.settings,sourceText:out.criteria,model:out.model});
    }catch{return response({ok:false},503)}
  };
  return {fetch:fetchHandler};
}
export default createWorker();
