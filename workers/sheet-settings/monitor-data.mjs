/* بيانات التطبيق للمراقب (v265).
   المراقب بيقرا من Firestore بمفتاح الخدمة بقراءة ضيقة: أطفال المجموعات اللي المدير مسؤول عنها
   وسطور السجل بتاعة اليوم/الأيام المطلوبة بس، وحقول محددة بس (من غير audio ولا text).
   الأسماء بتفضل هنا: الموديل بيشوف علامات (#1، #2)، وبعد الرد بنرجّع الأسماء في مكانها.
   كل قراءة محصورة في groupIds بتاعة المدير اللي سأل. */

export const MAX_GROUPS = 5;
export const OWNER_MAX_GROUPS = 20;
export const MAX_KIDS = 60;
export const MAX_ROWS = 400;
export const MAX_ROWS_RANGE = 800;
export const MAX_DAYS = 31;
export const MAX_PAIRS = 12;


/* الـREST wrapper بيرجّع {docs,size}؛ الـfakes القديمة بترجّع {forEach}.
   الهيلبر ده بيقبل الشكلين عشان القراءة تشتغل في الاتنين. */
export const eachDoc = (snap, fn) => {
  if (!snap) return;
  if (typeof snap.forEach === 'function') { snap.forEach(fn); return }
  if (Array.isArray(snap.docs)) { snap.docs.forEach(fn); return }
  throw Error('snapshot-shape-unknown');
};

const PKEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const PAR = {fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء'};
const STATUS = {ontime: 'في الوقت', late: 'متأخر', missed: 'مش مسجل'};
const GID = /^[A-Za-z0-9_-]{1,64}$/;

// الأيام: 'YYYY-MM-DD' بتوقيت القاهرة — نفس مفتاح التطبيق
export function shiftDay(day, n) {
  const ms = Date.parse(String(day) + 'T12:00:00Z') + Number(n) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

/* تطبيع عربي بسيط قبل أي مطابقة: نشيل التشكيل والتطويل ونوحّد الحروف */
export function normAr(x) {
  return String(x || '')
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[\u0623\u0625\u0622]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647');
}

/* إيه اللي السؤال محتاجه: بيانات ولا لأ، وأنهي أيام. */
export function planQuestion(text, today) {
  const t = normAr(text);
  const days = [];
  // سؤال مواعيد الصلاة مش سؤال بيانات مجموعات: بيتجاوب من المواقيت، مش من Firestore
  const groupish = /جروب|مجموعه|مجموعات|اطفال|طفل|ولاد|ولد|طالب|سجل|مين|عدد|غياب|حضور|اتاخر|تاخر|(?<![\u0600-\u06FF])(كم|كام)(?![\u0600-\u06FF])/i;
  const dataWords = /صلي|صلى|صلوات|صلاه/i;
  const timesQ = /(مواعيد|ميعاد|وقت)\s*(ال)?(صلاه|صلوات)|(ال)?اذان/i.test(t);
  if (timesQ && !groupish.test(t)) return {kind: 'none', days: []};
  const want = groupish.test(t) || dataWords.test(t) || /ترتيب|تقرير|مجموع|شاطر|احسن|التزام|اعضاء/i.test(t)
    || /اسم|اسماء|اسامي/i.test(t)
    || /(?:مين|كام|كم|عدد)[^\n]{0,20}(?:مشرف|مدير)/i.test(t);
  if (!want) return {kind: 'none', days: []};
  // المدى: السؤال بيحدد الفترة، ومفيش حاجة بتتفترض من غير ما تتقال.
  const explicit = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  const lastN = t.match(/اخر\s*(\d{1,2})\s*يوم/);
  const monthQ = /الشهر\s*ده|هذا\s*الشهر|الشهر\s*الحالي/.test(t);
  const lastMonthQ = /الشهر\s*اللي\s*فات|الشهر\s*الماضي|الشهر\s*السابق/.test(t);
  const lastWeekQ = /الاسبوع\s*اللي\s*فات|الاسبوع\s*الماضي|الاسبوع\s*السابق/.test(t);
  if (explicit) {
    days.push(explicit[0]);
  } else if (lastN) {
    const n = Math.min(MAX_DAYS, Math.max(1, Number(lastN[1] || 1)));
    for (let i = 0; i < n; i++) days.push(shiftDay(today, -i));
  } else if (lastMonthQ) {
    const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
    const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1;
    const dim = new Date(Date.UTC(py, pm, 0)).getUTCDate();
    for (let d = dim; d >= 1; d--) days.push(py + '-' + String(pm).padStart(2, '0') + '-' + String(d).padStart(2, '0'));
  } else if (monthQ) {
    const y = today.slice(0, 4), m = today.slice(5, 7);
    const upto = Number(today.slice(8, 10));
    for (let d = upto; d >= 1; d--) days.push(y + '-' + m + '-' + String(d).padStart(2, '0'));
  } else if (lastWeekQ) {
    for (let i = 7; i < 14; i++) days.push(shiftDay(today, -i));
  } else if (/امبارح|امس/.test(t)) {
    days.push(shiftDay(today, -1));
  } else if (/الاسبوع|اسبوع/.test(t)) {
    for (let i = 0; i < 7; i++) days.push(shiftDay(today, -i));
  } else {
    days.push(today);
  }
  if (days.length > MAX_DAYS) days.length = MAX_DAYS;
  const wantMembers = /مين\s+في|الاعضاء|اعضاء|المشرفين|المشرفات|المنضمين|الفريق|كام\s+مشرف|عدد\s+الاطفال|عدد\s+المشرفين|عدد\s+المديرين|اسم|اسماء|اسامي/i.test(t);
  // إعدادات المجموعة: بتتقرا مع أي سؤال عنها، وبتتحط في الحقائق دايمًا في سطر قصير
  const wantSettings = /اعداد|معايير|قالب|قوالب|الرد التلقائي|سماح|نقط|شاره|شارة|شيت|جدول|مواقيت|اذان/i.test(t);
  return {kind: 'data', days: days, wantMembers: wantMembers, wantSettings: wantSettings};
}

/* المجموعات المسموحة للسؤال ده بس. */
export async function scopeGroups(db, member, log) {
  const role = String((member && member.role) || '');
  const out = [];
  // الأولوية للمسار الموثّق: groups/{gid} لكل gid في groupIds بتاعة اللي بيسأل
  const own = (Array.isArray(member && member.groupIds) ? member.groupIds : [])
    .filter(g => typeof g === 'string' && GID.test(g)).slice(0, OWNER_MAX_GROUPS);
  if (own.length) {
    for (const gid of own) {
      const d = await db.doc('groups/' + gid).get();
      if (!d || !d.exists) continue;
      out.push({id: gid, name: String((d.data() || {}).name || '') || 'مجموعة بدون اسم', raw: d.data() || {}});
    }
    return out;
  }
  if (role === 'owner') {
    // المالك بيشوف كل مجموعاته (لحد ٢٠) — بقراءة صفحة ورا صفحة
    let cursor = null;
    const seen = {};
    for (let page = 0; page < 4 && out.length < OWNER_MAX_GROUPS; page++) {
      let q = db.collection('groups').orderBy('__name__').limit(MAX_GROUPS);
      if (cursor) q = q.startAfter(cursor);
      const snap = await q.get();
      let n = 0;
      eachDoc(snap, d => {
        n += 1;
        cursor = d.id;
        if (seen[d.id]) return;
        seen[d.id] = 1;
        if (out.length < OWNER_MAX_GROUPS) out.push({id: d.id, name: String((d.data() || {}).name || '') || 'مجموعة بدون اسم', raw: d.data() || {}});
      });
      if (n < MAX_GROUPS) break;
    }
    return out;
  }
  const ids = (Array.isArray(member && member.groupIds) ? member.groupIds : [])
    .filter(g => typeof g === 'string' && GID.test(g)).slice(0, MAX_GROUPS);
  for (const gid of ids) {
    const d = await db.doc('groups/' + gid).get();
    if (!d || !d.exists) continue;
    out.push({id: gid, name: String((d.data() || {}).name || ''), raw: d.data() || {}});
  }
  return out;
}

/* أطفال المجموعة: الاسم والحساب بس. */
export async function readKids(db, gid) {
  const q = await db.collection('groups/' + gid + '/children').select('name', 'uid').limit(MAX_KIDS).get();
  const out = [];
  eachDoc(q, d => {
    const v = d.data() || {};
    out.push({id: d.id, gid: gid, name: String(v.name || ''), uid: String(v.uid || '')});
  });
  return out;
}

/* سطور يوم واحد: الحقول اللي بنحتاجها بس — الصوت والنص مستثنيين. */
export async function readDay(db, gid, day) {
  const q = await db.collection('groups/' + gid + '/log')
    .where('date', '==', day)
    .select('childId', 'uid', 'prayer', 'time', 'status')
    .limit(MAX_ROWS).get();
  const out = [];
  eachDoc(q, d => {
    const v = d.data() || {};
    out.push({
      gid: gid, date: day,
      childId: String(v.childId || ''), uid: String(v.uid || ''),
      prayer: String(v.prayer || ''), time: String(v.time || ''), status: String(v.status || '')
    });
  });
  return out;
}

/* مدى أيام بضربة واحدة: استعلام واحد لكل مجموعة (date >= أقدم يوم)، بدل استعلام لكل يوم.
   الحقول نفسها المحدودة — من غير صوت ولا نص. */
export async function readRange(db, gid, fromDay, toDay) {
  let q = db.collection('groups/' + gid + '/log')
    .where('date', '>=', fromDay);
  if (toDay) q = q.where('date', '<=', toDay);
  const snap = await q.orderBy('date', 'asc')
    .select('date', 'childId', 'uid', 'prayer', 'time', 'status')
    .limit(MAX_ROWS_RANGE).get();
  const out = [];
  eachDoc(snap, d => {
    const v = d.data() || {};
    out.push({
      gid: gid, date: String(v.date || ''),
      childId: String(v.childId || ''), uid: String(v.uid || ''),
      prayer: String(v.prayer || ''), time: String(v.time || ''), status: String(v.status || '')
    });
  });
  return out;
}

/* أعضاء المجموعة: الاسم والدور بس (من غير أي معرّفات دخول). */
export async function readPeople(db, gid) {
  const q = await db.collection('groups/' + gid + '/people').select('name', 'role').limit(50).get();
  const out = [];
  eachDoc(q, d => {
    const v = d.data() || {};
    out.push({id: d.id, gid: gid, name: String(v.name || ''), role: String(v.role || '')});
  });
  return out;
}

/* العلامات: أطفال وأيام، ثابتة في السؤال الواحد. */
export function makeLabels(groups, kidsByGroup, peopleByGroup) {
  const groupsL = {}, kidsL = {}, list = [];
  groups.forEach((g, i) => { groupsL[g.id] = 'G' + (i + 1) });
  let n = 0;
  groups.forEach(g => {
    (kidsByGroup[g.id] || []).forEach(k => {
      if (kidsL[k.id]) return;
      n += 1;
      kidsL[k.id] = '#' + n;
      list.push({label: '#' + n, name: k.name, id: k.id, uid: k.uid, gid: g.id, kind: 'child'});
    });
  });
  groups.forEach(g => {
    (peopleByGroup[g.id] || []).forEach(p => {
      if (kidsL[p.id]) return;
      n += 1;
      kidsL[p.id] = '#' + n;
      list.push({label: '#' + n, name: p.name, id: p.id, uid: p.id, gid: g.id, kind: 'member', role: p.role});
    });
  });
  return {groups: groupsL, kids: kidsL, list: list};
}

/* الحقائق اللي بتتبعت للموديل.
   الروستر كامل: كل مجموعة باسمها، ومشرفيها ومديريها بأسمائهم الحقيقية، والأطفال بعلامات.
   السجل: تفصيل للأطفال اللي عندهم حاجة (ناقص أو متأخر)، والباقي في سطر ملخص. */
export const FACTS_MAX = 9000;

/* إعدادات المجموعة: بتتحوّل لسطر قصير مقروء من مستند المجموعة نفسه.
   المفاتيح الطويلة أو الغريبة بتتخطى، عشان الحقائق تفضل محترمة الحد. */
const SET_LABELS = {
  criteria: 'معايير الشيت', bless: 'قوالب الرد', autoReply: 'الرد التلقائي', notify: 'الإشعارات',
  timezone: 'المنطقة الزمنية', grace: 'سماح التأخير', points: 'النقط', badge: 'الشارة',
  startTime: 'بداية اليوم', endTime: 'نهاية اليوم', sheetId: 'معرّف الشيت', createdAt: 'تاريخ الإنشاء'
};
export function settingsLine(raw) {
  if (!raw || typeof raw !== 'object') return '';
  // قائمة سماح صريحة: أي مفتاح مش معروف ما بيتبعتش للموديل أبدًا (أكواد، إيميلات، روابط…)
  const ALLOW = ['criteria', 'bless', 'grace', 'autoReply', 'notify', 'timezone', 'points', 'badge', 'startTime', 'endTime', 'days'];
  const bits = [];
  ALLOW.forEach(k => {
    if (!Object.prototype.hasOwnProperty.call(raw, k)) return;
    const v = raw[k];
    if (v === null || v === undefined) return;
    let txt = '';
    if (typeof v === 'string') { if (v.length > 90) return; txt = v; }
    else if (typeof v === 'number' || typeof v === 'boolean') txt = String(v);
    else if (Array.isArray(v)) {
      if (v.length > 6) return;
      txt = v.filter(x => typeof x === 'string').map(x => x.slice(0, 30)).join('، ').slice(0, 90);
    } else if (typeof v === 'object') {
      const ks = Object.keys(v);
      if (ks.length > 6) return;
      txt = ks.filter(kk => typeof v[kk] !== 'object').map(kk => kk + ': ' + String(v[kk]).slice(0, 30)).join('، ').slice(0, 130);
    } else return;
    if (!txt) return;
    bits.push((SET_LABELS[k] || k) + ': ' + txt);
  });
  return bits.slice(0, 6).join(' · ');
}

export function buildFacts({groups, kidsByGroup, peopleByGroup, rowsByDay, days, labels, truncated, caps}) {
  const lines = [];
  if (!groups.length) return '';
  const gCount = (caps && caps.groups && groups.length >= OWNER_MAX_GROUPS) ? (groups.length + '+') : String(groups.length);
  lines.push('عدد المجموعات المسجّلة عند المدير اللي بيسأل: ' + gCount + '.');
  lines.push('أسماء مجموعاته: ' + groups.map(g => '«' + g.name + '»').join('، ') + '.');
  // العدّاد بيتكتب صريح جوه سطر المجموعة، عشان سؤال «عدد المشرفين» يلاقي رقم يقراه
  // وميحتاجش الموديل يعدّ الأسماء بنفسه.
  let totSup = 0, totMan = 0, totKids = 0, anyUnloaded = false;
  groups.forEach(g => {
    const kids = kidsByGroup[g.id] || [];
    const ppl = peopleByGroup && peopleByGroup[g.id];
    const sup = [], man = [], other = [];
    // قائمة سماح: بس الأدوار المعروفة. أي دور تاني (طفل/طالب/…) ما بيتبعتش للموديل بأي اسم.
    (ppl || []).forEach(p => {
      if (!p || !p.name) return;
      if (p.role === 'supervisor') sup.push(p.name);
      else if (p.role === 'manager') man.push(p.name);
      else if (p.role === 'owner') other.push(p.name + ' (مالك)');
    });
    totKids += kids.length;
    if (ppl === undefined) anyUnloaded = true;
    else { totSup += sup.length; totMan += man.length; }
    // العدّاد المقطوع بيتكتب بعلامة + عشان ما يتقالش كرقم نهائي
    const kidsTxt = (caps && caps.kids && kids.length >= MAX_KIDS) ? (kids.length + '+') : String(kids.length);
    const supTxt = (caps && caps.people && ppl !== undefined) ? (sup.length + '+') : String(sup.length);
    const manTxt = (caps && caps.people && ppl !== undefined) ? (man.length + '+') : String(man.length);
    const counts = ['عدد الأطفال: ' + kidsTxt];
    if (ppl === undefined) counts.push('عدد المشرفين: غير محمّلين', 'عدد المديرين: غير محمّلين');
    else counts.push('عدد المشرفين: ' + supTxt, 'عدد المديرين: ' + manTxt);
    lines.push('- مجموعة «' + g.name + '» — ' + counts.join(' · ') + '.');
    const set = settingsLine(g.raw);
    if (set) lines.push('  إعدادات المجموعة: ' + set + '.');
    const bits = [];
    if (ppl === undefined) bits.push('الأعضاء: غير محمّلين');
    else bits.push('المشرفين: ' + (sup.length ? sup.join('، ') : 'مفيش'));
    if (man.length) bits.push('المديرين: ' + man.join('، '));
    if (other.length) bits.push('أعضاء تانيين: ' + other.join('، '));
    lines.push('  ' + bits.join(' · '));
    const kl = kids.map(k => labels.kids[k.id] || '').filter(Boolean);
    lines.push('  الأطفال (أسماؤهم عند المدير — استخدم العلامة زي ما هي): ' + (kl.length ? kl.join('، ') : 'مفيش'));
  });
  const capped = !!(caps && (caps.kids || caps.people || caps.groups));
  lines.push(anyUnloaded
    ? 'إجمالي مجموعاته: ' + gCount + ' · إجمالي الأطفال: ' + totKids + ' · إجمالي المشرفين والمديرين: غير محمّلين.'
    : 'إجمالي مجموعاته: ' + gCount + ' · إجمالي الأطفال: ' + totKids + ' · إجمالي المشرفين: ' + totSup + ' · إجمالي المديرين: ' + totMan + '.');
  if (capped) lines.push('تنبيه: الأرقام اللي فيها + مقصوصة عند حد القراءة — قول إن الرقم ده حد أدنى مش نهائي.');
  const dayList = (days || []).slice().sort();
  // الفترة بتتقال صريح دايمًا — مفيش إجابة صامتة عن «النهاردة» والسؤال عن شهر.
  if (dayList.length) {
    lines.push('');
    lines.push('الفترة المغطاة: من ' + dayList[0] + ' إلى ' + dayList[dayList.length - 1] + ' (' + dayList.length + ' يوم).');
  }
  if (dayList.length > 3) {
    // مدى طويل: ملخص لكل طفل بدل تفصيل يوم بيوم (والتفصيل اليومي بيتقال إنه متاح لو حده)
    lines.push('التفصيل اليومي مش معروض هنا عشان الفترة طويلة — اطلب يوم معيّن لو عايزه.');
    groups.forEach(g => {
      const kids = kidsByGroup[g.id] || [];
      if (!kids.length) { lines.push('  «' + g.name + '»: مفيش أطفال.'); return; }
      lines.push('  «' + g.name + '» ملخص الفترة:');
      kids.slice(0, 25).forEach(k => {
        let total = 0;
        const withRows = {};
        dayList.forEach(day => {
          const rows = ((rowsByDay[day] || {})[g.id] || []).filter(r => (r.childId && r.childId === k.id) || (!r.childId && k.uid && r.uid === k.uid));
          if (rows.length) { withRows[day] = rows.length; total += rows.length; }
        });
        const active = Object.keys(withRows).length;
        const missed = dayList.filter(d => !withRows[d]);
        const label = labels.kids[k.id] || '';
        lines.push('    ' + label + ': ' + total + ' تسجيل في ' + active + ' يوم من ' + dayList.length
          + (missed.length ? (' · أيام من غير تسجيل: ' + missed.length + ' · آخر يوم من غير تسجيل: ' + missed[missed.length - 1]) : ' · مفيش أيام ناقصة'));
      });
      if (kids.length > 25) lines.push('    … وفيه ' + (kids.length - 25) + ' طفل كمان مش ظاهرين في الملخص.');
    });
  } else {
  dayList.forEach(day => {
    lines.push('');
    lines.push('سجل يوم ' + day + ':');
    groups.forEach(g => {
      const kids = kidsByGroup[g.id] || [];
      const rows = (rowsByDay[day] && rowsByDay[day][g.id]) || [];
      const byChild = {};
      rows.forEach(r => {
        const k = r.childId || r.uid;
        if (!k) return;
        if (!byChild[k]) byChild[k] = {};
        // صف «مش مسجل» مش تسجيل: ما بيتحسبش في الخمسة
        if (String(r.status || '') === 'missed') return;
        byChild[k][r.prayer] = (STATUS[r.status] || r.status || 'مسجل') + (r.time ? ' ' + r.time : '');
      });
      if (!kids.length) { lines.push('  «' + g.name + '»: مفيش أطفال.'); return; }
      const detail = [], done = [], silent = [];
      kids.forEach(k => {
        const key = byChild[k.id] ? k.id : (byChild[k.uid] ? k.uid : null);
        const got = key ? byChild[key] : null;
        const label = labels.kids[k.id] || '';
        if (!got) { silent.push(label); return; }
        const have = PKEYS.filter(p => got[p]);
        const missing = PKEYS.filter(p => !got[p]);
        const late = have.filter(p => /متأخر/.test(got[p]));
        if (have.length === 5 && !late.length) { done.push(label); return; }
        detail.push('    ' + label + ' ' + have.length + '/5 — ' + have.map(p => PAR[p] + ': ' + got[p]).join(' · ')
          + (missing.length ? (' · ناقص: ' + missing.map(p => PAR[p]).join('، ')) : ''));
      });
      lines.push('  «' + g.name + '»:');
      if (detail.length) { lines.push('   محتاجين متابعة:'); lines.push(...detail); }
      const rest = [];
      if (done.length) rest.push('كمّلوا الخمسة: ' + done.join('، '));
      if (silent.length) rest.push('من غير أي تسجيل: ' + silent.join('، '));
      if (rest.length) lines.push('   ' + rest.join(' · '));
    });
    let totalRows = 0, activeKids = 0;
    groups.forEach(g => {
      const rows = (rowsByDay[day] && rowsByDay[day][g.id]) || [];
      totalRows += rows.length;
      const seen = {};
      rows.forEach(r => { const k = r.childId || r.uid; if (k) seen[k] = 1 });
      activeKids += Object.keys(seen).length;
    });
    lines.push('  الإجمالي: ' + totalRows + ' تسجيل من ' + activeKids + ' طفل.');
  });
  }
  if (truncated) lines.push('', 'ملاحظة: المدى اتقصّر عند حد القراءة — الفترة المعروضة هي من ' + (dayList[0] || '') + ' إلى ' + (dayList[dayList.length - 1] || '') + ' بس، والأيام الأقدم منها مش اتقرأت خالص (متقولش إنها من غير تسجيل).');
  const out = lines.join('\n');
  if (out.length <= FACTS_MAX) return out;
  const cut = out.slice(0, FACTS_MAX);
  const at = cut.lastIndexOf('\n');
  return (at > 200 ? cut.slice(0, at) : cut) + '\n… (الحقائق اتقصّت: الباقي مش موجود — متستنتجش إن مفيش حاجة، قول إن البيانات ناقصة)';
}

/* الأسماء مش بتطلع للموديل: بنستبدلها بعلامات في سؤال المدير وفي تاريخ الغرفة. */
export function sanitizeNames(text, kids) {
  let s = String(text || '');
  const names = (kids || []).filter(k => k.name && k.name.length > 1)
    .sort((a, b) => b.name.length - a.name.length);
  for (const k of names) {
    if (!s.includes(k.name)) continue;
    s = s.split(k.name).join(k.label);
  }
  return s;
}

/* حارس أخير: أي اسم بين «» في الرد لازم يكون اسم مجموعة حقيقية من اللي اتقروا في السؤال ده.
   لو فيه اسم مخترع، بنرجّع رسالة ثابتة بدل ما نبعت اسم مزيف. */
export const BOGUS_REPLY = 'مش هقدر أأكد الأسماء دي من بياناتك، فمش هخمّن. اسألني تاني عن مجموعاتك بالاسم.';
export function guardGroupNames(text, groups) {
  const real = {};
  (groups || []).forEach(g => { const n = String((g && g.name) || '').trim(); if (n) real[n] = 1 });
  const quoted = String(text || '').match(/«[^»]{1,60}»/g) || [];
  const bogus = quoted.filter(q => !real[q.slice(1, -1).trim()]);
  return bogus.length ? BOGUS_REPLY : String(text || '');
}

/* علامات المجموعات القديمة (G1، G2) اللي لسه في تاريخ الغرفة: بنحوّلها لكلمة محايدة
   قبل ما التاريخ يوصل للموديل، فمايشوفش علامة مش قادر يحلّها. */
export function scrubGroupLabels(text) {
  return String(text || '').replace(/\bG\d{1,2}\b/g, '«مجموعة»');
}

/* وبعد الرد بنرجّع الاسم في مكان العلامة.
   الأطفال بيرجعوا بأسمائهم. وأي علامة قديمة للمجموعات (G1، G2) — بتيجي من تاريخ الغرفة
   القديم — بترجع اسم المجموعة الحقيقي، لأن أسماء مجموعات المدير مش خاصة زي أسماء الأطفال. */
export function restoreNames(text, kids, groups) {
  let s = String(text || '');
  const map = {};
  (kids || []).forEach(k => { map[k.label] = k.name });
  s = s.replace(/#(\d{1,3})/g, (m, n) => {
    const key = '#' + Number(n);
    return map[key] ? map[key] : m;
  });
  return s;
}

/* العكس: بنستبدل أسماء الأطفال (وأسماء المجموعات لو اتبعتت) بعلاماتهم قبل ما النص
   يطلع لأي خدمة برّه (زي TTS عند جوجل). الأسماء الحقيقية بتفضل في الفقاعة اللي بتتعرض بس.
   - الأطول الأول عشان «محمد أحمد» ما يتقنّعش جزئي.
   - الاسم القصير (٣ حروف أو أقل) بيتقنّع بحدود كلمة، عشان «علي» ما تتحوّلش في «على».
     وبنسمح ببادئة واحدة (و/ف/ب/ل/ك/ال) زي «ومحمد». */
export function maskNames(text, kids, groups) {
  let s = String(text || '');
  const items = [...(kids || []), ...(groups || [])]
    .map(k => ({ nm: String(k.name || '').trim(), lb: String(k.label || '') }))
    .filter(x => x.nm.length > 1 && x.lb)
    .sort((a, b) => b.nm.length - a.nm.length);
  const AR = '\\u0621-\\u064A';
  for (const it of items) {
    if (it.nm.length <= 3) {
      // اسم قصير: لازم يكون كلمة لوحده، ببادئة واحدة أو اتنين (و/ف/ب/ل/ك/ال/لل)
      const esc = it.nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp('(?<![' + AR + '])((?:[وفبلك]|ال|لل){0,2})' + esc + '(?![' + AR + '])', 'g');
      s = s.replace(re, function (m, p1) { return p1 + it.lb });
    } else {
      s = s.split(it.nm).join(it.lb);
    }
  }
  return s;
}

/* تقرير جاهز من غير موديل: الأرقام والأسماء من البيانات نفسها. */
export function isReportRequest(text) {
  return /تقرير|ريبورت|ملخص|summary/i.test(String(text || ''));
}

const AR_STATUS = {ontime: 'في الوقت', late: 'متأخر', missed: 'مش مسجل'};

export function renderReport({scope, kind}) {
  const days = (scope.days || []).slice().sort();
  const out = [];
  const groups = scope.groups || [];
  if (!groups.length) return 'مفيش مجموعات مرتبطة بيك، فمفيش تقرير أعمله.';
  const title = (kind === 'week' || days.length > 1)
    ? ('تقرير الأسبوع ' + days[0] + ' → ' + days[days.length - 1])
    : ('تقرير يوم ' + (days[0] || ''));
  out.push(title);
  groups.forEach(g => {
    const kids = (scope.kidsByGroup && scope.kidsByGroup[g.id]) || [];
    out.push('');
    out.push('▪ ' + g.name + ' — ' + kids.length + ' طفل');
    if (!kids.length) { out.push('  مفيش أطفال في المجموعة.'); return; }
    kids.forEach(k => {
      const per = [];
      let total = 0, activeDays = 0;
      days.forEach(day => {
        const rows = ((scope.rowsByDay[day] || {})[g.id] || []).filter(r => (r.childId === k.id) || (r.uid && r.uid === k.uid));
        if (!rows.length) return;
        activeDays += 1;
        rows.forEach(r => { total += 1; per.push((PAR[r.prayer] || r.prayer) + ' ' + (r.time || '') + ' (' + (AR_STATUS[r.status] || r.status) + ')') });
      });
      if (!total) { out.push('  • ' + k.name + ': مفيش تسجيل في الفترة دي'); return; }
      if (days.length > 1) out.push('  • ' + k.name + ': ' + total + ' تسجيل في ' + activeDays + ' يوم');
      else out.push('  • ' + k.name + ': ' + total + '/5 — ' + per.join(' · '));
    });
    let rows = 0;
    const seen = {};
    days.forEach(day => {
      const rr = ((scope.rowsByDay[day] || {})[g.id] || []);
      rows += rr.length;
      rr.forEach(r => { const k = r.childId || r.uid; if (k) seen[k] = 1 });
    });
    out.push('  الإجمالي: ' + rows + ' تسجيل من ' + Object.keys(seen).length + ' طفل' + (days.length > 1 ? (' في ' + days.length + ' يوم') : '') + '.');
  });
  const text = out.join('\n');
  return text.length > 1900 ? (text.slice(0, 1900) + '\n… (التقرير طويل، اطلبه لمجموعة واحدة)') : text;
}

/* القراءة كلها: مجموعات المدير + أطفالها + سطور الأيام المطلوبة. */
export async function loadScope({db, member, today, plan, log}) {
  const groups = await scopeGroups(db, member, log);
  const kidsByGroup = {}, peopleByGroup = {};
  // بالتوازي بدل التتابع، بس بحد أقصى 6 قراءات في المرة (حد الـsubrequests)
  const lim = async (items, n, fn) => { const out = []; let i = 0; const run = async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]) } }; await Promise.all(Array.from({length: Math.min(n, items.length)}, run)); return out };
  const caps = {kids: false, people: false, groups: groups.length >= OWNER_MAX_GROUPS};
  await lim(groups, 6, async g => {
    const [kids, people] = await Promise.all([readKids(db, g.id), readPeople(db, g.id)]);
    kidsByGroup[g.id] = kids;
    // الأعضاء دايمًا: أسماءهم لازم تتنضّف من سؤال المدير ومن تاريخ الغرفة قبل أي موديل
    peopleByGroup[g.id] = people;
    if (kids.length >= MAX_KIDS) caps.kids = true;
    if (people.length >= 50) caps.people = true;
  });
  const labels = makeLabels(groups, kidsByGroup, peopleByGroup);
  let days = (plan && plan.kind === 'data' && plan.days && plan.days.length) ? plan.days : [];
  let truncated = false;
  if (groups.length * days.length > MAX_PAIRS) {
    // بناخد أكبر عدد أيام مسموح لكل مجموعة، ونقول إن المدى اتقصّر
    const perGroup = Math.max(1, Math.floor(MAX_PAIRS / Math.max(1, groups.length)));
    days = days.slice(0, perGroup);
    truncated = true;
  }
  const rowsByDay = {};
  days.forEach(day => { rowsByDay[day] = {}; });
  let rangeCut = false;
  if (days.length === 1) {
    // يوم واحد: استعلام واحد لكل مجموعة على تاريخ اليوم
    const dayGroup = groups.map(g => [days[0], g]);
    await lim(dayGroup, 6, async ([day, g]) => { rowsByDay[day][g.id] = await readDay(db, g.id, day); });
  } else if (days.length) {
    // مدى: استعلام واحد لكل مجموعة على أقدم يوم، والتقسيم بالأيام هنا
    const sorted = days.slice().sort();
    const from = sorted[0], to = sorted[sorted.length - 1]; // أقدم وأحدث يوم في المدى
    const perGroup = await lim(groups, 6, async g => await readRange(db, g.id, from, to));
    const daySet = {};
    days.forEach(d => { daySet[d] = 1; });
    let lastRead = '';
    groups.forEach((g, i) => {
      const rows = perGroup[i] || [];
      if (rows.length >= MAX_ROWS_RANGE) rangeCut = true; // الحد اتضرب: مش هنقول إن الأيام دي فاضية
      rows.forEach(r => {
        const day = String(r.date || '');
        if (day > lastRead) lastRead = day;
        if (!daySet[day]) return;
        if (!rowsByDay[day][g.id]) rowsByDay[day][g.id] = [];
        rowsByDay[day][g.id].push(r);
      });
      days.forEach(d => { if (!rowsByDay[d][g.id]) rowsByDay[d][g.id] = []; });
    });
    // لو اتقطع، بنقصّر الأيام لآخر يوم اتقرا فعلاً، فمفيش يوم بنقول عليه «مفيش تسجيل» وهو ما اتقراش
    if (rangeCut && lastRead) days = days.filter(d => d <= lastRead);
  }
  if (rangeCut) truncated = true;
  const facts = buildFacts({groups, kidsByGroup, peopleByGroup, rowsByDay, days, labels, truncated, caps});
  const reads = groups.map(g => ({
    path: 'groups/' + g.id,
    kids: (kidsByGroup[g.id] || []).length,
    people: (peopleByGroup[g.id] || []).length,
    rows: days.reduce((n, d) => n + (((rowsByDay[d] || {})[g.id] || []).length), 0)
  }));
  return {groups, kids: labels.list, labels, days, rowsByDay, kidsByGroup, peopleByGroup, facts, reads, truncated};
}

