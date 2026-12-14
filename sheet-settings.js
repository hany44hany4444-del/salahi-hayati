/* إعدادات الشيت وفهم كلام الأطفال — محلي بالكامل.
   المشرف بيكتب معاييره بكلامه، والتحويل لملف إعدادات منظّم بيحصل في Worker (بمفتاح Gemini
   كسر). الملف الناتج بيتحقق هنا بنفس الشكل، والفهم بيحصل هنا كمان — بدون أي شبكة ولا موديل.
   لو الإعدادات ناقصة أو غلط، الفهم بيرفض بدل ما يخمّن. */
(function (root) {
  'use strict';

  var SCHEMA_VERSION = 1;
  var PRAYER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
  var KINDS = ['done', 'late', 'excused'];

  function norm(text) {
    return String(text == null ? '' : text)
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[٠-٩]/g, function (d) { return String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)) })
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function list(value, maxItems, maxLen) {
    if (!Array.isArray(value) || !value.length) return null;
    var out = [], seen = {};
    for (var i = 0; i < value.length; i++) {
      var v = typeof value[i] === 'string' ? value[i].trim() : '';
      if (!v || v.length > maxLen) return null;
      var k = norm(v);
      if (!k || seen[k]) continue;
      seen[k] = 1; out.push(v);
      if (out.length > maxItems) return null;
    }
    return out.length ? out : null;
  }

  /* التحقق من ملف الإعدادات اللي جاي من التحويل */
  function validate(raw) {
    var errors = [];
    if (!raw || typeof raw !== 'object') return {ok: false, errors: ['not-an-object']};
    if (raw.version !== SCHEMA_VERSION) errors.push('version');
    // prayers ممكن تيجي مصفوفة (زي ما بتتخزن في Firestore) أو كائن مفاتيح (زي ما بيرجع من validate)
    var prayers = Array.isArray(raw.prayers) ? raw.prayers
      : (raw.prayers && typeof raw.prayers === 'object')
        ? Object.keys(raw.prayers).map(function (k) {
            var e = raw.prayers[k] || {};
            return {key: k, label: e.label, synonyms: e.synonyms};
          })
        : [];
    if (prayers.length !== PRAYER_KEYS.length) errors.push('prayers-count');
    var seen = {}, clean = {};
    for (var i = 0; i < prayers.length; i++) {
      var p = prayers[i] || {};
      var key = String(p.key || '');
      if (PRAYER_KEYS.indexOf(key) < 0) { errors.push('prayer-key:' + key); continue; }
      if (seen[key]) { errors.push('prayer-duplicate:' + key); continue; }
      seen[key] = 1;
      var label = typeof p.label === 'string' ? p.label.trim() : '';
      if (!label || label.length > 30) { errors.push('prayer-label:' + key); continue; }
      var synonyms = list(p.synonyms, 20, 40);
      if (!synonyms) { errors.push('prayer-synonyms:' + key); continue; }
      clean[key] = {label: label, synonyms: synonyms};
    }
    if (Object.keys(clean).length !== PRAYER_KEYS.length) errors.push('prayers-incomplete');
    var done = list(raw.doneWords, 30, 40), late = list(raw.lateWords, 30, 40), excused = list(raw.excusedWords, 30, 40);
    if (!done) errors.push('doneWords');
    if (!late) errors.push('lateWords');
    if (!excused) errors.push('excusedWords');
    var rules = raw.rules && typeof raw.rules === 'object' ? raw.rules : {};
    var requirePrayer = rules.requirePrayerName !== false;
    var allowFuture = rules.allowFuture === true;
    if (errors.length) return {ok: false, errors: errors};
    return {
      ok: true,
      settings: {
        version: SCHEMA_VERSION,
        prayers: clean,
        doneWords: done,
        lateWords: late,
        excusedWords: excused,
        rules: {requirePrayerName: requirePrayer, allowFuture: allowFuture}
      }
    };
  }

  // كلمات التأكيد والنفي — بيستخدمها سؤال التوضيح
  var YES = ['ايوه', 'ايوة', 'ايوا', 'نعم', 'تمام', 'صح', 'مظبوط', 'اه', 'اها', 'yes'];
  var NO = ['لا', 'لاء', 'غلط', 'no'];

  // مطابقة بالكلمة الكاملة: «مش فاهم» مش نفي لصلاة، و«لا» لوحدها نفي
  function hasToken(text, words) {
    var toks = norm(text).split(' ');
    for (var i = 0; i < words.length; i++) { if (toks.indexOf(norm(words[i])) >= 0) return true }
    return false;
  }
  function isYes(text) { return hasToken(text, YES) }
  function isNo(text) { return hasToken(text, NO) }

  /* سؤال توضيحي بدل التخمين: بيتولد من نفس الإعدادات، ومفيش سؤال لو مفيش حاجة نسأل عنها */
  function askFor(reason, prayer, settings) {
    var label = prayer && settings && settings.prayers[prayer] ? settings.prayers[prayer].label : '';
    if (reason === 'need-prayer') return 'تقصد أي صلاة؟ اكتب اسم الصلاة مع كلمة صليت.';
    if (reason === 'no-intent' && label) return 'تقصد إنك صليت ' + label + '؟ اكتب: أيوه أو لأ';
    if (reason === 'future-prayer' && label) return 'وقت ' + label + ' لسه ما جاءش. تقصد صلاة تانية؟';
    return '';
  }

  function anyWord(haystack, words) {
    for (var i = 0; i < words.length; i++) {
      var w = norm(words[i]);
      if (w && haystack.indexOf(w) >= 0) return words[i];
    }
    return null;
  }

  function findPrayer(haystack, settings) {
    var best = null, bestLen = 0;
    PRAYER_KEYS.forEach(function (key) {
      var entry = settings.prayers[key];
      if (!entry) return;
      entry.synonyms.forEach(function (syn) {
        var s = norm(syn);
        if (s && haystack.indexOf(s) >= 0 && s.length > bestLen) { best = key; bestLen = s.length }
      });
    });
    return best;
  }

  /* فهم رسالة الطفل على أساس الإعدادات. مفيش تخمين: أي حالة ناقصة بترجع سبب واضح. */
  function understand(text, settings, ctx) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return {ok: false, reason: 'empty'};
    if (raw.length > 500) return {ok: false, reason: 'too-long'};
    var check = validate({version: SCHEMA_VERSION, prayers: settings && settings.prayers,
      doneWords: settings && settings.doneWords, lateWords: settings && settings.lateWords,
      excusedWords: settings && settings.excusedWords, rules: settings && settings.rules});
    if (!check.ok) return {ok: false, reason: 'settings-invalid', errors: check.errors};
    var s = check.settings;
    var t = norm(raw);
    var prayer = findPrayer(t, s);
    if (!prayer && s.rules.requirePrayerName) {
      var q = askFor('need-prayer', null, s);
      return {ok: false, reason: 'need-prayer', clarify: true, ask: q, text: raw};
    }
    var kind = null, hit = null;
    if ((hit = anyWord(t, s.excusedWords))) kind = 'excused';
    else if ((hit = anyWord(t, s.lateWords))) kind = 'late';
    else if ((hit = anyWord(t, s.doneWords))) kind = 'done';
    if (!kind) {
      var q2 = askFor('no-intent', prayer, s);
      return {ok: false, reason: 'no-intent', clarify: true, ask: q2, prayer: prayer, text: raw};
    }
    if (!s.rules.allowFuture && ctx && ctx.now && ctx.times && prayer && ctx.times[prayer]) {
      var parts = String(ctx.times[prayer]).split(':');
      var at = new Date(ctx.now);
      at.setHours(parseInt(parts[0], 10) || 0, parseInt(parts[1], 10) || 0, 0, 0);
      if (+ctx.now < +at) {
        var q3 = askFor('future-prayer', prayer, s);
        return {ok: false, reason: 'future-prayer', clarify: true, ask: q3, prayer: prayer, kind: kind, text: raw};
      }
    }
    return {ok: true, prayer: prayer, kind: kind, matched: hit, text: raw, confidence: prayer ? 1 : 0.6};
  }

  /* رد الطفل على سؤال التوضيح. الحالة المعلّقة = {prayer, kind} من السؤال.
     بيرجع: confirm / correct (بصلاة جديدة) / cancel / unclear — والسجل ما يتكتبش غير على confirm أو correct. */
  function resolvePending(pending, text, settings, ctx) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return {action: 'unclear', reason: 'empty'};
    if (isNo(raw) && !findPrayer(norm(raw), settings)) return {action: 'cancel'};
    var fresh = understand(raw, settings, ctx);
    if (fresh.ok) {
      if (pending && pending.prayer && fresh.prayer === pending.prayer) return {action: 'confirm', prayer: fresh.prayer, kind: fresh.kind};
      return {action: 'correct', prayer: fresh.prayer, kind: fresh.kind, entry: fresh};
    }
    if (isYes(raw) && pending && pending.prayer && pending.prayer !== 'none') return {action: 'confirm', prayer: pending.prayer, kind: (pending.kind && pending.kind !== 'none') ? pending.kind : 'done'};
    var p = findPrayer(norm(raw), settings);
    if (p && pending && p !== pending.prayer) return {action: 'correct', prayer: p, kind: (pending && pending.kind) || 'done'};
    return {action: 'unclear', reason: fresh.reason, clarify: !!fresh.clarify, ask: fresh.ask || ''};
  }

  var api = {SCHEMA_VERSION: SCHEMA_VERSION, PRAYER_KEYS: PRAYER_KEYS, KINDS: KINDS, validate: validate, understand: understand, normalize: norm, askFor: askFor, isYes: isYes, isNo: isNo, resolvePending: resolvePending};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SHEET_SETTINGS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
