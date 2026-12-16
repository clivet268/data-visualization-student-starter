import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import styles from './spillover.module.css';
import type { SiteDoc } from './siteDocs';
import { fmtYMD, makeBins, metaOf, unitLabel } from './docBins';

const ROW_MIN = 24; // px per bin: sets how many bins fit
const ROW_MAX = 44;
const DOT = 13; // px, keep in sync with .docGraphDot
const DOT_STEP = 16; // widest spacing between a row's dots; crowded rows overlap instead
// intro timing in ms, keep in sync with the .docGraphPlay rules: hold 500, drop 500, lines 500, spread 750
const DRAW_AT = 1000;
const DRAW_MS = 500;
const SPREAD_MS = 750;
const INTRO_MS = 2250;
const GRAPH_MIN = 200;
const GRAPH_MAX = 1200;
const CHROME = 120; // header, padding and legend around the graph inside the box
const MAX_PINNED = 3;
const HOVER_DOCS = 5; // a hover tooltip can't scroll, so it lists a few and says how many more
const TIP_GAP = 12;
const TIP_MARGIN = 8;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
interface Tip {
  key: string;
  title: string;
  docs: SiteDoc[];
}
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const overlapArea = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

// the nearest ancestor that scrolls (the panel's scroll area): the graph is sized to it
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll') return p;
  }
  return null;
}

