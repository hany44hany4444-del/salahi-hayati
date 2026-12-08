/**
 * «صلاتي حياتي» — باك إند Google Apps Script
 * شيت + درايف + غرف، كله على نفس الحساب، ببلاش.
 *
 * أول مرة: شغّل setup() مرة واحدة، بعدها Deploy > New deployment > Web app
 * (Execute as: Me، Who has access: Anyone). هات اللينك وابعته للمشرف.
 */

var SS_KEY = 'SS_ID';
var FOLDER_KEY = 'AUDIO_FOLDER_ID';
var TOKENS_KEY = 'CHILD_TOKENS';
var PRAYERS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
var PRAYER_AR = {fajr: 'الفجر', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء'};
var TZ = 'Africa/Cairo';

var LOG_HEAD = ['التاريخ', 'الوقت', 'الاسم', 'الصلاة', 'الحالة', 'وقت الأذان', 'رابط الصوت'];

/* ============ الواجهة ============ */
function doGet() {
  return HtmlService.createHtmlOutputFromFile('app')
    .setTitle('صلاتي حياتي')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* ============ التهيئة ============ */
function setup() {
  var ss = getSS_();
  Logger.log('الشيت: ' + ss.getUrl());
  return ss.getUrl();
}

function getSS_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty(SS_KEY);
  var ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('صلاتي حياتي — سجل الصلوات');
    props.setProperty(SS_KEY, ss.getId());
    initSheets_(ss);
  }
  return ss;
}

function initSheets_(ss) {
  var want = {
    'المجموعات': ['id', 'الاسم', 'تاريخ الإنشاء'],
    'الأطفال': ['id', 'groupId', 'الاسم', 'الكود', 'مستخدم', 'تاريخ الإنشاء', 'آخر تسجيل'],
    'المشرفون': ['id', 'groupId', 'الاسم', 'الكود', 'مستخدم', 'تاريخ الإنشاء'],
    'الغرفة': ['id', 'groupId', 'التاريخ', 'الوقت', 'الاسم', 'الرسالة', 'محذوفة'],
    'الإعدادات': ['المفتاح', 'القيمة']
  };
  Object.keys(want).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) {
      sh = ss.insertSheet(name);
      sh.appendRow(want[name]);
      sh.getRange(1, 1, 1, want[name].length).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  });
  var def = ss.getSheetByName('Sheet1');
  if (def && ss.getSheets().length > 5) ss.deleteSheet(def);

  var st = ss.getSheetByName('الإعدادات');
  if (st.getLastRow() < 2) {
    st.appendRow(['PIN', '1234']);
    st.appendRow(['CITY', 'القاهرة']);
    st.appendRow(['COUNTRY', 'Egypt']);
    st.appendRow(['METHOD', '5']);
  }
}

function sheet_(name) { return getSS_().getSheetByName(name); }

function setting_(key, fallback) {
  var rows = sheet_('الإعدادات').getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() === key) return String(rows[i][1]).trim();
  }
  return fallback;
}

/* ============ الأدوات ============ */
function todayKey_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function nowHM_() { return Utilities.formatDate(new Date(), TZ, 'HH:mm'); }

function hasLink_(txt) {
  return /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|me|ly|co|app|info|xyz)\b|t\.me|wa\.me|@[a-z0-9_]{3,})/i.test(txt);
}

function tabName_(name) {
  var base = String(name).replace(/[\[\]\*\?\/\\:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 28) || 'مجموعة';
  var ss = getSS_(), candidate = base, n = 2;
  while (ss.getSheetByName(candidate)) { candidate = base.slice(0, 25) + ' ' + n; n++; }
  return candidate;
}

function groupTab_(groupId) {
  var ss = getSS_();
  var rows = sheet_('المجموعات').getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(groupId)) continue;
    var name = String(rows[i][1]);
    var tab = ss.getSheetByName(name);
    if (!tab) {
      var actual = tabName_(name);
      tab = ss.insertSheet(actual);
      tab.appendRow(LOG_HEAD);
      tab.getRange(1, 1, 1, LOG_HEAD.length).setFontWeight('bold');
      tab.setFrozenRows(1);
      sheet_('المجموعات').getRange(i + 1, 2).setValue(actual);
    }
    return tab;
  }
  return null;
}

