// المراقب: النداء لازم يتعمل لأي دور — المالك بـadminToken، والطالب من غير groupId على الجهاز
// (الغرفة بتفتح بـCH.gid=null وS.groupId فاضي؛ السيرفر بيعرف مجموعة الطالب من عضويته)
const fs=require('fs'), vm=require('vm'), path=require('path');
const SRC=fs.readFileSync(path.join(__dirname,'..','shared.html'),'utf8');
function grab(src,name,next){
  const i=src.indexOf('function '+name+'(');
  if(i<0) throw new Error('missing '+name);
  const j=src.indexOf(next,i);
  return src.slice(i, j<0?src.length:j);
}
function askCount(S,CH){
  const calls=[];
  const sandbox={S,CH,QA_BUSY:{},console,
    setTyping(){},showBotLocal(){},chPull(){},
    API:{call(fn,arg){calls.push({fn,arg});return Promise.resolve({ok:true,handled:true,answer:'x'})}},
    Date,String,Promise,setTimeout,clearTimeout};
  sandbox.globalThis=sandbox; vm.createContext(sandbox);
  vm.runInContext(grab(SRC,'qaMaybeLocal','function qaIsAsk')+'\n'+grab(SRC,'askAssistant','// عدّادي أنا في people'),sandbox);
  sandbox.askAssistant('متي صلاة الظهر','text');
  return calls;
}
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,JSON.stringify(x||null).slice(0,300))} };

// طالب: مفيش groupId على الجهاز خالص
const kid={token:'KIDUID',name:'سلمى',role:'child',myGid:'',groupId:null,group:null,adminToken:null};
let c=askCount(kid,{kind:'kids',gid:null,token:'KIDUID',msgs:[]});
ok('طالب من غير gid على الجهاز — النداء بيحصل', c.length===1, c.length);
ok('الطالب بيبعت التوكن الصح', c.length===1 && c[0].arg.token==='KIDUID', c[0]&&c[0].arg);
ok('الطالب مش بيبعت groupId فاضي (السيرفر يجيبه من العضوية)', c.length===1 && !c[0].arg.groupId, c[0]&&c[0].arg);

// مالك: adminToken ومفيش S.token
const owner={token:null,name:'',role:'owner',myGid:'',groupId:'g1',group:null,adminToken:'OWNERUID'};
c=askCount(owner,{kind:'kids',gid:'g1',token:'OWNERUID',msgs:[]});
ok('مالك بـadminToken — النداء بيحصل', c.length===1, c.length);
ok('المالك بيبعت groupId بتاع الغرفة', c.length===1 && c[0].arg.groupId==='g1', c[0]&&c[0].arg);

// مشرف: نفس الحكاية
const sup={token:null,name:'',role:'supervisor',myGid:'',groupId:null,group:{group:{id:'g7'}},adminToken:'SUPUID'};
c=askCount(sup,{kind:'kids',gid:null,token:'SUPUID',msgs:[]});
ok('مشرف — النداء بيحصل بـgid من المجموعة المفتوحة', c.length===1 && c[0].arg.groupId==='g7', c[0]&&c[0].arg);

// مفيش توكن خالص = مفيش نداء (ده السكوت الصح)
c=askCount({token:null,adminToken:null,role:null},{kind:'kids',gid:'g1',token:null,msgs:[]});
ok('من غير أي توكن — مفيش نداء', c.length===0, c.length);

console.log(pass+'/'+(pass+fail));
process.exit(fail?1:0);
