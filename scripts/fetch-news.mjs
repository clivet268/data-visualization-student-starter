// Slowly downloads EPA's RSS feeds (one request at a time, with pauses) and saves public/data/news.json.
// Run by hand with:  node scripts/fetch-news.mjs   (Node 18+). If every feed fails, the old file is left alone.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const EPA = 'https://www.epa.gov/newsreleases/search/rss/subject/';
const FEEDS = {
  superfund: [`${EPA}superfund-and-brownfields-226213`, `${EPA}superfund-and-brownfields`],
  emergency: [`${EPA}emergency-response-226193`, `${EPA}emergency-response`],
  hazwaste: [`${EPA}hazardous-waste`],
};
const OUT = 'public/data/news.json';
const PAUSE_MS = 5000; // wait between every request
const TIMEOUT_MS = 30000;
const KEEP = 100; // items kept per list

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function decode(s) {
  return s
    .split('<![CDATA[').join('')
    .split(']]>').join('')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

function tag(block, name) {
  const start = block.indexOf(`<${name}`);
  if (start < 0) return '';
  const open = block.indexOf('>', start);
  const end = block.indexOf(`</${name}>`, open);
  if (open < 0 || end < 0) return '';
  return decode(block.slice(open + 1, end)).trim();
}

function parse(xml) {
  return xml
    .split('<item')
    .slice(1)
    .flatMap((block) => {
      const title = tag(block, 'title');
      const link = tag(block, 'link');
      const t = Date.parse(tag(block, 'pubDate'));
      return title && link ? [{ title, link, date: Number.isNaN(t) ? null : t }] : [];
    });
}

async function fetchFeed(urls) {
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; spillover-news/1.0)', Accept: 'application/rss+xml, text/xml' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!text.includes('<rss')) throw new Error('not an RSS document');
      const items = parse(text);
      console.log(`ok    ${url} (${items.length} items)`);
      await sleep(PAUSE_MS);
      if (items.length > 0) return items;
    } catch (e) {
      console.log(`fail  ${url}: ${e.message}`);
      await sleep(PAUSE_MS);
    }
  }
  return [];
}

// de-duplicates by link and sorts newest first (undated items go last)
function merge(lists) {
  const seen = new Set();
  const out = [];
  for (const list of lists) {
    for (const it of list) {
      if (seen.has(it.link)) continue;
      seen.add(it.link);
      out.push(it);
    }
  }
  return out.sort((a, b) => (b.date ?? 0) - (a.date ?? 0)).slice(0, KEEP);
}

let old = { latest: [], superfund: [] };
try {
  old = JSON.parse(await readFile(OUT, 'utf8'));
} catch {
  /* first run */
}

const superfund = await fetchFeed(FEEDS.superfund);
const emergency = await fetchFeed(FEEDS.emergency);
const hazwaste = await fetchFeed(FEEDS.hazwaste);

if (superfund.length + emergency.length + hazwaste.length === 0) {
  console.log('Every feed failed; leaving the existing file alone.');
  process.exit(0);
}

const data = {
  latest: merge([superfund, emergency, hazwaste, old.latest ?? []]),
  superfund: merge([superfund, old.superfund ?? []]),
};
await mkdir('public/data', { recursive: true });
await writeFile(OUT, JSON.stringify(data, null, 1) + '\n');
console.log(`wrote ${OUT}: ${data.latest.length} latest, ${data.superfund.length} superfund`);
