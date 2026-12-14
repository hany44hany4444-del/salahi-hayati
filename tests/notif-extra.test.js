// ١) إشعارات الصلاة لازم يكون معاها extra:{kind:'prayer',prayer:k} عشان الضغط يفتح على الصلاة الصح.
//    المصدر بقى notify.js لوحده (v251) — مش notifSync.
// ٢) الوارد اليومي بياخد الـid من window.NOTIF.iso — من غيره الـid ثابت والوارد بيفضل مكرر ومش بيظهر تاني.
const fs=require('fs'), path=require('path');
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;console.log('PASS',n)} else {fail++;console.log('FAIL',n,String(x).slice(0,400))} };
const app=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
const notif=fs.readFileSync(path.join(__dirname,'..','notify.js'),'utf8');

// ---------- ١) extra في إشعارات notify.js ----------
const scheduled=[];
const plugin={
  requestPermissions:()=>Promise.resolve({display:'granted'}),
  checkPermissions:()=>Promise.resolve({display:'granted'}),
  createChannel:()=>Promise.resolve(),
  cancel:()=>Promise.resolve(),
  schedule:(o)=>{ (o.notifications||[]).forEach(n=>scheduled.push(n)); return Promise.resolve() },
  addListener:()=>{}
};
global.window={ Capacitor:{ Plugins:{ LocalNotifications: plugin } } };
global.Capacitor=global.window.Capacitor;
global.localStorage={_d:{},getItem(k){return (k in this._d)?this._d[k]:null},setItem(k,v){this._d[k]=String(v)},removeItem(k){delete this._d[k]}};
global.document={addEventListener(){},getElementById(){return null}};
// تقويم الشهر: يومين بمواعيد ثابتة (الصيغة اللي notify.js بيقراها)
const {cairoDay}=require('./esa-fixture');
const tf=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Cairo',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const timings={fajr:'05:06',dhuhr:'11:47',asr:'14:37',maghrib:'16:55',isha:'18:18'};
global.Cloud=global.window.Cloud={cairoClock(d=new Date()){return {day:cairoDay(d),hm:tf.format(d)}},cairoInstant(day,hm){return +new Date(day+'T'+hm+':00+02:00')},prayerCalendar({month}){
 const days={}; for(let i=0;i<3;i++){const day=cairoDay(new Date(Date.now()+i*86400000));if(day.startsWith(month)) days[day]=timings} return Promise.resolve({ok:true,days});
}};
new Function('window', notif)(global.window);
const N=global.window.NOTIF;
ok('notify.js اتحمّل', !!(N && typeof N.schedulePrayers==='function'), Object.keys(N||{}));

(async function(){
  await N.schedulePrayers(2);
  await new Promise(r=>setTimeout(r,50));
  ok('اتجدولت إشعارات من notify.js', scheduled.length>0, scheduled.length);
  ok('كل إشعار معاه extra.kind=prayer', scheduled.every(n=>n.extra && n.extra.kind==='prayer'), scheduled.map(n=>n.extra));
  const keys=['fajr','dhuhr','asr','maghrib','isha'];
  ok('extra.prayer مفتاح صلاة صح', scheduled.every(n=>keys.indexOf(n.extra.prayer)>-1), scheduled.map(n=>n.extra&&n.extra.prayer));
  ok('أرقام الإشعارات 1000+', scheduled.every(n=>n.id>=1000), scheduled.map(n=>n.id));

  // ---------- ٢) iso ----------
  const isoUses=(app.match(/window\.NOTIF && typeof NOTIF\.iso==='function'/g)||[]).length;
  ok('استخدامات iso محمية بنوع', isoUses>=2, isoUses);
  ok('مفيش NOTIFQ.iso فاضل', app.indexOf('NOTIFQ.iso')<0, 'still there');
  ok('id الوارد مبني على اليوم', /inboxAdd\(\{id:'pr-'\+day\+'-'\+p\.key/.test(app), 'id shape changed');
  ok('notify.js فيه iso', typeof N.iso==='function', Object.keys(N));
  ok('iso بيرجع تاريخ يوم', N.iso(new Date(2026,11,10))==='2026-12-10', N.iso(new Date(2026,11,10)));
  const d1=N.iso(new Date(2026,11,10)), d2=N.iso(new Date(2026,11,11));
  ok('اليومين مختلفين (الـid مش ثابت)', d1!==d2 && ('pr-'+d1+'-fajr')!==('pr-'+d2+'-fajr'), [d1,d2]);

  console.log('\n== notif extra + iso: '+pass+' passed, '+fail+' failed ==');
  process.exit(fail?1:0);
})().catch(e=>{ console.log('FAIL crashed', e && e.message); process.exit(1) });
