// Builds site document lists one at a time and only rewrites a file when its documents changed.
//   node scripts/build-sites.mjs --only ID[,ID]   build or re-check these sites
//   node scripts/build-sites.mjs --random 1       build N random sites that have no list yet
// The fetching itself is done by fetch-site-docs.mjs, into an empty temp folder so it always asks EPA.
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = 'data-branch/site-docs';
const FAILED = 'data-branch/site-docs-failed.json'; // { epaId: time of last failure }
const RETRY_MS = 7 * 24 * 60 * 60 * 1000; // random picks leave a failed site alone this long

const [mode, value] = process.argv.slice(2);
if (!['--only', '--random'].includes(mode) || !value) {
  console.error('use --only ID[,ID] or --random N');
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

const ids = mode === '--only' ? value.split(',').filter(Boolean) : pickRandom(Number(value) || 1);
let failures = 0;
for (const id of ids) {
  const result = build(id);
  console.log(`${id}: ${result}`);
  if (result === 'failed') {
    failed[id] = Date.now();
    failures++;
  } else delete failed[id];
}
writeFileSync(FAILED, JSON.stringify(failed, null, 1));
// a failed random pick is just retried later; a failed request should be reported
process.exit(mode === '--only' && failures ? 1 : 0);
