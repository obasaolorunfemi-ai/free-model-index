#!/usr/bin/env node
// Builds the index's page from the data: one static file, no scripts, no third parties.
//   node src/site.mjs [--data data] [--out site]
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DAYS = 7;
const REPO = 'https://github.com/obasaolorunfemi-ai/free-model-index';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Probe outcomes and live reasons, in the words a person reads. */
const WHY = {
  usable_late: 'answered too late', unusable: 'bad answer', timeout: 'no answer in time', rate_limited_upstream: 'busy at its provider', rate_limited_other: 'rate limited',
  withdrawn: 'gone', unavailable: 'server error', other: 'other error', busy: 'busy', slow: 'too slow', bad_answer: 'bad answer', refused: 'refused the request',
};
const why = (counts) => Object.entries(counts).filter(([k, n]) => WHY[k] && n > 0).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${WHY[k]} (${n})`).join(', ');
const when = (iso) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' }).format(new Date(iso)) + ' UTC';
const seconds = (ms) => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : 'none');
const level = (rate) => (rate === null ? 'none' : rate >= 90 ? 'good' : rate >= 50 ? 'some' : 'poor');

/** Seven days of daily summaries into one row per model. A day's typical time is weighted by its tests: close to the median, not the median itself. */
export function summarise(days) {
  const byModel = new Map();
  for (const day of days) {
    for (const m of day.models) {
      const x = byModel.get(m.model) ?? { model: m.model, n: 0, usable: 0, refusedDirect: 0, outcomes: {}, timeSum: 0, timeN: 0, strip: {} };
      x.n += m.n;
      x.usable += m.outcomes.usable ?? 0;
      x.refusedDirect += m.outcomes.restricted ?? 0;
      for (const [k, v] of Object.entries(m.outcomes)) x.outcomes[k] = (x.outcomes[k] ?? 0) + v;
      if (m.latencyP50Ms !== null) { x.timeSum += m.latencyP50Ms * m.n; x.timeN += m.n; }
      x.strip[day.date] = m.usableRate;
      byModel.set(m.model, x);
    }
  }
  return [...byModel.values()].map((x) => ({ ...x, rate: x.n ? Math.round((x.usable / x.n) * 1000) / 10 : null, typicalMs: x.timeN ? x.timeSum / x.timeN : null }))
    .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1) || b.n - a.n || a.model.localeCompare(b.model));
}

/** The free models apps saw, added up across the apps that publish. */
export function sumLive(reports) {
  const byModel = new Map();
  for (const r of reports) {
    for (const m of r.models) {
      const x = byModel.get(m.model) ?? { model: m.model, answered: 0, failed: 0, why: {}, timeSum: 0, apps: new Set() };
      x.answered += m.answered; x.failed += m.failed; x.timeSum += (m.avgMs ?? 0) * m.answered; x.apps.add(r.name);
      for (const [k, v] of Object.entries(m.why)) x.why[k] = (x.why[k] ?? 0) + v;
      byModel.set(m.model, x);
    }
  }
  return [...byModel.values()].map((x) => ({ ...x, apps: [...x.apps].sort(), avgMs: x.answered ? x.timeSum / x.answered : null }))
    .sort((a, b) => b.answered + b.failed - (a.answered + a.failed) || a.model.localeCompare(b.model));
}

/** A model id in two parts: the maker, and the name. Every model here is free, so ":free" is left off. */
const named = (id) => { const i = id.indexOf('/'); return { maker: id.slice(0, Math.max(0, i)).replace(/^~/, ''), name: id.slice(i + 1).replace(/:free$/, '') }; };
/** The model cell. What a narrow screen has no column for is repeated under the name, and shown only there. */
const model = (id, reasons, count) => {
  const { maker, name } = named(id);
  return `<th scope="row" title="${esc(id)}"><span class="name">${esc(name)}</span><span class="maker">${esc(maker)}</span><span class="sub count">${esc(count)}</span>${reasons ? `<span class="sub why">${esc(reasons)}</span>` : ''}</th>`;
};
/** The rate with a bar under it. The bar is drawn with SVG attributes because the page allows no inline styles. */
const rate = (r, n) => (r === null ? '<span class="rate none">Not rated</span>'
  : `<span class="rate ${level(r)}">${r}%</span><svg class="bar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true"><rect class="track" width="100" height="6"/><rect class="${level(r)}" width="${r}" height="6"/></svg>${n < 10 ? '<span class="few">few tests</span>' : ''}`);
const table = (cols, rows) => `<div class="wrap"><table><thead><tr>${cols.map(([h, cls]) => `<th scope="col" class="${cls}">${h}</th>`).join('')}</tr></thead><tbody>\n${rows}\n</tbody></table></div>`;
const cell = (cls, html) => `<td class="${cls}">${html}</td>`;

/** The time of the newest test in the records: what "last tested" means, whenever the page happens to be built. */
export const lastTested = (records) => records.reduce((latest, r) => (typeof r.ts === 'string' && r.ts > latest ? r.ts : latest), '') || null;

const PAGES = [['./', 'Dashboard'], ['changes.html', 'Changes'], [`${REPO}/blob/main/METHODOLOGY.md`, 'How the tests work']];
const links = (current) => PAGES.map(([href, text]) => `<a href="${href}"${href === current ? ' aria-current="page"' : ''}>${text}</a>`).join('');

/** Everything around a page's own content: head, header with a menu for phones and tablets, and the footer. */
function frame({ current, title, description, script, content }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; ${script ? "script-src 'self'; " : ''}base-uri 'none'; form-action 'none'">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="style.css">
${script ? `<script src="${script}" defer></script>` : ''}
</head>
<body>
<div class="bar-top">
<a class="brand" href="./">Free Model Index</a>
<nav class="nav-wide" aria-label="Site">${links(current)}</nav>
<details class="nav-menu"><summary aria-label="Menu"><span></span><span></span><span></span></summary><nav aria-label="Site">${links(current)}</nav></details>
</div>
<main>
${content}
</main>
<footer class="site-foot">
<div><p class="mark">Free Model Index</p><p>An open record of how reliably free AI models answer, so builders can pick one that works.</p></div>
<nav aria-label="Pages"><h2>Pages</h2>${links(current)}</nav>
<nav aria-label="Data"><h2>Data</h2><a href="${REPO}/tree/data">Raw records</a><a href="${REPO}">Source code</a><a href="${REPO}/blob/main/LICENSE-DATA.md">Data licence, CC BY 4.0</a></nav>
<nav aria-label="Built by"><h2>Built by</h2><a href="https://labs.extrafemi.com/">Extrafemi Labs</a><a href="https://lodestone.extrafemi.com/">Lodestone</a><a href="https://naija-eval.extrafemi.com/">Naija Eval</a></nav>
<p class="fine">© 2026 Extrafemi Labs. No cookies, no tracking.</p>
</footer>
</body>
</html>
`;
}