function groupById_(groupId) {
  var rows = sheet_('المجموعات').getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(groupId)) return {id: String(rows[i][0]), name: String(rows[i][1]), row: i + 1};
  }
  return null;
}

/* أوقات الصلاة من Aladhan (مجاني، بدون مفتاح) مع تخزين مؤقت */
function prayerTimes_() {
  var cache = CacheService.getScriptCache();
  var key = 'times_' + todayKey_() + '_' + setting_('CITY', 'القاهرة');
  var hit = cache.get(key);
  if (hit) return JSON.parse(hit);

  var city = encodeURIComponent(setting_('CITY', 'القاهرة'));
  var country = encodeURIComponent(setting_('COUNTRY', 'Egypt'));
  var method = encodeURIComponent(setting_('METHOD', '5'));
  var url = 'https://api.aladhan.com/v1/timingsByCity?city=' + city + '&country=' + country + '&method=' + method;

  var times = null;
  try {
    var res = UrlFetchApp.fetch(url, {muteHttpExceptions: true});
    var data = JSON.parse(res.getContentText());
    if (data && data.code === 200) {
      var t = data.data.timings;
      times = {fajr: t.Fajr, sunrise: t.Sunrise, dhuhr: t.Dhuhr, asr: t.Asr, maghrib: t.Maghrib, isha: t.Isha};
    }
  } catch (e) { times = null; }

  if (!times) {
    var last = PropertiesService.getScriptProperties().getProperty('LAST_TIMES');
    times = last ? JSON.parse(last)
      : {fajr: '05:00', sunrise: '06:30', dhuhr: '12:00', asr: '15:00', maghrib: '18:00', isha: '19:30'};
  } else {
    PropertiesService.getScriptProperties().setProperty('LAST_TIMES', JSON.stringify(times));
    cache.put(key, JSON.stringify(times), 21600);
  }
  return times;
}

function windowEnd_(key, t) {
  if (key === 'fajr') return t.sunrise;
  if (key === 'dhuhr') return t.asr;
  if (key === 'asr') return t.maghrib;
  if (key === 'maghrib') return t.isha;
  return '23:59';
}

/* ============ جلسات ============ */
function tokens_() {
  var raw = PropertiesService.getScriptProperties().getProperty(TOKENS_KEY);
  try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
}
function saveTokens_(map) {
  PropertiesService.getScriptProperties().setProperty(TOKENS_KEY, JSON.stringify(map));
}
function childByToken_(token) {
  if (!token) return null;
  var id = tokens_()[token];
  if (!id) return null;
  var rows = sheet_('الأطفال').getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === String(id)) {
      return {row: i + 1, id: String(rows[i][0]), groupId: String(rows[i][1]), name: String(rows[i][2]), code: String(rows[i][3])};
    }
  }
  return null;
}
function adminOk_(token) {
  return !!(token && CacheService.getScriptCache().get('adm_' + token) === '1');
}

/* نطاق المشرف: null = مش مسموح، '' = كل المجموعات (صاحب الرقم السري)، أو معرّف مجموعة */
function scope_(arg) {
  if (!arg) return null;
  if (adminOk_(arg.adminToken)) return '';
  var t = arg.supToken;
  if (!t) return null;
  var gid = CacheService.getScriptCache().get('sup_' + t);
  return gid || null;
}

function canGroup_(arg, gid) {
  var sc = scope_(arg);
  if (sc === null) return false;
  if (sc === '') return true;
  return String(sc) === String(gid);
}