/* سؤال أسماء: «اسمائهم»، «اسمه ايه»، «قولي أسماء المشرفين» — ده بيتجاوب من السجل عندنا
   على طول، مش من الموديل: الموديل بياخد علامات بدل أسماء الأطفال (قرار خصوصية)، فلو سألناه
   عن الأسماء هيقول «مش عندي» وهو صادق. الرد هنا بيتكوّن من بيانات التطبيق نفسها للمدير صاحبها. */
export function isNamesQuestion(text) {
  const t = normAr(text);
  if (!t) return false;
  if (!/اسم|اسماء|اسامي/.test(t)) return false;
  // أسئلة المواقيت والتقارير والتصدير مالهاش علاقة بالأسماء
  if (/(مواعيد|ميعاد|وقت)\s*(ال)?(صلاه|صلوات)|(ال)?اذان/.test(t)) return false;
  if (/(تقرير|ملف|فايل|بي\s*دي\s*اف|pdf|اكسل|excel|csv)/i.test(t)) return false;
  return true;
}

/* أسماء الأطفال والمشرفين والمديرين من نطاق المدير نفسه.
   الأسماء هنا حقيقية لأن الرد بيروح للمدير اللي عنده الأسماء أصلاً، ومش بيعدّي على موديل. */
export function renderNames({scope}) {
  const groups = (scope && scope.groups) || [];
  if (!groups.length) return 'مفيش مجموعات مرتبطة بحسابك، فمفيش أسماء أرد منها.';
  const out = [];
  groups.forEach(g => {
    const kids = ((scope.kidsByGroup || {})[g.id] || []).map(k => String((k && k.name) || '').trim()).filter(Boolean);
    const ppl = (scope.peopleByGroup || {})[g.id] || [];
    const pick = role => ppl.filter(p => p && p.role === role && p.name).map(p => String(p.name).trim());
    const sup = pick('supervisor'), man = pick('manager'), own = pick('owner');
    const bits = [];
    bits.push('الأطفال: ' + (kids.length ? kids.join('، ') : 'مفيش'));
    bits.push('المشرفين: ' + (sup.length ? sup.join('، ') : 'مفيش'));
    if (man.length) bits.push('المديرين: ' + man.join('، '));
    if (own.length) bits.push('المالك: ' + own.join('، '));
    out.push('مجموعة «' + g.name + '» — ' + bits.join(' · ') + '.');
  });
  if (scope && scope.truncated) out.push('الأسماء معروضة لحد حد القراءة، فيه أسماء تانية مش ظاهرة هنا.');
  return out.join('\n');
}

