// Encrypted and authenticated room continuation, not a serialized row ID.
const enc=new TextEncoder(), dec=new TextDecoder();
const url64=a=>btoa(String.fromCharCode(...a)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const un64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
const cache=new Map();
async function getKey(str){
 if(typeof str!=='string'||!/^[a-fA-F0-9]{64}$/.test(str))return null;
 if(!cache.has(str)){
   if(cache.size>=2)cache.clear();
   cache.set(str,crypto.subtle.importKey('raw',Uint8Array.from(str.match(/../g),v=>parseInt(v,16)),'AES-GCM',false,['encrypt','decrypt']));
 }
 return cache.get(str);
}
export async function cursorCodec(secret,{uid,groupId,scope,now=Date.now}){
 const key=await getKey(secret); if(!key)return null;
 const aad=enc.encode(JSON.stringify(['monitor-cursor-v1',uid,groupId,scope]));
 return {
  async seal(point){
   if(!Number.isSafeInteger(point.ts)||typeof point.id!=='string'||!(/^[a-f0-9]{32}$/.test(point.id)))return null;
   const iv=crypto.getRandomValues(new Uint8Array(12));
   // Fixed-width plaintext keeps token length independent of a hidden row's values.
   const raw=enc.encode(String(point.ts).padStart(16,'0')+point.id+String(Math.floor(now()/1000)+900).padStart(12,'0'));
   const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,raw));
   const out=new Uint8Array(iv.length+encrypted.length);out.set(iv);out.set(encrypted,12);return url64(out);
  },
  async open(value){
   if(typeof value!=='string'||!/^[A-Za-z0-9_-]{118}$/.test(value))return null;
   try{
     const raw=un64(value);if(raw.length!==88||url64(raw)!==value)return null;
     const text=dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:aad},key,raw.slice(12)));
     const part=/^(\d{16})([a-f0-9]{32})(\d{12})$/.exec(text);if(!part||Number(part[3])<=Math.floor(now()/1000)||!Number.isSafeInteger(Number(part[1])))return null;
     return {ts:Number(part[1]),id:part[2]};
   }catch{return null}
  }
 };
}
