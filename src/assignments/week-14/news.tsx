export interface NewsItem {
  title: string;
  link: string;
  date: number | null; // ms since epoch, null if the API gave none
  source: string | null; // issuing agency(ies), null if none
}

export interface Topic {
  id: string;
  label: string; // tab label
  term: string; // Federal Register search term; quotes make it a phrase
}

// one tab each; add or remove entries freely
export const TOPICS: Topic[] = [
  { id: 'superfund', label: 'Superfund', term: 'superfund' },
  { id: 'spill', label: 'Chemical spill', term: '"chemical spill"' },
  { id: 'contamination', label: 'Contamination', term: '"chemical contamination"' },
  { id: 'pollution', label: 'Pollution', term: 'pollution' },
  { id: 'hazwaste', label: 'Hazardous waste', term: '"hazardous waste"' },
  { id: 'pfas', label: 'PFAS', term: 'PFAS' },
  { id: 'oil', label: 'Oil spill', term: '"oil spill"' },
  { id: 'groundwater', label: 'Groundwater', term: '"groundwater contamination"' },
];

// Federal Register API: free, no key. Called straight from the browser (it sends CORS headers), so no scheduled job is needed.
const API = 'https://www.federalregister.gov/api/v1/documents.json';
const FIELDS = ['title', 'html_url', 'publication_date', 'agency_names'];
const PER_PAGE = 30;

const SEARCH_GAP_MS = 3000; // user searches: at most one network request per this long

// ---- persistent cache (localStorage), one key per search term ----
const PREFIX = 'spillover:news:v1:'; // bump if the stored shape changes
const TTL_MS = 6 * 60 * 60 * 1000; // new notices appear daily at most; refetch after 6 hours

function safeLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

// accepts both raw API rows and our own stored rows
function cleanList(list: unknown): NewsItem[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((it: Record<string, unknown>): NewsItem[] => {
    const link = safeLink(it?.link ?? it?.html_url);
    const title = typeof it?.title === 'string' ? it.title.trim() : '';
    let date: number | null = null;
    if (typeof it?.date === 'number' && Number.isFinite(it.date)) date = it.date;
    else if (typeof it?.publication_date === 'string') {
      const t = Date.parse(it.publication_date);
      date = Number.isFinite(t) ? t : null;
    }
    let source: string | null = null;
    if (typeof it?.source === 'string') source = it.source;
    else if (Array.isArray(it?.agency_names))
      source = it.agency_names.slice(0, 2).join(', ') || null;
    return link && title ? [{ title, link, date, source }] : [];
  });
}

const keyOf = (term: string) => PREFIX + term.trim().toLowerCase();

function readCache(term: string, allowStale: boolean): NewsItem[] | null {
  try {
    const raw = localStorage.getItem(keyOf(term));
    if (!raw) return null;
    const e = JSON.parse(raw);
    if (!e || typeof e.t !== 'number' || !Array.isArray(e.d)) return null;
    if (!allowStale && Date.now() - e.t > TTL_MS) return null;
    return cleanList(e.d);
  } catch {
    return null; // storage blocked or entry corrupt: just fetch
  }
}

// frees room by deleting the oldest quarter of our entries
function evictOldest(): void {
  const found: { k: string; t: number }[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith(PREFIX)) continue;
    let t = 0;
    try {
      t = JSON.parse(localStorage.getItem(k) ?? '')?.t ?? 0;
    } catch {
      /* unreadable counts as oldest */
    }
    found.push({ k, t });
  }
  found.sort((a, b) => a.t - b.t);
  found
    .slice(0, Math.max(1, Math.ceil(found.length / 4)))
    .forEach((f) => localStorage.removeItem(f.k));
}

function writeCache(term: string, items: NewsItem[]): void {
  const payload = JSON.stringify({ t: Date.now(), d: items });
  try {
    localStorage.setItem(keyOf(term), payload);
  } catch {
    try {
      evictOldest();
      localStorage.setItem(keyOf(term), payload);
    } catch {
      /* caching is best effort */
    }
  }
}

// ---- network ----
let lastSearchAt = 0;
/** ms until the next user search may hit the network (0 = now) */
export function searchWaitMs(): number {
  return Math.max(0, lastSearchAt + SEARCH_GAP_MS - Date.now());
}

const inflight = new Map<string, Promise<NewsItem[]>>(); // StrictMode runs effects twice in dev; share one fetch

async function download(term: string): Promise<NewsItem[]> {
  const p = new URLSearchParams();
  p.set('conditions[term]', term);
  p.set('order', 'newest');
  p.set('per_page', String(PER_PAGE));
  for (const f of FIELDS) p.append('fields[]', f);
  const res = await fetch(`${API}?${p}`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Federal Register ${res.status}`);
  const json = await res.json();
  const items = cleanList(json?.results);
  writeCache(term, items);
  return items;
}

/**
 * Fresh cache first, then the network. A failed fetch falls back to an older cached copy if there is one.
 * limited = true is for typed searches: a network request is refused (throws) if one went out less than 5 s ago.
 * Cache hits never count against the limit.
 */
export async function loadNews(
  term: string,
  limited = false,
): Promise<{ items: NewsItem[]; fromCache: boolean }> {
  const fresh = readCache(term, false);
  if (fresh) return { items: fresh, fromCache: true };

  const key = keyOf(term);
  let p = inflight.get(key);
  if (!p) {
    if (limited) {
      if (searchWaitMs() > 0) throw new Error('rate limited');
      lastSearchAt = Date.now();
    }
    p = download(term).finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  try {
    return { items: await p, fromCache: false };
  } catch (err) {
    const stale = readCache(term, true);
    if (stale) return { items: stale, fromCache: true };
    throw err;
  }
}
