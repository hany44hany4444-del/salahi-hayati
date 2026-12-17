// خانة الكتابة بتتفضى بعد نجاح الإرسال بس — مش قبلها ومش لو الإرسال فشل.
// بيغطي المسارين: غرفة المراقب (sendMonitorText + monSend) والشات/تسجيل الصلاة (sendMsg + sendMsgNow).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', 'app.html'), 'utf8');

function grab(name) {
  const key = 'function ' + name + '(';
  const i = src.indexOf(key);
  assert.ok(i > 0, name + ' مش موجودة في app.html');
  let depth = 0;
  const start = src.indexOf('{', i);
  for (let k = start; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (!depth) return src.slice(i, k + 1); }
  }
  throw new Error('أقواس مش متوازنة في ' + name);
}

const tick = () => new Promise(r => setTimeout(r, 0));

// سياق غرفة المراقب: render بيحفظ المسودة من الخانة زي ما app.html بيعمل بالظبط
function monCtx(res, text) {
  const ta = { value: text, disabled: false };
  const ctx = {
    MON_ROOM: { rows: [], pending: [], draft: text, busy: false, last: 0, err: '', loading: false },
    S: { view: 'monitorRoom', role: 'manager' },
    $: id => (id === 'monChatText' ? ta : null),
    liveTok: () => 'tok',
    monUid: () => 'm1',
    monAskMonitor: () => {},
    monCacheSave: () => {},
    monLoad: () => {},
    monPaint: () => false,
    API: { call: () => res },
    esc: s => String(s),
    render: function () {
      const t = ctx.$('monChatText');
      if (ctx.MON_ROOM && ctx.S.view === 'monitorRoom' && t) ctx.MON_ROOM.draft = t.value;
    }
  };
  vm.createContext(ctx);
  vm.runInContext(grab('monSend') + '\n' + grab('sendMonitorText'), ctx);
  return { ctx, ta };
}

// سياق الشات: chCall بيرجع نتيجة السيرفر، والخانة msgInput
function chatCtx(res, text) {
  const el = { value: text, disabled: false };
  const ctx = {
    S: { view: 'chat' },
    REPLY: null,
    $: id => (id === 'msgInput' ? el : null),
    chCall: () => res,
    chSendName: () => 'chatSend',
    captureChat: () => () => true,
    chPull: () => {},
    setReplyStrip: () => {},
    sfxSend: () => {},
    qaMaybeLocal: () => false,
    askAssistant: () => {},
    toast: () => {},
    showBotLocal: () => {},
    sheetClarifyGate: () => null,
    beginSupReport: () => null,
    supReportResult: () => {},
    supMaybeReport: () => {},
    supReportIsCurrent: () => true,
    MONITOR_REPLIES: { confirmed: () => '' }
  };
  vm.createContext(ctx);
  vm.runInContext(grab('sendMsg') + '\n' + grab('sendMsgNow'), ctx);
  return { ctx, el };
}

(async () => {
  // ١) غرفة المراقب: إرسال ناجح بيفضي الخانة
  {
    const { ctx, ta } = monCtx(Promise.resolve({ ok: true, id: 'mon_1', ts: 11 }), 'رسالة للمراقب');
    ctx.sendMonitorText();
    await tick(); await tick();
    assert.equal(ta.value, '', 'الخانة لازم تتفضى بعد نجاح الإرسال');
    assert.equal(ctx.MON_ROOM.draft, '', 'المسودة لازم تتفضى كمان');
  }
  // ٢) غرفة المراقب: إرسال فاشل بيسيب النص مكانه
  {
    const { ctx, ta } = monCtx(Promise.resolve({ ok: false, error: 'مبعتتش' }), 'رسالة للمراقب');
    ctx.sendMonitorText();
    await tick(); await tick();
    assert.equal(ta.value, 'رسالة للمراقب', 'النص مايضيعش لو الإرسال فشل');
    assert.equal(ctx.MON_ROOM.draft, 'رسالة للمراقب');
  }
  // ٣) غرفة المراقب: استثناء شبكة بيسيب النص كمان
  {
    const { ctx, ta } = monCtx(Promise.reject(new Error('الشبكة قطعت')), 'رسالة للمراقب');
    ctx.sendMonitorText();
    await tick(); await tick();
    assert.equal(ta.value, 'رسالة للمراقب');
  }
  // ٤) غرفة المراقب: المستخدم عدّل النص وهو بيتبعت — مابنمسحش تعديله
  {
    const { ctx, ta } = monCtx(Promise.resolve({ ok: true, id: 'mon_2', ts: 12 }), 'الأول');
    ctx.sendMonitorText();
    ta.value = 'حاجة تانية بيكتبها';
    await tick(); await tick();
    assert.equal(ta.value, 'حاجة تانية بيكتبها', 'تعديل المستخدم أثناء الإرسال مايتمسحش');
  }
  // ٥) الشات/تسجيل الصلاة: ناجح بيفضي، فاشل بيسيب
  {
    const { ctx, el } = chatCtx(Promise.resolve({ ok: true }), 'صليت العصر');
    ctx.sendMsg();
    await tick(); await tick();
    assert.equal(el.value, '', 'خانة الشات لازم تتفضى بعد النجاح');
  }
  {
    const { ctx, el } = chatCtx(Promise.resolve({ ok: false, error: 'مبعتتش' }), 'صليت العصر');
    ctx.sendMsg();
    await tick(); await tick();
    assert.equal(el.value, 'صليت العصر', 'خانة الشات مايتفضاش لو الإرسال فشل');
  }
  // ٦) مفيش تصفير مبكر في المصدر
  {
    const sendMsg = grab('sendMsg');
    assert.equal(/el\.value\s*=\s*''/.test(sendMsg), false, 'sendMsg مايتفضاش الخانة قبل الإرسال');
    const sendMon = grab('sendMonitorText');
    assert.equal(/m\.draft\s*=\s*''\s*;[\s\S]*monSend\(/.test(sendMon), false, 'sendMonitorText مايتفضاش المسودة قبل الإرسال');
    assert.ok(/function monSend\(kind, payload, done\)/.test(src), 'monSend لازم تستقبل callback');
  }
  console.log('composer clear checks passed');
})().catch(e => { console.error(e); process.exitCode = 1 });
