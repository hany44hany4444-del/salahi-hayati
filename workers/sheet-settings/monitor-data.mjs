/* بيانات التطبيق للمراقب (v265).
   المراقب بيقرا من Firestore بمفتاح الخدمة بقراءة ضيقة: أطفال المجموعات اللي المدير مسؤول عنها
   وسطور السجل بتاعة اليوم/الأيام المطلوبة بس، وحقول محددة بس (من غير audio ولا text).
   الأسماء بتفضل هنا: الموديل بيشوف علامات (#1، #2)، وبعد الرد بنرجّع الأسماء في مكانها.
   كل قراءة محصورة في groupIds بتاعة المدير اللي سأل. */

export const MAX_GROUPS = 5;
export const OWNER_MAX_GROUPS = 20;
export const MAX_KIDS = 60;
export const MAX_ROWS = 400;
export const MAX_PAIRS = 12;

const PKEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const PAR = {fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء'};
const STATUS = {ontime: 'في الوقت', late: 'متأخر', missed: 'مش مسجل'};
const GID = /^[A-Za-z0-9_-]{1,64}$/;

// الأيام: 'YYYY-MM-DD' بتوقيت القاهرة — نفس مفتاح التطبيق
export function shiftDay(day, n) {
  const ms = Date.parse(String(day) + 'T12:00:00Z') + Number(n) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

/* إيه اللي السؤال محتاجه: بيانات ولا لأ، وأنهي أيام. */
export function planQuestion(text, today) {
  const t = String(text || '');
  const days = [];
  const want = /سجل|سجّل|صلى|صلّى|صلي|صلوات|صلاة|مين|مين|كام|عدد|ترتيب|تقرير|غياب|ما\s*سجلش|مسجلش|مجموع|أطفال|اطفال|شاطر|أحسن|احسن|التزام/i.test(t);
  if (!want) return {kind: 'none', days: []};
  const explicit = t.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (explicit) {
    days.push(explicit[0]);
  } else if (/امبارح|أمس|امس/.test(t)) {
    days.push(shiftDay(today, -1));
  } else if (/الأسبوع|الاسبوع|أسبوع|اسبوع/.test(t)) {
    for (let i = 0; i < 7; i++) days.push(shiftDay(today, -i));
  } else {
    days.push(today);
  }
  const wantMembers = /مين\s+في|الأعضاء|اعضاء|أعضاء|المشرفين|المشرفات|المنضمين|الفريق|كام\s+مشرف|عدد\s+الأطفال/i.test(t);
  return {kind: 'data', days: days, wantMembers: wantMembers};
}

/* المجموعات المسموحة للسؤال ده بس. */
export async function scopeGroups(db, member, log) {
  const role = String((member && member.role) || '');
  const out = [];
  if (role === 'owner') {
    // المالك بيشوف كل مجموعاته (لحد ٢٠) — بقراءة صفحة ورا صفحة
    let cursor = null;
    const seen = {};
    for (let page = 0; page < 4 && out.length < OWNER_MAX_GROUPS; page++) {
      let q = db.collection('groups').orderBy('__name__').limit(MAX_GROUPS);
      if (cursor) q = q.startAfter(cursor);
      const snap = await q.get();
      let n = 0;
      snap.forEach(d => {
        n += 1;
        cursor = d.id;
        if (seen[d.id]) return;
        seen[d.id] = 1;
        if (out.length < OWNER_MAX_GROUPS) out.push({id: d.id, name: String((d.data() || {}).name || '')});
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
    out.push({id: gid, name: String((d.data() || {}).name || '')});
  }
  return out;
}

/* أطفال المجموعة: الاسم والحساب بس. */
export async function readKids(db, gid) {
  const q = await db.collection('groups/' + gid + '/children').select('name', 'uid').limit(MAX_KIDS).get();
  const out = [];
  q.forEach(d => {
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
  q.forEach(d => {
    const v = d.data() || {};
    out.push({
      gid: gid, date: day,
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
  q.forEach(d => {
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

/* الحقائق اللي بتتبعت للموديل: من غير أي اسم. */
export function buildFacts({groups, kidsByGroup, peopleByGroup, rowsByDay, days, labels, truncated}) {
  const lines = [];
  if (!groups.length) return 'مفيش مجموعات مرتبطة بالمدير ده.';
  lines.push('المجموعات المسموحة للمدير اللي بيسأل (' + groups.length + '):');
  groups.forEach(g => {
    const n = (kidsByGroup[g.id] || []).length;
    lines.push('- مجموعة ' + labels.groups[g.id] + ' «' + g.name + '» — عدد الأطفال: ' + n);
    const ppl = (peopleByGroup && peopleByGroup[g.id]) || [];
    if (ppl.length) {
      const byRole = {};
      ppl.forEach(p => {
        const r = p.role === 'manager' ? 'مدير' : (p.role === 'supervisor' ? 'مشرف' : (p.role === 'child' ? 'طفل' : 'عضو'));
        if (!byRole[r]) byRole[r] = [];
        byRole[r].push(labels.kids[p.id] || '');
      });
      lines.push('  الأعضاء: ' + Object.keys(byRole).map(r => r + ' ' + byRole[r].filter(Boolean).join('، ')).join(' · '));
    }
  });
  lines.push('الأطفال بعلامات: ' + labels.list.map(k => k.label).join('، ') + ' (الاسم عند المدير، متكتبش أسماء).');
  const dayList = (days || []).slice().sort();
  dayList.forEach(day => {
    lines.push('');
    lines.push('سجل يوم ' + day + ':');
    let any = false;
    groups.forEach(g => {
      const kids = kidsByGroup[g.id] || [];
      if (!kids.length) return;
      const rows = (rowsByDay[day] && rowsByDay[day][g.id]) || [];
      const byChild = {};
      rows.forEach(r => {
        const k = r.childId || r.uid;
        if (!k) return;
        if (!byChild[k]) byChild[k] = {};
        byChild[k][r.prayer] = (STATUS[r.status] || r.status || 'مسجل') + (r.time ? ' ' + r.time : '');
      });
      const parts = [];
      kids.forEach(k => {
        const key = byChild[k.id] ? k.id : (byChild[k.uid] ? k.uid : null);
        const got = key ? byChild[key] : null;
        const cells = PKEYS.map(p => PAR[p] + ': ' + (got && got[p] ? got[p] : 'مفيش')).join(' · ');
        const done = PKEYS.filter(p => got && got[p]).length;
        parts.push('  ' + labels.kids[k.id] + ' (مجموعة ' + labels.groups[g.id] + ') ' + done + '/5 — ' + cells);
        any = true;
      });
      if (!kids.length) parts.push('  (مفيش أطفال في مجموعة ' + labels.groups[g.id] + ')');
      lines.push(...parts);
    });
    if (!any) lines.push('  (مفيش أي تسجيل في اليوم ده)');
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
  if (truncated) lines.push('', 'ملاحظة: المدى اتقصّر — البيانات المعروضة لأيام: ' + dayList.join('، ') + ' بس (حد الاستعلامات).');
  return lines.join('\n').slice(0, 5600);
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

/* وبعد الرد بنرجّع الاسم في مكان العلامة. */
export function restoreNames(text, kids) {
  let s = String(text || '');
  const map = {};
  (kids || []).forEach(k => { map[k.label] = k.name });
  s = s.replace(/#(\d{1,3})/g, (m, n) => {
    const key = '#' + Number(n);
    return map[key] ? map[key] : m;
  });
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
  for (const g of groups) {
    kidsByGroup[g.id] = await readKids(db, g.id);
    // بنقرا الأعضاء دايمًا: أسماءهم لازم تتنضّف من سؤال المدير ومن تاريخ الغرفة قبل أي موديل
    peopleByGroup[g.id] = await readPeople(db, g.id);
  }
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
  for (const day of days) {
    rowsByDay[day] = {};
    for (const g of groups) rowsByDay[day][g.id] = await readDay(db, g.id, day);
  }
  const facts = buildFacts({groups, kidsByGroup, peopleByGroup, rowsByDay, days, labels, truncated});
  return {groups, kids: labels.list, labels, days, rowsByDay, kidsByGroup, facts};
}

/* أسئلة السجل: إيه اللي اتبعت أو اتغير، لمين، وامتى. */
export function isAuditQuestion(text) {
  return /ايه\s+اللي\s+اتبعت|إيه\s+اللي\s+اتبعت|اتبعت\s+ايه|اتبعت\s+إيه|السجل|اللوج|آخر\s+تعديل|اخر\s+تعديل|عملت\s+ايه|عملت\s+إيه/i.test(String(text || ''));
}

export async function readAudit(db, uid) {
  const q = await db.collection('monitorSettingsLog/' + uid + '/items').orderBy('at', 'desc').limit(10).get();
  const out = [];
  q.forEach(d => out.push(Object.assign({id: d.id}, d.data() || {})));
  return out;
}

export function renderAudit(items) {
  if (!items || !items.length) return 'مفيش أي تعديل أو إرسال مسجل من هنا لسه.';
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
