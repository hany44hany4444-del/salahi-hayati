// اختبارات المواقيت: المدينة، السؤال، الجلب، والرد.
import {cityFromText,isPrayerQuestion,isCitySaveRequest,fetchTimes,geocode,renderTimes,norm} from './monitor-prayer.mjs';
let pass=0,fail=0;
const ok=(n,c,x)=>{if(c){pass++;return}fail++;console.log('FAIL',n,x===undefined?'':JSON.stringify(x).slice(0,200))};
const eq=(n,a,b)=>ok(n,JSON.stringify(a)===JSON.stringify(b),{got:a,want:b});

eq('city cairo',cityFromText('القاهرة سجلها عندك')?.name,'القاهرة');
eq('city alex typo',cityFromText('مواقيت الصلاة في اسكندريه')?.name,'الإسكندرية');
eq('city none',cityFromText('مواقيت الصلاة النهارده'),null);
ok('prayer q',isPrayerQuestion('مواقيت الصلاة'));
ok('prayer q fajr',isPrayerQuestion('الفجر امتى'));
ok('not prayer q',!isPrayerQuestion('هات سجل اليوم'));
ok('save req',isCitySaveRequest('القاهرة سجلها عندك'));

const fake=async()=>({ok:true,json:async()=>({data:{timings:{Fajr:'05:12',Dhuhr:'11:51',Asr:'14:39',Maghrib:'16:58',Isha:'18:21'},meta:{method:{name:'Egyptian General Authority of Survey'}}}})});
const r=await fetchTimes({lat:30.04,lon:31.23,tz:'Africa/Cairo',date:'2026-12-17',send:fake});
ok('fetch ok',r.ok);
eq('five times',Object.keys(r.times).length,5);
eq('fajr',r.times.fajr,'05:12');
const txt=renderTimes({city:{name:'القاهرة'},date:'2026-12-17',times:r.times});
ok('reply has all five',/الفجر 05:12/.test(txt)&&/الظهر 11:51/.test(txt)&&/العصر 14:39/.test(txt)&&/المغرب 16:58/.test(txt)&&/العشاء 18:21/.test(txt),txt);
ok('reply starts with the city not a preamble',txt.indexOf('القاهرة')===0,txt);

const bad=async()=>({ok:false,status:500,json:async()=>({})});
const r2=await fetchTimes({lat:1,lon:2,tz:'UTC',date:'2026-12-17',send:bad});
ok('http failure reported',r2.ok===false&&r2.error==='http-500');
const r3=await fetchTimes({lat:null,lon:null,tz:'UTC',date:'2026-12-17',send:fake});
ok('no coords',r3.ok===false&&r3.error==='no-coords');

const g=async()=>({ok:true,json:async()=>({results:[{name:'أسوان',latitude:24.09,longitude:32.9,timezone:'Africa/Cairo'}]})});
const geo=await geocode('اسوان',g);
eq('geocode name',geo&&geo.name,'أسوان');

console.log(pass+' pass, '+fail+' fail');
if(fail)process.exit(1);
