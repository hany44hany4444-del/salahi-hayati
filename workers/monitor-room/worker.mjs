import {cursorCodec} from './cursor.mjs';
import {firestoreRest,googleToken,verifiedFirebaseUid} from './firestore-rest.mjs';
import {readMonitorRoom,replyToMonitorView,reconcileMonitorProjections,discoverMonitorProjection} from './projection.mjs';
const okPath=new Set(['/monitorRoomText','/monitorRoomReply']);
export function createWorker({token=googleToken,connect=firestoreRest,uid=verifiedFirebaseUid}={}){
 const fetchHandler=async(req,env)=>{
  const adr=new URL(req.url), origin=req.headers.get('Origin');
  const allow=(env.CLIENT_ORIGINS||'').split(',').map(x=>x.trim()).filter(Boolean);
  const headers={'Cache-Control':'no-store','Vary':'Origin'};
  if(origin&&allow.includes(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'});
  const response=(result,status=200)=>Response.json({result},{status,headers});
  if(!okPath.has(adr.pathname)||(origin&&!allow.includes(origin)))return response({ok:false},404);
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return response({ok:false},405);
  if(env.ENABLE_MONITOR_ROOM!=='true'||env.FREE_PLAN_VERIFIED!=='true')return response({ok:false},503);
  if(Number(req.headers.get('content-length'))>4096)return response({ok:false},413);
  try{
    const raw=await req.text(); if(raw.length>4096)return response({ok:false},413);
    const p=JSON.parse(raw).data;
    if(!p||typeof p!=='object')return response({ok:false},400);
    const sub=await uid(env.FIRESTORE_PROJECT,env.FIREBASE_WEB_KEY,req); if(!sub)return response({ok:false},401);
    const db=connect(env.FIRESTORE_PROJECT,await token(env));
    if(adr.pathname==='/monitorRoomText'&&[2,3].includes(Object.keys(p).length)){
      const codec=await cursorCodec(env.MONITOR_CURSOR_KEY,{uid:sub,groupId:p.groupId,scope:p.lane});
      if(!codec)return response({ok:false},503);
      const point=p.cursor===undefined?null:await codec.open(p.cursor);
      if(p.cursor!==undefined&&!point)return response({ok:false},400);
      const result=await readMonitorRoom(db,{uid:sub,groupId:p.groupId,scope:p.lane,point});
      if(!result.ok)return response({ok:false});
      return response({ok:true,messages:result.messages,nextCursor:result.nextPoint?await codec.seal(result.nextPoint):null});
    }
    if(adr.pathname==='/monitorRoomReply'&&Object.keys(p).length===4)return response(await replyToMonitorView(db,{uid:sub,groupId:p.groupId,scope:p.lane,projectionId:p.projectionId,text:p.text}));
    return response({ok:false},400);
  }catch{return response({ok:false},503)}
 };
 return {fetch:fetchHandler,async scheduled(event,env){
   if(env.ENABLE_MONITOR_ROOM!=='true'||env.FREE_PLAN_VERIFIED!=='true')return;
   const db=connect(env.FIRESTORE_PROJECT,await token(env));
   const minute=Math.floor(event.scheduledTime/60000);
   const result=await discoverMonitorProjection(db,minute%2===0?'supchat':'chat');
   if(minute%15===0)await reconcileMonitorProjections(db,{pageSize:2});
   return result;
 }};
}
export default createWorker();
