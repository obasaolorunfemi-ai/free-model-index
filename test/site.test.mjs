import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanReport, collect } from '../src/collect.mjs';
import { changesPage, lastTested, page, summarise, sumLive } from '../src/site.mjs';

const day = (date, outcomes, usableRate, n) => ({ date, models: [{ model: 'acme/one:free', n, outcomes, usableRate, latencyP50Ms: 2000 }] });
const report = (models) => ({ schema: 'lodestone-usage/1', generatedAt: '2026-12-26T00:00:00Z', days: 7, models });
const row = (o = {}) => ({ provider: 'openrouter', model: 'acme/one:free', answered: 3, failed: 1, why: { busy: 1 }, avgMs: 1500, ...o });

test('adds days up into one rate per model', () => {
  const [m] = summarise([day('2026-12-25', { usable: 3, timeout: 0 }, 100, 3), day('2026-12-26', { usable: 0, timeout: 3 }, 0, 3)]);
  assert.equal(m.rate, 50);
  assert.equal(m.n, 6);
});
test('keeps only counts, and only free OpenRouter models, from a published report', () => {
  const clean = cleanReport(report([row({ prompt: 'secret' }), row({ model: 'acme/paid' }), row({ provider: 'groq' }), row({ answered: -1 }), row({ model: '<script>:free' })]));
  assert.equal(clean.models.length, 1);
  assert.deepEqual(Object.keys(clean.models[0]).sort(), ['answered', 'avgMs', 'failed', 'model', 'why']);
  assert.equal(cleanReport({ models: [] }), null);
});
test('reports a source it cannot read instead of failing', async () => {
  const out = await collect([{ id: 'ok', url: 'https://a.example/u' }, { id: 'down', url: 'https://b.example/u' }, { id: 'plain', url: 'http://c.example' }],
    async (url) => (url.includes('a.example') ? new Response(JSON.stringify(report([row()]))) : new Response('no', { status: 500 })));
  assert.equal(out[0].report.models.length, 1);
  assert.equal(out[1].error, 'HTTP 500');
  assert.equal(out[2].error, 'bad source entry');
});
test('adds live figures across apps', () => {
  const [m] = sumLive([{ name: 'B', ...cleanReport(report([row()])) }, { name: 'A', ...cleanReport(report([row()])) }]);
  assert.equal(m.answered, 6);
  assert.deepEqual(m.apps, ['A', 'B']);
});
test('writes a page with only our own scripts, escaped names and both sections', () => {
  const html = page({ days: [{ date: '2026-12-26', models: [{ model: 'acme/a<b:free', n: 1, outcomes: { usable: 1 }, usableRate: 100, latencyP50Ms: 900 }] }], tested: '2026-12-26T05:43:59.216Z' });
  assert.deepEqual([...html.matchAll(/<script([^>]*)>([^<]*)/g)].map((m) => [m[1].trim(), m[2]]), [['src="theme.js"', ''], ['src="app.js" defer', '']]);
  assert.ok(html.includes('26 December 2026 at 05:43 UTC'));
  assert.ok(html.includes('<b>100</b>') && html.includes('1 of 1 tests got a usable answer.'));
  assert.ok(html.includes('<span class="name">a&lt;b</span><span class="maker">acme</span>'));
  assert.ok(html.includes('<span class="logo">A</span>'), 'a maker with no logo gets a letter');
  assert.ok(!/style=/.test(html), 'no inline styles, the page forbids them');
  assert.ok(html.includes('No app publishes its figures yet.'));
  assert.ok(!/[\u2013\u2014\u2192\u2197]/.test(html), 'no long dashes or arrows');
});
test('takes the last test time from the records, not the build', () => {
  assert.equal(lastTested([{ ts: '2026-12-26T05:43:00Z' }, { ts: '2026-12-25T21:00:00Z' }, {}]), '2026-12-26T05:43:00Z');
  assert.equal(lastTested([]), null);
});
test('lists changes newest first, leaves out what was there at the start, and escapes names', () => {
  const ev = (ts, model, event, more = {}) => ({ ts, model, event, kind: 'chat', ...more });
  const html = changesPage({ events: [ev('2026-11-03T00:00:00Z', 'a/old:free', 'added', { baseline: true }), ev('2026-12-01T00:00:00Z', 'a/x<y:free', 'added'), ev('2026-12-05T00:00:00Z', 'a/gone:free', 'removed')] });
  assert.ok(html.indexOf('gone') < html.indexOf('x&lt;y'));
  assert.ok(!html.includes('>old<'));
  assert.ok(html.includes('2 changes since Tuesday, 3 November 2026'));
  assert.ok(!/style=|[\u2013\u2014\u2192\u2197]/.test(html));
});
test('shows a maker\'s logo where there is one, and links to the sister sites', () => {
  const html = page({ days: [{ date: '2026-12-26', models: [{ model: 'nvidia/x:free', n: 2, outcomes: { usable: 1, timeout: 1 }, usableRate: 50, latencyP50Ms: 900 }] }] });
  assert.ok(html.includes('src="logos/nvidia.svg"'));
  assert.ok(html.includes('https://lodestone.extrafemi.com/') && html.includes('https://naija-eval.extrafemi.com/'));
  assert.ok(html.includes('1 of 1 failures.'));
});
