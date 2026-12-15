#!/usr/bin/env node
/**
 * Builds one static JSON file per Superfund site: public/data/site-docs/<EPA_ID>.json
 * It lists every document EPA publishes for the site (title, publication date, link to the PDF).
 * The app reads these files (see src/assignments/week-14/siteDocs.ts), so it also works on GitHub Pages:
 * no EPA request is made by visitors, only by this script.
 *
 * Run from the project root (Node 18+):
 *   node scripts/fetch-site-docs.mjs                      every site in public/data/Superfunds.geojson
 *   node scripts/fetch-site-docs.mjs --only NJ0570024018  one or more EPA ids, comma separated
 *   node scripts/fetch-site-docs.mjs --limit 20           first 20 sites only (good for a first test)
 *   node scripts/fetch-site-docs.mjs --max-age 7          redo files older than 7 days (default 30)
 *   node scripts/fetch-site-docs.mjs --force              redo everything
 *   node scripts/fetch-site-docs.mjs --budget 60          stop cleanly after 60 minutes (a later run carries on)
 *   node scripts/fetch-site-docs.mjs --out DIR           write the files to DIR (default public/data/site-docs)
 *   node scripts/fetch-site-docs.mjs --existing          only sites that already have a file (refresh mode)
 *
 * Per site: EPA id -> SEMS site id (the same Envirofacts call the app makes) -> list of document collections
 * (cumulis "Site Documents & Data" page) -> one JSON request per collection (semspub cachejson).
 * A site is written only if all of its requests succeeded, so a re-run picks up whatever failed.
 */
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GEOJSON = path.join(ROOT, 'public', 'data', 'Superfunds.geojson');
const DEFAULT_OUT = path.join(ROOT, 'public', 'data', 'site-docs');

const PROFILE = 'https://cumulis.epa.gov/supercpad/SiteProfiles/index.cfm';
const DOC_HOST = 'https://semspub.epa.gov/';
const ENVIRO =
  'https://data.epa.gov/dmapservice/sems.envirofacts_site/sems.envirofacts_site.epa_id/equals/';
const GAP_MS = 350; // pause before every request: be gentle with EPA's servers
const UA = 'spillover-student-project/1.0 (site document timeline)';

// ---------- small helpers ----------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export const decode = (s) =>
  s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });

export const textOf = (html) =>
  decode(String(html).replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

async function request(url, asJson) {
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    await sleep(GAP_MS);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': UA, Accept: asJson ? 'application/json' : 'text/html' },
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return asJson ? await res.json() : await res.text();
    } catch (e) {
      lastErr = e;
      await sleep(1500 * attempt);
    }
  }
  throw new Error(`${url} -> ${lastErr?.message ?? lastErr}`);
}

// ---------- parsing (exported so it can be tested without the network) ----------

/** The "Site Documents & Data" page lists its collections as links that carry colid / region / type. */
export function parseCollections(html, siteId) {
  const found = new Map();
  const re = /<a\b[^>]*\bhref\s*=\s*["']([^"']*colid=[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of html.matchAll(re)) {
    let q;
    try {
      q = new URL(decode(m[1]), PROFILE).searchParams;
    } catch {
      continue;
    }
    const colid = q.get('colid') ?? '';
    const type = (q.get('type') ?? '').toUpperCase();
    if (!/^\d+$/.test(colid) || (type !== 'SC' && type !== 'AR')) continue;
    const region = q.get('region') || siteId.slice(0, 2);
    const text = textOf(m[2]);
    const c = text.match(/^(.*?)\s*\((\d[\d,]*)\s+documents?\)\s*$/i);
    found.set(`${region}/${type}/${colid}`, {
      region,
      type,
      colid,
      title: c ? c[1] : text,
      count: c ? Number(c[2].replace(/,/g, '')) : null,
    });
  }
  return [...found.values()];
}

const cleanName = (v) => textOf(v ?? '').replace(/^\((.*)\)$/, '$1').trim() || null;