function supLogin(arg) {
  var code = String((arg && arg.code) || '').replace(/[^0-9]/g, '');
  if (code.length !== 6) return {ok: false, error: 'كود الدعوة ٦ أرقام.'};
  var sh = sheet_('المشرفون');
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][3]).trim() !== code) continue;
    if (String(rows[i][4]).toUpperCase() === 'TRUE' || rows[i][4] === true) {
      return {ok: false, error: 'كود الدعوة ده اتستخدم قبل كده.'};
    }
    sh.getRange(i + 1, 5).setValue(true);
    var token = Utilities.getUuid().replace(/-/g, '');
    CacheService.getScriptCache().put('sup_' + token, String(rows[i][1]), 21600);
    return {ok: true, supToken: token, groupId: String(rows[i][1]), name: String(rows[i][2])};
  }
  return {ok: false, error: 'كود الدعوة مش صح.'};
}

function adminAddSupervisor(arg) {
  var gid = String((arg && arg.groupId) || '');
  if (!gid || !canGroup_(arg, gid)) return {ok: false, error: 'مش مسموح'};
  var name = String((arg && arg.name) || '').trim();
  if (name.length < 2) return {ok: false, error: 'اكتب اسم المشرف'};

  var sh = sheet_('المشرفون');
  var rows = sh.getDataRange().getValues();
  var used = {};
  for (var i = 1; i < rows.length; i++) used[String(rows[i][3]).trim()] = true;
  var kids = sheet_('الأطفال').getDataRange().getValues();
  for (var j = 1; j < kids.length; j++) used[String(kids[j][3]).trim()] = true;

  var code = '';
  for (var tries = 0; tries < 50; tries++) {
    var x = String(Math.floor(100000 + Math.random() * 900000));
    if (!used[x]) { code = x; break; }
  }
  if (!code) return {ok: false, error: 'مش قادر أولد كود، جرب تاني'};
  var id = Utilities.getUuid();
  sh.appendRow([id, gid, name, code, false, todayKey_()]);
  return {ok: true, id: id, name: name, code: code};
}

/* ============ API: الطفل ============ */
function loginWithCode(arg) {
  var code = String((arg && arg.code) || '').replace(/[^0-9]/g, '');
  if (code.length !== 6) return {ok: false, error: 'الكود ٦ أرقام.'};
  var sh = sheet_('الأطفال');
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][3]).trim() !== code) continue;
    if (String(rows[i][4]).toUpperCase() === 'TRUE' || rows[i][4] === true) {
      return {ok: false, error: 'الكود ده اتستخدم قبل كده. اطلب كود جديد من المشرف.'};
    }
    sh.getRange(i + 1, 5).setValue(true);
    var token = Utilities.getUuid().replace(/-/g, '');
    var map = tokens_();
    map[token] = String(rows[i][0]);
    saveTokens_(map);
    return {ok: true, name: String(rows[i][2]), token: token};
  }
  return {ok: false, error: 'الكود غلط. راجع الرقم مع المشرف.'};
}

function session(arg) {
  var child = childByToken_(arg && arg.token);
  if (!child) return {ok: false, error: 'الجلسة انتهت'};

  var t = prayerTimes_();
  var today = todayKey_();
  var now = nowHM_();
  var group = groupById_(child.groupId);

  var mine = {};
  var tab = groupTab_(child.groupId);
  if (tab && tab.getLastRow() > 1) {
    var rows = tab.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) !== today) continue;
      if (String(rows[i][2]) !== child.name) continue;
      var pk = Object.keys(PRAYER_AR).filter(function (k) { return PRAYER_AR[k] === String(rows[i][3]); })[0];
      if (pk) mine[pk] = String(rows[i][1]);
    }
  }

  var prayers = PRAYERS.map(function (p) {
    var rec = mine[p] || null;
    var st;
    if (rec) st = (rec <= windowEnd_(p, t)) ? 'ontime' : 'late';
    else if (now > windowEnd_(p, t)) st = 'missing';
    else if (now < t[p]) st = 'notyet';
    else st = 'pending';
    return {key: p, label: PRAYER_AR[p], adhan: t[p], recordedAt: rec, status: st};
  });

  return {
    ok: true,
    name: child.name,
    group: group ? group.name : '',
    today: {dateKey: today, dateLabel: Utilities.formatDate(new Date(), TZ, 'EEEE d MMMM'), prayers: prayers}
  };
}

