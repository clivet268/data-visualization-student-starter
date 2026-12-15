import { useEffect, useState } from 'react';

// One EPA document for a site. EPA's servers refuse requests from other websites (CORS), so the list is
// built by a GitHub Action (scripts/fetch-site-docs.mjs) into the `site-docs-data` branch of this repo.
// The app reads it from raw.githubusercontent.com. A site that has not been built yet can be requested:
// that opens a prefilled GitHub issue, which starts the Action, and the app polls until the file appears.
export interface SiteDoc {
  id: string; // SEMS Doc ID
  title: string;
  date: number | null; // ms since epoch (UTC midnight), null = undated
  link: string; // PDF page on semspub.epa.gov
  ou: string | null; // operable unit, if any
  author: string | null;
  pages: number | null;
  size: string | null;
  collections: string[];
}

export type DocsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'missing'; request: (() => void) | null } // request = null when there is no repo to ask
  | { status: 'waiting' } // request sent, waiting for the Action to publish the file
  | { status: 'ready'; docs: SiteDoc[]; fetchedAt: number | null };

interface SiteDocsFile {
  docs: SiteDoc[];
  fetchedAt: number | null;
}

const baseUrl = import.meta.env.BASE_URL;
const DOC_HOST = 'https://semspub.epa.gov/';
const DATA_BRANCH = 'site-docs-data'; // keep in sync with .github/workflows/site-docs.yml
const HOVER_DELAY_MS = 200; // hovering sweeps over many sites; only load the one the mouse rests on
const POLL_MS = 15_000;
const WAIT_MAX_MS = 8 * 60_000;

// "owner/repo" that holds the data branch. On GitHub Pages it is read from the address
// (owner.github.io/repo/); for local testing against real data set VITE_DATA_REPO=owner/repo in .env.local
function dataRepo(): string | null {
  const fromEnv = import.meta.env.VITE_DATA_REPO;
  if (typeof fromEnv === 'string' && /^[\w.-]+\/[\w.-]+$/.test(fromEnv)) return fromEnv;
  const host = window.location.hostname;
  const repo = baseUrl.split('/').filter(Boolean)[0];
  return host.endsWith('.github.io') && repo ? `${host.split('.')[0]}/${repo}` : null;
}

function fileUrl(epaId: string): { url: string; raw: boolean } {
  const name = `${encodeURIComponent(epaId)}.json`;
  const repo = dataRepo();
  return repo
    ? { url: `https://raw.githubusercontent.com/${repo}/${DATA_BRANCH}/site-docs/${name}`, raw: true }
    : { url: `${baseUrl}data/site-docs/${name}`, raw: false }; // local public/ folder (npm run dev)
}

function requestUrl(epaId: string): string | null {
  const repo = dataRepo();
  if (!repo) return null;
  const body =
    `Opened from the Spillover app to request the EPA document list for ${epaId}.\n\n` +
    `A GitHub Action builds it and closes this issue; just press "Submit new issue".`;
  return (
    `https://github.com/${repo}/issues/new?title=${encodeURIComponent(`site-docs: ${epaId}`)}` +
    `&body=${encodeURIComponent(body)}`
  );
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

// only keeps well-formed rows, and only links that point at EPA's document host
function cleanDocs(list: unknown): SiteDoc[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  return list.flatMap((r: Record<string, unknown>): SiteDoc[] => {
    const id = str(r?.id);
    const title = str(r?.title);
    const link = str(r?.link);
    if (!id || !title || !link || !link.startsWith(DOC_HOST) || seen.has(id)) return [];
    seen.add(id);
    return [
      {
        id,
        title,
        link,
        date: typeof r.date === 'number' && Number.isFinite(r.date) ? r.date : null,
        ou: str(r.ou),
        author: str(r.author),
        pages: typeof r.pages === 'number' ? r.pages : null,
        size: str(r.size),
        collections: Array.isArray(r.collections)
          ? r.collections.filter((c): c is string => typeof c === 'string')
          : [],
      },
    ];
  });
}

// null = no file for this site. bust skips the CDN's 5 minute cache (used while waiting for a build)
async function fetchFile(epaId: string, bust = false): Promise<SiteDocsFile | null> {
  const { url, raw } = fileUrl(epaId);
  const res = await fetch(bust ? `${url}?t=${Date.now()}` : url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`site docs ${res.status}`);
  // raw.githubusercontent serves JSON as text/plain; the Vite dev server answers a missing file with index.html
  if (!raw && !(res.headers.get('content-type') ?? '').includes('json')) return null;
  const json = await res.json();
  return {
    docs: cleanDocs(json?.docs),
    fetchedAt: typeof json?.fetchedAt === 'number' ? json.fetchedAt : null,
  };
}

const cache = new Map<string, Promise<SiteDocsFile | null>>();

/** Cached for the session; failures are not cached. */
export function loadSiteDocs(epaId: string): Promise<SiteDocsFile | null> {
  let p = cache.get(epaId);
  if (!p) {
    p = fetchFile(epaId).catch((err) => {
      cache.delete(epaId);
      throw err;
    });
    cache.set(epaId, p);
  }
  return p;
}

const IDLE: DocsState = { status: 'idle' };
const LOADING: DocsState = { status: 'loading' };
const MISSING: DocsState = { status: 'missing', request: null };
const readyOf = (f: SiteDocsFile): DocsState => ({
  status: 'ready',
  docs: f.docs,
  fetchedAt: f.fetchedAt,
});

export function useSiteDocs(epaId: string | undefined): DocsState {
  const [res, setRes] = useState<{ id: string; state: DocsState } | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null); // site whose build was requested

  useEffect(() => {
    if (!epaId) return;
    let live = true;
    const timer = window.setTimeout(() => {
      loadSiteDocs(epaId).then(
        (file) => {
          if (live) setRes({ id: epaId, state: file ? readyOf(file) : MISSING });
        },
        () => {
          if (live) setRes({ id: epaId, state: { status: 'error' } });
        },
      );
    }, HOVER_DELAY_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [epaId]);

  // after a request, look for the file every POLL_MS until it shows up (or give up)
  useEffect(() => {
    if (!epaId || waiting !== epaId) return;
    let live = true;
    let timer = 0;
    const started = Date.now();
    const next = () => {
      if (Date.now() - started > WAIT_MAX_MS) setWaiting(null);
      else timer = window.setTimeout(tick, POLL_MS);
    };
    const tick = () => {
      fetchFile(epaId, true).then(
        (file) => {
          if (!live) return;
          if (!file) return next();
          cache.set(epaId, Promise.resolve(file));
          setRes({ id: epaId, state: readyOf(file) });
          setWaiting(null);
        },
        () => {
          if (live) next();
        },
      );
    };
    timer = window.setTimeout(tick, POLL_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [epaId, waiting]);

  if (!epaId) return IDLE;
  const state = res && res.id === epaId ? res.state : LOADING;
  if (state.status !== 'missing') return state;
  if (waiting === epaId) return { status: 'waiting' };
  const url = requestUrl(epaId);
  return {
    status: 'missing',
    request: url
      ? () => {
          window.open(url, '_blank', 'noopener');
          setWaiting(epaId);
        }
      : null,
  };
}
