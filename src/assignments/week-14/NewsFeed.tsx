import { useEffect, useRef, useState, type FormEvent } from 'react';
import styles from './spillover.module.css';
import { SlidePanel } from './SlidePanel';
import { loadNews, searchWaitMs, TOPICS, type NewsItem } from './news';

const PREVIEW = 2; // what a collapsed section shows
const STEP = 10; // each expand reveals this many more
const SEARCH = 'search'; // id of the search option

interface Feed {
  items: NewsItem[];
  loading: boolean;
  error: boolean;
}
const LOADING: Feed = { items: [], loading: true, error: false };
const IDLE: Feed = { items: [], loading: false, error: false };

const fmtDate = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

interface SectionProps {
  title?: string;
  feed: Feed;
  errorText: string;
  onRetry?: () => void;
}

function FeedSection({ title, feed, errorText, onRetry }: SectionProps) {
  const { items, loading, error } = feed;
  const [shown, setShown] = useState(STEP);
  const canMore = shown < items.length;
  const canCollapse = shown > PREVIEW;

  return (
    <div className={styles.newsList}>
      {title}
      {loading && <div className={styles.muted}>Loading…</div>}
      {!loading && error && (
        <div className={styles.muted}>
          {errorText}{' '}
          {onRetry && (
            <button
              type="button"
              className={`${styles.titleButton} ${styles.smallButton}`}
              onClick={onRetry}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {!loading && !error && items.length === 0 && (
        <div className={styles.muted}>Nothing found</div>
      )}
      {items.slice(0, shown).map((it) => (
        <div key={it.link} data-news-item className={`${styles.contentbox} ${styles.newsItem}`}>
          <div className={styles.contentboxname}>
            {it.date !== null ? fmtDate(it.date) : 'Undated'}
          </div>
          <div className={styles.contentboxvalue}>
            <a className={styles.newsLink} href={it.link} target="_blank" rel="noreferrer">
              {it.title}
            </a>
            {it.source && <div className={styles.muted}>{it.source}</div>}
          </div>
        </div>
      ))}
      {(canMore || canCollapse) && (
        <div className={styles.newsMore}>
          <div className={styles.titleGroup}>
            {canMore && (
              <button
                type="button"
                className={styles.groupButton}
                onClick={() => setShown(shown + STEP)}
              >
                Show {Math.min(STEP, items.length - shown)} more
              </button>
            )}
            {canCollapse && (
              <button
                type="button"
                className={styles.groupButton}
                onClick={() => setShown(PREVIEW)}
              >
                Collapse
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function NewsFeed() {
  const [tab, setTab] = useState<string>(TOPICS[0].id);
  const [feeds, setFeeds] = useState<Record<string, Feed>>({});
  const [attempt, setAttempt] = useState(0); // bumped by Retry
  const requested = useRef(new Set<string>()); // topics already fetched (or in flight)
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // every 60 s glide to the next loaded entry; at the bottom, glide back to the top (timer restarts when the topic changes)
  useEffect(() => {
    const id = setInterval(() => {
      const box = scrollRef.current;
      if (!box) return;
      const base = box.getBoundingClientRect().top;
      const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
      const next = [...box.querySelectorAll<HTMLElement>('[data-news-item]')].find(
        (el) => el.getBoundingClientRect().top - base > 2,
      );
      const top = atBottom || !next ? 0 : box.scrollTop + next.getBoundingClientRect().top - base;
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      box.scrollTo({ top, behavior: calm ? 'auto' : 'smooth' });
    }, 60_000);
    return () => clearInterval(id);
  }, [tab]);

  // close the topic menu on an outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  // topics load the first time they are opened (and come from the cache when they can)
  useEffect(() => {
    const topic = TOPICS.find((t) => t.id === tab);
    if (!topic || requested.current.has(topic.id)) return;
    requested.current.add(topic.id);
    setFeeds((f) => ({ ...f, [topic.id]: LOADING }));
    loadNews(topic.term)
      .then(({ items }) =>
        setFeeds((f) => ({ ...f, [topic.id]: { items, loading: false, error: false } })),
      )
      .catch(() => {
        requested.current.delete(topic.id); // lets Retry (or reopening the topic) try again
        setFeeds((f) => ({ ...f, [topic.id]: { items: [], loading: false, error: true } }));
      });
  }, [tab, attempt]);

  // ---- search ----
  const [query, setQuery] = useState('');
  const [searched, setSearched] = useState('');
  const [results, setResults] = useState<Feed>(IDLE);
  const [until, setUntil] = useState(0); // time the next search is allowed
  const [now, setNow] = useState(() => Date.now());
  const wait = Math.max(0, Math.ceil((until - now) / 1000));

  useEffect(() => {
    if (until <= Date.now()) return;
    setNow(Date.now());
    const id = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= until) clearInterval(id);
    }, 250);
    return () => clearInterval(id);
  }, [until]);

  const runSearch = (e: FormEvent) => {
    e.preventDefault();
    const term = query.trim().slice(0, 80);
    if (!term || results.loading || wait > 0) return;
    setSearched(term);
    setResults(LOADING);
    loadNews(term, true)
      .then(({ items }) => setResults({ items, loading: false, error: false }))
      .catch(() => setResults({ items: [], loading: false, error: true }))
      .finally(() => {
        const w = searchWaitMs(); // 0 when the answer came from the cache
        if (w > 0) {
          setNow(Date.now());
          setUntil(Date.now() + w);
        }
      });
  };

  const options = [
    ...TOPICS.map((t) => ({ id: t.id, label: t.label })),
    { id: SEARCH, label: 'Search' },
  ];
  const currentLabel = options.find((o) => o.id === tab)?.label ?? '';
  const topic = TOPICS.find((t) => t.id === tab);
  const canSearch = query.trim() !== '' && !results.loading && wait === 0;

  return (
    <SlidePanel id="news" edge={30} side="left" placement={styles.newsFeed}>
      <div className={styles.boxTitle}>News</div>

      <div className={styles.newsBar}>
        <div className={styles.statusFilter} ref={menuRef}>
          <button
            type="button"
            className={`${styles.titleButton} ${styles.smallButton}`}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {currentLabel} {menuOpen ? '▴' : '▾'}
          </button>
          {menuOpen && (
            <div className={`${styles.dropdownMenu} ${styles.newsMenu}`} role="menu">
              {options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={o.id === tab}
                  className={`${styles.dropdownItem} ${styles.newsOption} ${o.id === tab ? styles.newsOptionActive : ''}`}
                  onClick={() => {
                    setTab(o.id);
                    setMenuOpen(false);
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {tab === SEARCH && (
          <form className={styles.newsSearchForm} onSubmit={runSearch}>
            <input
              id="news_search"
              name="news_search"
              type="search"
              className={styles.searchInput}
              placeholder="Search keyword…"
              aria-label="Search the Federal Register"
              maxLength={80}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="submit"
              className={`${styles.titleButton} ${styles.smallButton}`}
              disabled={!canSearch}
            >
              {wait > 0 ? `Search (${wait}s)` : 'Search'}
            </button>
          </form>
        )}
      </div>

      <div className={styles.boxScroll} ref={scrollRef}>
        {topic && (
          <FeedSection
            key={topic.id}
            title={topic.label}
            feed={feeds[topic.id] ?? LOADING}
            errorText="Couldn't reach the Federal Register."
            onRetry={() => setAttempt((a) => a + 1)}
          />
        )}

        {tab === SEARCH &&
          (searched === '' ? (
            <div className={styles.contentbox}>
              <div className={styles.contentboxvalue}>
                <div className={styles.muted}>
                  Search Federal Register rules and notices by keyword.
                </div>
              </div>
            </div>
          ) : (
            <FeedSection
              key={searched}
              title={`Results for “${searched}”`}
              feed={results}
              errorText="Search failed. Try again in a moment."
            />
          ))}
      </div>
    </SlidePanel>
  );
}
