#!/usr/bin/env node
// Reads the usage reports that apps publish (Lodestone's ai.usage(), schema lodestone-usage/1) and saves the free-model figures
// beside the probe data. The index only ever reads: an app decides what it publishes, and nothing is sent to us.
//   node src/collect.mjs [--sources sources.json] [--out data/live]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REASONS = ['busy', 'slow', 'withdrawn', 'unavailable', 'bad_answer', 'refused'];
const count = (v) => (Number.isInteger(v) && v >= 0 && v <= 1e9 ? v : null);
const isFree = (id) => typeof id === 'string' && id.length <= 200 && /^[~\w.\-/]+:free$/.test(id);

/** A published report is somebody else's data: only well formed rows for free models on OpenRouter are kept, and only their counts and times. */
export function cleanReport(raw) {
  if (!raw || raw.schema !== 'lodestone-usage/1' || !Array.isArray(raw.models)) return null;
  const models = [];
  for (const m of raw.models.slice(0, 400)) {
    const answered = count(m?.answered), failed = count(m?.failed);
    if (m?.provider !== 'openrouter' || !isFree(m.model) || answered === null || failed === null || answered + failed === 0) continue;
    const why = {};
    for (const r of REASONS) if (count(m.why?.[r])) why[r] = m.why[r];
    models.push({ model: m.model, answered, failed, why, avgMs: count(m.avgMs) });
  }
  return { generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt.slice(0, 30) : null, days: count(raw.days) ?? 7, models };
}

export async function collect(sources, fetchImpl = fetch) {
  const out = [];
  for (const s of sources) {
    if (!/^[a-z0-9-]{1,40}$/.test(s?.id ?? '') || !/^https:\/\//.test(s?.url ?? '')) { out.push({ id: s?.id, error: 'bad source entry' }); continue; }
    try {
      const res = await fetchImpl(s.url, { signal: AbortSignal.timeout(10_000), headers: { Accept: 'application/json' } });
      const report = res.ok ? cleanReport(await res.json()) : null;
      out.push(report ? { id: s.id, name: String(s.name ?? s.id).slice(0, 60), report } : { id: s.id, error: res.ok ? 'not a usage report' : `HTTP ${res.status}` });
    } catch (e) { out.push({ id: s.id, error: e.name === 'TimeoutError' ? 'timed out' : 'could not be read' }); }
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const get = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  const sources = JSON.parse(readFileSync(get('--sources', 'sources.json'), 'utf8'));
  const dir = get('--out', 'data/live');
  mkdirSync(dir, { recursive: true });
  for (const r of await collect(sources)) {
    // A report that cannot be read leaves the last good one in place, so one bad hour does not empty the page.
    if (r.report) writeFileSync(join(dir, `${r.id}.json`), JSON.stringify({ name: r.name, ...r.report }, null, 2) + '\n');
    console.log(`${r.id}: ${r.report ? `${r.report.models.length} free models` : r.error}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