/* طلب ملف: «هات سجل اليوم في ملف بي دي اف» — ده طلب قراءة/تصدير، مش سؤال للموديل. */
export function isExportRequest(text) {
  const t = normAr(text);
  if (!t) return false;
  const fileWord = /(ملف|فايل|بي\s*دي\s*اف|pdf|اكسل|excel|csv|شيت)/i.test(t);
  const recWord = /(سجل|تقرير|بيان|كشف)/.test(t);
  const verb = /(هات|عاوز|عايز|ابعت|نزل|حمل|حمّل|اعمل|عمل|طلع|صدّر|صدر|شارك|جهّز|جهز|اكتب|اعرض|عرض|وريني|ورّيني|تنزيل|تحميل|download|export)/i.test(t);
  // «سجل اليوم» / «سجل الأسبوع» / «تقرير الشهر» من غير كلمة «ملف» = طلب تصدير برضه
  const period = /(اليوم|النهارده|النهاردة|امبارح|امس|الاسبوع|اسبوع|الشهر|شهر|السنه|السنة|فات|الماضي|السابق)/.test(t);
  if (fileWord) return verb || recWord;
  // سؤال زي «مين سجل النهاردة» أو «كام سجل» مش طلب ملف: ده سؤال بيتجاوب في الشات
  const askWord = /(^|\s)(مين|كام|كم|هل|ايه|إيه|ليه|ليش|ازاي|إزاي|امتى|متى)(\s|$)/.test(t);
  if (askWord && !verb) return false;
  // «تقرير» لوحدها (من غير فعل ومن غير كلمة ملف) بتفضل تقرير في الشات زي ما كانت
  const onlyReport = /تقرير|ريبورت|ملخص|summary/i.test(t) && !/(سجل|كشف|بيان)/.test(t);
  if (onlyReport && !verb && !fileWord) return false;
  return recWord && (verb || period);
}

