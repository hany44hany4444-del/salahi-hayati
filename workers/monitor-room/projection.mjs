import {ExactFirestoreTimestamp} from './firestore-rest.mjs';
const roomKey={chat:'kids',supchat:'supervisors'};
const lanes={kids:'chat',supervisors:'supchat'};
const visibleRole={child:'student',supervisor:'supervisor',manager:'manager',owner:'manager'};
const validId=id=>typeof id==='string' && /^[^/]{1,200}$/.test(id) && id!=='.' && id!=='..';
const hasLink=text=>/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|ly|co|app|info|xyz)\b|t\.me|wa\.me|@[a-z0-9_]{3,})/i.test(text);
const opaque=id=>typeof id==='string' && /^[a-f0-9]{32}$/.test(id);
const hashed=async x=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x))))).map(b=>b.toString(16).padStart(2,'0')).join('');
const key=(groupId,lane,messageId)=>hashed([groupId,lane,messageId]);
const viewPath=(groupId,scope,id)=>`monitorTextRooms/${groupId}/${scope}/${id}`;
const links='monitorProjectionPrivate';

function sourceFields(row,member,groupId,lane){
  if(!row||row.kind!=='text'||row.bot===true||row.dm||!validId(row.uid)||
     !Number.isSafeInteger(row.ts)||row.ts<=0||typeof row.text!=='string'||!row.text.trim()||row.text.length>500) return null;
  if(!member||!Object.hasOwn(visibleRole,member.role)||member.role!==row.role||
     (member.role==='child'&&(lane!=='chat'||member.groupId!==groupId))||
     (member.role==='supervisor'&&(!Array.isArray(member.groupIds)||!member.groupIds.includes(groupId)))) return null;
  return {text:row.text,ts:row.ts,role:visibleRole[member.role]};
}
function active(g,c,m,scope){return g.exists && g.data().archived!==true && c.permissions?.[scope]===true && m.data()?.role==='monitor'}

export async function writeMonitorTextProjection(db,{groupId,lane,messageId}){
  if(!validId(groupId)||!validId(messageId)||!Object.hasOwn(roomKey,lane)) throw Error('invalid-room-event');
  const scope=roomKey[lane], match=db.doc(`${links}/${await key(groupId,lane,messageId)}`);
  const source=db.doc(`groups/${groupId}/${lane}/${messageId}`);
  return db.runTransaction(async tx=>{
    const [cfg,g,src,previous]=await Promise.all([tx.get(db.doc('monitorSettings/active')),tx.get(db.doc(`groups/${groupId}`)),tx.get(source),tx.get(match)]);
    const c=cfg.data(),row=src.data(),old=previous.data()?.projectionId;
    const remove=()=>{if(opaque(old)){tx.delete(db.doc(viewPath(groupId,scope,old)));tx.delete(match)};return {projected:false}};
    if(!validId(c?.uid)||!validId(row?.uid))return remove();
    const [monitor,author]=await Promise.all([tx.get(db.doc(`members/${c.uid}`)),tx.get(db.doc(`members/${row.uid}`))]);
    if(!active(g,c,monitor,scope))return remove();
    const fields=sourceFields(row,author.data(),groupId,lane);
    if(!fields)return remove();
    const projectionId=opaque(old)?old:crypto.randomUUID().replace(/-/g,'');
    var target=db.doc(viewPath(groupId,scope,projectionId));
    var prior=opaque(old)?(await tx.get(target)).data():null;
    if(!prior||prior.text!==fields.text||prior.ts!==fields.ts||prior.role!==fields.role) tx.set(target,fields);
    if(!opaque(old)) tx.set(match,{groupId,lane,messageId,projectionId});
    return {projected:true};
  });
}

async function readRoom(tx,db,uid,gid,scope){
  const [cfg,g,monitor]=await Promise.all([tx.get(db.doc('monitorSettings/active')),tx.get(db.doc(`groups/${gid}`)),tx.get(db.doc(`members/${uid}`))]);
  const c=cfg.data(); return c?.uid===uid && active(g,c,monitor,scope);
}
function resolvePrivate(db,gid,scope,id){
  return db.collection(links).where('projectionId','==',id).limit(2);
}
function findMatch(snapshot,gid,lane,id){
  if(snapshot.size!==1)return null;
  const m=snapshot.docs[0].data();
  return m.groupId===gid&&m.lane===lane&&m.projectionId===id&&validId(m.messageId)?m:null;
}

