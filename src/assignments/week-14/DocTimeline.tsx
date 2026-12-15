import { useState, type ReactNode } from 'react';
import styles from './spillover.module.css';
import type { DocsState } from './siteDocs';

const PREVIEW = 10; // what a collapsed timeline shows
const STEP = 25; // each expand reveals this many more

// dates are stored at UTC midnight, so format them in UTC or they land on the previous day
const fmtDay = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
const fmtFull = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

// give this a key={epaId} so the expanded state resets when the site changes
export function DocTimeline({ state, epaId }: { state: DocsState; epaId: string }) {
  const [shown, setShown] = useState(PREVIEW);

  if (state.status === 'idle') return <div className={styles.muted}>No site selected.</div>;
  if (state.status === 'loading') return <div className={styles.muted}>Loading documents…</div>;
  if (state.status === 'error')
    return <div className={styles.muted}>Couldn't load the document list.</div>;
  if (state.status === 'waiting')
    return (
      <div className={styles.muted}>
        Requested. GitHub is fetching this site's documents from EPA; the list appears here by
        itself, usually within a minute or two.
      </div>
    );
  if (state.status === 'missing')
    return (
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

  const { docs, fetchedAt } = state;
  if (docs.length === 0) return <div className={styles.muted}>No documents listed by EPA.</div>;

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
    const meta = [
      d.collections[0],
      d.ou && d.ou !== '00' ? `OU ${d.ou}` : null,
      d.pages ? `${d.pages} pp` : null,
      d.size,
    ]
      .filter(Boolean)
      .join(' · ');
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
      <div className={styles.muted}>
        {docs.length} document{docs.length === 1 ? '' : 's'}
        {fetchedAt !== null && ` · list built ${fmtFull(fetchedAt)}`}
      </div>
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
              <button type="button" className={styles.groupButton} onClick={() => setShown(PREVIEW)}>
                Collapse
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
