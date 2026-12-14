const assert=require('node:assert/strict');
(async()=>{
 const {createWorker}=await import('../workers/monitor-room/worker.mjs');
 const {firestoreRest}=await import('../workers/monitor-room/firestore-rest.mjs');
 const project='demo-salahi-worker', prefix=`projects/${project}/databases/(default)/documents`;
 const emulator=process.env.SALAHI_REAL_EMULATOR==='1';
 const data=new Map(); let n=0,lastWatermark='',current='monitor-uid';
 const doc=(path,fields)=>({name:prefix+'/'+path,fields});
 const put=(path,fields)=>data.set(path,doc(path,fields));
 const tv=timestampValue=>({timestampValue}),sv=stringValue=>({stringValue}), bv=booleanValue=>({booleanValue}), iv=integerValue=>({integerValue:String(integerValue)});
 put('members/monitor-uid',{role:sv('monitor')});put('members/child-uid',{role:sv('child'),groupId:sv('g1')});
 put('groups/g1',{name:sv('fixture')});
 put('monitorSettings/active',{uid:sv('monitor-uid'),permissions:{mapValue:{fields:{kids:bv(true),supervisors:bv(false)}}}});
 const original='groups/g1/chat/raw-child-id';
 put(original,{uid:sv('child-uid'),role:sv('child'),kind:sv('text'),text:sv('نص تجريبي'),ts:iv(100),discoverAt:tv('2026-12-13T08:00:00.123456Z'),name:sv('sensitive name'),media:sv('sensitive data')});
 const result=(x,status=200)=>Response.json(x,{status});
 async function sends(address,opt){
  n++;const u=new URL(address);const route=decodeURIComponent(u.pathname.split('/documents')[1]);
  if(emulator && opt.body){const t=JSON.parse(opt.body).structuredQuery?.startAt?.values[0]?.timestampValue;if(t)lastWatermark=t;}
  if(emulator)return fetch('http://127.0.0.1:8192'+u.pathname+u.search,{...opt,headers:{...opt.headers,Authorization:'Bearer owner'}});
  const b=opt.body?JSON.parse(opt.body):{};
 if(b.structuredQuery?.startAt?.values[0]?.timestampValue)lastWatermark=b.structuredQuery.startAt.values[0].timestampValue;
  if(route.endsWith(':batchGet'))return result(b.documents.map(name=>{const found=data.get(name.slice(prefix.length+1));return found?{found}:{missing:name}}));
  if(route.endsWith(':beginTransaction'))return result({transaction:'synthetic-transaction'});
  if(route.endsWith(':rollback'))return result({});
  if(route.endsWith(':commit')){
   for(const w of b.writes){if(w.delete)data.delete(w.delete.slice(prefix.length+1));if(w.update)data.set(w.update.name.slice(prefix.length+1),w.update)}
   return result({});
  }
  if(route.endsWith(':runQuery')){
   const q=b.structuredQuery,col=q.from[0].collectionId,parent=route.replace(/^\//,'').replace(/:runQuery$/,'');
   let rows=[...data.values()].filter(d=>{
    const path=d.name.slice(prefix.length+1), parts=path.split('/');
    if(q.from[0].allDescendants) return parts.at(-2)===col;
    return path.startsWith((parent?parent+'/':'')+col+'/') && parts.length===(parent?parent.split('/').length:0)+2;
   });
   if(q.where)rows=rows.filter(d=>JSON.stringify(d.fields[q.where.fieldFilter.field.fieldPath])===JSON.stringify(q.where.fieldFilter.value));
   const sortedField=q.orderBy?.[0].field.fieldPath;
   const ordered=v=>{if(!v?.timestampValue)return Number(v?.integerValue);const s=v.timestampValue;return Date.parse(s.slice(0,19)+'Z')*1000+Number((s.split('.')[1]||'').replace('Z','').padEnd(6,'0').slice(0,6))};
   if(sortedField==='discoverAt')rows=rows.filter(d=>d.fields.discoverAt);
   if(q.startAt){const v=q.startAt.values;rows=rows.filter(d=>{const dir=q.orderBy?.[0].direction==='DESCENDING'?-1:1;return v.length===2?dir*(ordered(d.fields[sortedField])-ordered(v[0])||d.name.localeCompare(v[1].referenceValue))>0:d.name>v[0].referenceValue})};
   rows.sort((a,b)=>['ts','discoverAt'].includes(sortedField)?(q.orderBy[0].direction==='DESCENDING'?-1:1)*(ordered(a.fields[sortedField])-ordered(b.fields[sortedField])||a.name.localeCompare(b.name)):a.name.localeCompare(b.name));
   return result(rows.slice(0,q.limit).map(document=>({document})));
  }
  const d=data.get(route.slice(1));return d?result(d):result({},404);
 }
 if(emulator){for(const d of data.values()){
   const r=await sends('https://firestore.googleapis.com/v1/'+d.name,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields:d.fields})});assert.ok(r.ok,await r.clone().text());
 }}
 const worker=createWorker({uid:async()=>current,token:async()=> 'owner',connect:(p,t)=>firestoreRest(p,t,sends)});
 const e={FIRESTORE_PROJECT:project,ENABLE_MONITOR_ROOM:'true',FREE_PLAN_VERIFIED:'true',CLIENT_ORIGINS:'https://test.invalid',MONITOR_CURSOR_KEY:'19'.repeat(32)};
 const call=(s,d,env=e)=>worker.fetch(new Request('https://worker.invalid/'+s,{method:'POST',headers:{origin:'https://test.invalid'},body:JSON.stringify({data:d})}),env);
 const lane={groupId:'g1',lane:'kids'};
 assert.equal((await call('monitorRoomText',lane,{...e,FREE_PLAN_VERIFIED:'false'})).status,503);
 n=0;await worker.scheduled({scheduledTime:60000},e);assert.ok(n<50);
 n=0;await worker.scheduled({scheduledTime:180000},e);assert.equal(n,2,'unchanged lane must not inspect chat documents');assert.equal(lastWatermark,'2026-12-13T08:00:00.123456Z');
 n=0;const r=await call('monitorRoomText',lane);assert.equal(r.status,200);
 const messages=(await r.json()).result.messages;assert.equal(messages.length,1);
 assert.deepEqual(Object.keys(messages[0]).sort(),['id','role','text','ts']);assert.equal(messages[0].role,'student');
 const id=messages[0].id;assert.match(id,/^[a-f0-9]{32}$/);assert.ok(!JSON.stringify(messages).includes('raw-child-id'));assert.ok(n<50);
 current='child-uid';assert.equal((await (await call('monitorRoomText',lane)).json()).result.ok,false);
 current='monitor-uid';
 for(const text of ['example.com','t.me/test','https://example.invalid'])assert.equal((await (await call('monitorRoomReply',{...lane,projectionId:id,text})).json()).result.ok,false);
 assert.equal((await (await call('monitorRoomReply',{...lane,projectionId:id,text:'رد تجريبي'})).json()).result.ok,true);
 if(emulator){const r=await sends('https://firestore.googleapis.com/v1/'+prefix+'/'+original,{method:'DELETE'});assert.ok(r.ok)} else data.delete(original);
 assert.deepEqual((await (await call('monitorRoomText',lane)).json()).result.messages,[]);
 n=0;await worker.scheduled({scheduledTime:900000},e);assert.ok(n<50);
 const newer=`groups/g1/chat/new-after-watermark`;
 const newerFields={uid:sv('child-uid'),role:sv('child'),kind:sv('text'),text:sv('رسالة بعد الحفظ'),ts:iv(15),discoverAt:tv('2026-12-13T08:00:00.123457Z')};
 if(emulator){let w=await sends('https://firestore.googleapis.com/v1/'+prefix+'/'+newer,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields:newerFields})});assert.ok(w.ok)}else put(newer,newerFields);
 await worker.scheduled({scheduledTime:1020000},e); // minute 17, same lane 2 min later
 const fresh=(await (await call('monitorRoomText',lane)).json()).result.messages;
 assert.equal(fresh[0].text,'رسالة بعد الحفظ');
 n=0;await worker.scheduled({scheduledTime:1140000},e);assert.equal(n,2);assert.equal(lastWatermark,'2026-12-13T08:00:00.123457Z');
 if(emulator) await sends('https://firestore.googleapis.com/v1/'+prefix+'/'+newer,{method:'DELETE'});else data.delete(newer);
 await worker.scheduled({scheduledTime:1800000},e);
 const privateRows=await firestoreRest(project,'owner',sends).collection('monitorProjectionPrivate').limit(5).get();assert.equal(privateRows.size,0);
 if(emulator){
   // Synthetic full-page room, with equal timestamps to exercise the document-ID tie-breaker.
   const projectRows=[];
   for(let i=0;i<11;i++){
     const docId=(''+i).padStart(32,'a'), msg='r'+i, stamp=100+(i%3);
     projectRows.push(doc(`groups/g1/chat/${msg}`,{uid:sv('child-uid'),role:sv('child'),kind:sv('text'),text:sv('نص تجريبي '+i),ts:iv(stamp)}));
     projectRows.push(doc(`monitorTextRooms/g1/kids/${docId}`,{role:sv('student'),text:sv('نص تجريبي '+i),ts:iv(stamp)}));
     projectRows.push(doc(`monitorProjectionPrivate/key-${i}`,{groupId:sv('g1'),lane:sv('chat'),messageId:sv(msg),projectionId:sv(docId)}));
   }
   for(const d of projectRows)await sends('https://firestore.googleapis.com/v1/'+d.name,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields:d.fields})});
   const fetchPage=async cursor=>(await (await call('monitorRoomText',cursor?{...lane,cursor}:lane)).json()).result;
   const pg1=await fetchPage(), pg2=await fetchPage(pg1.nextCursor);
   assert.equal(pg1.messages.length,8);assert.equal(pg2.messages.length,3);assert.equal(pg2.nextCursor,null);
   assert.equal(new Set([...pg1.messages,...pg2.messages].map(x=>x.id)).size,11);
   assert.deepEqual([...pg1.messages,...pg2.messages].map(x=>x.ts),[102,102,102,101,101,101,101,100,100,100,100]);
   const hidden=pg1.messages.at(-1), hiddenData=projectRows.find(x=>x.fields.projectionId?.stringValue===hidden.id);
   const hiddenSource=hiddenData.fields.messageId.stringValue;
   const hiddenFull=projectRows.find(x=>x.name.endsWith('/chat/'+hiddenSource));
   assert.ok((await sends('https://firestore.googleapis.com/v1/'+hiddenFull.name,{method:'DELETE'})).ok);
   const h=await fetchPage();assert.equal(h.messages.length,7);assert.ok(!h.messages.some(x=>x.id===hidden.id));
   assert.match(h.nextCursor,/^[A-Za-z0-9_-]{118}$/);assert.ok(!h.nextCursor.includes(hidden.id));
   const decoded=Buffer.from(h.nextCursor,'base64url').toString();assert.ok(!decoded.includes(hidden.id));
   assert.equal((await fetchPage(h.nextCursor)).messages.length,3);
   const tampered=(h.nextCursor[0]==='A'?'B':'A')+h.nextCursor.slice(1);
   assert.equal((await call('monitorRoomText',{...lane,cursor:tampered})).status,400);
   assert.equal((await call('monitorRoomText',{groupId:'g2',lane:'kids',cursor:h.nextCursor})).status,400);
   const fixed=await sends('https://firestore.googleapis.com/v1/'+hiddenFull.name,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({fields:hiddenFull.fields})});assert.ok(fixed.ok);
   for(const count of [6,12]){
     const times=[]; n=0;
     await Promise.all(Array.from({length:count},async()=>{const start=performance.now();const page=await fetchPage();assert.equal(page.messages.length,8);times.push(performance.now()-start)}));
     assert.ok(n<=count*31);
     times.sort((a,b)=>a-b);console.log(count+' concurrent local reads: p50 '+Math.round(times[Math.ceil(count*.50)-1])+'ms, p95 '+Math.round(times[Math.ceil(count*.95)-1])+'ms; '+n+' Firestore REST operations total');
   }
 }
 console.log('Worker, Cron, exact response, no-billing gates, shared link validation + Firestore REST '+(emulator?'emulator':'fixture')+' passed');
})().catch(e=>{console.error(e);process.exitCode=1});