function submitPrayer(arg) {
  var child = childByToken_(arg && arg.token);
  if (!child) return {ok: false, error: 'الجلسة انتهت'};
  var key = String(arg.prayer || '');
  if (PRAYERS.indexOf(key) < 0) return {ok: false, error: 'صلاة غير معروفة'};

  var tab = groupTab_(child.groupId);
  if (!tab) return {ok: false, error: 'المجموعة مش موجودة'};

  var t = prayerTimes_();
  var today = todayKey_();
  var arName = PRAYER_AR[key];

  if (tab.getLastRow() > 1) {
    var rows = tab.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === today && String(rows[i][2]) === child.name && String(rows[i][3]) === arName) {
        return {ok: true, already: true, status: String(rows[i][4]) === 'في الوقت' ? 'ontime' : 'late', time: String(rows[i][1])};
      }
    }
  }

  var time = nowHM_();
  var status = (time <= windowEnd_(key, t)) ? 'في الوقت' : 'متأخر';
  var audioUrl = '';
  if (arg.audio) {
    try { audioUrl = saveAudio_(arg.audio, arg.mime, child.name, arName, today, time); } catch (e) { audioUrl = ''; }
  }

  tab.appendRow([today, time, child.name, arName, status, t[key], audioUrl]);
  sheet_('الأطفال').getRange(child.row, 7).setValue(today + ' ' + time);

  return {ok: true, status: status === 'في الوقت' ? 'ontime' : 'late', time: time, audioUrl: audioUrl};
}

function saveAudio_(base64, mime, name, prayerAr, date, time) {
  var folderId = PropertiesService.getScriptProperties().getProperty(FOLDER_KEY);
  var folder = null;
  if (folderId) { try { folder = DriveApp.getFolderById(folderId); } catch (e) { folder = null; } }
  if (!folder) {
    folder = DriveApp.createFolder('صلاتي حياتي — تسجيل الأطفال');
    PropertiesService.getScriptProperties().setProperty(FOLDER_KEY, folder.getId());
  }
  var type = String(mime || 'audio/webm');
  var ext = type.indexOf('mp4') > -1 ? 'm4a' : (type.indexOf('ogg') > -1 ? 'ogg' : 'webm');
  var fileName = date + ' ' + time + ' - ' + name + ' - ' + prayerAr + '.' + ext;
  var blob = Utilities.newBlob(Utilities.base64Decode(base64), type, fileName);
  return folder.createFile(blob).getUrl();
}


/* صوت بيتضاف بعد ما الصلاة تتسجل */
function attachAudio(arg) {
  var child = childByToken_(arg && arg.token);
  if (!child) return {ok: false, error: 'الجلسة انتهت'};
  var key = String(arg.prayer || '');
  if (PRAYERS.indexOf(key) < 0) return {ok: false, error: 'صلاة غير معروفة'};
  var tab = groupTab_(child.groupId);
  if (!tab || tab.getLastRow() < 2) return {ok: false, error: 'التسجيل مش موجود'};

  var today = todayKey_();
  var arName = PRAYER_AR[key];
  var rows = tab.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === today && String(rows[i][2]) === child.name && String(rows[i][3]) === arName) {
      var url = saveAudio_(arg.audio, arg.mime, child.name, arName, today, String(rows[i][1]));
      tab.getRange(i + 1, 7).setValue(url);
      return {ok: true, audioUrl: url};
    }
  }
  return {ok: false, error: 'التسجيل مش موجود'};
}