// Clients cannot get/list projection documents directly. This endpoint checks
// current originals in the same transaction before returning endpoint data.
export async function readMonitorRoom(db,{uid,groupId:gid,scope,point}){
  if(!validId(uid)||!validId(gid)||!Object.hasOwn(lanes,scope))return {ok:false};
  const lane=lanes[scope];
  if(point&&(!opaque(point.id)||!Number.isSafeInteger(point.ts)))return {ok:false};
  return db.runTransaction(async tx=>{
    if(!await readRoom(tx,db,uid,gid,scope))return {ok:false};
    const base=db.collection(`monitorTextRooms/${gid}/${scope}`).orderBy('ts','desc').withDocumentTie().limit(8);
    const q=await tx.get(point?base.startAfter(point):base);
    const check=async d=>{
      if(!opaque(d.id))return null;
      const m=findMatch(await tx.get(resolvePrivate(db,gid,scope,d.id)),gid,lane,d.id);
      if(!m)return null;
      const row=(await tx.get(db.doc(`groups/${gid}/${lane}/${m.messageId}`))).data();
      if(!validId(row?.uid))return null;
      const author=(await tx.get(db.doc(`members/${row.uid}`))).data();
      const actual=sourceFields(row,author,gid,lane), old=d.data();
      // Fail closed on deletes, role/scope loss, and redactions not yet projected.
      if(!actual||old.text!==actual.text||old.ts!==actual.ts||old.role!==actual.role)return null;
      return {id:d.id,text:actual.text,ts:actual.ts,role:actual.role};
    };
    const output=[];
    for(let i=0;i<q.docs.length;i+=3){ const items=await Promise.all(q.docs.slice(i,i+3).map(check)); output.push(...items.filter(Boolean)); }
    const last=q.docs.at(-1), ts=last?.data()?.ts;
    return {ok:true,messages:output,nextPoint:q.size===8&&opaque(last?.id)&&Number.isSafeInteger(ts)?{ts,id:last.id}:null};
  });
}

export async function replyToMonitorView(db,{uid,groupId:gid,scope,projectionId,text}){
  if(!validId(uid)||!validId(gid)||!Object.hasOwn(lanes,scope)||!opaque(projectionId)||
     typeof text!=='string'||!text.trim()||text.length>500||hasLink(text))return {ok:false};
  const lane=lanes[scope];
  return db.runTransaction(async tx=>{
    if(!await readRoom(tx,db,uid,gid,scope))return {ok:false};
    const [matches,view]=await Promise.all([tx.get(resolvePrivate(db,gid,scope,projectionId)),tx.get(db.doc(viewPath(gid,scope,projectionId)))]);
    const m=findMatch(matches,gid,lane,projectionId);
    if(!m||!view.exists)return {ok:false};
    const src=(await tx.get(db.doc(`groups/${gid}/${lane}/${m.messageId}`))).data();
    if(!validId(src?.uid))return {ok:false};
    const author=(await tx.get(db.doc(`members/${src.uid}`))).data();
    const actual=sourceFields(src,author,gid,lane), old=view.data();
    if(!actual||actual.text!==old.text||actual.ts!==old.ts||actual.role!==old.role)return {ok:false};
    const at=new Date();
    const suffix=db.collection(`groups/${gid}/${lane}`).doc().id;
    tx.create(db.doc(`groups/${gid}/${lane}/monitor_${suffix}`),{uid,role:'monitor',name:'المراقب',kind:'text',text:text.trim(),replyTo:m.messageId,monitorVerified:true,ts:+at,createdAt:at});
    return {ok:true};
  });
}

// The scheduler is a second path independent of event delivery. Bound each
// run, keep a cursor, and restart at the beginning after finishing a pass.
export async function reconcileMonitorProjections(db,{pageSize=2}={}){
  if(!Number.isInteger(pageSize)||pageSize<1||pageSize>200)throw Error('invalid-page-size');
  const cursor=db.doc('monitorProjectionOps/reconcile');
  const prior=(await cursor.get()).data()?.after;
  let q=db.collection(links).orderBy('__name__').limit(pageSize);
  if(typeof prior==='string'&&/^[a-f0-9]{64}$/.test(prior))q=q.startAfter(prior);
  const page=await q.get();
  for(const doc of page.docs){
    const m=doc.data();
    if(validId(m.groupId)&&Object.hasOwn(roomKey,m.lane)&&validId(m.messageId)&&await key(m.groupId,m.lane,m.messageId)===doc.id)
      await writeMonitorTextProjection(db,m);
  }
  await cursor.set({after:page.size===pageSize?page.docs.at(-1).id:null});
  return {checked:page.size};
}

// Each lane maintains a durable forward watermark; unchanged lanes use one
// cursor read and one empty Firestore query, no rereads of old chat rows.
export async function discoverMonitorProjection(db,lane){
  if(!Object.hasOwn(roomKey,lane))throw Error('wrong-lane');
  const op=db.doc('monitorProjectionOps/forward-'+lane), mark=(await op.get()).data();
  const known=typeof mark?.after==='string' && mark.after.startsWith('groups/') && mark.at instanceof ExactFirestoreTimestamp;
  let q=db.collectionGroup(lane).orderBy('discoverAt',known?'asc':'desc').withDocumentTie().limit(2);
  if(known)q=q.startAfter({ts:mark.at,id:mark.after});
  const page=await q.get();
  for(const row of page.docs){
    const m=/^groups\/([^/]+)\/(chat|supchat)\/([^/]+)$/.exec(row.path||'');
    if(m)await writeMonitorTextProjection(db,{groupId:m[1],lane:m[2],messageId:m[3]});
  }
  const last=known?page.docs.at(-1):page.docs[0];
  if(last && last.data().discoverAt instanceof ExactFirestoreTimestamp)await op.set({after:last.path,at:last.data().discoverAt});
  return {checked:page.size};
}
