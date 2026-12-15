export type ThemeKey = 'tidewater' | 'midnight' | 'field' | 'topo' | 'blueprint' | 'ember' | 'dusk';

// base/accent only paint the little swatch in the Theme menu; the real colours live in spillover.module.css
export const THEMES: { id: ThemeKey; label: string; base: string; accent: string }[] = [
  { id: 'tidewater', label: 'Tidewater', base: '#1b4965', accent: '#5fa8d3' },
  { id: 'midnight', label: 'Midnight', base: '#050a14', accent: '#19d3f3' },
  { id: 'field', label: 'Field Report', base: '#efe6d2', accent: '#c0612f' },
  { id: 'topo', label: 'Topo', base: '#14301f', accent: '#7fb069' },
  { id: 'blueprint', label: 'Blueprint', base: '#0a2a5e', accent: '#9fc8ff' },
  { id: 'ember', label: 'Ember', base: '#1a0b0b', accent: '#ff8008' },
  { id: 'dusk', label: 'Dusk', base: '#1d1233', accent: '#ff7ab8' },
];

export const DEFAULT_THEME: ThemeKey = 'tidewater';
const KEY = 'spillover:theme:v1';

export function readTheme(): ThemeKey {
  try {
    const v = localStorage.getItem(KEY);
    if (THEMES.some((t) => t.id === v)) return v as ThemeKey;
  } catch {
    /* storage blocked: use the default */
  }
  return DEFAULT_THEME;
}

// the theme is an attribute on <html>, so portals (chart tooltips) and Leaflet's own panes see it too
export function applyTheme(t: ThemeKey): void {
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* saving is best effort */
  }
}

// the theme's chart colours (--c1..--c4), read at draw time
export function themeColors(): string[] {
  const cs = getComputedStyle(document.documentElement);
  return ['--c1', '--c2', '--c3', '--c4'].map((v) => cs.getPropertyValue(v).trim()).filter(Boolean);
}