/* ============ API: الغرفة ============ */
function chatList(arg) {
  var child = childByToken_(arg && arg.token);
  if (!child) return {ok: false, error: 'الجلسة انتهت'};
  var rows = sheet_('الغرفة').getDataRange().getValues();
  var out = [];
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][1]) !== child.groupId) continue;
    if (String(rows[i][6]).toUpperCase() === 'TRUE') continue;
    out.push({id: String(rows[i][0]), name: String(rows[i][4]), text: String(rows[i][5]), time: String(rows[i][3])});
  }
  return {ok: true, messages: out.slice(-60)};
}

function chatSend(arg) {
  var child = childByToken_(arg && arg.token);
  if (!child) return {ok: false, error: 'الجلسة انتهت'};

  var txt = String((arg && arg.text) || '').trim().slice(0, 300);
  if (!txt) return {ok: false, error: 'الرسالة فاضية'};
  if (hasLink_(txt)) return {ok: false, error: 'ممنوع تبعت روابط في الغرفة'};

  var cache = CacheService.getScriptCache();
  var rk = 'rate_' + child.id;
  var n = Number(cache.get(rk) || 0);
  if (n >= 12) return {ok: false, error: 'استنى شوية قبل ما تبعت تاني'};
  cache.put(rk, String(n + 1), 60);

  sheet_('الغرفة').appendRow([Utilities.getUuid(), child.groupId, todayKey_(), nowHM_(), child.name, txt, false]);
  return {ok: true};
}

function chatDelete(arg) {
  var sc = scope_(arg);
  if (sc === null) return {ok: false, error: 'الجلسة انتهت'};
  var sh = sheet_('الغرفة');
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) !== String(arg.id)) continue;
    if (sc !== '' && String(rows[i][1]) !== String(sc)) return {ok: false, error: 'مش مسموح'};
    sh.getRange(i + 1, 7).setValue(true);
    return {ok: true};
  }
  return {ok: false, error: 'الرسالة مش موجودة'};
}

/* ============ API: المشرف ============ */
function adminLogin(arg) {
  var pin = String((arg && arg.pin) || '').trim();
  if (pin !== setting_('PIN', '1234')) return {ok: false, error: 'الرقم السري للمشرف غلط.'};
  var token = Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('adm_' + token, '1', 21600);
  return {ok: true, adminToken: token};
}

function adminData(arg) {
  var sc = scope_(arg);
  if (sc === null) return {ok: false, error: 'الجلسة انتهت'};

  var gRows = sheet_('المجموعات').getDataRange().getValues();
  var kidsAll = sheet_('الأطفال').getDataRange().getValues();
  var groups = [];
  for (var i = 1; i < gRows.length; i++) {
    if (sc !== '' && String(gRows[i][0]) !== String(sc)) continue;
    var n = 0;
    for (var j = 1; j < kidsAll.length; j++) if (String(kidsAll[j][1]) === String(gRows[i][0])) n++;
    groups.push({id: String(gRows[i][0]), name: String(gRows[i][1]), kids: n});
  }

  var gid = String((arg && arg.groupId) || '');
  if (sc !== '') gid = String(sc);
  if (!gid && groups.length) gid = groups[0].id;

  var children = [];
  for (var k = 1; k < kidsAll.length; k++) {
    if (String(kidsAll[k][1]) !== gid) continue;
    children.push({
      id: String(kidsAll[k][0]),
      name: String(kidsAll[k][2]),
      code: String(kidsAll[k][3]),
      used: (String(kidsAll[k][4]).toUpperCase() === 'TRUE' || kidsAll[k][4] === true),
      last: String(kidsAll[k][6] || '')
    });
  }

  var today = todayKey();
  var log = [];
  var tab = gid ? groupTab_(gid) : null;
  if (tab && tab.getLastRow() > 1) {
    var lRows = tab.getDataRange().getValues();
    for (var m = 1; m < lRows.length; m++) {
      if (String(lRows[m][0]) !== today) continue;
      var pk = Object.keys(PRAYER_AR).filter(function (x) { return PRAYER_AR[x] === String(lRows[m][3]); })[0];
      log.push({
        name: String(lRows[m][2]),
        prayer: pk || String(lRows[m][3]),
        time: String(lRows[m][1]),
        status: String(lRows[m][4]) === 'في الوقت' ? 'ontime' : 'late',
        audio: String(lRows[m][6] || '')
      });
    }
  }

  var cRows = sheet_('الغرفة').getDataRange().getValues();
  var chat = [];
  for (var q = 1; q < cRows.length; q++) {
    if (String(cRows[q][1]) !== gid) continue;
    if (String(cRows[q][6]).toUpperCase() === 'TRUE') continue;
    chat.push({id: String(cRows[q][0]), name: String(cRows[q][4]), text: String(cRows[q][5]), time: String(cRows[q][3])});
  }

  var sRows = sheet_('المشرفون').getDataRange().getValues();
  var sups = [];
  for (var z = 1; z < sRows.length; z++) {
    if (String(sRows[z][1]) !== gid) continue;
    sups.push({id: String(sRows[z][0]), name: String(sRows[z][2]), code: String(sRows[z][3]),
               used: (String(sRows[z][4]).toUpperCase() === 'TRUE' || sRows[z][4] === true)});
  }

  return {ok: true, groups: groups, groupId: gid, scope: (sc === '' ? 'all' : 'group'),
          children: children, log: log, chat: chat.slice(-80), supervisors: sups,
          sheetUrl: getSS_().getUrl(), demo: false};
}

