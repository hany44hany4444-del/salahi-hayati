/* تحويل كلام المشرف لإعدادات — الجزء اللي بيكلم Gemini.
   اللي بيتبعت للموديل: نص معايير المشرف بس. ممنوع أي نص طفل، ومفيش أي حقل تاني في الطلب. */
import {PRAYER_KEYS,validateShape} from './shape.mjs';

export const MODEL='gemini-3.5-flash-lite';
const ENDPOINT='https://generativelanguage.googleapis.com/v1beta/models/';
const MAX_CRITERIA=2000;
const LINK=/https?:\/\/|www\.|t\.me|wa\.me|@[a-z0-9_]{3,}/i;

export const RESPONSE_SCHEMA={
  type:'OBJECT',
  properties:{
    prayers:{type:'ARRAY',items:{type:'OBJECT',properties:{
      key:{type:'STRING',enum:PRAYER_KEYS},
      label:{type:'STRING'},
      synonyms:{type:'ARRAY',items:{type:'STRING'}}
    },required:['key','label','synonyms']}},
    doneWords:{type:'ARRAY',items:{type:'STRING'}},
    lateWords:{type:'ARRAY',items:{type:'STRING'}},
    excusedWords:{type:'ARRAY',items:{type:'STRING'}},
    rules:{type:'OBJECT',properties:{requirePrayerName:{type:'BOOLEAN'},allowFuture:{type:'BOOLEAN'}},required:['requirePrayerName','allowFuture']}
  },
  required:['prayers','doneWords','lateWords','excusedWords','rules']
};

const SYSTEM=`انت بتحوّل معايير مشرف إلى ملف إعدادات JSON لتطبيق تسجيل صلوات أطفال.
قواعد صارمة:
- الصلوات الخمس بس بالمفاتيح: fajr, dhuhr, asr, maghrib, isha. لازم الخمسة كلهم.
- label: اسم الصلاة بالعربي زي ما الأطفال بيقولوها.
- synonyms: الكلمات اللي الطفل المصري ممكن يكتبها لنفس الصلاة (٣ إلى ٨ كلمات قصيرة لكل صلاة).
- doneWords: كلمات معناها «صليت» أو «سجلت».
- lateWords: كلمات معناها إن الصلاة كانت متأخرة أو بعد الوقت.
- excusedWords: كلمات معناها عذر (مريض، مسافر، نايم...).
- rules.requirePrayerName: true لو الطفل لازم يذكر اسم الصلاة.
- rules.allowFuture: true بس لو المشرف قال إن التسجيل قبل الوقت مسموح.
- ممنوع تخترع تعليمات مش موجودة في كلام المشرف. لو المشرف ذكر تفصيلة، حطّها في أقرب حقل.
- مخرجاتك JSON بس، من غير أي كلام تاني.`;

export function buildRequest(criteria,key){
  return {
    url:ENDPOINT+MODEL+':generateContent',
    init:{
      method:'POST',
      redirect:'manual',
      headers:{'Content-Type':'application/json','x-goog-api-key':key},
      body:JSON.stringify({
        systemInstruction:{parts:[{text:SYSTEM}]},
        contents:[{role:'user',parts:[{text:'معايير المشرف:\n'+criteria}]}],
        generationConfig:{temperature:0.2,responseMimeType:'application/json',responseSchema:RESPONSE_SCHEMA,maxOutputTokens:1200}
      })
    }
  };
}

export function readModelJson(payload){
  const text=payload?.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('')||'';
  if(!text)return {ok:false,error:'empty-model-output'};
  let parsed;try{parsed=JSON.parse(text)}catch{return {ok:false,error:'model-not-json'}}
  const checked=validateShape(parsed);
  if(!checked.ok)return {ok:false,error:'model-shape-invalid',errors:checked.errors};
  return {ok:true,settings:checked.settings};
}

export function checkCriteria(raw){
  const criteria=typeof raw==='string'?raw.trim():'';
  if(criteria.length<10)return {ok:false,error:'criteria-too-short'};
  if(criteria.length>MAX_CRITERIA)return {ok:false,error:'criteria-too-long'};
  if(LINK.test(criteria))return {ok:false,error:'criteria-has-link'};
  return {ok:true,criteria};
}

export async function convert({criteria,key,send=fetch}){
  const check=checkCriteria(criteria);
  if(!check.ok)return check;
  if(!key)return {ok:false,error:'missing-key'};
  const {url,init}=buildRequest(check.criteria,key);
  const r=await send(url,init);
  if(!r.ok)return {ok:false,error:'model-http-'+r.status};
  const payload=await r.json();
  const out=readModelJson(payload);
  if(!out.ok)return out;
  return {ok:true,settings:out.settings,criteria:check.criteria,model:MODEL};
}
