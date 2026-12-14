// دخان على بيئة Cloudflare الحقيقية محليًا (workerd) لخدمة مواقيت الصلاة.
// من غير أي حساب أو نشر. MINIFLARE_MODULE = مسار Miniflare المحلي.
import assert from 'node:assert/strict';
import {pathToFileURL, fileURLToPath} from 'node:url';

const path = process.env.MINIFLARE_MODULE;
if (!path) throw Error('Set MINIFLARE_MODULE to a local Miniflare entry file');
const {Miniflare} = await import(pathToFileURL(path));
const root = fileURLToPath(new URL('.', import.meta.url));
const mf = new Miniflare({
  workers: [{
    modules: true,
    modulesRoot: root,
    scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
    compatibilityDate: '2026-08-01'
  }]
});
try {
  let r = await mf.dispatchFetch('https://feed.invalid/healthz');
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {ok: true});

  r = await mf.dispatchFetch('https://feed.invalid/esa-prayer-times.json?month=2026-13');
  assert.equal(r.status, 400);
  assert.deepEqual(await r.json(), {error: 'month'});

  r = await mf.dispatchFetch('https://feed.invalid/esa-prayer-times.json');
  assert.equal(r.status, 400);

  r = await mf.dispatchFetch('https://feed.invalid/other');
  assert.equal(r.status, 404);

  r = await mf.dispatchFetch('https://feed.invalid/esa-prayer-times.json?month=2026-12', {method: 'POST'});
  assert.equal(r.status, 405);

  // نداء حقيقي للموقع الرسمي من داخل workerd — لو الشبكة مقطوعة بنقبل الفشل الصريح بس
  r = await mf.dispatchFetch('https://feed.invalid/esa-prayer-times.json?month=2026-12');
  const body = await r.json();
  if (r.status === 200) {
    assert.equal(body.schema, 1);
    assert.equal(body.city, 'Cairo');
    assert.equal(body.timezone, 'Africa/Cairo');
    assert.equal(body.month, '2026-12');
    assert.ok(Object.keys(body.days).length >= 28, 'month needs at least 28 days, got ' + Object.keys(body.days).length);
    assert.ok(Date.parse(body.updatedAt) > 0);
    for (const day of Object.values(body.days)) {
      const times = [day.fajr, day.sunrise, day.dhuhr, day.asr, day.maghrib, day.isha];
      assert.ok(times.every((v, i) => /^[0-2][0-9]:[0-5][0-9]$/.test(v) && (i === 0 || v > times[i - 1])), JSON.stringify(day));
    }
    console.log('live official feed inside workerd:', Object.keys(body.days).length, 'days from', body.source);
  } else {
    assert.equal(r.status, 502);
    assert.deepEqual(body, {error: 'feed-unavailable'});
    console.log('official site unreachable from workerd here — failure is explicit, no invented times');
  }
  console.log('prayer-feed worker smoke OK');
} finally {
  await mf.dispose();
}
