// اختبار فحص ما بعد النشر — بشبكة محاكاة. مفيش أي نداء حقيقي.
import {checkFeed, checkRoom} from './preflight.mjs';

let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) { pass++; return } fail++; console.log('FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 300)) };
const eq = (name, a, b) => ok(name, JSON.stringify(a) === JSON.stringify(b), {got: a, want: b});

const now = new Date('2026-12-14T09:00:00Z');
const month = '2026-12';
const days = {};
for (let d = 1; d <= 31; d++) days[month + '-' + String(d).padStart(2, '0')] = {fajr: '05:01', sunrise: '06:33', dhuhr: '11:44', asr: '14:35', maghrib: '16:55', isha: '18:17'};
const good = {schema: 1, city: 'Cairo', timezone: 'Africa/Cairo', month, source: 'https://www.esa.gov.eg/monthlymwaket.aspx', updatedAt: now.toISOString(), days};
const json = (body, status = 200, headers = {'Access-Control-Allow-Origin': '*'}) => new Response(JSON.stringify(body), {status, headers});

const feedFetch = (body, status = 200) => async () => json(body, status);
const names = (result) => result.lines.filter((l) => !l.pass).map((l) => l.name);

{
  const result = await checkFeed('https://feed.test/esa-prayer-times.json', {fetchImpl: feedFetch(good), now});
  eq('good feed passes everything', names(result), []);
  eq('good feed no failures', result.failures, 0);
}
{
  const stale = {...good, updatedAt: new Date(now.getTime() - 37 * 3600000).toISOString()};
  const result = await checkFeed('https://feed.test/esa-prayer-times.json', {fetchImpl: feedFetch(stale), now});
  ok('stale feed fails freshness', names(result).includes('feed updated within 36 hours'), names(result));
}
{
  const partial = {...good, days: {'2026-12-14': days['2026-12-14']}};
  const result = await checkFeed('https://feed.test/esa-prayer-times.json', {fetchImpl: feedFetch(partial), now});
  ok('partial month fails coverage', names(result).includes('feed covers the whole month'), names(result));
  ok('partial month still carries today', !names(result).includes('feed carries today'));
}
{
  const unordered = {...good, days: {...days, '2026-12-05': {fajr: '05:01', sunrise: '05:00', dhuhr: '11:44', asr: '14:35', maghrib: '16:55', isha: '18:17'}}};
  const result = await checkFeed('https://feed.test/esa-prayer-times.json', {fetchImpl: feedFetch(unordered), now});
  ok('unordered times fail validation', names(result).includes('feed times are valid and increasing'), names(result));
}
{
  const result = await checkFeed('https://feed.test/esa-prayer-times.json', {fetchImpl: async () => { throw Error('offline') }, now});
  eq('offline reports one failure', names(result), ['feed reachable']);
}
{
  const result = await checkFeed('https://feed.test/esa-prayer-times.json', {fetchImpl: feedFetch(good, 502), now});
  ok('502 fails status', names(result).includes('feed status 200'), names(result));
}

const roomFetch = (post, preflight) => async (url, init = {}) => (init.method === 'OPTIONS' ? preflight : post);
{
  const result = await checkRoom('https://room.test', {
    fetchImpl: roomFetch(
      json({result: {ok: false}}, 401, {'Access-Control-Allow-Origin': 'https://localhost'}),
      new Response(null, {status: 204, headers: {'Access-Control-Allow-Origin': 'https://localhost'}})
    )
  });
  eq('room passes when it refuses anonymously with the right cors', names(result), []);
}
{
  const result = await checkRoom('https://room.test', {
    fetchImpl: roomFetch(
      json({result: {ok: false, messages: [{text: 'تسريب'}]}}, 200, {'Access-Control-Allow-Origin': 'https://localhost'}),
      new Response(null, {status: 204, headers: {'Access-Control-Allow-Origin': 'https://localhost'}})
    )
  });
  ok('room returning 200 with data fails', names(result).includes('room refuses an anonymous call'), names(result));
  ok('room leak detected', names(result).includes('room refusal carries no data'), names(result));
}
{
  const result = await checkRoom('https://room.test', {
    fetchImpl: roomFetch(
      json({result: {ok: false}}, 401, {'Access-Control-Allow-Origin': 'https://evil.test'}),
      new Response(null, {status: 204, headers: {'Access-Control-Allow-Origin': 'https://evil.test'}})
    )
  });
  ok('wrong origin fails', names(result).includes('room allows the app origin'), names(result));
}
{
  const result = await checkRoom('http://room.test');
  eq('http endpoint refused', names(result), ['room endpoint is https without query']);
}
{
  const result = await checkRoom('https://room.test', {fetchImpl: async () => { throw Error('dns') }});
  ok('room network error is a failure not a crash', names(result).includes('room reachable'), names(result));
}

console.log('pass', pass, 'fail', fail);
if (fail) process.exit(1);
