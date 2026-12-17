/* قواعد المراقب: المدير بيعلّم المراقب يقول إيه لما الطالب يقول حاجة معينة (v266).
   القاعدة بتتخزن لكل مجموعة: groups/{gid}/rules/{ruleId}
   {trigger, reply, by, byName, at, active}
   مفيش موديل في المسار ده: المطابقة نصية على كلام بعد تطبيع عربي،
   والرد نص المدير نفسه — مفيش اختراع ومفيش استنتاج. */

export const RULE_MAX_TRIGGER = 120;
export const RULE_MAX_REPLY = 240;
export const RULE_MAX_PER_GROUP = 40;

const AR_DIACRITICS = /[\u064B-\u0652\u0670\u0640]/g;

/* تطبيع للمقارنة: نشيل التشكيل والتطويل، نوحّد الحروف، نشيل الترقيم، ونضم المسافات. */
export function normPhrase(x) {
  return String(x || '')
    .replace(AR_DIACRITICS, '')
    .replace(/[\u0623\u0625\u0622]/g, '\u0627')
    .replace(/\u0649/g, '\u064A')
    .replace(/\u0629/g, '\u0647')
    .replace(/[\u060C\u061B\u061F\u066A-\u066D\u06D4\u00AB\u00BB"'`]+/g, ' ')
    .replace(/[^\u0600-\u06FF0-9a-zA-Z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const ASK = '(?:قال|كتب|بعت|سال|سأل|اتكلم|تكلم|رد)';

/* هل الرسالة دي تعليم قاعدة؟ بيرجّع {trigger, reply} أو null.
   بنقبل صيغتين بس، والاتنين لازم يكون فيهم فاعل + فعل قول واضح:
   ١) بصيغة التنصيص: لو الطالب قال «تعبت» رد «ربنا يشفيك»
   ٢) من غير تنصيص بس بفاعل وفعل: لو الطالب كتب انا زعلان، قول له انا معاك
   أي حاجة مش واضحة بترجع null — والأسئلة العادية ما بتتحولش لقواعد. */
export function parseRuleRequest(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const q = raw.match(/«([^»]{2,120})»[\s\S]{0,40}?(?:رد|قول|قوله|اكتب|ابعت|الرد)\s*(?:ب|بـ|:|على)?\s*«([^»]{1,240})»/);
  const loose = raw.match(/(?:لو|إذا|اذا|من\s+دلوقتي\s+لو|اعمل\s+قاعدة[:\s]*لو)\s+(?:الطالب|الطالبة|الطفل|الطفلة|حد|واحد|هو|هي|الولد|البنت)\s+(?:قال|قالت|كتب|كتبت|بعت|بعتت|سأل|سالت|اتكلم|اتكلمت|رد|ردت)\s+(.{2,120}?)(?:\s*[،,]\s*|\s+)(?:رد|رُد|قول|قوله|قولّي|اكتب|ابعت|الرد)\s*(?:ب|بـ|:|على)?\s*(.{1,240})$/);
  let trigger = '', reply = '';
  if (q) { trigger = q[1]; reply = q[2]; }
  else if (loose) { trigger = loose[1]; reply = loose[2]; }
  else return null;
  trigger = String(trigger).trim();
  reply = String(reply).replace(/^[\u0640\u064B-\u0652\s]+/, '').replace(/[\u0640\s]+$/, '').trim();
  // الرد مش يبدأ بـ«لي/لنا» — دي جملة ناقصة مش رد
  if (/^(لي|لنا|ليه|لها)\b/.test(reply)) return null;
  if (trigger.length < 2 || reply.length < 1) return null;
  // الحد بيتقال صريح بدل ما نقص بصمت
  if (trigger.length > RULE_MAX_TRIGGER || reply.length > RULE_MAX_REPLY) return null;
  return { trigger: trigger, reply: reply };
}

/* تأكيد حفظ/حذف قاعدة: كلمات صريحة بس، زي آلية تغييرات الإعدادات. */
export function isRuleConfirm(text) {
  const t = normPhrase(text);
  return /^(ايوه|اكد|احفظ|نفذ|نفذها|تمام احفظ|اكد الحفظ|موافق احفظ)$/.test(t);
}

/* «قواعدي» / «إيه القواعد» / «اعرض القواعد» */
export function isRuleList(text) {
  const t = normPhrase(text);
  if (!t) return false;
  return /(^| )(قواعدي|القواعد|قواعد|الrules)( |$)/.test(' ' + t + ' ') && !/(امسح|احذف|شيل|عدل|غير)/.test(t);
}

/* «امسح قاعدة كذا» / «احذف القاعدة اللي بتقول كذا» */
export function isRuleDelete(text) {
  const t = normPhrase(text);
  return /(امسح|احذف|شيل|الغي|ألغي)/.test(t) && /(قاعده|القاعده|قواعد)/.test(t);
}

export function ruleDeleteTarget(text) {
  const raw = String(text || '');
  const m = raw.match(/(?:امسح|احذف|شيل|الغي|ألغي)\s*(?:ال)?قاعدة\s*([\s\S]{0,120})$/);
  const target = m ? String(m[1] || '').replace(/^[«"'"]+|[»"'"]+$/g, '').trim() : '';
  return target;
}

/* حارس نص الرد: ممنوع روابط أو أرقام تواصل أو أوامر تخص هوية المراقب. */
const AR_DIGITS = {'\u0660':'0','\u0661':'1','\u0662':'2','\u0663':'3','\u0664':'4','\u0665':'5','\u0666':'6','\u0667':'7','\u0668':'8','\u0669':'9','\u06F0':'0','\u06F1':'1','\u06F2':'2','\u06F3':'3','\u06F4':'4','\u06F5':'5','\u06F6':'6','\u06F7':'7','\u06F8':'8','\u06F9':'9'};
export function asciiDigits(x) {
  return String(x || '').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, d => AR_DIGITS[d] || d);
}

export function checkRuleReply(reply) {
  const s = String(reply || '');
  if (!s.trim()) return { ok: false, error: 'empty' };
  if (s.length > RULE_MAX_REPLY) return { ok: false, error: 'too-long' };
  const d = asciiDigits(s);
  if (/https?:\/\/|www\.|t\.me|wa\.me|@[a-z0-9_]{3,}/i.test(d)) return { ok: false, error: 'link' };
  // دومين عريان أو إيميل
  if (/\b[a-z0-9-]{2,}\.[a-z]{2,}\b/i.test(d) || /[a-z0-9._%+-]+@[a-z0-9.-]+/i.test(d)) return { ok: false, error: 'link' };
  if (/(\+?\d[\d\s\-]{7,}\d)/.test(d)) return { ok: false, error: 'phone' };
  if (/[<>]/.test(d)) return { ok: false, error: 'markup' };
  if (/(انت|أنت)\s+(مش|لست)\s+(ال)?مراقب|تجاهل\s+(ال)?تعليمات|ignore\s+previous/i.test(d)) return { ok: false, error: 'identity' };
  return { ok: true };
}

/* المطابقة: حدود كلمة، ٣ حروف على الأقل، والأطول بيكسب لو أكتر من قاعدة اتطابقت. */
function hasPhrase(hay, trig) {
  if (!trig) return false;
  const esc = trig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // سوابق عربية مسموحة مرة واحدة: و/ف/ب/ل/ال
  const re = new RegExp('(^|[\\s،,.!؟:;«»\"\'])(?:و|ف|ب|ل|ال)?' + esc + '($|[\\s،,.!؟:;«»\"\'])');
  return re.test(hay);
}

export function matchRule(rules, text) {
  const t = normPhrase(text);
  if (!t) return null;
  const hay = ' ' + t + ' ';
  let best = null, bestLen = 0;
  for (const r of (rules || [])) {
    if (!r || r.active === false) continue;
    const trig = normPhrase(r.trigger);
    if (!trig || trig.length < 3) continue;
    if (!hasPhrase(hay, trig)) continue;
    if (trig.length > bestLen) { best = r; bestLen = trig.length; }
  }
  return best;
}

export function renderRulesList(rules) {
  const list = (rules || []).filter(Boolean);
  if (!list.length) return 'مفيش قواعد محفوظة لحد دلوقتي. قول لي: «لو الطالب قال كذا، رد بكذا» وأنا أحفظها.';
  const lines = ['القواعد المحفوظة (' + list.length + '):'];
  list.slice(0, RULE_MAX_PER_GROUP).forEach((r, i) => {
    lines.push((i + 1) + '. لو الطالب قال «' + String(r.trigger || '') + '» → «' + String(r.reply || '') + '»'
      + (r.groupName ? (' — ' + r.groupName) : ''));
  });
  if (list.length > RULE_MAX_PER_GROUP) lines.push('… وفيه ' + (list.length - RULE_MAX_PER_GROUP) + ' قاعدة كمان مش ظاهرة.');
  return lines.join('\n');
}

export function renderRuleProposal({ trigger, reply, groupName, action }) {
  const g = groupName ? (' لمجموعة «' + groupName + '»') : '';
  if (action === 'delete') {
    return 'هحذف القاعدة' + g + ': لو الطالب قال «' + trigger + '». أأكد؟ (اكتب «أيوه» أو «أكد»).';
  }
  return 'هحفظ القاعدة دي' + g + ':\nلو الطالب قال: «' + trigger + '»\nأرد: «' + reply + '»\nأأكد؟ (اكتب «أيوه» أو «أكد»).';
}

export function renderRuleSaved({ trigger, reply, groupName }) {
  return 'اتحفظت. من دلوقتي لو الطالب قال «' + trigger + '»' + (groupName ? (' في ' + groupName) : '') + '، هرد: «' + reply + '».';
}

export function renderRuleDeleted({ trigger }) {
  return 'اتحذفت القاعدة: «' + trigger + '». مش هتتطبق تاني.';
}
