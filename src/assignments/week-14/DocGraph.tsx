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
import { fmtYMD, makeBins, metaOf, unitLabel, type DocBin } from './docBins';

const ROW_MIN = 24; // px per bin: sets how many bins fit
const ROW_MAX = 44;
const GRAPH_MIN = 200;
const GRAPH_MAX = 1200;
const CHROME = 120; // header, padding and legend around the graph inside the box
const MAX_PINNED = 3;
const HOVER_DOCS = 5; // a hover tooltip can't scroll, so it lists a few and says how many more
const TIP_GAP = 12;
const TIP_MARGIN = 8;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, hi));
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

export function DocGraph({ docs }: { docs: SiteDoc[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLElement | null>(null);
  const [avail, setAvail] = useState(0); // height of the scroll area around us
  const [hover, setHover] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string[]>([]); // bin keys, oldest first
  const dotEls = useRef(new Map<string, HTMLButtonElement>());
  const tipEls = useRef(new Map<string, HTMLDivElement>());
  const shownRef = useRef<string[]>([]);

  // size to the box we sit in; the panel's "fill screen" button makes it taller, hence more bins
  useEffect(() => {
    const sp = scrollParent(wrapRef.current);
    scrollRef.current = sp;
    if (!sp) return;
    const ro = new ResizeObserver(() => setAvail(sp.clientHeight));
    ro.observe(sp);
    return () => ro.disconnect();
  }, []);

  const H = clamp(avail - CHROME, GRAPH_MIN, GRAPH_MAX);
  const maxBins = Math.max(3, Math.floor(H / ROW_MIN));
  const { bins, step } = useMemo(() => makeBins(docs, maxBins), [docs, maxBins]);
  const rowH = clamp(Math.floor(H / bins.length), ROW_MIN, ROW_MAX);
  const peak = bins.reduce((m, b) => Math.max(m, b.docs.length), 1);
  const byKey = new Map(bins.map((b) => [b.key, b]));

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

  const tipFor = (b: DocBin, isPinned: boolean) => {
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
        <div className={styles.tipTitle}>
          {b.label} · {b.docs.length} document{b.docs.length === 1 ? '' : 's'}
        </div>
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
            <div className={styles.docMeta}>+{more} more: click the dot to pin this and scroll</div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={wrapRef} className={styles.docGraph}>
      {bins.map((b) => {
        const n = b.docs.length;
        // 1 document = darkest, the busiest bin = lightest (square root keeps one huge bin from washing out the rest)
        const t = n <= 1 || peak <= 1 ? 0 : Math.sqrt((n - 1) / (peak - 1));
        const isPinned = pinnedLive.includes(b.key);
        return (
          <div key={b.key} className={styles.docGraphRow} style={{ height: rowH }}>
            <span className={`${styles.docGraphLabel} ${n === 0 ? styles.docGraphLabelEmpty : ''}`}>
              {b.label}
            </span>
            <span className={styles.docGraphCell}>
              {n > 0 ? (
                <button
                  type="button"
                  ref={(el) => {
                    if (el) dotEls.current.set(b.key, el);
                    else dotEls.current.delete(b.key);
                  }}
                  className={`${styles.docGraphDot} ${isPinned ? styles.docGraphDotPinned : ''}`}
                  style={{ '--t': t } as CSSProperties}
                  aria-pressed={isPinned}
                  aria-label={`${b.label}: ${n} document${n === 1 ? '' : 's'}`}
                  onMouseEnter={() => setHover(b.key)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(b.key)}
                  onBlur={() => setHover(null)}
                  onClick={() => togglePin(b.key)}
                />
              ) : (
                <span className={styles.docGraphGap} />
              )}
            </span>
            <span className={styles.docGraphCount}>{n > 0 ? n : ''}</span>
          </div>
        );
      })}
      <div className={styles.docGraphLegend}>
        <span>1</span>
        <span className={styles.docGraphRamp} />
        <span>{peak}</span>
        <span className={styles.docGraphUnit}>· one dot per {unitLabel(step)}</span>
      </div>
      {createPortal(
        <>
          {pinnedLive.map((k) => tipFor(byKey.get(k) as DocBin, true))}
          {hoverKey && tipFor(byKey.get(hoverKey) as DocBin, false)}
        </>,
        document.body,
      )}
    </div>
  );
}
