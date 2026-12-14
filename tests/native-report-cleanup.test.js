const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const app=readFileSync(require('node:path').join(__dirname,'../app.html'),'utf8');
const source=app.slice(app.indexOf('function shareNative('),app.indexOf('/* بيشارك الملف:'));
(async()=>{
  for (const mode of ['success','share-error','switch-before-share']) {
    let writable=true; const calls=[]; let target;
    const FS={writeFile:async a=>{target=a.path; calls.push('write');return {uri:'test'}},getUri:async()=>{if(mode==='switch-before-share') writable=false; return {uri:'test'}},rmdir:async a=>{assert.equal(a.path,target.split('/')[0]);assert.equal(a.directory,'CACHE');calls.push('cleanup')}};
    const CT={capPlugin:n=>n==='Filesystem'?FS:{share:async()=>{calls.push('share');if(mode==='share-error')throw Error('test')}},blobToBase64:async()=>'', downloadFallback:()=> 'failed', Date,Math,Promise};
    vm.createContext(CT);vm.runInContext(source,CT);
    assert.equal(await CT.shareNative({},'test.csv',()=>writable),({success:'shared','share-error':'failed','switch-before-share':'cancelled'})[mode]);
    assert.deepEqual(calls,mode==='switch-before-share'?['write','cleanup']:['write','share','cleanup']);
  }
  console.log('3 native-share lifecycle mock tests passed (not device tests)');
})().catch(e=>{console.error(e);process.exitCode=1});
