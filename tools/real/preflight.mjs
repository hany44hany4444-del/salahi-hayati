// فحص ما بعد النشر: الخدمتين الحيّتين بيردّوا صح قبل أي تفعيل.
//   node tools/real/preflight.mjs --feed-url https://<worker>/esa-prayer-times.json --room-endpoint https://<worker>
// بيرجع كود ١ لو أي فحص فشل. مفيش أي كتابة على أي حساب.

const CAIRO = 'Africa/Cairo';
const cairoToday = (now) => new Intl.DateTimeFormat('en-CA', {timeZone: CAIRO, year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

function checker() {
  const lines = [];
  let failures = 0;
  const ok = (name, cond, detail) => {
    lines.push({name, pass: !!cond, detail: cond ? undefined : detail});
    if (!cond) failures++;
    return !!cond;
  };
  return {ok, lines, failures: () => failures};
}

export async function checkFeed(feedUrl, {fetchImpl = fetch, now = new Date()} = {}) {
  const check = checker();
  const today = cairoToday(now);
  const month = today.slice(0, 7);
  const [year, monthNumber] = month.split('-').map(Number);
  const url = feedUrl + (feedUrl.includes('?') ? '&' : '?') + 'month=' + month;
  let response = null, body = null;
  try {
    response = await fetchImpl(url, {cache: 'no-store'});
    body = await response.json();
  } catch (error) {
    check.ok('feed reachable', false, String((error && error.message) || error));
  }
  if (response) {
    check.ok('feed status 200', response.status === 200, response.status);
    check.ok('feed cors open to the app', response.headers.get('access-control-allow-origin') === '*', response.headers.get('access-control-allow-origin'));
    check.ok('feed schema/city/timezone', body && body.schema === 1 && body.city === 'Cairo' && body.timezone === CAIRO, body && {schema: body.schema, city: body.city, timezone: body.timezone});
    check.ok('feed month matches the request', body && body.month === month, body && body.month);
    const stamp = body ? Date.parse(body.updatedAt) : NaN;
    check.ok('feed updated within 36 hours', Number.isFinite(stamp) && now.getTime() - stamp < 36 * 3600000 && stamp - now.getTime() < 60000, body && body.updatedAt);
    check.ok('feed carries today', !!(body && body.days && body.days[today]), body && body.days ? Object.keys(body.days).length : null);
    check.ok('feed covers the whole month', !!(body && body.days) && Object.keys(body.days).length === daysInMonth(year, monthNumber), body && body.days ? Object.keys(body.days).length : null);
    const bad = body && body.days ? Object.entries(body.days).find(([, day]) => {
      const times = [day.fajr, day.sunrise, day.dhuhr, day.asr, day.maghrib, day.isha];
      return !times.every((v, i) => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v) && (i === 0 || v > times[i - 1]));
    }) : ['missing', null];
    check.ok('feed times are valid and increasing', !bad, bad);
  }
  return {lines: check.lines, failures: check.failures()};
}

export async function checkRoom(roomEndpoint, {fetchImpl = fetch, origin = 'https://localhost'} = {}) {
  const check = checker();
  const base = String(roomEndpoint || '').replace(/\/$/, '');
  check.ok('room endpoint is https without query', /^https:\/\/[^?#\s]+$/.test(base), base);
  if (!/^https:\/\/[^?#\s]+$/.test(base)) return {lines: check.lines, failures: check.failures()};
  try {
    const post = await fetchImpl(base + '/monitorRoomText', {
      method: 'POST', headers: {'Content-Type': 'application/json', Origin: origin}, body: JSON.stringify({data: {groupId: 'g1', lane: 'kids'}})
    });
    check.ok('room refuses an anonymous call', [401, 503].includes(post.status), post.status);
    const body = await post.json().catch(() => null);
    check.ok('room refusal carries no data', !!body && body.result && body.result.ok === false && body.result.messages === undefined, body);
    const preflight = await fetchImpl(base + '/monitorRoomText', {method: 'OPTIONS', headers: {Origin: origin, 'Access-Control-Request-Method': 'POST'}});
    check.ok('room answers CORS preflight', preflight.status === 204 || preflight.status === 200, preflight.status);
    check.ok('room allows the app origin', preflight.headers.get('access-control-allow-origin') === origin, preflight.headers.get('access-control-allow-origin'));
  } catch (error) {
    check.ok('room reachable', false, String((error && error.message) || error));
  }
  return {lines: check.lines, failures: check.failures()};
}

const isMain = process.argv[1] && import.meta.url === new URL('file://' + process.argv[1]).href;
if (isMain) {
  const args = process.argv.slice(2);
  const flag = (name) => {
    const i = args.indexOf('--' + name);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null;
  };
  const feedUrl = flag('feed-url'), roomEndpoint = flag('room-endpoint');
  if (!feedUrl && !roomEndpoint) {
    console.error('محتاج --feed-url و/أو --room-endpoint');
    process.exit(2);
  }
  const results = [];
  if (feedUrl) results.push(await checkFeed(feedUrl));
  if (roomEndpoint) results.push(await checkRoom(roomEndpoint));
  let failures = 0;
  for (const result of results) {
    for (const line of result.lines) {
      console.log((line.pass ? 'PASS ' : 'FAIL ') + line.name + (line.pass || line.detail === undefined ? '' : ' — ' + JSON.stringify(line.detail).slice(0, 300)));
    }
    failures += result.failures;
  }
  console.log(failures ? 'PREFLIGHT FAILED: ' + failures : 'PREFLIGHT PASSED');
  process.exit(failures ? 1 : 0);
}