function adminAddGroup(arg) {
  if (!adminOk_(arg && arg.adminToken)) return {ok: false, error: 'الجلسة انتهت'};
  var name = String((arg && arg.name) || '').trim();
  if (name.length < 2) return {ok: false, error: 'اكتب اسم المجموعة'};
  var id = Utilities.getUuid();
  sheet_('المجموعات').appendRow([id, name, todayKey_()]);
  groupTab_(id);
  return {ok: true, id: id, name: name};
}

function adminAddChild(arg) {
  var gid = String((arg && arg.groupId) || '');
  if (!canGroup_(arg, gid)) return {ok: false, error: 'الجلسة انتهت'};
  var name = String((arg && arg.name) || '').trim();
  if (name.length < 2) return {ok: false, error: 'اكتب اسم الطفل'};
  if (!gid || !groupById_(gid)) return {ok: false, error: 'اختار المجموعة الأول'};

  var sh = sheet_('الأطفال');
  var rows = sh.getDataRange().getValues();
  var used = {};
  for (var i = 1; i < rows.length; i++) used[String(rows[i][3]).trim()] = true;

  var code = '';
  for (var tries = 0; tries < 50; tries++) {
    var c = String(Math.floor(100000 + Math.random() * 900000));
    if (!used[c]) { code = c; break; }
  }
  if (!code) return {ok: false, error: 'مش قادر أولد كود، جرب تاني'};

  var id = Utilities.getUuid();
  sh.appendRow([id, gid, name, code, false, todayKey_(), '']);
  return {ok: true, id: id, name: name, code: code};
}

function adminNewCode(arg) {
  var sc = scope_(arg);
  if (sc === null) return {ok: false, error: 'الجلسة انتهت'};
  var sh = sheet_('الأطفال');
  var rows = sh.getDataRange().getValues();
  var used = {};
  for (var i = 1; i < rows.length; i++) used[String(rows[i][3]).trim()] = true;

  var code = '';
  for (var tries = 0; tries < 50; tries++) {
    var c = String(Math.floor(100000 + Math.random() * 900000));
    if (!used[c]) { code = c; break; }
  }
  if (!code) return {ok: false, error: 'مش قادر أولد كود، جرب تاني'};

  for (var j = 1; j < rows.length; j++) {
    if (String(rows[j][0]) === String(arg.childId)) {
      if (sc !== '' && String(rows[j][1]) !== String(sc)) return {ok: false, error: 'مش مسموح'};
      sh.getRange(j + 1, 4).setValue(code);
      sh.getRange(j + 1, 5).setValue(false);
      return {ok: true, code: code};
    }
  }
  return {ok: false, error: 'الطفل مش موجود'};
}