export function page({ days, live = [], tested }) {
  const rows = summarise(days);
  const dates = days.map((d) => d.date);
  const strip = (m) => `<span class="strip">${dates.map((d) => `<i class="${level(m.strip[d] ?? null)}" title="${d}: ${m.strip[d] === undefined || m.strip[d] === null ? 'no rating' : `${m.strip[d]}% usable`}"></i>`).join('')}</span>`;
  const body = rows.map((m) => {
    const failed = why(m.outcomes);
    const reasons = m.n ? failed : m.refusedDirect ? 'refuses direct use' : 'not tested';
    return `<tr>${model(m.model, reasons, `${m.n} tests`)}${cell('c-rate', rate(m.rate, m.n))}${cell('c-count', m.n)}${cell('c-time', seconds(m.typicalMs))}${cell('c-why', esc(reasons) || '<span class="quiet">nothing failed</span>')}${cell('c-days', strip(m))}</tr>`;
  }).join('\n');
  const liveRows = sumLive(live);
  const liveBody = liveRows.map((m) => {
    const total = m.answered + m.failed;
    const failed = why(m.why);
    return `<tr>${model(m.model, failed, `${total} attempts`)}${cell('c-rate', rate(Math.round((m.answered / total) * 1000) / 10, total))}${cell('c-count', total)}${cell('c-time', seconds(m.avgMs))}${cell('c-why', esc(failed) || '<span class="quiet">nothing failed</span>')}${cell('c-days', esc(m.apps.join(', ')))}</tr>`;
  }).join('\n');
  return frame({
    current: './', title: 'Free Model Index | How reliably free AI models answer', description: "How reliably OpenRouter's free models answer a real request, tested three times a day.",
    content: `<header>
<h1>Free Model Index</h1>
<p class="lead">How reliably OpenRouter's free models answer one fixed request, tested three times a day.</p>
<p class="meta">Last ${dates.length} days of tests. ${tested ? `Last tested ${esc(when(tested))}.` : 'No tests yet.'}</p>
</header>
<section aria-labelledby="probes">
<h2 id="probes">Tested by the index</h2>
<p class="note">Usable means a correct answer inside 24 seconds. Every model gets the same request.</p>
${rows.length ? table([['Model', 'c-model'], ['Usable', 'c-rate'], ['Tests', 'c-count'], ['Typical time', 'c-time'], ['Why it failed', 'c-why'], [`Last ${dates.length} days`, 'c-days']], body) : '<p>No tests yet.</p>'}
</section>
<section aria-labelledby="live">
<h2 id="live">Seen in live apps</h2>
<p class="note">Counts published by apps that run on Lodestone. Their requests differ from one another, so these figures are kept apart from the tests above and are not a ranking.</p>
${liveRows.length ? table([['Model', 'c-model'], ['Answered', 'c-rate'], ['Attempts', 'c-count'], ['Average time', 'c-time'], ['Why it failed', 'c-why'], ['Seen by', 'c-days']], liveBody) : '<p>No app publishes its figures yet.</p>'}
</section>`,
  });
}

