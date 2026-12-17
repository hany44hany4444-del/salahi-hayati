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
   الصيغ المدعومة:
   «لو الطالب قال كذا، رد بكذا» · «لو الطالب كتب كذا قول كذا» · «من دلوقتي لو حد قال كذا رد بكذا»
   «اعمل قاعدة: لو كذا → كذا» · «لو كذا، قوله كذا» */
export function parseRuleRequest(text) {
  const raw = String(text || '');
  if (!raw.trim()) return null;
  // ممنوع تتحول أسئلة البيانات لتخمين قاعدة
  const t = normPhrase(raw);
  if (!/(^| )(لو|اذا|اعمل قاعده|قاعده جديده|من دلوقتي لو)/.test(' ' + t + ' ')) return null;
  const m = raw.match(new RegExp(
    '(?:لو|إذا|اذا|من\\s+دلوقتي\\s+لو|اعمل\\s+قاعدة[:\\s]*لو)\\s*([\\s\\S]{2,160}?)\\s*(?:[،,]|\\s)\\s*(?:رد|رُد|قول|قوله|قولّي|اكتب|ابعت|الرد)\\s*(?:ب|بـ|:|على)?\\s*([\\s\\S]{1,240})$'
  ));
  if (!m) return null;
  let trigger = String(m[1] || '').trim();
  let reply = String(m[2] || '').trim();
  // «الطالب قال …» / «الطفل كتب …» مش جزء من الشرط نفسه
  trigger = trigger.replace(new RegExp('^(?:الطالب|الطفل|الطالبه|الطفله|حد|واحد|هو|هي|الولد|البنت)\\s+' + ASK + '\\s+', ''), '').trim();
  trigger = trigger.replace(/^(?:ان|إن|انه|إنه)\s+/, '').trim();
  trigger = trigger.replace(/^[«"'"]+|[»"'"]+$/g, '').trim();
  reply = reply.replace(/^[«"'"]+|[»"'"]+$/g, '').replace(/^[\u0640\u064B-\u0652\s]+/, '').trim();
  if (trigger.length < 2 || reply.length < 1) return null;
  if (trigger.length > RULE_MAX_TRIGGER) trigger = trigger.slice(0, RULE_MAX_TRIGGER);
  if (reply.length > RULE_MAX_REPLY) reply = reply.slice(0, RULE_MAX_REPLY);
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
export function checkRuleReply(reply) {
  const s = String(reply || '');
  if (!s.trim()) return { ok: false, error: 'empty' };
  if (s.length > RULE_MAX_REPLY) return { ok: false, error: 'too-long' };
  if (/https?:\/\/|www\.|t\.me|wa\.me|@[a-z0-9_]{3,}/i.test(s)) return { ok: false, error: 'link' };
  if (/(\+?\d[\d\s\-]{7,}\d)/.test(s)) return { ok: false, error: 'phone' };
  if (/(انت|أنت)\s+(مش|لست)\s+(ال)?مراقب|تجاهل\s+(ال)?تعليمات|ignore\s+previous/i.test(s)) return { ok: false, error: 'identity' };
  return { ok: true };
}

/* المطابقة: أول قاعدة مفعّلة شرطها موجود في الكلام. */
export function matchRule(rules, text) {
  const t = normPhrase(text);
  if (!t) return null;
  for (const r of (rules || [])) {
    if (!r || r.active === false) continue;
    const trig = normPhrase(r.trigger);
    if (!trig || trig.length < 2) continue;
    if (t.includes(trig)) return r;
  }
  return null;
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