// animate = play the intro (only when the person has just switched to this view)
export function DocGraph({ docs, animate }: { docs: SiteDoc[]; animate: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLElement | null>(null);
  const [avail, setAvail] = useState(0); // height of the scroll area around us
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string[]>([]); // bin keys, oldest first
  const dotEls = useRef(new Map<string, HTMLButtonElement>());
  const tipEls = useRef(new Map<string, HTMLDivElement>());
  const shownRef = useRef<string[]>([]);

  const trackRef = useRef<HTMLSpanElement>(null); // the first row's track; all are equally wide
  const [trackW, setTrackW] = useState(0);
  const [playing, setPlaying] = useState(
    () => animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  // Size to the box we sit in; the panel's "fill screen" button makes it taller, hence more bins.
  // Measured before the first paint so the intro starts from the final layout.
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    const sp = scrollParent(wrap);
    scrollRef.current = sp;
    const measure = () => {
      setAvail(sp?.clientHeight ?? 0);
      setTrackW(trackRef.current?.clientWidth ?? 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    if (sp) ro.observe(sp);
    return () => ro.disconnect();
  }, []);

  // drop the animation classes afterwards, so a later resize doesn't replay anything
  useEffect(() => {
    if (!playing) return;
    const t = window.setTimeout(() => setPlaying(false), INTRO_MS + 100);
    return () => window.clearTimeout(t);
  }, [playing]);

  const H = clamp(avail - CHROME, GRAPH_MIN, GRAPH_MAX);
  const maxBins = Math.max(3, Math.floor(H / ROW_MIN));
  const { bins, step } = useMemo(() => makeBins(docs, maxBins), [docs, maxBins]);
  const rowH = clamp(Math.floor(H / bins.length), ROW_MIN, ROW_MAX);
  const peak = bins.reduce((m, b) => Math.max(m, b.docs.length), 1);
  // spacing between dots in a row, and the longest row (it sets the shared speed of the spread)
  const stepFor = (n: number) => (n > 1 ? Math.min(DOT_STEP, Math.max(0, trackW - DOT) / (n - 1)) : 0);
  const longest = bins.reduce((m, b) => Math.max(m, stepFor(b.docs.length) * (b.docs.length - 1)), 1);
  const spreadTime = (px: number) => `${(SPREAD_MS * px) / longest}ms`;

  // everything that can have a tooltip: each bin (its label) and each document (its dot)
  const byKey = new Map<string, Tip>();
  for (const b of bins) {
    const count = `${b.docs.length} document${b.docs.length === 1 ? '' : 's'}`;
    byKey.set(b.key, { key: b.key, title: `${b.label} · ${count}`, docs: b.docs });
    for (const d of b.docs) {
      const key = `doc:${d.id}`;
      byKey.set(key, { key, title: d.date !== null ? fmtYMD(d.date) : 'Undated', docs: [d] });
    }
  }

  // a different bin size means different bins: drop tooltips that pointed at the old ones
  useEffect(() => {
    setPinned((p) => (p.length ? [] : p));
    setHover(null);
  }, [step]);

  useEffect(() => {
    if (pinned.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPinned([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinned.length]);

  const pinnedLive = pinned.filter((k) => byKey.has(k));
  const hoverKey = hover && byKey.has(hover) && !pinnedLive.includes(hover) ? hover : null;
  const shown = hoverKey ? [...pinnedLive, hoverKey] : pinnedLive;

  // Puts every visible tooltip beside its dot: tries a few spots, takes the one that stays on screen and
  // overlaps the dot and the other tooltips least. Tooltips whose dot is scrolled out of view are hidden.
  const layout = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const clip = scrollRef.current?.getBoundingClientRect();
    const placed: Box[] = [];
    for (const key of shownRef.current) {
      const el = tipEls.current.get(key);
      const dot = dotEls.current.get(key);
      if (!el || !dot) continue;
      const a = dot.getBoundingClientRect();
      const cx = a.left + a.width / 2;
      const cy = a.top + a.height / 2;
      const visible =
        cx > 0 &&
        cx < vw &&
        cy > 0 &&
        cy < vh &&
        (!clip || (cx >= clip.left && cx <= clip.right && cy >= clip.top && cy <= clip.bottom));
      el.style.visibility = visible ? 'visible' : 'hidden';
      if (!visible) continue;

      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const G = TIP_GAP;
      const cands: [number, number][] = [
        [a.left - w - G, cy - h / 2],
        [a.right + G, cy - h / 2],
        [a.left - w - G, a.bottom + 2],
        [a.left - w - G, a.top - h - 2],
        [cx - w / 2, a.bottom + G],
        [cx - w / 2, a.top - h - G],
      ];
      let best = { x: 0, y: 0 };
      let bestScore = Infinity;
      for (const [px, py] of cands) {
        const x = clamp(px, TIP_MARGIN, vw - w - TIP_MARGIN);
        const y = clamp(py, TIP_MARGIN, vh - h - TIP_MARGIN);
        let score = Math.abs(x - px) + Math.abs(y - py);
        score += 20 * overlapArea({ x, y, w, h }, { x: a.left, y: a.top, w: a.width, h: a.height });
        for (const p of placed)
          score +=
            10 *
            overlapArea(
              { x, y, w, h },
              { x: p.x - TIP_MARGIN, y: p.y - TIP_MARGIN, w: p.w + 2 * TIP_MARGIN, h: p.h + 2 * TIP_MARGIN },
            );
        if (score < bestScore) {
          bestScore = score;
          best = { x, y };
        }
      }
      el.style.left = `${best.x}px`;
      el.style.top = `${best.y}px`;
      placed.push({ ...best, w, h });
    }
  };

  useLayoutEffect(() => {
    shownRef.current = shown;
    layout();
  }); // every render: bins, sizes and tooltips can all change

  // pinned tooltips follow their dots while the panel scrolls, slides or resizes
  useEffect(() => {
    if (pinned.length === 0) return;
    let raf = requestAnimationFrame(function loop() {
      layout();
      raf = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinned.length]);

  const togglePin = (key: string) =>
    setPinned((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key].slice(-MAX_PINNED)));

  const tipFor = (b: Tip, isPinned: boolean) => {
    const list = isPinned ? b.docs : b.docs.slice(0, HOVER_DOCS);
    const more = b.docs.length - list.length;
    return (
      <div
        key={b.key}
        ref={(el) => {
          if (el) tipEls.current.set(b.key, el);
          else tipEls.current.delete(b.key);
        }}
        className={`${styles.docTip} ${styles.nicebox} ${isPinned ? styles.docTipPinned : ''}`}
      >
        {isPinned && (
          <button
            type="button"
            className={styles.docTipClose}
            aria-label="Close tooltip"
            onClick={() => togglePin(b.key)}
          >
            ×
          </button>
        )}
        <div className={styles.tipTitle}>{b.title}</div>
        <div className={styles.docTipList}>
          {list.map((d) => {
            const meta = metaOf(d);
            return (
              <div key={d.id} className={styles.docTipItem}>
                <div className={styles.docTipDate}>{d.date !== null ? fmtYMD(d.date) : 'Undated'}</div>
                {isPinned ? (
                  <a className={styles.docTipLink} href={d.link} target="_blank" rel="noreferrer">
                    {d.title}
                  </a>
                ) : (
                  <div className={styles.docTipLink}>{d.title}</div>
                )}
                {meta && <div className={styles.docMeta}>{meta}</div>}
              </div>
            );
          })}
          {more > 0 && (
            <div className={styles.docMeta}>+{more} more: click to pin this and scroll</div>
          )}
        </div>
      </div>
    );
  };

  // hover, focus, pin and tooltip anchor for a bin label or a document dot
  const target = (key: string) => ({
    ref: (el: HTMLButtonElement | null) => {
      if (el) dotEls.current.set(key, el);
      else dotEls.current.delete(key);
    },
    'aria-pressed': pinnedLive.includes(key),
    onMouseEnter: () => setHover(key),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover(key),
    onBlur: () => setHover(null),
    onClick: () => togglePin(key),
  });

  return (
    <div ref={wrapRef} className={`${styles.docGraph} ${playing ? styles.docGraphPlay : ''}`}>
      {bins.map((b, row) => {
        const n = b.docs.length;
        // 1 document = darkest, the busiest bin = lightest (square root keeps one huge bin from washing out the rest)
        const t = n <= 1 || peak <= 1 ? 0 : Math.sqrt((n - 1) / (peak - 1));
        const gap = stepFor(n);
        const span = gap * Math.max(0, n - 1);
        const segment = DRAW_MS / Math.max(1, bins.length - 1); // time to draw dot to dot
        return (
          <div
            key={b.key}
            className={styles.docGraphRow}
            style={
              {
                height: rowH,
                '--t': t,
                '--drop': `${row * rowH}px`,
                '--seg-at': `${DRAW_AT + row * segment}ms`,
                '--seg-ms': `${segment}ms`,
              } as CSSProperties
            }
          >
            {n > 0 ? (
              <button
                type="button"
                className={`${styles.docGraphLabel} ${pinnedLive.includes(b.key) ? styles.docGraphLabelPinned : ''}`}
                {...target(b.key)}
              >
                {b.label}
              </button>
            ) : (
              <span className={`${styles.docGraphLabel} ${styles.docGraphLabelEmpty}`}>{b.label}</span>
            )}
            <span ref={row === 0 ? trackRef : undefined} className={styles.docGraphCell}>
              {row < bins.length - 1 && <span className={styles.docGraphAxis} />}
              <span className={styles.docGraphDrop}>
                {n === 0 && <span className={styles.docGraphGap} />}
                {span > 0 && (
                  <span
                    className={styles.docGraphLine}
                    style={{ width: span, '--dur': spreadTime(span) } as CSSProperties}
                  />
                )}
                {trackW > 0 &&
                  // bins hold newest first; the row reads oldest to newest
                  [...b.docs].reverse().map((d, i) => {
                    const key = `doc:${d.id}`;
                    const x = i * gap;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        tabIndex={-1} // keyboard users get the whole list from the bin label
                        className={`${styles.docGraphDot} ${pinnedLive.includes(key) ? styles.docGraphDotPinned : ''}`}
                        style={{ left: x, '--x': `${x}px`, '--dur': spreadTime(x) } as CSSProperties}
                        aria-label={d.title}
                        {...target(key)}
                      />
                    );
                  })}
              </span>
            </span>
            <span className={styles.docGraphCount}>{n > 0 ? n : ''}</span>
          </div>
        );
      })}
      <div className={styles.docGraphLegend}>
        <span>1</span>
        <span className={styles.docGraphRamp} />
        <span>{peak}</span>
        <span className={styles.docGraphUnit}>· one row per {unitLabel(step)}, oldest at left</span>
      </div>
      {createPortal(
        <>
          {pinnedLive.map((k) => tipFor(byKey.get(k) as Tip, true))}
          {hoverKey && tipFor(byKey.get(hoverKey) as Tip, false)}
        </>,
        document.body,
      )}
    </div>
  );
}
