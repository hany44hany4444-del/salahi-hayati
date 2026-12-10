// فشل تحميل الجروب لازم يبان: شاشة خطأ فيها الرسالة وزرار «حاول تاني»،
// أو شريط «آخر تحديث فشل» لو فيه داتا قديمة مرسومة. السبينر مايفضلش شغال للأبد.
const fs=require('fs'), path=require('path');
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(x).slice(0,300))} };

const src=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
function grab(name){
  const i=src.indexOf('function '+name+'(');
  if (i<0) return '';   // الدالة لسه مش موجودة = الفشل نفسه
  const j=src.indexOf('\nfunction ', i+10);
  return src.slice(i, j<0?src.length:j);
}
const stubs=`
var window={APP_VERSION:'999'};
function esc(s){ return String(s==null?'':s) }
function brand(){ return '[brand]' }
function loadingHtml(t){ return '[LOADING:'+t+']' }
function groupLogTab(){ return '[logTab]' }
function groupRankTab(){ return '[rankTab]' }
function groupTplTab(){ return '[tplTab]' }
function groupSupsTab(){ return '[supsTab]' }
function groupKidsTab(){ return '[kidsTab]' }
function groupTplPrayerTab(){ return '[tplPrayer]' }
`;
const code=stubs+grab('groupErrBar')+'\n'+grab('viewGroup')+'\nmodule.exports=function(S){ global.S=S; return viewGroup() };\n';
const file='/tmp/group-error-'+process.pid+'.js';
fs.writeFileSync(file, code);
const vg=require(file);
try{ fs.unlinkSync(file) }catch(e){}

const MSG='session-mismatch';
// ١) نفس حالة openGroup لما السيرفر يفشل: جروب فاضي + loading:true + groupErr
const A=vg({groupErr:{gid:'g1',msg:MSG}, groupId:'g1', gtab:null,
  group:{group:{id:'g1',name:'جروب ١١ سنة',templates:{}},children:[],supervisors:[],log:[],loading:true}});
ok('فشل: الرسالة ظاهرة', A.indexOf(MSG)>-1, A);
ok('فشل: زرار حاول تاني ظاهر', A.indexOf('retryGroup')>-1, A);
ok('فشل: سطر النسخة والخطأ ظاهر', A.indexOf('v999')>-1, A);
ok('فشل: السبينر وقف', A.indexOf('LOADING')<0, A);
ok('فشل: مفيش قايمة فاضية مضللة', A.indexOf('مفيش أطفال لسه')<0, A);

// ٢) مفيش أي جروب في الحالة
const B=vg({groupErr:{gid:'g1',msg:MSG}, groupId:'g1', gtab:null, group:null});
ok('مفيش جروب: الرسالة ظاهرة', B.indexOf(MSG)>-1, B);
ok('مفيش جروب: زرار حاول تاني ظاهر', B.indexOf('retryGroup')>-1, B);

// ٣) داتا قديمة مرسومة والسيرفر فشل: الشريط فوق المحتوى والمحتوى بيفضل
const C=vg({groupErr:{gid:'g1',msg:MSG}, groupId:'g1', gtab:null,
  group:{group:{id:'g1',name:'جروب ١١ سنة',templates:{}},children:[{id:'c1',name:'زياد'}],supervisors:[],log:[]}});
ok('داتا قديمة: شريط فشل التحديث ظاهر', C.indexOf('آخر تحديث فشل')>-1, C);
ok('داتا قديمة: زرار حاول تاني ظاهر', C.indexOf('retryGroup')>-1, C);
ok('داتا قديمة: المحتوى لسه مرسوم', C.indexOf('الأطفال')>-1, C);
ok('داتا قديمة: مش شاشة خطأ كاملة', C.indexOf('رجوع للجروبات')<0, C);

// ٤) النجاح: مفيش أي أثر للخطأ
const D=vg({groupErr:null, groupId:'g1', gtab:null,
  group:{group:{id:'g1',name:'جروب ١١ سنة',templates:{}},children:[],supervisors:[],log:[]}});
ok('نجاح: مفيش شريط خطأ', D.indexOf('آخر تحديث فشل')<0 && D.indexOf('retryGroup')<0, D);
ok('نجاح: مفيش سبينر', D.indexOf('LOADING')<0, D);

// ٥) تاب جوه الجروب: الشريط بيظهر فوق المحتوى كمان
const E=vg({groupErr:{gid:'g1',msg:MSG}, groupId:'g1', gtab:'kids',
  group:{group:{id:'g1',name:'جروب ١١ سنة',templates:{}},children:[],supervisors:[],log:[]}});
ok('تاب: شريط الفشل ظاهر', E.indexOf('آخر تحديث فشل')>-1, E);
ok('تاب: المحتوى لسه مرسوم', E.indexOf('[kidsTab]')>-1, E);

console.log('\n== group error screen: '+pass+' passed, '+fail+' failed ==');
process.exit(fail?1:0);
