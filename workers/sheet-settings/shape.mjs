/* التحقق من شكل الإعدادات على السيرفر — نفس قواعد التطبيق، وبيتحقق قبل ما أي حاجة ترجع للعميل.
   أي حقل ناقص أو زيادة أو قيمة غلط = رفض، مش تصليح صامت. */
export const PRAYER_KEYS=['fajr','dhuhr','asr','maghrib','isha'];
const LIMITS={items:30,word:40,label:30,synonyms:20,synonym:40};

function strList(v,maxItems,maxLen){
  if(!Array.isArray(v)||!v.length)return null;
  const out=[],seen=new Set();
  for(const raw of v){
    if(typeof raw!=='string')return null;
    const s=raw.trim();
    if(!s||s.length>maxLen)return null;
    const k=s.replace(/[\u064B-\u0652\u0640]/g,'').replace(/[أإآ]/g,'ا').replace(/ة/g,'ه');
    if(seen.has(k))continue;seen.add(k);out.push(s);
    if(out.length>maxItems)return null;
  }
  return out.length?out:null;
}

export function validateShape(raw){
  const errors=[];
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return {ok:false,errors:['not-an-object']};
  const given=Array.isArray(raw.prayers)?raw.prayers:[];
  const byKey={};
  for(const p of given){
    if(!p||typeof p!=='object'){errors.push('prayer-not-object');continue}
    const key=typeof p.key==='string'?p.key.trim():'';
    if(!PRAYER_KEYS.includes(key)){errors.push('prayer-key');continue}
    if(byKey[key]){errors.push('prayer-duplicate');continue}
    const label=typeof p.label==='string'?p.label.trim():'';
    if(!label||label.length>LIMITS.label){errors.push('prayer-label:'+key);continue}
    const synonyms=strList(p.synonyms,LIMITS.synonyms,LIMITS.synonym);
    if(!synonyms){errors.push('prayer-synonyms:'+key);continue}
    byKey[key]={label,synonyms};
  }
  for(const k of PRAYER_KEYS)if(!byKey[k])errors.push('prayer-missing:'+k);
  const doneWords=strList(raw.doneWords,LIMITS.items,LIMITS.word);
  const lateWords=strList(raw.lateWords,LIMITS.items,LIMITS.word);
  const excusedWords=strList(raw.excusedWords,LIMITS.items,LIMITS.word);
  if(!doneWords)errors.push('doneWords');
  if(!lateWords)errors.push('lateWords');
  if(!excusedWords)errors.push('excusedWords');
  const rules=raw.rules&&typeof raw.rules==='object'&&!Array.isArray(raw.rules)?raw.rules:null;
  if(!rules||typeof rules.requirePrayerName!=='boolean'||typeof rules.allowFuture!=='boolean')errors.push('rules');
  if(errors.length)return {ok:false,errors};
  return {ok:true,settings:{
    version:1,
    prayers:PRAYER_KEYS.map(k=>({key:k,label:byKey[k].label,synonyms:byKey[k].synonyms})),
    doneWords,lateWords,excusedWords,
    rules:{requirePrayerName:rules.requirePrayerName,allowFuture:rules.allowFuture}
  }};
}
