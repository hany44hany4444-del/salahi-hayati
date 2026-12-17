// اختبارات الرد الصوتي: WAV، حدود النص، وطلب الصوت، والفشل اللي مايضيّعش النص.
import {wavFromPcm,base64ToBytes,bytesToBase64,speechText,wantsVoice,voiceOff,speak,TTS_MAX_CHARS} from './monitor-tts.mjs';
import {maskNames} from './monitor-data.mjs';
let pass=0,fail=0;
const ok=(n,c,x)=>{if(c){pass++;return}fail++;console.log('FAIL',n,x===undefined?'':JSON.stringify(x).slice(0,200))};
const eq=(n,a,b)=>ok(n,JSON.stringify(a)===JSON.stringify(b),{got:a,want:b});

const pcm=new Uint8Array([1,2,3,4,5,6]);
const wav=wavFromPcm(pcm,24000);
eq('wav header RIFF',String.fromCharCode(...wav.slice(0,4)),'RIFF');
eq('wav header WAVE',String.fromCharCode(...wav.slice(8,12)),'WAVE');
eq('wav size',wav.length,44+6);
eq('wav data chunk',String.fromCharCode(...wav.slice(36,40)),'data');
const dv=new DataView(wav.buffer);
eq('sample rate in header',dv.getUint32(24,true),24000);
eq('pcm bytes kept',Array.from(wav.slice(44)),[1,2,3,4,5,6]);

const b64=bytesToBase64(pcm);
eq('base64 roundtrip',Array.from(base64ToBytes(b64)),[1,2,3,4,5,6]);

eq('short text unchanged',speechText('أهلا بيك'),'أهلا بيك');
const long='جملة أولى. '+'ب'.repeat(400);
ok('long text is cut',speechText(long).length<=TTS_MAX_CHARS+2,speechText(long).length);
const long2=('كلمة '.repeat(20))+'. '+'ب'.repeat(400); // جملة كاملة بعد ١٢٠ حرف
ok('cut at a sentence end when there is one',/\.$/.test(speechText(long2)),speechText(long2).slice(-30));
ok('never longer than the cap',speechText(long2).length<=TTS_MAX_CHARS);

ok('voice request detected',wantsVoice('رد عليا بصوت'));
ok('voice request 2',wantsVoice('عايز رد صوتي'));
ok('voice off wins',!wantsVoice('من غير صوت'));
ok('voice off detected',voiceOff('وقّف الصوت'));

// speak: مفتاح ناقص = فشل واضح، ورد فاضي = فشل واضح
const r1=await speak({text:'اهلا',key:''});
eq('no key fails cleanly',r1.ok,false);
const r2=await speak({text:'   ',key:'k'});
eq('empty text fails cleanly',r2.ok,false);

// speak: نجاح بfetch مزيّف (PCM قصير)
const fakeFetch=async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{inlineData:{mimeType:'audio/L16;codec=pcm;rate=24000',data:bytesToBase64(new Uint8Array(2400))}}]}}]})});
const r3=await speak({text:'اهلا بيك',key:'k',fetchFn:fakeFetch});
ok('success returns a wav data url',r3.ok&&/^data:audio\/wav;base64,/.test(r3.dataUrl));
eq('duration computed',r3.sec,0);

// فشل الشبكة
const badFetch=async()=>({ok:false,status:429,json:async()=>({})});
const r4=await speak({text:'اهلا',key:'k',fetchFn:badFetch});
eq('http failure reported',r4.error,'http-429');

// v269: «بلال» مش «بلا» — الاسم ما يقفلش الصوت
ok('belal name does not turn voice off',voiceOff('بلال صلى؟ رد بصوت')===false);
ok('بلاش still turns it off',voiceOff('بلاش رد صوتي')===true);
ok('mask keeps a 3-letter name next to a preposition',/و#2|و #2/.test(maskNames('أحمد وبلال',[{label:'#1',name:'أحمد'},{label:'#2',name:'بلال'}])),maskNames('أحمد وبلال',[{label:'#1',name:'أحمد'},{label:'#2',name:'بلال'}]));
ok('mask does not touch على',maskNames('على فكرة',[{label:'#2',name:'علي'}])==='على فكرة');

ok('glued و before بلاش still turns it off',voiceOff('وبلاش رد صوتي')===true);
ok('glued ف before بطّل still turns it off',voiceOff('فبطّل صوت')===true);
ok('3-letter name with a prefix is masked',maskNames('وعلي وللعلي',[{label:'#2',name:'علي'}])==='و#2 ولل#2',maskNames('وعلي وللعلي',[{label:'#2',name:'علي'}]));
ok('group names are masked too',maskNames('جروب ١١ سنة فيها أحمد',[{label:'#1',name:'أحمد'}],[{label:'G1',name:'جروب ١١ سنة'}])==='G1 فيها #1',maskNames('جروب ١١ سنة فيها أحمد',[{label:'#1',name:'أحمد'}],[{label:'G1',name:'جروب ١١ سنة'}]));
ok('short group name masked',maskNames('فريق النور صلى',[],[{label:'G2',name:'النور'}])==='فريق G2 صلى',maskNames('فريق النور صلى',[],[{label:'G2',name:'النور'}]));

console.log(pass+' pass, '+fail+' fail');
if(fail)process.exit(1);