/* متابعة طلب ملف: «فين الملف»، «الملف كما هو»، «ملف فاضي» — دي بتتعامل زي طلب التصدير
   عشان الموديل ما يتكلمش عن ملفات هو مش شايفها. */
export function isExportFollowUp(text) {
  const t = normAr(text);
  if (!t) return false;
  if (!/(ملف|فايل|بي\s*دي\s*اف|pdf)/i.test(t)) return false;
  return /(فاضي|فين|وصل|مش\s*لاقي|كما\s*هو|تاني|ابعته|هو\s*فين)/i.test(t);
}

/* حمولة التصدير: نفس القراءة المحصورة، بس بشكل جاهز للعرض في ملف.
   الأسماء هنا أسماء حقيقية لأن الملف للمدير نفسه (مش للموديل). */
export async function buildExport({db, member, today, plan}) {
  const scope = await loadScope({db:db, member:member, today:today, plan:plan});
  const days = (scope.days || []).slice().sort();
  const groups = (scope.groups || []).map(g => {
    const kids = (scope.kidsByGroup || {})[g.id] || [];
    const people = (scope.peopleByGroup || {})[g.id] || [];
    const sup = people.filter(p => p.role === 'supervisor');
    const man = people.filter(p => p.role === 'manager');
    const rows = [];
    let groupTotal = 0, groupKids = 0;
    kids.forEach(k => {
      const per = {};
      let total = 0;
      days.forEach(day => {
        const dayRows = (((scope.rowsByDay || {})[day] || {})[g.id] || [])
          .filter(r => (r.childId && r.childId === k.id) || (!r.childId && k.uid && r.uid === k.uid));
        const cells = {};
        dayRows.forEach(r => { if (String(r.status || '') === 'missed') return; cells[r.prayer] = {status: String(r.status || ''), time: String(r.time || '')}; total += 1; });
        per[day] = cells;
      });
      if (total) groupKids += 1;
      groupTotal += total;
      rows.push({name: String(k.name || ''), total: total, perDay: per});
    });
    return {
      name: String(g.name || ''),
      counts: {kids: kids.length, supervisors: sup.length, managers: man.length},
      supervisors: sup.map(p => String(p.name || '')),
      managers: man.map(p => String(p.name || '')),
      kids: rows,
      total: groupTotal,
      activeKids: groupKids
    };
  });
  return {
    kind: days.length > 1 ? 'range' : 'day',
    from: days[0] || today,
    to: days[days.length - 1] || today,
    days: days,
    prayers: PKEYS.slice(),
    groups: groups,
    totals: {
      groups: groups.length,
      kids: groups.reduce((n, g) => n + g.counts.kids, 0),
      supervisors: groups.reduce((n, g) => n + g.counts.supervisors, 0),
      managers: groups.reduce((n, g) => n + g.counts.managers, 0),
      rows: groups.reduce((n, g) => n + g.total, 0)
    }
  };
}

