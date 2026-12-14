/* Worker معايير الشيت — بيحوّل كلام المشرف لإعدادات منظمة بمفتاح Gemini.
   اللي بيتبعت للموديل: نص المشرف بس (وبس). مفيش نص أطفال، ومفيش قراءة ولا كتابة لبيانات الأطفال هنا.
   الحماية: توكن Firebase متأكد منه، وبعدها لازم يكون مشرف على نفس المجموعة. */
import {firestoreRest,googleToken,verifiedFirebaseUid} from './firestore-rest.mjs';
import {convert} from './convert.mjs';
import {understandChild} from './understand.mjs';
import {convertFile} from './fileconvert.mjs';

const PATH='/sheetSettingsFromCriteria';
const UNDERSTAND_PATH='/understandChildMessage';
const FILE_PATH='/sheetSettingsFromFile';

export function createWorker({token=googleToken,connect=firestoreRest,uid=verifiedFirebaseUid,convertFn=convert,understandFn=understandChild,fileFn=convertFile}={}){
  const fetchHandler=async(req,env)=>{
    const adr=new URL(req.url),origin=req.headers.get('Origin');
    const allow=(env.CLIENT_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean);
    const headers={'Cache-Control':'no-store','Vary':'Origin'};
    if(origin&&allow.includes(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'});
    const response=(result,status=200)=>Response.json({result},{status,headers});
    if(![PATH,UNDERSTAND_PATH,FILE_PATH].includes(adr.pathname)||(origin&&!allow.includes(origin)))return response({ok:false},404);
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
      const keys=Object.keys(p);
      if(isFile){
        if(keys.length!==4||typeof p.groupId!=='string'||typeof p.fileName!=='string'||typeof p.mimeType!=='string'||typeof p.dataBase64!=='string')return response({ok:false},400);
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
