/* Worker معايير الشيت — بيحوّل كلام المشرف لإعدادات منظمة بمفتاح Gemini.
   اللي بيتبعت للموديل: نص المشرف بس (وبس). مفيش نص أطفال، ومفيش قراءة ولا كتابة لبيانات الأطفال هنا.
   الحماية: توكن Firebase متأكد منه، وبعدها لازم يكون مشرف على نفس المجموعة. */
import {firestoreRest,googleToken,verifiedFirebaseUid} from './firestore-rest.mjs';
import {convert} from './convert.mjs';
import {understandChild} from './understand.mjs';
import {convertFile} from './fileconvert.mjs';
import {compose,PRAYER_AR,PRAYER_KEYS} from './monitor-reply.mjs';
import {chatReply as chatReplyDefault} from './monitor-chat.mjs';

const PATH='/sheetSettingsFromCriteria';
const UNDERSTAND_PATH='/understandChildMessage';
const FILE_PATH='/sheetSettingsFromFile';
const REPLY_PATH='/monitorReply';
const CHAT_PATH='/monitorChatReply';

const FEED_DEFAULT='https://salahi-prayer-feed.hany44hany4444.workers.dev/esa-prayer-times.json';
const FEED_TTL=15*60*1000;
const feedCache=new Map();
// مواقيت اليوم من الوركر الرسمي (salahi-prayer-feed) — كاش ١٥ دقيقة لكل شهر
async function feedTimes(env,day,send=fetch){
  const base=String((env&&env.PRAYER_FEED_URL)||FEED_DEFAULT);
  const month=String(day).slice(0,7);
  const hit=feedCache.get(month);
  if(hit && Date.now()-hit.at<FEED_TTL && hit.days) return hit.days[day]||null;
  try{
    const r=await send(base+'?month='+month+'&day='+day,{signal:AbortSignal.timeout(6000)});
    if(!r||!r.ok) return null;
    const j=await r.json();
    const days=(j&&j.days)||{};
    feedCache.set(month,{at:Date.now(),days});
    return days[day]||null;
  }catch{ return null }
}

// خطاف للاختبار: تفريغ كاش المواقيت
export function clearFeedCache(){feedCache.clear()}

function cairoParts(ms){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date(ms));
  const get=t=>parts.find(x=>x.type===t)?.value||'';
  const day=get('year')+'-'+get('month')+'-'+get('day');
  return {day,hm:get('hour')+':'+get('minute'),dayNum:Number(day.replace(/-/g,''))||0};
}

export function createWorker({token=googleToken,connect=firestoreRest,uid=verifiedFirebaseUid,convertFn=convert,understandFn=understandChild,fileFn=convertFile,chatFn=chatReplyDefault}={}){
  const fetchHandler=async(req,env)=>{
    const adr=new URL(req.url),origin=req.headers.get('Origin');
    const allow=(env.CLIENT_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean);
    const headers={'Cache-Control':'no-store','Vary':'Origin'};
    if(origin&&allow.includes(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'});
    const response=(result,status=200)=>Response.json({result},{status,headers});
    if(![PATH,UNDERSTAND_PATH,FILE_PATH,REPLY_PATH,CHAT_PATH].includes(adr.pathname)||(origin&&!allow.includes(origin)))return response({ok:false},404);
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
        let history=[];
        try{
          const recent=await db.collection('monitorChat').orderBy('ts','desc').limit(12).get();
          const rows=[]; recent.forEach(d=>{const v=d.data()||{};rows.push({role:v.role==='monitor'?'monitor':'manager',text:String(v.text||'').slice(0,400)})});
          history=rows.reverse();
        }catch{ history=[] }
        const times=await feedTimes(env,cairo.day);
        const timesLine = times
          ? ('مواقيت النهارده: ' + PRAYER_KEYS.map(k => PRAYER_AR[k] + ' ' + String(times[k] || '')).join(' · '))
          : 'مواقيت النهارده مش متاحة دلوقتي.';
        const facts = 'تطبيق تسجيل صلوات أطفال. الغرفة دي للمديرين والمراقب بس.' + String.fromCharCode(10)
          + 'اليوم ' + cairo.day + ' والساعة دلوقتي ' + cairo.hm + ' بتوقيت القاهرة.' + String.fromCharCode(10)
          + timesLine;
        // الملف اللي المدير رفعه بيتقرا ويتحط في السياق (PDF أو صورة)
        let file=null;
        const media=String(row.media||'');
        const m2=/^data:([a-z0-9.+\/-]+);base64,(.+)$/i.exec(media);
        if((row.kind==='file'||row.kind==='photo')&&m2)file={mimeType:m2[1],dataBase64:m2[2]};
        const out=await chatFn({facts,history,text:String(row.text||''),file,key:env.GEMINI_API_KEY});
        if(!out||!out.ok)return response({ok:false,error:(out&&out.error)||'model-failed'},502);
        const id='mon_'+crypto.randomUUID().replace(/-/g,'').slice(0,20);
        const now=Date.now();
        await db.doc('monitorChat/'+id).set({
          uid:'monitor',role:'monitor',bot:true,verified:true,source:'worker',name:'المراقب',
          kind:'text',text:out.text,media:'',fname:'',ts:now,createdAt:now,seen:[],
          replyTo:p.messageId,model:out.model||''
        });
        return response({ok:true,text:out.text,id});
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
