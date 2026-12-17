/* النصف الكتابي لغرفة المراقب (v265) — المراقب يعدّل إعدادات مجموعات المدير اللي بيسأل بس،
   ويبعت إشعارات لمجموعة أو لأشخاص فيها.
   القاعدة: مفيش كتابة ومفيش إرسال من جملة واحدة. كل طلب بيتحول لاقتراح، بيتعرض بالعربي
   بالمستلمين بأسمائهم والنص بالحرف، والتنفيذ بعد كلمة تأكيد صريحة («نفّذ») وبعد إعادة تحقق من الصلاحية.
   المسموح: templates و bless في groups/{gid}، و sheetSettings/active، وإشعار في شات المجموعة
   أو رسالة خاصة لعضو من أعضاء المجموعة.
   أي حقل تاني (اسم المجموعة، الأطفال، السجل، الأعضاء) مش قابل للتعديل من هنا. */

export const WRITE_MODEL = 'gemini-3.5-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/';
export const PRAYER_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const PRAYER_AR = {fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء'};
const LINK = /https?:\/\/|www\.|t\.me|wa\.me|@[a-z0-9_]{3,}/i;
const GID = /^[A-Za-z0-9_-]{1,64}$/;
export const PENDING_TTL = 15 * 60 * 1000;

export const CHANGE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    action: {type: 'STRING', enum: ['templates', 'bless', 'criteria', 'notify', 'none']},
    group: {type: 'STRING'},
    prayers: {type: 'ARRAY', items: {type: 'OBJECT', properties: {
      key: {type: 'STRING', enum: PRAYER_KEYS},
      items: {type: 'ARRAY', items: {type: 'STRING'}}
    }, required: ['key', 'items']}},
    blessOn: {type: 'BOOLEAN'},
    blessTexts: {type: 'ARRAY', items: {type: 'STRING'}},
    criteria: {type: 'STRING'},
    notifyScope: {type: 'STRING', enum: ['group', 'people']},
    targets: {type: 'ARRAY', items: {type: 'STRING'}},
    notifyText: {type: 'STRING'},
    summary: {type: 'STRING'}
  },
  required: ['action', 'group', 'summary']
};

const SYSTEM = `انت بتحوّل كلام مدير مشرفين في تطبيق «صلاتي حياتي» لتعديل إعدادات أو إشعار جاهز.
الأنواع المسموحة بس:
- templates: نصوص قوالب الأذان لكل صلاة.
- bless: الرد التلقائي بعد ما الطفل يسجل (on و texts).
- criteria: معايير الشيت بكلام المدير زي ما هو.
- notify: تبعت رسالة/إشعار. notifyScope=group للمجموعة كلها، أو people لأشخاص بعينهم.
  targets: علامات الأشخاص من قايمة الأعضاء (مثال #3)، وnotifyText: نص الرسالة زي ما المدير قاله.
- none: لو الكلام مش طلب تعديل ولا إرسال.
قواعد صارمة:
- group: علامة المجموعة زي ما هي في القايمة (مثال G1).
- prayers: مفاتيح الصلوات الخمس بس.
- criteria: انقل كلام المدير عن قواعد التسجيل زي ما هو، من غير زيادة.
- summary: سطر واحد بالعربي يقول إيه اللي هيتغير أو هيتبعت بالظبط.
- ممنوع تخترع نصوص أو تعليمات مش في كلام المدير. ممنوع روابط.
- JSON بس.`;

