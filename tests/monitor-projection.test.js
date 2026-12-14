const assert=require('node:assert/strict');
(async()=>{
 const {writeMonitorTextProjection:write,readMonitorRoom:read,replyToMonitorView:reply,reconcileMonitorProjections:reconcile}=await import('../workers/monitor-room/projection.mjs');
 const p='groups/g1/chat/r1', dest='monitorTextRooms/g1/kids/';
 const values=new Map([['monitorSettings/active',{uid:'test-monitor',permissions:{kids:true}}],['groups/g1',{name:'internal'}],['groups/g2',{name:'other'}],['members/test-monitor',{role:'monitor'}],['members/bot2',{role:'monitor'}],['members/child',{role:'child',groupId:'g1'}],
 [p,{uid:'child',kind:'text',role:'child',text:'أنا طالب في المثال',ts:12345,media:'private attachment',phone:'private contact',name:'private name',extra:'private internal field'}]]);
 const snapshot=path=>({id:path.split('/').at(-1),exists:values.has(path),data:()=>values.get(path)});
 function collect(path){
   let query={prefix:path, cap:Infinity, order:'__name__', after:'', whereArg:null,
     get:async()=>{const docs=[...values.keys()].filter(key=>{const tail=key.slice(path.length+1);return key.startsWith(path+'/')&&tail&&!tail.includes('/')&&tail>query.after&&(!query.whereArg||values.get(key)[query.whereArg[0]]===query.whereArg[1])}).sort((a,b)=>query.order==='ts'?values.get(b).ts-values.get(a).ts:a.localeCompare(b)).slice(0,query.cap).map(snapshot);return {docs,size:docs.length}},
     limit(n){query.cap=n;return query},withDocumentTie(){return query},where(k,o,v){query.whereArg=[k,v];return query},orderBy(o){query.order=o;return query},startAfter(o){query.after=o;return query},doc:()=>({id:'x'.repeat(20)})};return query;
 }
 const db={doc:path=>({path,get:async()=>snapshot(path),set:async val=>values.set(path,val)}),collection:collect,runTransaction:async fn=>fn({get:async ref=>ref.path?snapshot(ref.path):ref.get(),set:(r,x)=>values.set(r.path,x),create:(r,x)=>values.set(r.path,x),delete:r=>values.delete(r.path)})};
 const event={groupId:'g1',lane:'chat',messageId:'r1'};
 const getView=()=>[...values.keys()].find(k=>k.startsWith(dest))?.slice(dest.length);
 const ctx={uid:'test-monitor',groupId:'g1',scope:'kids'};
 assert.deepEqual(await write(db,event),{projected:true}); const id=getView(); assert.match(id,/^[a-f0-9]{32}$/);assert.notEqual(id,'r1');
 await write(db,event); assert.equal(getView(),id,'duplicate event must keep the same random id');
 assert.deepEqual(values.get(dest+id),{text:'أنا طالب في المثال',ts:12345,role:'student'});
 assert.deepEqual((await read(db,ctx)).messages,[{id,text:'أنا طالب في المثال',ts:12345,role:'student'}]);
 for(const wrong of [{...ctx,uid:'bot2'},{...ctx,uid:'child'},{...ctx,scope:'supervisors'}]) assert.equal((await read(db,wrong)).ok,false);
 assert.equal((await reply(db,{...ctx,groupId:'g2',projectionId:id,text:'رد'})).ok,false);
 assert.equal((await reply(db,{...ctx,projectionId:'r1',text:'رد'})).ok,false);
 assert.equal((await reply(db,{...ctx,projectionId:id,text:'رد'})).ok,true);
 assert.equal(values.get('groups/g1/chat/monitor_'+'x'.repeat(20)).replyTo,'r1');
 const source=values.get(p);
 // Simulate a dropped delete event: the callable immediately conceals the stale projection.
 values.delete(p); assert.ok(values.has(dest+id)); assert.deepEqual((await read(db,ctx)).messages,[]);
 assert.equal((await reply(db,{...ctx,projectionId:id,text:'رد'})).ok,false);
 await reconcile(db,{pageSize:1}); assert.equal(values.has(dest+id),false);
 await reconcile(db,{pageSize:1}); assert.equal(values.get('monitorProjectionOps/reconcile').after,null);
 values.set(p,source); await write(db,event); const next=getView();assert.notEqual(next,id);
 // A lost update/redaction never leaks the stale content through the callable.
 values.set(p,{...source,text:'نسخة بعد التعديل'}); assert.deepEqual((await read(db,ctx)).messages,[]);
 await reconcile(db); assert.equal((await read(db,ctx)).messages[0].text,'نسخة بعد التعديل');
 values.set('groups/g1',{archived:true}); assert.equal((await read(db,ctx)).ok,false);
 await reconcile(db); assert.equal(getView(),undefined);
 console.log('Opaque IDs, private mapping, original re-check, authorized replies, and dropped-event reconciliation passed');
})().catch(e=>{console.error(e);process.exitCode=1});
