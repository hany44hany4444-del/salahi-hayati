// Optional smoke of the real local Cloudflare runtime, with no connected accounts.
// Run with MINIFLARE_MODULE pointing to a local installation's entry file.
import assert from 'node:assert/strict';
import {pathToFileURL,fileURLToPath} from 'node:url';
const path=process.env.MINIFLARE_MODULE;
if(!path)throw Error('Set MINIFLARE_MODULE to a local Miniflare entry file');
const {Miniflare}=await import(pathToFileURL(path));
const mf=new Miniflare({workers:[{modules:true,modulesRoot:fileURLToPath(new URL('../workers/monitor-room/',import.meta.url)),scriptPath:fileURLToPath(new URL('../workers/monitor-room/worker.mjs',import.meta.url)),compatibilityDate:'2026-08-01',bindings:{ENABLE_MONITOR_ROOM:'false',FREE_PLAN_VERIFIED:'false',CLIENT_ORIGINS:'https://test.invalid'}}]});
try{
 let r=await mf.dispatchFetch('https://fixture.invalid/monitorRoomText',{method:'POST',headers:{origin:'https://test.invalid'},body:'{}'});
 assert.equal(r.status,503);assert.deepEqual(await r.json(),{result:{ok:false}});
 r=await mf.dispatchFetch('https://fixture.invalid/monitorRoomText',{method:'OPTIONS',headers:{origin:'https://test.invalid'}});
 assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),'https://test.invalid');
 console.log('Local Cloudflare Worker runtime loads modules and the disabled/free guard works');
}finally{await mf.dispose()}