export function isConfirm(text) {
  const t = String(text || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').trim();
  // كلمة التأكيد الوحيدة. «موافق/تمام/ابعت» مش كفاية: ممكن تكون رد على كلام تاني
  // وتنفّذ اقتراح قديم معلّق.
  return /^(نفذ|نفذها|نفذ التغيير)$/.test(t);
}

export function isCancel(text) {
  const t = String(text || '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').trim();
  return /^(لا|لأ|بلاش|الغاء|الغي|متكتبش|متغيرش|متبعتش|cancel|no)$/.test(t);
}

/* هل الرسالة طلب تعديل إعدادات؟ */
export function looksLikeChange(text) {
  return /قالب|قوالب|اذان|أذان|الرد التلقائي|رد تلقائي|بليس|bless|معايير|الشيت|شيت|قواعد التسجيل|خلي|غيّر|غير |عدّل|عدل|شيل|ضيف|اقفل|افتح/.test(String(text || ''));
}

/* هل ده طلب إرسال إشعار؟ */
export function looksLikeNotify(text) {
  return /ابعت|أبعت|ارسل|أرسل|بلّغ|بلغ|إشعار|اشعار|نبّه|نبه|خبر|رسالة\s+ل|قول\s+للمشرفين|عرف\s+/.test(String(text || ''));
}

export function buildChangeRequest({text, groups, current, members, key}) {
  const lines = [];
  lines.push('المجموعات:');
  groups.forEach(g => lines.push('- ' + g.label + ' «' + g.name + '»'));
  lines.push('');
  if (members && members.length) {
    lines.push('الأعضاء بعلامات (للإشعارات):');
    members.forEach(m => lines.push('- ' + m.label + ' (' + (m.role || 'عضو') + ') في ' + m.groupLabel));
    lines.push('');
  }
  lines.push('إعدادات حالية (لو موجودة):');
  lines.push(JSON.stringify(current || {}).slice(0, 1800));
  lines.push('');
  lines.push('كلام المدير:');
  lines.push(String(text || '').slice(0, 1200));
  return {
    url: ENDPOINT + WRITE_MODEL + ':generateContent',
    init: {
      method: 'POST',
      redirect: 'manual',
      headers: {'Content-Type': 'application/json', 'x-goog-api-key': String(key || '')},
      body: JSON.stringify({
        systemInstruction: {parts: [{text: SYSTEM}]},
        contents: [{role: 'user', parts: [{text: lines.join('\n')}]}],
        generationConfig: {temperature: 0.2, responseMimeType: 'application/json', responseSchema: CHANGE_SCHEMA, maxOutputTokens: 800}
      })
    }
  };
}

export function readChange(payload) {
  const text = payload?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
  if (!text) return {ok: false, error: 'empty-model-output'};
  let parsed;
  try { parsed = JSON.parse(text) } catch { return {ok: false, error: 'model-not-json'} }
  if (!parsed || typeof parsed !== 'object') return {ok: false, error: 'model-shape-invalid'};
  return {ok: true, raw: parsed};
}

const cleanList = (arr, maxItems, maxLen) => {
  if (!Array.isArray(arr)) return null;
  const out = [];
  for (const raw of arr) {
    if (typeof raw !== 'string') return null;
    const s = raw.replace(/\s+/g, ' ').trim().slice(0, maxLen);
    if (!s) continue;
    if (LINK.test(s)) return null;
    if (out.indexOf(s) < 0 && out.length < maxItems) out.push(s);
  }
  return out;
};

/* التحقق والتحويل لاقتراح قابل للعرض والتأكيد. */
export function validateChange({raw, groups, labelToGid, memberByLabel, sender}) {
  if (!raw || raw.action === 'none') return {ok: false, error: 'not-a-change'};
  const gid = labelToGid[String(raw.group || '').trim()] || '';
  if (!gid || !GID.test(gid)) return {ok: false, error: 'group-unknown'};
  if (!groups.some(g => g.id === gid)) return {ok: false, error: 'group-not-allowed'};
  const summary = String(raw.summary || '').slice(0, 300);
  if (raw.action === 'templates') {
    const list = Array.isArray(raw.prayers) ? raw.prayers : [];
    if (!list.length) return {ok: false, error: 'templates-empty'};
    const templates = {};
    for (const p of list) {
      const key = String((p && p.key) || '');
      if (PRAYER_KEYS.indexOf(key) < 0) return {ok: false, error: 'prayer-key'};
      const items = cleanList(p.items, 20, 200);
      if (!items || !items.length) return {ok: false, error: 'templates-items'};
      templates[key] = items;
    }
    return {ok: true, change: {kind: 'templates', gid: gid, templates: templates, summary: summary}};
  }
  if (raw.action === 'bless') {
    const on = raw.blessOn !== false;
    const texts = cleanList(raw.blessTexts, 8, 180);
    if (texts === null) return {ok: false, error: 'bless-texts'};
    if (on && (!texts || !texts.length)) return {ok: false, error: 'bless-texts-empty'};
    return {ok: true, change: {kind: 'bless', gid: gid, bless: {on: on, texts: texts || []}, summary: summary}};
  }
  if (raw.action === 'criteria') {
    const criteria = String(raw.criteria || '').trim();
    if (criteria.length < 10) return {ok: false, error: 'criteria-too-short'};
    if (criteria.length > 2000) return {ok: false, error: 'criteria-too-long'};
    if (LINK.test(criteria)) return {ok: false, error: 'criteria-has-link'};
    return {ok: true, change: {kind: 'criteria', gid: gid, criteria: criteria, summary: summary}};
  }
  if (raw.action === 'notify') {
    const ntext = String(raw.notifyText || '').replace(/\s+/g, ' ').trim();
    if (ntext.length < 3) return {ok: false, error: 'notify-text-short'};
    if (ntext.length > 300) return {ok: false, error: 'notify-text-long'};
    if (LINK.test(ntext)) return {ok: false, error: 'notify-has-link'};
    if (raw.notifyScope !== 'people' && raw.notifyScope !== 'group') return {ok: false, error: 'notify-scope-missing'};
    if (raw.notifyScope === 'group') {
      return {ok: true, change: {kind: 'notify', gid: gid, scope: 'group', targets: [], text: ntext, summary: summary}};
    }
    const wanted = (Array.isArray(raw.targets) ? raw.targets : []).map(t => String(t || '').trim()).filter(Boolean);
    if (!wanted.length) return {ok: false, error: 'notify-no-targets'};
    if (wanted.length > 10) return {ok: false, error: 'notify-too-many'};
    const members = memberByLabel || {};
    const targets = [];
    for (const lbl of wanted) {
      const m = members[lbl];
      if (!m) return {ok: false, error: 'target-unknown'};
      if (m.gid !== gid) return {ok: false, error: 'target-other-group'};
      if (sender && m.uid === sender.uid) return {ok: false, error: 'target-is-sender'};
      if (targets.some(t => t.uid === m.uid)) continue;
      targets.push({uid: m.uid, name: m.name, label: lbl});
    }
    if (!targets.length) return {ok: false, error: 'notify-no-targets'};
    return {ok: true, change: {kind: 'notify', gid: gid, scope: 'people', targets: targets, text: ntext, summary: summary}};
  }
  return {ok: false, error: 'action-unknown'};
}

/* نص الاقتراح اللي المدير بيشوفه قبل أي كتابة أو إرسال. */
export function renderProposal(change, groups, settings) {
  const g = groups.find(x => x.id === change.gid) || {name: change.gid};
  const out = [];
  if (change.kind === 'notify') out.push('هبعت إشعار في «' + g.name + '»:');
  else out.push('هعدّل في «' + g.name + '»:');
  if (change.kind === 'templates') {
    PRAYER_KEYS.forEach(k => {
      if (!change.templates[k]) return;
      out.push('• قالب ' + PRAYER_AR[k] + ': ' + change.templates[k].map(t => '«' + t + '»').join('، '));
    });
  } else if (change.kind === 'bless') {
    out.push('• الرد التلقائي: ' + (change.bless.on ? 'شغال' : 'مقفول'));
    if (change.bless.on) out.push('  النصوص: ' + change.bless.texts.map(t => '«' + t + '»').join('، '));
  } else if (change.kind === 'notify') {
    if (change.scope === 'group') out.push('• المستلمين: كل أعضاء المجموعة (رسالة في شات المجموعة)');
    else out.push('• المستلمين: ' + change.targets.map(t => t.name).join('، '));
    out.push('• النص: «' + change.text + '»');
  } else if (change.kind === 'criteria') {
    out.push('• معايير الشيت: «' + change.criteria.slice(0, 300) + '»');
    if (settings) {
      out.push('  الصلوات: ' + settings.prayers.map(p => p.label).join(' · '));
      out.push('  اسم الصلاة مطلوب: ' + (settings.rules.requirePrayerName ? 'أيوه' : 'لأ') + ' — التسجيل قبل الوقت: ' + (settings.rules.allowFuture ? 'مسموح' : 'ممنوع'));
    }
  }
  out.push('');
  out.push(change.kind === 'notify'
    ? 'مفيش أي حاجة اتبعتت لسه. لو تمام اكتب: نفّذ — ولو مش عايز اكتب: بلاش.'
    : 'مفيش أي حاجة اتكتبت لسه. لو تمام اكتب: نفّذ — ولو مش عايز اكتب: بلاش.');
  return out.join('\n').slice(0, 1200);
}

export function renderApplied(change, groups) {
  const g = groups.find(x => x.id === change.gid) || {name: change.gid};
  if (change.kind === 'templates') return 'اتحفظ في «' + g.name + '»: قوالب ' + Object.keys(change.templates).map(k => PRAYER_AR[k]).join(' · ') + '.';
  if (change.kind === 'bless') return 'اتحفظ في «' + g.name + '»: الرد التلقائي ' + (change.bless.on ? 'شغال بـ' + change.bless.texts.length + ' نص' : 'مقفول') + '.';
  if (change.kind === 'notify') {
    if (change.scope === 'group') return 'اتبعتت في شات «' + g.name + '» لكل أعضاء المجموعة.';
    return 'اتبعتت لـ: ' + change.targets.map(t => t.name).join('، ') + ' في «' + g.name + '».';
  }
  return 'اتحفظ في «' + g.name + '»: معايير الشيت الجديدة.';
}

/* الكتابة نفسها — الحقول والقنوات المسموحة بس، وبعد التحقق من الصلاحية. */
export async function applyChange({db, change, uid, sender, now, convertFn}) {
  const gid = change.gid;
  if (change.kind === 'templates') {
    const d = await db.doc('groups/' + gid).get();
    const old = (d && d.exists && (d.data() || {}).templates) || {};
    const merged = {};
    PRAYER_KEYS.forEach(k => {
      if (change.templates[k]) merged[k] = change.templates[k];
      else if (old[k] != null) merged[k] = old[k];
    });
    const adhanOk = [];
    PRAYER_KEYS.forEach(k => {
      const v = merged[k];
      const arr = Array.isArray(v) ? v : (typeof v === 'string' ? v.split('\n') : []);
      arr.forEach(x => {
        const s = String(x || '').replace(/\s+/g, ' ').trim().slice(0, 200);
        if (s && adhanOk.indexOf(s) < 0 && adhanOk.length < 100) adhanOk.push(s);
      });
    });
    await db.doc('groups/' + gid).set({templates: merged, adhanOk: adhanOk}, {merge: true});
    return {ok: true, wrote: 'templates'};
  }
  if (change.kind === 'bless') {
    await db.doc('groups/' + gid).set({bless: {on: change.bless.on, texts: change.bless.texts}}, {merge: true});
    return {ok: true, wrote: 'bless'};
  }
  if (change.kind === 'criteria') {
    const conv = await convertFn({criteria: change.criteria, key: change.key});
    if (!conv || !conv.ok) return {ok: false, error: (conv && conv.error) || 'convert-failed'};
    const s = conv.settings;
    await db.doc('groups/' + gid + '/sheetSettings/active').set({
      version: 1,
      prayers: s.prayers,
      doneWords: s.doneWords,
      lateWords: s.lateWords,
      excusedWords: s.excusedWords,
      rules: {requirePrayerName: !!s.rules.requirePrayerName, allowFuture: !!s.rules.allowFuture},
      sourceText: change.criteria,
      by: uid,
      updatedAt: now
    });
    return {ok: true, wrote: 'criteria', settings: s};
  }
  if (change.kind === 'notify') {
    const nowMs = now || Date.now();
    const hhmm = new Date(nowMs).toLocaleTimeString('en-GB', {timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit', hour12: false});
    if (change.scope === 'group') {
      const cid = 'ntf_' + Math.random().toString(36).slice(2, 12);
      await db.doc('groups/' + gid + '/chat/' + cid).set({
        uid: 'app', bot: true, kind: 'text', name: 'المراقب', text: change.text,
        time: hhmm, ts: nowMs, seen: [], notice: true
      });
      return {ok: true, wrote: 'notify-group', delivered: 1};
    }
    // مفتاح ثابت لكل اقتراح: إعادة المحاولة بتكتب فوق نفس الرسالة مش بتبعت تاني
    const base = String(change.idem || (sender && sender.messageId) || nowMs);
    const key = (x) => {
      let h = 0;
      const src = base + '|' + x;
      for (let i = 0; i < src.length; i++) h = ((h * 31) + src.charCodeAt(i)) >>> 0;
      return 'ntf_' + h.toString(36);
    };
    let delivered = 0;
    const failed = [];
    for (const t of change.targets) {
      const pair = [String(uid), String(t.uid)].sort().join('__');
      const mid = key(t.uid);
      try {
        await db.doc('dms/' + pair).set({members: [String(uid), String(t.uid)].sort(), createdAt: nowMs}, {merge: true});
        await db.doc('dms/' + pair + '/msgs/' + mid).set({
          name: String((sender && sender.name) || 'المدير'), text: change.text, time: hhmm, ts: nowMs,
          uid: String(uid), role: String((sender && sender.role) || 'manager'), kind: 'text', seen: []
        });
        await db.doc('inbox/' + t.uid + '/items/' + mid).set({
          from: String(uid), fromName: String((sender && sender.name) || 'المدير'),
          text: change.text.slice(0, 80), ts: nowMs, kind: 'dm', pair: pair
        });
        delivered += 1;
      } catch (e) {
        failed.push({name: t.name, why: String((e && e.message) || e).slice(0, 40)});
      }
    }
    const expected = change.targets.length;
    if (!delivered) return {ok: false, error: 'notify-failed', delivered: 0, expected: expected};
    return {ok: true, wrote: 'notify-people', delivered: delivered, expected: expected, failed: failed};
  }
  return {ok: false, error: 'action-unknown'};
}

/* سجل كل تعديل/إرسال — تحت صاحب الطلب نفسه عشان الغرفة تقدر تجاوب: إيه، لمين، وامتى. */
export async function logChange(db, {uid, change, groups, at, messageId, applied}) {
  const g = (groups || []).find(x => x.id === change.gid) || {name: change.gid};
  const id = 'chg_' + Math.random().toString(36).slice(2, 12);
  const row = {
    kind: change.kind,
    gid: change.gid,
    groupName: String(g.name || ''),
    summary: String(change.summary || '').slice(0, 300),
    at: Number(at || Date.now()),
    messageId: String(messageId || ''),
    wrote: String((applied && applied.wrote) || '')
  };
  if (change.kind === 'notify') {
    row.text = String(change.text || '').slice(0, 300);
    row.scope = change.scope;
    row.targets = (change.targets || []).map(t => ({uid: t.uid, name: t.name}));
  }
  if (change.kind === 'templates') row.prayers = Object.keys(change.templates || {});
  if (change.kind === 'bless') row.blessOn = !!change.bless.on;
  if (change.kind === 'criteria') row.criteria = String(change.criteria || '').slice(0, 300);
  await db.doc('monitorSettingsLog/' + uid + '/items/' + id).set(row);
  return row;
}
