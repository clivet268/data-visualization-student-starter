// Builds site document lists one at a time and only rewrites a file when its documents changed.
//   node scripts/build-sites.mjs --only ID[,ID]   build or re-check these sites
//   node scripts/build-sites.mjs --prefetch due   build 10 random never-built sites (nothing if one just ran)
//   node scripts/build-sites.mjs --prefetch 20    build that many now
// The fetching itself is done by fetch-site-docs.mjs, into an empty temp folder so it always asks EPA.
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = 'data-branch/site-docs';
const FAILED = 'data-branch/site-docs-failed.json'; // { epaId: time of last failure }
const RETRY_MS = 7 * 24 * 60 * 60 * 1000; // random picks leave a failed site alone this long
const STATE = 'data-branch/site-docs-prefetch.json'; // { last: time of the last prefetch }
const BATCH = 10;
const MIN_GAP_MS = 25 * 60 * 1000; // so overlapping triggers never give more than one batch per half hour
const GAP_MS = Number(process.env.PREFETCH_GAP_MS ?? 20_000); // wait GAP to 3x GAP between sites
const BUDGET_MS = 90 * 60 * 1000;

const [mode, value] = process.argv.slice(2);
if (!['--only', '--prefetch'].includes(mode) || !value) {
  console.error('use --only ID[,ID] or --prefetch due|N');
  process.exit(2);
}

const readJson = (path, fallback) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return fallback;
  }
};

mkdirSync(OUT, { recursive: true });
const failed = readJson(FAILED, {});

function pickRandom(count) {
  const geo = JSON.parse(readFileSync('public/data/Superfunds.geojson', 'utf8'));
  const all = [...new Set(geo.features.map((f) => f.properties?.EPA_ID).filter(Boolean))];
  const missing = all.filter((id) => !existsSync(join(OUT, `${id}.json`)));
  const ready = missing.filter((id) => !(Date.now() - failed[id] < RETRY_MS));
  console.log(`${all.length - missing.length}/${all.length} built, ${missing.length - ready.length} waiting to retry`);
  const picked = [];
  while (picked.length < count && ready.length) {
    picked.push(...ready.splice(Math.floor(Math.random() * ready.length), 1));
  }
  return picked;
}

function build(id) {
  const tmp = mkdtempSync('.site-docs-tmp-');
  try {
    const run = spawnSync('node', ['scripts/fetch-site-docs.mjs', '--out', tmp, '--only', id], { stdio: 'inherit' });
    const fresh = readJson(join(tmp, `${id}.json`), null);
    if (run.status !== 0 || !Array.isArray(fresh?.docs)) return 'failed';
    const target = join(OUT, `${id}.json`);
    const old = readJson(target, null);
    // compare the documents only (fetchedAt always differs); order does not matter
    const key = (docs) => JSON.stringify(docs.map((d) => JSON.stringify(d)).sort());
    if (Array.isArray(old?.docs) && key(old.docs) === key(fresh.docs)) return 'unchanged';
    copyFileSync(join(tmp, `${id}.json`), target);
    return old ? 'updated' : 'added';
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

const started = Date.now();
function dueCount() {
  if (value !== 'due') return Number(value) || 1;
  const { last } = readJson(STATE, {});
  return last && started - last < MIN_GAP_MS ? 0 : BATCH;
}

const count = mode === '--prefetch' ? dueCount() : 0;
const ids = mode === '--only' ? value.split(',').filter(Boolean) : pickRandom(count);
// a skipped run keeps the old time
if (mode === '--prefetch' && count > 0) writeFileSync(STATE, JSON.stringify({ last: started }));
const before = JSON.stringify(failed);
let failures = 0;
for (const [i, id] of ids.entries()) {
  if (mode === '--prefetch') {
    if (Date.now() - started > BUDGET_MS) break;
    if (i > 0) await new Promise((r) => setTimeout(r, GAP_MS * (1 + 2 * Math.random())));
  }
  const result = build(id);
  console.log(`${id}: ${result}`);
  if (result === 'failed') {
    failed[id] = Date.now();
    failures++;
  } else delete failed[id];
}
if (JSON.stringify(failed) !== before) writeFileSync(FAILED, JSON.stringify(failed, null, 1));
// tells the workflow whether to queue the next batch
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `more=${ids.length > 0}\n`);
// a failed random pick is just retried later; a failed request should be reported
process.exit(mode === '--only' && failures ? 1 : 0);
