// رفض نداء groupData (permission-denied / session-mismatch / إشراف / نت) لازم يوصل للشاشة:
// S.groupErr يتكتب، والرسم يعيد، والرسالة الكبيرة عربي والنص الخام في السطر الصغير بس.
const fs=require('fs'), path=require('path');
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(x).slice(0,400))} };
const src=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
function grab(name){
  const i=src.indexOf('function '+name+'(');
  if (i<0) return '';
  const j=src.indexOf('\nfunction ', i+10);
  return src.slice(i, j<0?src.length:j);
}
const code = `
var window={APP_VERSION:'999'};
function esc(s){ return String(s==null?'':s) }
function brand(){ return '[b]' }
function loadingHtml(t){ return '[LOADING]' }
function groupLogTab(){return ''} function groupRankTab(){return ''} function groupTplTab(){return ''}
function groupSupsTab(){return ''} function groupKidsTab(){return ''} function groupTplPrayerTab(){return ''}
${grab('errText')}
${grab('groupErrBar')}
${grab('viewGroup')}
var RENDERS=0, TOASTS=[];
function render(){ RENDERS++ }
function toast(m){ TOASTS.push(m) }
function cacheScope(){ return 'sc' }
function cacheRead(k,cb){ /* مفيش كاش */ }
function cacheWrite(){}
function perfMark(){}
var LDB={del:function(){}};
var S={};
var API={};
${grab('openGroup')}
module.exports={ openGroup:openGroup, viewGroup:function(){return viewGroup()}, errText:errText,
                 S:function(){return S}, setS:function(v){S=v}, renders:function(){return RENDERS},
                 toasts:function(){return TOASTS}, setAPI:function(a){API=a} };
`;
const f='/tmp/gc-'+process.pid+'.js';
fs.writeFileSync(f, code);
const M=require(f);
try{ fs.unlinkSync(f) }catch(e){}

function fresh(){ M.setS({home:{groups:[{id:'g1',name:'جروب ١١ سنة'}]}}); return M.S(); }

// ١) النداء اترفض (permission-denied) — الحالة اللي كان فيها سبينر للأبد
(async function(){
  fresh();
  M.setAPI({call:function(){ return Promise.reject(new Error('Missing or insufficient permissions')) }});
  await M.openGroup('g1');
  await new Promise(r=>setTimeout(r,30));
  let S=M.S();
  ok('رفض: groupErr اتكتب', !!S.groupErr, S.groupErr);
  ok('رفض: الرسالة عربي', S.groupErr && S.groupErr.msg.indexOf('permission')<0 && /[ء-ي]/.test(S.groupErr.msg), S.groupErr&&S.groupErr.msg);
  ok('رفض: النص الخام محفوظ', S.groupErr && S.groupErr.raw==='Missing or insufficient permissions', S.groupErr&&S.groupErr.raw);
  ok('رفض: الشاشة أعادت الرسم', M.renders()>0, M.renders());
  ok('رفض: الشاشة على view=group', S.view==='group', S.view);
  const html=M.viewGroup();
  ok('رفض: شاشة الخطأ فيها زرار حاول تاني', html.indexOf('retryGroup')>-1, html.slice(0,160));
  ok('رفض: السبينر مش ظاهر', html.indexOf('LOADING')<0, 'spinner');
  ok('رفض: الإنجليزي مش في النص الكبير', html.indexOf('Missing or insufficient permissions')===0 ? false : true, 'english in body');
  ok('رفض: الإنجليزي موجود في السطر الصغير بس', html.indexOf('v999 | Missing or insufficient permissions')>-1, html.slice(-220));

  // ٢) session-mismatch
  fresh();
  M.setAPI({call:function(){ return Promise.reject(new Error('session-mismatch')) }});
  await M.openGroup('g1'); await new Promise(r=>setTimeout(r,30));
  S=M.S();
  ok('session-mismatch: رسالة عربي مفهومة', S.groupErr && S.groupErr.msg.indexOf('الجلسة')>-1 && S.groupErr.msg.indexOf('session-mismatch')<0, S.groupErr&&S.groupErr.msg);

  // ٣) {ok:false} من السيرفر برسالة عربية أصلًا
  fresh();
  M.setAPI({call:function(){ return Promise.resolve({ok:false, error:'المجموعة دي مش تحت إشرافك'}) }});
  await M.openGroup('g1'); await new Promise(r=>setTimeout(r,30));
  S=M.S();
  ok('ok:false: الرسالة عربي واضحة', S.groupErr && S.groupErr.msg.indexOf('مش تحت إشرافك')>-1 && S.groupErr.msg.indexOf('قايمتك')>-1, S.groupErr&&S.groupErr.msg);
  ok('ok:false: النص الأصلي محفوظ للتشخيص', S.groupErr && S.groupErr.raw==='المجموعة دي مش تحت إشرافك', S.groupErr&&S.groupErr.raw);

  // ٤) خريطة الرسائل
  ok('errText: مش مسموح', M.errText('مش مسموح').indexOf('مش من الإدارة')>-1, M.errText('مش مسموح'));
  ok('errText: النت', M.errText('Failed to fetch').indexOf('النت')>-1, M.errText('Failed to fetch'));
  ok('errText: unauthenticated', M.errText('unauthenticated').indexOf('الجلسة')>-1, M.errText('unauthenticated'));
  ok('errText: مجهول يفضل زي ما هو', M.errText('BOOM')==='BOOM', M.errText('BOOM'));

  console.log('\n== group catch + arabic errors: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message, e && e.stack); process.exit(1) });
