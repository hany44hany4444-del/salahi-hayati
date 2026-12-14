// v254e: الرد الآلي كان بيظهر مرتين في الشات — نسخة محلية خضراء ونسخة من السيرفر
// كانت بتترسم كرسالة عادية ومكتوب فوقها «رسالة آلية قديمة (غير موثقة)».
const fs=require('fs'), path=require('path');
const APP=fs.readFileSync(path.join(__dirname,'..','app.html'),'utf8');
let pass=0,fail=0;
const ok=(n,c,x)=>{ if(c){pass++;return} fail++; console.log('FAIL',n,x===undefined?'':String(x).slice(0,160)) };

ok('server automation renders as bot',
  /var bot = LOCAL_MONITOR_MESSAGES\.has\(m\) \|\| \(m\.uid==='app' && m\.bot===true && \(m\.kind\|\|''\)==='bless' && \/\^bless_\/\.test\(String\(m\.id\|\|''\)\)\)/.test(APP),
  'bot flag');
ok('paintMsgs dedupes echoes', /var arr = \(typeof dedupeBotEchoes==='function'\) \? dedupeBotEchoes\(list\|\|\[\]\) : \(list\|\|\[\]\);/.test(APP), 'no dedupe call');
ok('dedupe helper exists', /function dedupeBotEchoes\(list\)\{/.test(APP), 'no helper');
const body=(APP.match(/function dedupeBotEchoes\(list\)\{[\s\S]*?\n\}/)||[''])[0];
ok('dedupe keys by text', /saved\[String\(m\.text\|\|''\)\.trim\(\)\]/.test(body), body.slice(0,120));
ok('dedupe drops local echo only', /!LOCAL_MONITOR_MESSAGES\.has\(m\)/.test(body), 'filter shape');
ok('adhan kind untouched', !/kind\|\|''\)==='adhan'/.test(APP), 'adhan changed');
console.log('v254e:', pass, 'passed,', fail, 'failed');
if(fail) process.exit(1);
