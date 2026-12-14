/* فهم كلام الطفل الغامض بالموديل — قرار هاني الصريح (٩:٤٠ص).
   اللي بيتبعت للموديل: نص الرسالة + معايير المشرف المحفوظة. مفيش اسم طفل ولا معرّف ولا رقم.
   المخرجات منظّمة ومتحققة قبل ما ترجع، وأي شكل غلط = رفض (والتطبيق يرجع لسؤال التأكيد المحلي). */
import {PRAYER_KEYS} from './shape.mjs';

export const UNDERSTAND_MODEL='gemini-3.5-flash-lite';
const ENDPOINT='https://generativelanguage.googleapis.com/v1beta/models/';
const KINDS=['done','late','excused'];

const SCHEMA={
  type:'OBJECT',
  properties:{
    prayer:{type:'STRING',enum:[...PRAYER_KEYS,'none']},
    kind:{type:'STRING',enum:[...KINDS,'none']},
    needsConfirm:{type:'BOOLEAN'}
  },
  required:['prayer','kind','needsConfirm']
};

const SYSTEM=`انت بتفهم رسالة طفل صغير عن الصلاة وتحوّلها لقرار منظّم.
- prayer: مفتاح الصلاة اللي يقصدها الطفل، أو none لو مش واضح.
- kind: done لو قال إنه صلاها، late لو متأخرة أو بعد الوقت، excused لو عذر (مريض/مسافر)، none لو مش واضح.
- needsConfirm: true لو محتاج تسأله للتأكيد قبل التسجيل.
- ممنوع تخمّن. لو مش متأكد، needsConfirm = true و prayer = none.
- الكلمات المرادفة والمعايير بتاعة المشرف في النص. استخدمها.
- مخرجاتك JSON بس.`;

export function buildUnderstandRequest({text,criteria,key}){
  return {
    url:ENDPOINT+UNDERSTAND_MODEL+':generateContent',
    init:{
      method:'POST',redirect:'manual',
      headers:{'Content-Type':'application/json','x-goog-api-key':key},
      body:JSON.stringify({
        systemInstruction:{parts:[{text:SYSTEM}]},
        contents:[{role:'user',parts:[{text:'معايير المشرف:\n'+(criteria||'(مفيش)')+'\n\nرسالة الطفل:\n'+text}]}],
        generationConfig:{temperature:0,responseMimeType:'application/json',responseSchema:SCHEMA,maxOutputTokens:200}
      })
    }
  };
}

export function readUnderstandJson(payload){
  const raw=payload?.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('')||'';
  if(!raw)return {ok:false,error:'empty-model-output'};
  let d;try{d=JSON.parse(raw)}catch{return {ok:false,error:'model-not-json'}}
  if(!d||typeof d!=='object')return {ok:false,error:'model-not-object'};
  const prayer=d.prayer==='none'?null:d.prayer;
  const kind=d.kind==='none'?null:d.kind;
  if(prayer!==null&&!PRAYER_KEYS.includes(prayer))return {ok:false,error:'model-bad-prayer'};
  if(kind!==null&&!KINDS.includes(kind))return {ok:false,error:'model-bad-kind'};
  if(typeof d.needsConfirm!=='boolean')return {ok:false,error:'model-bad-confirm'};
  const needsConfirm=d.needsConfirm||!prayer||!kind;
  return {ok:true,decision:{prayer,kind:kind||'done',needsConfirm}};
}

export function checkChildText(raw){
  const text=typeof raw==='string'?raw.trim():'';
  if(!text)return {ok:false,error:'text-empty'};
  if(text.length>300)return {ok:false,error:'text-too-long'};
  if(/https?:\/\/|www\.|@[a-z0-9_]{3,}/i.test(text))return {ok:false,error:'text-has-link'};
  return {ok:true,text};
}

export async function understandChild({text,criteria,key,send=fetch}){
  const check=checkChildText(text);
  if(!check.ok)return check;
  if(!key)return {ok:false,error:'missing-key'};
  const {url,init}=buildUnderstandRequest({text:check.text,criteria,key});
  const r=await send(url,init);
  if(!r.ok)return {ok:false,error:'model-http-'+r.status};
  const out=readUnderstandJson(await r.json());
  if(!out.ok)return out;
  return {ok:true,decision:out.decision,model:UNDERSTAND_MODEL};
}