/** One row of cachejson -> the small record the app stores. Returns null for an unusable row. */
export function cleanDoc(row, region, collection) {
  const id = String(row?.docId ?? '').trim();
  if (!/^\d+$/.test(id)) return null;
  const html = String(row?.docTitle ?? '');
  const title = textOf(html.replace(/<span[^>]*fileinfo[^>]*>[\s\S]*?<\/span>/gi, ''));
  if (!title) return null;
  const href = html.match(/href\s*=\s*['"]([^'"]+)['"]/i)?.[1];
  const given = href ? decode(href).trim() : '';
  const link = given.startsWith(DOC_HOST) ? given : `${DOC_HOST}src/document/${region}/${id}`;
  const d = String(row?.docDate ?? '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const t = d ? Date.UTC(+d[3], +d[1] - 1, +d[2]) : NaN;
  const pages = Number(row?.pageCount);
  return {
    id,
    title,
    date: Number.isFinite(t) ? t : null, // UTC midnight; null = undated
    link,
    ou: String(row?.ouId ?? '').trim() || null,
    author: cleanName(row?.author),
    pages: Number.isFinite(pages) && pages > 0 ? pages : null,
    size: String(row?.contentSize ?? '').trim() || null,
    collections: [collection],
  };
}

/** Same document in several collections becomes one entry; newest first, undated last. */
export function mergeDocs(lists) {
  const byId = new Map();
  for (const doc of lists.flat()) {
    const have = byId.get(doc.id);
    if (!have) byId.set(doc.id, doc);
    else for (const c of doc.collections) if (!have.collections.includes(c)) have.collections.push(c);
  }
  return [...byId.values()].sort((a, b) => {
    if ((a.date === null) !== (b.date === null)) return a.date === null ? 1 : -1;
    return (b.date ?? 0) - (a.date ?? 0) || a.title.localeCompare(b.title);
  });
}

// ---------- network steps ----------
async function siteIdFor(epaId) {
  // same request the app makes, so it is known to work; the first row's site_id is the cumulis id
  const url = `${ENVIRO}${encodeURIComponent(epaId)}/left/sems.envirofacts_contaminants/site_id/equals/fk_site_id/json`;
  const rows = await request(url, true);
  for (const r of Array.isArray(rows) ? rows : []) {
    const id = String(r?.site_id ?? '').trim();
    if (/^\d{7}$/.test(id)) return id;
  }
  return null;
}

async function buildSite(epaId) {
  const siteId = await siteIdFor(epaId);
  const base = { epaId, siteId, fetchedAt: Date.now(), collections: [], docs: [] };
  if (!siteId) return base;

  const html = await request(`${PROFILE}?fuseaction=second.docdata&id=${siteId}`, false);
  const cols = parseCollections(html, siteId);
  const lists = [];
  for (const c of cols) {
    const json = await request(
      `${DOC_HOST}src/cachejson/${c.region}/${c.type}/${c.colid}`,
      true,
    );
    if (!json || !Array.isArray(json.data)) throw new Error(`collection ${c.colid}: no data array`);
    const name = json.meta?.collection_name || c.title;
    lists.push(json.data.map((row) => cleanDoc(row, c.region, name)).filter(Boolean));
    base.collections.push({ title: name, type: c.type, colid: c.colid, count: json.data.length });
  }
  base.docs = mergeDocs(lists);
  return base;
}

// ---------- main ----------
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d;
};

// freshness comes from fetchedAt inside the file, not its modified time: a git checkout resets modified times
async function isFresh(file, maxAgeDays) {
  try {
    const t = JSON.parse(await readFile(file, 'utf8')).fetchedAt;
    return typeof t === 'number' && Date.now() - t < maxAgeDays * 86_400_000;
  } catch {
    return false;
  }
}

async function main() {
  const maxAge = Number(opt('max-age', '30'));
  const only = opt('only', '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const limit = Number(opt('limit', '0'));
  const budgetMs = Number(opt('budget', '0')) * 60_000; // 0 = no limit
  const outDir = path.resolve(opt('out', DEFAULT_OUT));
  const started = Date.now();

  const geo = JSON.parse(await readFile(GEOJSON, 'utf8'));
  let ids = [...new Set(geo.features.map((f) => f?.properties?.EPA_ID).filter(Boolean))];
  ids = ids.filter((id) => /^[A-Za-z0-9_-]+$/.test(id));
  if (only.length) ids = ids.filter((id) => only.includes(id));
  if (flag('existing')) {
    const have = new Set(
      (await readdir(outDir).catch(() => []))
        .filter((f) => f.endsWith('.json'))
        .map((f) => f.slice(0, -5)),
    );
    ids = ids.filter((id) => have.has(id));
  }
  if (limit > 0) ids = ids.slice(0, limit);
  await mkdir(outDir, { recursive: true });

  let done = 0;
  let skipped = 0;
  let empty = 0;
  const failed = [];
  for (const [i, epaId] of ids.entries()) {
    const file = path.join(outDir, `${epaId}.json`);
    const tag = `[${i + 1}/${ids.length}] ${epaId}`;
    if (!flag('force') && (await isFresh(file, maxAge))) {
      skipped++;
      continue;
    }
    if (budgetMs > 0 && Date.now() - started > budgetMs) {
      console.log('time budget used up: the next run carries on with the rest');
      break;
    }
    try {
      const site = await buildSite(epaId);
      await writeFile(file, JSON.stringify(site), 'utf8');
      if (site.docs.length === 0) empty++;
      done++;
      console.log(`${tag}: ${site.docs.length} documents in ${site.collections.length} collection(s)`);
    } catch (e) {
      failed.push(epaId);
      console.log(`${tag}: FAILED ${e.message}`);
    }
  }
  console.log(
    `\ndone ${done} (${empty} with no documents), skipped ${skipped} (fresh), failed ${failed.length}`,
  );
  if (failed.length) console.log(`re-run to retry: ${failed.join(',')}`);
  process.exitCode = failed.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
