import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import styles from './spillover.module.css';

type Side = 'left' | 'right';
// edge = % of screen width: a left panel's right edge, a right panel's left edge
interface Info {
  side: Side;
  edge: number;
}
interface Panels {
  expanded: string | null; // id of the one expanded panel
  setExpanded: (v: string | null | ((c: string | null) => string | null)) => void;
  open: Record<string, Info>; // panels that are not collapsed
  register: (id: string, info: Info | null) => void;
}
const Ctx = createContext<Panels>({
  expanded: null,
  setExpanded: () => {},
  open: {},
  register: () => {},
});

export function PanelProvider({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, Info>>({});
  const register = useCallback((id: string, info: Info | null) => {
    setOpen((o) => {
      if (!info) {
        if (!(id in o)) return o;
        const n = { ...o };
        delete n[id];
        return n;
      }
      const c = o[id];
      return c && c.side === info.side && c.edge === info.edge ? o : { ...o, [id]: info };
    });
  }, []);
  const value = useMemo(
    () => ({ expanded, setExpanded, open, register }),
    [expanded, open, register],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

interface SlidePanelProps {
  id: string;
  edge: number; // see Info; keep in sync with the placement class
  side: Side;
  placement: string; // class that positions and styles the panel (styles.newsFeed etc.)
  children: ReactNode;
}

const TOGGLE_W = 26;
const TOGGLE_INSET_TOP = 8;

export function SlidePanel({ id, edge, side, placement, children }: SlidePanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [pos, setPos] = useState({ left: 0, top: TOGGLE_INSET_TOP });
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const { expanded, setExpanded, open, register } = useContext(Ctx);
  const isExp = expanded === id;
  const otherExpanded = expanded !== null && !isExp; // another panel owns the screen: keep our buttons out of the way

  useEffect(() => {
    register(id, collapsed ? null : { side, edge });
  }, [id, side, edge, collapsed, register]);
  // unmounting (e.g. leaving compare mode) frees the expanded slot
  useEffect(
    () => () => {
      register(id, null);
      setExpanded((c) => (c === id ? null : c));
    },
    [id, register, setExpanded],
  );

  // expanded panel spans from the edge of the open opposite-side panels to the screen edge, under the title bar
  const opp = Object.entries(open)
    .filter(([k, v]) => k !== id && v.side !== side)
    .map(([, v]) => v.edge);
  const lo = side === 'left' || opp.length === 0 ? 0 : Math.max(...opp);
  const hi = side === 'right' || opp.length === 0 ? 100 : Math.min(...opp);
  const expStyle = isExp
    ? { left: `${lo}%`, width: `${hi - lo}%`, top: '10%', height: '90%', zIndex: 2 }
    : undefined;

  // the arrow lives outside the panel (the panel clips its children), so measure where it goes
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const panel = panelRef.current;
    if (!wrap || !panel) return;
    const measure = () => {
      const edgeLeft = panel.offsetLeft; // ignores the slide transform
      const top = panel.offsetTop + TOGGLE_INSET_TOP;
      const W = wrap.clientWidth;
      let left: number;
      if (side === 'left') {
        left = collapsed ? 0 : edgeLeft + panel.offsetWidth;
        if (left > W - TOGGLE_W) left = W - 2 * TOGGLE_W; // off screen: sit just inside, next to the other side's arrow
      } else {
        left = collapsed ? W - TOGGLE_W : edgeLeft - TOGGLE_W;
        if (left < 0) left = TOGGLE_W;
      }
      setPos({ left, top });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(wrap);
    ro.observe(panel);
    return () => ro.disconnect();
  }, [side, collapsed, isExp]);

  // arrow points at the edge the panel slides toward, and flips when collapsed
  const pointsLeft = (side === 'left') !== collapsed;

  const toggle = () => {
    if (!collapsed) setExpanded((c) => (c === id ? null : c)); // collapsing also un-expands
    setCollapsed(!collapsed);
  };
  const expand = () => {
    if (isExp) {
      setExpanded(null);
    } else {
      setCollapsed(false);
      setExpanded(id); // takes any other panel out of expanded view
    }
  };

  return (
    <div
      ref={wrapRef}
      className={[
        styles.slideWrap,
        side === 'left' ? styles.slideLeft : styles.slideRight,
        collapsed ? styles.slideCollapsed : '',
      ].join(' ')}
    >
      <div
        ref={panelRef}
        style={expStyle}
        className={`${styles.panel} ${placement} ${styles.spilloverlay} ${styles.nicebox}`}
      >
        {children}
      </div>
      <button
        type="button"
        className={styles.slideToggle}
        style={{ left: pos.left, top: pos.top, visibility: otherExpanded ? 'hidden' : undefined }}
        onClick={toggle}
        aria-label={collapsed ? 'Expand panel' : 'Collapse panel'}
        aria-expanded={!collapsed}
      >
        {pointsLeft ? '◀' : '▶'}
      </button>
      <button
        type="button"
        className={styles.slideToggle}
        style={{
          left: pos.left,
          top: pos.top + TOGGLE_W + 4,
          visibility: otherExpanded ? 'hidden' : undefined,
        }}
        onClick={expand}
        aria-label={isExp ? 'Restore panel size' : 'Fill screen'}
        aria-pressed={isExp}
      >
        {isExp ? '⤡' : '⤢'}
      </button>
    </div>
  );
}
