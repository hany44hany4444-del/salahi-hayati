// notify.js بيعرّف window.NOTIF (وفيه init). كود التطبيق كان بيعرّف var NOTIF
// على نفس الاسم فبيمسحه، فنداء NOTIF.init بيرمي خطأ ويطلع شريط أحمر في كل تشغيل.
const fs=require('fs'), path=require('path');
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(x).slice(0,300))} };

const app=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
const notif=fs.readFileSync(path.join(__dirname,'..','notify.js'),'utf8');

// ١) التطبيق مابيعرّفش NOTIF على المستوى العام تاني
ok('مفيش var NOTIF في app.html', !/[^Q]var\s+NOTIF\s*=/.test(app), (app.match(/[^Q]var\s+NOTIF\s*=[^\n]*/)||[''])[0]);
ok('مفيش إسناد لـwindow.NOTIF في app.html', !/window\.NOTIF\s*=/.test(app), (app.match(/window\.NOTIF\s*=[^\n]*/)||[''])[0]);
ok('التطبيق بيستخدم NOTIFQ', /var\s+NOTIFQ\s*=\s*\{/.test(app), 'NOTIFQ missing');

// ٢) النداء محمي بفحص نوع الدالة
ok('النداء محمي بـtypeof', /if\s*\(\s*window\.NOTIF\s*&&\s*typeof\s+NOTIF\.init\s*===\s*'function'\s*\)\s*NOTIF\.init\(/.test(app), 'guard missing');

// ٣) نداءات notify.js التانية موجودة ومحمية بنوع (وظايف حقيقية: صلاة، أسبوعي، تذكير المشرف)
['schedulePrayers','scheduleWeekly','setSupervisorReminder'].forEach(function(fn){
  ok('NOTIF.'+fn+' موجود ومحمي', new RegExp("typeof NOTIF\\."+fn+"==='function'\\s*\\)?\\s*NOTIF\\."+fn+"\\(").test(app), 'not guarded/found');
});

// ٤) notify.js لسه بيصدّر init (يعني الحماية مش بتقفل الإشعارات)
ok('notify.js بيصدّر init', /return\s*\{[^}]*init\s*:\s*init/.test(notif), 'init not exported');

// ٥) اختبار تشغيل: نحمّل notify.js وبعده كود التطبيق — لازم window.NOTIF.init يفضل موجود
global.window = global;
global.Capacitor = undefined;
global.localStorage = {_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]}};
global.document = {addEventListener(){},getElementById(){return null}};
try{ new Function('window', notif)(global.window) }catch(e){ ok('notify.js بيشتغل', false, e.message) }
ok('notify.js عمل window.NOTIF', !!(global.window.NOTIF && typeof global.window.NOTIF.init==='function'), Object.keys(global.window.NOTIF||{}));
// سطر التطبيق اللي كان بيمسحه (NOTIFQ) مايلمسش window.NOTIF
try{ new Function('window', 'var NOTIFQ = { ids:[], last:0, busy:false };')(global.window) }catch(e){}
ok('بعد سطر التطبيق init لسه موجود', typeof global.window.NOTIF.init==='function', Object.keys(global.window.NOTIF||{}));

console.log('\n== notif namespace: '+pass+' passed, '+fail+' failed ==');
process.exit(fail?1:0);
