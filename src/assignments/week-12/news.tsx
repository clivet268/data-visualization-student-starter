export interface NewsItem {
  title: string;
  link: string;
  date: number | null; // ms since epoch, null if the feed gave none
}

export interface NewsData {
  latest: NewsItem[]; // spills / hazardous events from every feed, newest first
  superfund: NewsItem[]; // superfund feed only, newest first
}

// EPA's feeds can't be read from a browser (no CORS headers), so scripts/fetch-news.mjs downloads them slowly on a
// schedule (.github/workflows/news.yml) and saves public/data/news.json. The page only reads that same-origin file.
const NEWS_URL = `${import.meta.env.BASE_URL}data/news.json`;

function safeLink(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

function cleanList(list: unknown): NewsItem[] {
  if (!Array.isArray(list)) return [];
  return list.flatMap((it: Record<string, unknown>): NewsItem[] => {
    const link = safeLink(it?.link);
    const title = typeof it?.title === 'string' ? it.title.trim() : '';
    const date = typeof it?.date === 'number' && Number.isFinite(it.date) ? it.date : null;
    return link && title ? [{ title, link, date }] : [];
  });
}

let inflight: Promise<NewsData> | null = null; // React StrictMode runs effects twice in dev; share one fetch

export function loadNews(): Promise<NewsData> {
  if (!inflight) {
    inflight = fetch(NEWS_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`news.json ${res.status}`);
        return res.json();
      })
      .then((json): NewsData => ({ latest: cleanList(json?.latest), superfund: cleanList(json?.superfund) }))
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}
