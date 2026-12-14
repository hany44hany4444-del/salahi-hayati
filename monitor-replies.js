/* ردود المراقب — قوالب جاهزة محصورة في تلات حاجات بس:
   ١) مواعيد الصلاة  ٢) الرد على أداء الصلاة وتسجيلها  ٣) الشيت والتقارير
   وأي رسالة برّه النطاق بتاخد رسالة توجيه قصيرة.
   مفيش أي موديل ولا أي خدمة خارجية: كل الردود نص ثابت + بيانات من التطبيق نفسه.
   لو البيانات مش متاحة، القالب بيقول إنها مش متاحة — مفيش تخمين ولا أرقام مخترعة. */
(function (root) {
  'use strict';

  var PRAYERS = [['fajr', 'الفجر'], ['dhuhr', 'الظهر'], ['asr', 'العصر'], ['maghrib', 'المغرب'], ['isha', 'العشاء']];
  var ALL_PRAYERS = [['fajr', 'الفجر'], ['sunrise', 'الشروق'], ['dhuhr', 'الظهر'], ['asr', 'العصر'], ['maghrib', 'المغرب'], ['isha', 'العشاء']];

  function norm(text) {
    return String(text || '')
      .replace(/[\u064B-\u0652\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  var TIME_WORDS = ['مواعيد', 'ميعاد', 'امتي', 'امته', 'وقت الاذان', 'الاذان', 'يدخل وقت', 'كام الساعه', 'الساعه كام', 'اذان'];
  var DONE_WORDS = ['صليت', 'صلي', 'سجلت', 'سجل', 'التسجيل', 'الرساله الصوتيه', 'صوتي', 'مسمعتش', 'مش لاقي', 'محسبتليش', 'محسبتلي', 'مش محسوب', 'ناقص', 'فاضل', 'لسه'];
  var SHEET_WORDS = ['الشيت', 'شيت', 'التقرير', 'تقرير', 'المتاخرين', 'الغياب', 'كشف', 'الملخص', 'ملخص', 'درجات'];

  function hasAny(haystack, words) {
    for (var i = 0; i < words.length; i++) if (haystack.indexOf(norm(words[i])) >= 0) return true;
    return false;
  }

  function prayerIn(haystack) {
    for (var i = 0; i < PRAYERS.length; i++) if (haystack.indexOf(norm(PRAYERS[i][1])) >= 0) return PRAYERS[i][0];
    return null;
  }

  /* ١) المواعيد — من جدول الهيئة الرسمية اللي التطبيق حمّله، مش من أي حساب */
  function timesReply(ctx) {
    var times = ctx && ctx.times;
    if (!times) return 'مواعيد النهارده مش متاحة عندي دلوقتي — التطبيق بياخدها من الهيئة المصرية العامة للمساحة، ولو مش متاحة مش هخمّن.';
    var want = ctx && ctx.prayer;
    var lines = [];
    for (var i = 0; i < ALL_PRAYERS.length; i++) {
      var key = ALL_PRAYERS[i][0];
      if (want && key !== want) continue;
      if (times[key]) lines.push(ALL_PRAYERS[i][1] + ' ' + times[key]);
    }
    if (!lines.length) return 'مفيش وقت مسجّل للسؤال ده النهارده.';
    return 'مواعيد النهارده (الهيئة المصرية العامة للمساحة): ' + lines.join(' · ');
  }

  /* ٢) أداء الصلاة والتسجيل */
  function doneReply(ctx) {
    var log = (ctx && ctx.log) || null;
    var want = ctx && ctx.prayer;
    if (want && log) {
      var done = log[want] === true;
      var name = PRAYERS.filter(function (p) { return p[0] === want })[0][1];
      return done ? 'تمام، ' + name + ' متسجلة عندك النهارده. جزاك الله خير.' : name + ' لسه مش متسجلة النهارده — سجّلها من الشاشة الرئيسية أو ابعت رسالة صوتية باسم الصلاة.';
    }
    if (log) {
      var missing = PRAYERS.filter(function (p) { return log[p[0]] !== true }).map(function (p) { return p[1] });
      return missing.length ? 'اللي لسه مش متسجل النهارده: ' + missing.join(' · ') + '. سجّلها من الشاشة الرئيسية.' : 'كل الصلوات الخمسة متسجلة النهارده. ربنا يتقبل.';
    }
    return 'مش شايف سجل صلواتك دلوقتي. افتح الشاشة الرئيسية وسجّل الصلاة، ولو الرسالة الصوتية مش ظاهرة ابعت تاني باسم الصلاة.';
  }

  /* ٣) الشيت والتقارير */
  function sheetReply(ctx) {
    var sheet = (ctx && ctx.sheet) || null;
    if (!sheet) return 'الشيت والتقارير بتتفتح من شاشة المشرف. لو مش ظاهرة عندك، اطلب من المشرف يفتحلك تقرير مجموعتك.';
    if (sheet.count === 0) return 'مفيش تسجيلات في الشيت لحد دلوقتي النهارده.';
    return 'الشيت فيه ' + sheet.count + ' تسجيل النهارده' + (sheet.late && sheet.late.length ? '، والمتأخرين: ' + sheet.late.slice(0, 3).join('، ') : '') + '.';
  }

  /* ٤) إعلان المشرف — بيتنقل زي ما هو، من غير أي إعادة صياغة.
     المشرف بس اللي بيكتبه (القواعد بتمنع غيره)، ويفضل ظاهر لحد ما يتشال أو يتعدل. */
  function relayFromSupervisor(text, ctx) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return {kind: 'announce', ok: false, reason: 'empty'};
    if (raw.length > 500) return {kind: 'announce', ok: false, reason: 'too-long'};
    if (/(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|ly|co|app|info|xyz)\b|t\.me|wa\.me|@[a-z0-9_]{3,})/i.test(raw)) return {kind: 'announce', ok: false, reason: 'link'};
    return {kind: 'announce', ok: true, text: raw, label: 'إعلان من المشرف'};
  }

  /* ٥) سؤال التوضيح — لما كلام الطفل يبقى مش واضح، بنسأل بدل ما نخمّن.
     السجل ما يتكتبش غير بعد تأكيد الطفل، ولو ما ردش الحالة تفضل «محتاجة تأكيد» للمشرف. */
  function prayerLabel(key) {
    for (var i = 0; i < PRAYERS.length; i++) if (PRAYERS[i][0] === key) return PRAYERS[i][1];
    return '';
  }
  function clarifyReply(prayer) {
    var name = prayerLabel(prayer);
    if (name) return 'تقصد إنك صليت ' + name + '؟ اكتب: أيوه أو لأ';
    return 'مش فهمت تقصد أي صلاة. اكتب اسم الصلاة مع كلمة صليت، مثل: صليت العصر.';
  }
  function confirmedReply(prayer) {
    var name = prayerLabel(prayer);
    return name ? 'تمام، سجلت ' + name + '. جزاك الله خير.' : 'تمام، اتسجل. جزاك الله خير.';
  }
  function cancelledReply() {
    return 'ماشي، ما سجلتش حاجة. لو حبيت تسجل قول اسم الصلاة مع كلمة صليت.';
  }

  function guidanceReply() {
    return 'أنا المراقب، برد بس على مواعيد الصلاة وتسجيل الصلاة والشيت. سؤالك برّه النطاق ده، فمش هقدر أساعد فيه.';
  }

  /* ترتيب الفحص مهم: الشيت قبل الأداء (كلمة «تقرير» مش «سجلت»)، والمواعيد الأول
     عشان «وقت الفجر» تتحسب مواعيد مش أداء. */
  function classify(text) {
    var t = norm(text);
    if (!t) return 'guidance';
    if (hasAny(t, TIME_WORDS)) return 'times';
    if (hasAny(t, SHEET_WORDS)) return 'sheet';
    if (hasAny(t, DONE_WORDS)) return 'done';
    // اسم صلاة لوحده = سؤال عن حالة الصلاة دي
    if (prayerIn(t)) return 'done';
    return 'guidance';
  }

  function reply(text, ctx) {
    // رسالة المشرف في غرفة المراقب = إعلان للأطفال، مش سؤال للمراقب
    if (ctx && ctx.from === 'supervisor') {
      var relay = relayFromSupervisor(text, ctx);
      return relay.ok ? relay : {kind: 'announce', ok: false, reason: relay.reason, text: ''};
    }
    var kind = classify(text);
    var prayer = prayerIn(norm(text));
    var merged = {};
    if (ctx) for (var k in ctx) if (Object.prototype.hasOwnProperty.call(ctx, k)) merged[k] = ctx[k];
    if (prayer) merged.prayer = prayer;
    if (kind === 'times') return {kind: kind, text: timesReply(merged)};
    if (kind === 'done') return {kind: kind, text: doneReply(merged)};
    if (kind === 'sheet') return {kind: kind, text: sheetReply(merged)};
    return {kind: 'guidance', text: guidanceReply()};
  }

  var PENDING_LABEL = 'محتاجة تأكيد';
  var api = {reply: reply, classify: classify, guidance: guidanceReply, relayFromSupervisor: relayFromSupervisor,
    clarify: clarifyReply, confirmed: confirmedReply, cancelled: cancelledReply, prayerLabel: prayerLabel,
    PENDING_LABEL: PENDING_LABEL, PRAYERS: PRAYERS};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MONITOR_REPLIES = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