const VERBS = { added: ['Appeared', 'good'], removed: ['Withdrawn', 'poor'], returned: ['Came back', 'some'] };
const dayName = (iso) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

/** Every change to the free list since watching began, newest first, one group a day. The models already there on the first day are not changes. */
export function changesPage({ events }) {
  const all = events.filter((e) => e.kind === 'chat' && VERBS[e.event]);
  const changes = all.filter((e) => !e.baseline).sort((a, b) => b.ts.localeCompare(a.ts));
  const began = all.map((e) => e.ts).sort()[0];
  const byDay = new Map();
  for (const e of changes) byDay.set(e.ts.slice(0, 10), [...(byDay.get(e.ts.slice(0, 10)) ?? []), e]);
  const groups = [...byDay.entries()].map(([day, list]) => `<li class="day"><h2><time datetime="${day}">${dayName(day)}</time></h2><ul>${list.map((e) => {
    const [verb, tone] = VERBS[e.event];
    const { maker, name } = named(e.model);
    return `<li class="change" data-type="${e.event}" data-text="${esc(`${e.model} ${verb}`.toLowerCase())}"><span class="chip ${tone}">${verb}</span><span class="name">${esc(name)}</span><span class="maker">${esc(maker)}</span></li>`;
  }).join('')}</ul></li>`).join('\n');
  const filters = [['', 'All'], ...Object.entries(VERBS).map(([k, [v]]) => [k, v])];
  return frame({
    current: 'changes.html', title: 'Changes | Free Model Index', description: "A searchable timeline of free models appearing on OpenRouter, being withdrawn and coming back.", script: 'changes.js',
    content: `<header>
<h1>Changes</h1>
<p class="lead">Free models appearing on OpenRouter, being withdrawn and coming back.</p>
<p class="meta">${changes.length} changes${began ? ` since ${esc(dayName(began))}` : ''}. Checked every hour.</p>
</header>
<div class="tools" hidden>
<label class="search"><span>Search by model or maker</span><input type="search" id="q" autocomplete="off" placeholder="glm, particle, meta"></label>
<div class="filters" role="group" aria-label="Kind of change">${filters.map(([k, v], i) => `<button type="button" data-filter="${k}" aria-pressed="${i === 0}">${v}</button>`).join('')}</div>
<p class="count" id="count" aria-live="polite"></p>
</div>
<p id="none" hidden>Nothing matches that search.</p>
<ol class="timeline">
${groups || '<li>No changes yet.</li>'}
</ol>`,
  });
}

const lines = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const jsons = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : []);

function main() {
  const args = process.argv.slice(2);
  const get = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const data = get('--data', 'data'), out = get('--out', 'site');
  const days = jsons(join(data, 'daily')).slice(-DAYS);
  mkdirSync(out, { recursive: true });
  const probes = join(data, 'probes');
  const latest = existsSync(probes) ? readdirSync(probes).filter((f) => f.endsWith('.jsonl')).sort().slice(-2) : [];
  const tested = lastTested(latest.flatMap((f) => lines(join(probes, f))));
  writeFileSync(join(out, 'index.html'), page({ days, live: jsons(join(data, 'live')), tested }));
  writeFileSync(join(out, 'changes.html'), changesPage({ events: lines(join(data, 'events.jsonl')) }));
  cpSync(new URL('../web', import.meta.url), out, { recursive: true });
  console.log(`page built in ${out} from ${days.length} days of tests`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