/* أسئلة السجل: إيه اللي اتبعت أو اتغير، لمين، وامتى. */
export function isAuditQuestion(text) {
  return /ايه\s+اللي\s+اتبعت|إيه\s+اللي\s+اتبعت|اتبعت\s+ايه|اتبعت\s+إيه|السجل|اللوج|آخر\s+تعديل|اخر\s+تعديل|عملت\s+ايه|عملت\s+إيه/i.test(String(text || ''));
}

export async function readAudit(db, uid) {
  const q = await db.collection('monitorSettingsLog/' + uid + '/items').orderBy('at', 'desc').limit(10).get();
  const out = [];
  eachDoc(q, d => out.push(Object.assign({}, d.data() || {}, {id: d.id})));
  return out;
}

export function renderAudit(items) {
  if (!items || !items.length) return 'مفيش إجراءات مسجلة من الغرفة لحد دلوقتي (تعديلات وإشعارات). لو قصدك سجل تسجيل الصلوات، قول «سجل اليوم» وأنا أعمله ملف.';
  const lines = ['آخر اللي اتعمل من الغرفة:'];
  items.forEach(it => {
    const when = new Date(Number(it.at || 0)).toLocaleString('ar-EG', {timeZone: 'Africa/Cairo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false});
    const g = it.groupName ? ('«' + it.groupName + '»') : '';
    if (it.kind === 'notify') {
      const who = it.scope === 'group' ? ('كل أعضاء ' + g) : ((it.targets || []).map(t => t.name).join('، ') + ' في ' + g);
      lines.push('• ' + when + ' — إشعار لـ ' + who + ': «' + String(it.text || '').slice(0, 80) + '»');
    } else if (it.kind === 'templates') {
      lines.push('• ' + when + ' — قوالب الأذان في ' + g + ' (' + (it.prayers || []).length + ' صلاة)');
    } else if (it.kind === 'bless') {
      lines.push('• ' + when + ' — الرد التلقائي في ' + g + ': ' + (it.blessOn ? 'شغال' : 'مقفول'));
    } else {
      lines.push('• ' + when + ' — معايير الشيت في ' + g);
    }
  });
  return lines.join('\n').slice(0, 1500);
}
