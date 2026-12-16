import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import styles from './spillover.module.css';
import { CompareMode } from './CompareMode';
import {
  NPL_STATUS_LABELS,
  TIME_OPTIONS,
  rangeKey,
  rangeOf,
  timeLabel,
  type TimeKey,
} from './filters';
import { THEMES, type ThemeKey } from './themes';
import type { Favorite } from './favorites';

interface TitleBarProps {
  compareMode: boolean;
  setCompareMode: (value: boolean) => void;
  selectedCount: number;
  clearSelection: () => void;
  focusSelected: () => void;
  canFocus: boolean;
  pinsActive: boolean;
  setPinsActive: (value: boolean) => void;
  pinCount: number;
  clearPins: () => void;
  statusFilter: Set<string>;
  setStatusFilter: (s: Set<string>) => void;
  timeFilter: TimeKey;
  setTimeFilter: (t: TimeKey) => void;
  removeLastPin: () => void;
  goTo: (lat: number, lng: number) => void;
  theme: ThemeKey;
  setTheme: (t: ThemeKey) => void;
  favorites: Favorite[];
  openFavorite: (id: string) => void;
  toggleFavorite: (id: string, name: string) => void;
}

// a titleButton that opens/closes a small menu, and closes on an outside click
function FilterMenu({
  label,
  children,
  align,
  title,
  buttonClass,
}: {
  label: string;
  children: ReactNode | ((close: () => void) => ReactNode);
  align?: 'right';
  title?: string; // hover text
  buttonClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  return (
    <div className={styles.statusFilter} ref={ref}>
      <button
        type="button"
        className={`${styles.titleButton} ${buttonClass ?? ''}`}
        title={title}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {label} {open ? '▴' : '▾'}
      </button>
      {open && (
        <div
          className={`${styles.dropdownMenu} ${align === 'right' ? styles.dropdownMenuRight : ''}`}
          role="menu"
        >
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}
// fixed-width slot, so the button never changes size; only the digits shrink as the count grows
function Count({ n }: { n: number }) {
  const digits = String(n).length;
  const scale = digits <= 2 ? 1 : digits === 3 ? 0.78 : digits === 4 ? 0.6 : 0.5;
  return (
    <span className={styles.countSlot}>
      <span style={{ fontSize: `${scale}em` }}>{n}</span>
    </span>
  );
}
export function TitleBar({
  compareMode,
  setCompareMode,
  selectedCount,
  clearSelection,
  focusSelected,
  canFocus,
  pinsActive,
  setPinsActive,
  pinCount,
  clearPins,
  statusFilter,
  setStatusFilter,
  timeFilter,
  setTimeFilter,
  removeLastPin,
  goTo,
  theme,
  setTheme,
  favorites,
  openFavorite,
  toggleFavorite,
}: TitleBarProps) {
  const controlsRef = useRef<HTMLDivElement>(null);
  const [latText, setLatText] = useState('');
  const [lngText, setLngText] = useState('');
  const la = parseFloat(latText);
  const lo = parseFloat(lngText);
  const validPoint =
    Number.isFinite(la) && Number.isFinite(lo) && Math.abs(la) <= 90 && Math.abs(lo) <= 180;
  const go = () => {
    if (validPoint) goTo(la, lo);
  };

  // Compact when the last button would overflow. The class is toggled directly on the DOM node
  // before paint, so there is no flicker. It is measured in the full-size state every time.
  const fit = () => {
    const el = controlsRef.current;
    if (!el) return;
    el.classList.remove(styles.titleCompact);
    const last = el.lastElementChild as HTMLElement | null;
    if (last && last.getBoundingClientRect().right > el.getBoundingClientRect().right + 0.5) {
      el.classList.add(styles.titleCompact);
    }
  };
  const fitRef = useRef(fit);
  fitRef.current = fit;

  useLayoutEffect(fit); // re-measure after every render (labels change width)
  useEffect(() => {
    const el = controlsRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => fitRef.current());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const toggleStatus = (code: string) => {
    const next = new Set(statusFilter);
    if (next.has(code)) next.delete(code);
    else next.add(code);
    setStatusFilter(next);
  };
  const range = rangeOf(timeFilter);
  // picking the dates the wrong way round just swaps them
  const setRange = (from: string, to: string) =>
    setTimeFilter(from && to && from > to ? rangeKey(to, from) : rangeKey(from, to));
  const themeLabel = THEMES.find((t) => t.id === theme)?.label ?? '';

  return (
    <div className={`${styles.titleBar} ${styles.spilloverlay} ${styles.nicebox}`}>
      <div className={styles.title}>Spillover</div>
      <div className={styles.titleControls} ref={controlsRef}>
        <div className={styles.titleGroup}>
          <CompareMode compareMode={compareMode} setCompareMode={setCompareMode} />
          <button
            type="button"
            className={styles.groupButton}
            onClick={clearSelection}
            disabled={selectedCount === 0}
          >
            Clear <Count n={selectedCount} />
          </button>
        </div>

        <div className={styles.titleGroup}>
          <button
            type="button"
            aria-pressed={pinsActive}
            disabled={!compareMode}
            onClick={() => setPinsActive(!pinsActive)}
            className={`${styles.groupButton} ${pinsActive ? styles.groupButtonActive : ''}`}
          >
            Pins <Count n={pinCount} />
          </button>
          <button
            type="button"
            className={styles.groupButton}
            onClick={removeLastPin}
            disabled={pinCount === 0}
          >
            Remove last pin
          </button>
          <button
            type="button"
            className={styles.groupButton}
            onClick={clearPins}
            disabled={pinCount === 0}
          >
            Clear pins
          </button>
        </div>

        <div className={styles.titleGroup}>
          <button type="button" className={styles.groupButton} onClick={go} disabled={!validPoint}>
            Go to
          </button>
          <input
            id="goto_lat"
            name="goto_lat"
            type="text"
            inputMode="decimal"
            className={styles.coordInput}
            placeholder="Lat"
            aria-label="Latitude"
            value={latText}
            onChange={(e) => setLatText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') go();
            }}
          />
          <input
            id="goto_lng"
            name="goto_lng"
            type="text"
            inputMode="decimal"
            className={styles.coordInput}
            placeholder="Long"
            aria-label="Longitude"
            value={lngText}
            onChange={(e) => setLngText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') go();
            }}
          />
        </div>

        <button
          type="button"
          className={styles.titleButton}
          onClick={focusSelected}
          disabled={!canFocus}
        >
          Focus event(s)
        </button>

        <FilterMenu
          label={`Status (${statusFilter.size}/${Object.keys(NPL_STATUS_LABELS).length})`}
        >
          {Object.entries(NPL_STATUS_LABELS).map(([code, label]) => (
            <label key={code} className={styles.dropdownItem}>
              <input
                type="checkbox"
                checked={statusFilter.has(code)}
                onChange={() => toggleStatus(code)}
              />
              <span>{label}</span>
            </label>
          ))}
        </FilterMenu>

        <FilterMenu label={`Updated: ${timeLabel(timeFilter)}`}>
          {TIME_OPTIONS.map((o) => (
            <label key={o.key} className={styles.dropdownItem}>
              <input
                type="radio"
                name="time-filter"
                checked={timeFilter === o.key}
                onChange={() => setTimeFilter(o.key)}
              />
              <span>{o.label}</span>
            </label>
          ))}
          {(['from', 'to'] as const).map((end) => (
            <label key={end} className={`${styles.dropdownItem} ${styles.dateRow}`}>
              <span>{end === 'from' ? 'From' : 'To'}</span>
              <input
                type="date"
                className={styles.dateInput}
                value={range[end]}
                onChange={(e) =>
                  end === 'from'
                    ? setRange(e.target.value, range.to)
                    : setRange(range.from, e.target.value)
                }
                // open the calendar wherever the box is clicked, not only on its icon
                onClick={(e) => e.currentTarget.showPicker?.()}
              />
            </label>
          ))}
        </FilterMenu>

        <FilterMenu label={`Favorites (${favorites.length})`} title="Jump to a starred site">
          {(close) =>
            favorites.length === 0 ? (
              <div className={`${styles.dropdownItem} ${styles.muted}`}>
                Star a site to add it here
              </div>
            ) : (
              [...favorites]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((f) => (
                  <div key={f.id} className={styles.favRow}>
                    <button
                      type="button"
                      role="menuitem"
                      className={`${styles.dropdownItem} ${styles.themeOption} ${styles.favPick}`}
                      title={f.name}
                      onClick={() => {
                        openFavorite(f.id);
                        close();
                      }}
                    >
                      {f.name}
                    </button>
                    <button
                      type="button"
                      className={styles.favRemove}
                      aria-label={`Remove ${f.name} from favorites`}
                      title="Remove from favorites"
                      onClick={() => toggleFavorite(f.id, f.name)}
                    >
                      ×
                    </button>
                  </div>
                ))
            )
          }
        </FilterMenu>

        <FilterMenu
          label="Theme"
          title={`Theme: ${themeLabel}`}
          align="right"
          buttonClass={styles.themeButton}
        >
          {(close) =>
            THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                role="menuitemradio"
                aria-checked={theme === t.id}
                className={`${styles.dropdownItem} ${styles.themeOption} ${theme === t.id ? styles.themeOptionActive : ''}`}
                onClick={() => {
                  setTheme(t.id);
                  close();
                }}
              >
                <span
                  className={styles.themeSwatch}
                  style={{ background: `linear-gradient(90deg, ${t.base} 50%, ${t.accent} 50%)` }}
                />
                {t.label}
              </button>
            ))
          }
        </FilterMenu>
      </div>
    </div>
  );
}
