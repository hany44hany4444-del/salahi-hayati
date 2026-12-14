const assert=require('node:assert/strict');
const {makeEnv}=require('./fb-mock');
const {esaFixture,cairoDay}=require('./esa-fixture');
const env=makeEnv();
global.window=global; global.FIREBASE_CONFIG={projectId:'demo',apiKey:'dummy'};
global.firebase={apps:[{}],firestore:()=>env.db,auth:()=>env.auth};
global.localStorage={getItem:()=>null,setItem(){},removeItem(){}};
const timings={Fajr:'05:00',Sunrise:'06:30',Dhuhr:'12:00',Asr:'15:30',Maghrib:'18:00',Isha:'19:30'};
let mode='stale', calls=[];
global.fetch=async url=>{
  calls.push(url);
  const r=esaFixture(url,timings), j=await r.json();
  if(mode==='offline') throw Error('offline');
  if(mode==='stale') j.updatedAt='2020-01-01T00:00:00Z';
  if(mode==='wrong-date') j.days={'2020-01-01':Object.values(j.days)[0]};
  if(mode==='wrong-city') j.city='Giza';
  if(mode==='invalid-times') Object.values(j.days)[0].isha='99:99';
  if(mode==='wrong-source') j.source='https://example.invalid/';
  return {ok:true,json:async()=>j};
};
require('../cloud.js');
(async()=>{
  for(const variant of ['stale','offline','wrong-date','wrong-city','invalid-times','wrong-source']){
    mode=variant;
    const r=await Cloud.prayerTimes(); assert.equal(r.ok,false,variant); assert.equal(r.times,undefined,variant);
  }
  mode='ok';
  const ok=await Cloud.prayerTimes(); assert.equal(ok.date,cairoDay()); assert.equal(ok.times.fajr,'05:00'); assert.equal(ok.tomorrow.isha,'19:30'); assert.ok(ok.updatedAt);
  assert.ok(calls.every(url=>url.startsWith('/esa-prayer-times.json?month=')));
  assert.equal(Cloud.cairoClock(new Date('2026-12-12T22:30:00Z')).day,'2026-12-13');
  assert.equal(new Date(Cloud.cairoInstant('2026-12-13','05:00')).toISOString(),'2026-12-13T03:00:00.000Z');
  assert.equal(new Date(Cloud.cairoInstant('2026-07-01','05:00')).toISOString(),'2026-07-01T02:00:00.000Z');
  for(const good of ['يا مراقب، راجع','يا مراقب راجع','يا مراقب: اكتب\nسطر']) assert.equal(Cloud.isMonitorInstruction(good),true);
  for(const bad of [' يا مراقب اكتب','طلبات يا مراقب اكتب','يا مراقبة اكتب','يا مراقب','يا مراقب، ']) assert.equal(Cloud.isMonitorInstruction(bad),false);
  console.log('ESA provider and instruction prefix checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
