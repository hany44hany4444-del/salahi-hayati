// ١) إشعارات الصلاة لازم يكون معاها extra:{kind:'prayer',prayer:k} عشان الضغط يفتح على الصلاة الصح.
// ٢) الوارد اليومي بياخد الـid من window.NOTIF.iso — من غيره الـid ثابت والوارد بيفضل مكرر ومش بيظهر تاني.
const fs=require('fs'), path=require('path');
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(x).slice(0,400))} };
const app=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
const notif=fs.readFileSync(path.join(__dirname,'..','notify.js'),'utf8');

// ---------- ١) extra في خطة الإشعارات ----------
function grabBlock(from, fnName){
  const i=app.indexOf(from); if (i<0) throw new Error('مش لاقي '+from);
  const j=app.indexOf('\nfunction ', app.indexOf('function '+fnName+'(')+10);
  return app.slice(i, j<0?app.length:j);
}
const block=grabBlock('var NOTIFQ', 'notifSync');
ok('بلوك notifSync اتقرا', block.indexOf('function notifSync')>-1, block.slice(0,80));

// تشغيل حقيقي لـnotifSync على بلجن وهمي
const scheduled=[];
const plugin={
  checkPermissions:()=>Promise.resolve({display:'granted'}),
  requestPermissions:()=>Promise.resolve({display:'granted'}),
  createChannel:()=>Promise.resolve(),
  cancel:()=>Promise.resolve(),
  schedule:(o)=>{ (o.notifications||[]).forEach(n=>scheduled.push(n)); return Promise.resolve() },
  addListener:()=>{}
};
global.window={ Capacitor:{ Plugins:{ LocalNotifications: plugin } } };
global.Capacitor=global.window.Capacitor;
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]}};
const T={fajr:'05:06',sunrise:'06:39',dhuhr:'11:47',asr:'14:37',maghrib:'16:55',isha:'18:18'};
const tomorrow={fajr:'05:07',dhuhr:'11:47',asr:'14:38',maghrib:'16:55',isha:'18:19'};
global.S={ token:'tk', role:'child' };
global.API={ call:(fn)=> Promise.resolve({ok:true, times:T, tomorrow:tomorrow}) };

new Function('window','S','API','localStorage','notifSyncBlock', block + '\nreturn notifSync;')(global.window,global.S,global.API,global.localStorage);
// استدعاء الدالة نفسها من البلوك
const notifSync=new Function('window','S','API','localStorage', block + '\nreturn notifSync;')(global.window,global.S,global.API,global.localStorage);

(async function(){
  notifSync();
  await new Promise(r=>setTimeout(r,120));   // notifSync مابترجعش promise — بنستنى الجدولة تخلص
  ok('اتجدولت إشعارات', scheduled.length>0, scheduled.length);
  ok('كل إشعار معاه extra.kind=prayer', scheduled.every(n=>n.extra && n.extra.kind==='prayer'), scheduled.map(n=>n.extra));
  const keys=['fajr','dhuhr','asr','maghrib','isha'];
  ok('extra.prayer مفتاح صلاة صح', scheduled.every(n=>keys.indexOf(n.extra.prayer)>-1), scheduled.map(n=>n.extra&&n.extra.prayer));
  ok('الـid لسه 7100/7200', scheduled.every(n=>n.id>=7100 && n.id<=7204), scheduled.map(n=>n.id));
  ok('العنوان زي ما هو', scheduled.every(n=>n.title==='صلاتي حياتي'), scheduled[0]&&scheduled[0].title);
  ok('مفيش إشعار من غير extra', scheduled.filter(n=>!n.extra).length===0, scheduled.length);

  // ---------- ٢) iso ----------
  ok('السطرين بيستخدموا window.NOTIF.iso بحماية نوع', (app.match(/window\.NOTIF && typeof NOTIF\.iso==='function'/g)||[]).length===2, (app.match(/window\.NOTIF[^\n]*iso[^\n]*/g)||[]));
  ok('مفيش NOTIFQ.iso فاضل', app.indexOf('NOTIFQ.iso')<0, 'still there');
  ok('id الوارد مبني على اليوم', /inboxAdd\(\{id:'pr-'\+day\+'-'\+p\.key/.test(app), 'id shape changed');
  global.window={}; global.document={addEventListener(){},getElementById(){return null}};
  new Function('window', notif)(global.window);
  ok('notify.js فيه iso', typeof global.window.NOTIF.iso==='function', Object.keys(global.window.NOTIF||{}));
  ok('iso بيرجع تاريخ يوم', global.window.NOTIF.iso(new Date(2026,11,10))==='2026-12-10', global.window.NOTIF.iso(new Date(2026,11,10)));
  const d1=global.window.NOTIF.iso(new Date(2026,11,10)), d2=global.window.NOTIF.iso(new Date(2026,11,11));
  ok('اليومين مختلفين (الـid مش ثابت)', d1!==d2 && ('pr-'+d1+'-fajr')!==('pr-'+d2+'-fajr'), [d1,d2]);

  console.log('\n== notif extra + iso: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message); process.exit(1) });
