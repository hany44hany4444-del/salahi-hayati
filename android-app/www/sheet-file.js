/* قراءة ملف المشرف (CSV / Excel / صورة / PDF) لتحويله لإعدادات الشيت.
   CSV و Excel بيتقروا محليًا على الجهاز. الصورة و PDF بيروحوا للـWorker (بيتحولوا لنص هناك).
   مفيش أي رفع تلقائي: الملف ما بيتبعتش غير لما المشرف يضغط «اقرأ الملف»، وما بيتحفظش أي حاجة قبل تأكيده. */
(function (root) {
  'use strict';

  var MAX_BYTES = 4 * 1024 * 1024;      // ٤ ميجا
  var MAX_TEXT = 20000;                  // أقصى نص بيتبعت للموديل
  var MAX_ROWS = 500;

  function sniffKind(name, mime) {
    var n = String(name || '').toLowerCase();
    var m = String(mime || '').toLowerCase();
    if (/\.csv$/.test(n) || m === 'text/csv') return 'csv';
    if (/\.txt$/.test(n) || m === 'text/plain') return 'txt';
    if (/\.xlsx$/.test(n) || m === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
    if (/\.pdf$/.test(n) || m === 'application/pdf') return 'pdf';
    if (/\.(png|jpe?g|webp)$/.test(n) || /^image\/(png|jpeg|webp)$/.test(m)) return 'image';
    return 'other';
  }

  function checkFile(name, size) {
    var kind = sniffKind(name, '');
    if (kind === 'other') return {ok: false, error: 'نوع الملف مش مدعوم. المسموح: CSV أو Excel أو صورة أو PDF.'};
    if (!(size > 0)) return {ok: false, error: 'الملف فاضي.'};
    if (size > MAX_BYTES) return {ok: false, error: 'الملف أكبر من ٤ ميجا.'};
    return {ok: true, kind: kind};
  }

  /* CSV: فواصل , أو ; أو tab، مع علامات تنصيص */
  function parseCsv(text) {
    var s = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (!s.trim()) return [];
    var first = s.split('\n')[0];
    var delim = (first.indexOf('\t') >= 0) ? '\t' : (first.split(';').length > first.split(',').length ? ';' : ',');
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else q = false }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(cell); cell = '' }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
      else cell += c;
      if (rows.length >= MAX_ROWS) break;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== '' }) });
  }

  function colIndex(ref) {
    var m = /^([A-Z]+)/.exec(String(ref || '').toUpperCase());
    if (!m) return -1;
    var n = 0;
    for (var i = 0; i < m[1].length; i++) n = n * 26 + (m[1].charCodeAt(i) - 64);
    return n - 1;
  }

  function decodeXml(s) {
    return String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(+d) }).replace(/&amp;/g, '&');
  }

  /* ZIP بسيط: نقرأ الفهرس المركزي ونفكّ ضغط المدخلات اللي محتاجينها */
  async function unzip(buffer, wanted) {
    var bytes = new Uint8Array(buffer), dv = new DataView(buffer);
    var eocd = -1;
    for (var i = bytes.length - 22; i >= 0 && i > bytes.length - 66000; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
    }
    if (eocd < 0) throw Error('zip-eocd');
    var count = dv.getUint16(eocd + 10, true), off = dv.getUint32(eocd + 16, true);
    var out = {}, seen = 0;
    while (seen < count && off + 46 <= bytes.length) {
      if (dv.getUint32(off, true) !== 0x02014b50) break;
      var method = dv.getUint16(off + 10, true);
      var compSize = dv.getUint32(off + 20, true);
      var nameLen = dv.getUint16(off + 28, true), extraLen = dv.getUint16(off + 30, true), commentLen = dv.getUint16(off + 32, true);
      var localOff = dv.getUint32(off + 42, true);
      var name = new TextDecoder().decode(bytes.subarray(off + 46, off + 46 + nameLen));
      if (wanted.indexOf(name) >= 0) {
        if (dv.getUint32(localOff, true) !== 0x04034b50) throw Error('zip-local');
        var lNameLen = dv.getUint16(localOff + 26, true), lExtraLen = dv.getUint16(localOff + 28, true);
        var start = localOff + 30 + lNameLen + lExtraLen;
        var data = bytes.subarray(start, start + compSize);
        if (method === 0) out[name] = new TextDecoder().decode(data);
        else if (method === 8) {
          if (typeof DecompressionStream === 'undefined') throw Error('no-deflate');
          var ds = new DecompressionStream('deflate-raw');
          var stream = new Blob([data]).stream().pipeThrough(ds);
          out[name] = await new Response(stream).text();
        } else throw Error('zip-method-' + method);
      }
      off += 46 + nameLen + extraLen + commentLen; seen++;
    }
    return out;
  }

  /* Excel: sharedStrings + أول ورقة */
  async function xlsxToRows(buffer) {
    var files = await unzip(buffer, ['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml', 'xl/workbook.xml']);
    var shared = [];
    var ss = files['xl/sharedStrings.xml'] || '';
    var siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g, m;
    while ((m = siRe.exec(ss))) {
      var texts = [], tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g, t;
      while ((t = tRe.exec(m[1]))) texts.push(decodeXml(t[1]));
      shared.push(texts.join(''));
    }
    var sheet = files['xl/worksheets/sheet1.xml'] || '';
    if (!sheet) throw Error('xlsx-no-sheet');
    var rows = [];
    var rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g, r;
    while ((r = rowRe.exec(sheet)) && rows.length < MAX_ROWS) {
      var cells = [], cRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g, c;
      while ((c = cRe.exec(r[1]))) {
        var attrs = c[1] || '', body = c[2] || '';
        var refM = /r="([A-Z]+\d+)"/.exec(attrs);
        var idx = refM ? colIndex(refM[1]) : cells.length;
        var typeM = /t="([^"]+)"/.exec(attrs);
        var type = typeM ? typeM[1] : 'n';
        var vM = /<v>([\s\S]*?)<\/v>/.exec(body);
        var isM = /<is>[\s\S]*?<t\b[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/.exec(body);
        var val = '';
        if (type === 's' && vM) val = shared[parseInt(vM[1], 10)] || '';
        else if (type === 'inlineStr' && isM) val = decodeXml(isM[1]);
        else if (vM) val = decodeXml(vM[1]);
        while (cells.length < idx) cells.push('');
        cells[idx] = val;
      }
      if (cells.some(function (x) { return String(x).trim() !== '' })) rows.push(cells);
    }
    return rows;
  }

  function rowsToText(rows, maxChars) {
    var cap = maxChars || MAX_TEXT;
    var lines = (rows || []).map(function (r) {
      return (r || []).map(function (c) { return String(c == null ? '' : c).replace(/\s+/g, ' ').trim() }).join(' | ');
    }).filter(function (l) { return l.replace(/\|/g, '').trim() !== '' });
    var text = lines.join('\n');
    return text.length > cap ? text.slice(0, cap) : text;
  }

  function rowsToHtml(rows, maxRows) {
    var lim = Math.min((rows || []).length, maxRows || 8);
    var head = rows[0] || [], out = [];
    out.push('<table style="width:100%;border-collapse:collapse;font-size:12px">');
    out.push('<tr>' + head.map(function (c) { return '<th style="border:1px solid #d8d8e6;padding:4px;background:#eef0f8;text-align:start">' + esc(c) + '</th>' }).join('') + '</tr>');
    for (var i = 1; i < lim; i++) {
      out.push('<tr>' + (rows[i] || []).map(function (c) { return '<td style="border:1px solid #e4e4f0;padding:4px">' + esc(c) + '</td>' }).join('') + '</tr>');
    }
    out.push('</table>');
    if (rows.length > lim) out.push('<div style="font-size:12px;color:#666;margin-top:4px">+ ' + (rows.length - lim) + ' صف كمان</div>');
    return out.join('');
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c];
    });
  }

  var api = {MAX_BYTES: MAX_BYTES, MAX_TEXT: MAX_TEXT, sniffKind: sniffKind, checkFile: checkFile, parseCsv: parseCsv,
    xlsxToRows: xlsxToRows, rowsToText: rowsToText, rowsToHtml: rowsToHtml, colIndex: colIndex};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SHEET_FILE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
