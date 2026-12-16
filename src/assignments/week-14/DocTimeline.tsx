import { useRef, useState, type ReactNode } from 'react';
import styles from './spillover.module.css';
import type { DocsState, SiteDoc } from './siteDocs';
import { DocGraph } from './DocGraph';
import { metaOf } from './docBins';

const PREVIEW = 10; // what a collapsed list shows
const STEP = 25; // each expand reveals this many more
const MODE_KEY = 'spillover:doctimeline:v1'; // 'condensed' | 'list'

const readCondensed = () => {
  try {
    return localStorage.getItem(MODE_KEY) === 'condensed';
  } catch {
    return false; // storage blocked: use the list
  }
};
const writeCondensed = (on: boolean) => {
  try {
    localStorage.setItem(MODE_KEY, on ? 'condensed' : 'list');
  } catch {
    /* saving is best effort */
  }
};

// dates are stored at UTC midnight, so format them in UTC or they land on the previous day
const fmtDay = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmtBuilt = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

// the whole "Document Timeline" box. Give it key={epaId} so the expanded list resets when the site changes
export function DocTimeline({ state, epaId }: { state: DocsState; epaId: string }) {
  const [shown, setShown] = useState(PREVIEW);
  const [condensed, setCondensed] = useState(readCondensed);
  const [animate, setAnimate] = useState(false); // true once the person switches views
  const boxRef = useRef<HTMLDivElement>(null);

  const canGraph = state.status === 'ready' && state.docs.length > 0;

  const toggle = () => {
    const on = !condensed;
    setCondensed(on);
    setAnimate(on);
    writeCondensed(on);
    if (on) {
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      // the graph fills the scroll area, so bring the box to the top of it
      requestAnimationFrame(() =>
        boxRef.current?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' }),
      );
    }
  };

  const renderList = (docs: SiteDoc[]) => {
    // docs arrive newest first (undated last); a year heading goes in whenever the year changes
    const rows: ReactNode[] = [];
    let lastYear: string | null = null;
    for (const d of docs.slice(0, shown)) {
      const year = d.date === null ? 'Undated' : String(new Date(d.date).getUTCFullYear());
      if (year !== lastYear) {
        rows.push(
          <li key={`y-${year}`} className={styles.docYear}>
            {year}
          </li>,
        );
        lastYear = year;
      }
      const meta = metaOf(d);
      rows.push(
        <li key={d.id} className={styles.docItem}>
          <div className={styles.docMeta}>{d.date !== null ? fmtDay(d.date) : 'Undated'}</div>
          <a className={styles.docLink} href={d.link} target="_blank" rel="noreferrer">
            {d.title}
          </a>
          {meta && <div className={styles.docMeta}>{meta}</div>}
        </li>,
      );
    }
    const canMore = shown < docs.length;
    const canCollapse = shown > PREVIEW;
    return (
      <>
        <ul className={styles.docTimeline}>{rows}</ul>
        {(canMore || canCollapse) && (
          <div className={styles.newsMore}>
            <div className={styles.titleGroup}>
              {canMore && (
                <button
                  type="button"
                  className={styles.groupButton}
                  onClick={() => setShown(shown + STEP)}
                >
                  Show {Math.min(STEP, docs.length - shown)} more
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
      </>
    );
  };

  let body: ReactNode;
  if (state.status === 'idle') {
    body = <div className={styles.muted}>No site selected.</div>;
  } else if (state.status === 'loading') {
    body = <div className={styles.muted}>Loading documents…</div>;
  } else if (state.status === 'error') {
    body = <div className={styles.muted}>Couldn't load the document list.</div>;
  } else if (state.status === 'waiting') {
    body = (
      <div className={styles.muted}>
        Requested. GitHub is fetching this site's documents from EPA; the list appears here by
        itself, usually within a minute or two.
      </div>
    );
  } else if (state.status === 'missing') {
    body = (
      <>
        <div className={styles.muted}>
          This site's document list hasn't been loaded yet.
          {!state.request && (
            <>
              {' '}
              Locally, run <code>node scripts/fetch-site-docs.mjs --only {epaId}</code> and reload.
            </>
          )}
        </div>
        {state.request && (
          <div className={styles.newsMore}>
            <button
              type="button"
              className={`${styles.titleButton} ${styles.smallButton}`}
              onClick={state.request}
              title="Opens a prefilled GitHub issue; submit it (needs a free GitHub account) and a GitHub Action builds the list"
            >
              Request document list
            </button>
          </div>
        )}
      </>
    );
  } else if (state.docs.length === 0) {
    body = <div className={styles.muted}>No documents listed by EPA.</div>;
  } else {
    const { docs, fetchedAt } = state;
    body = (
      <>
        <div className={styles.muted}>
          {docs.length} document{docs.length === 1 ? '' : 's'}
          {fetchedAt !== null && ` · list built ${fmtBuilt(fetchedAt)}`}
        </div>
        {condensed ? <DocGraph docs={docs} animate={animate} /> : renderList(docs)}
      </>
    );
  }

  return (
    <div ref={boxRef} className={styles.contentbox}>
      <div className={`${styles.contentboxname} ${styles.docHead}`}>
        <span>Document Timeline</span>
        {canGraph && (
          <button
            type="button"
            aria-pressed={condensed}
            className={`${styles.titleButton} ${styles.docToggle} ${condensed ? styles.titleButtonActive : ''}`}
            title="Show every document as a dot, in rows of time that fit this box"
            onClick={toggle}
          >
            Condensed
          </button>
        )}
      </div>
      <div className={styles.contentboxvalue}>{body}</div>
    </div>
  );
}
