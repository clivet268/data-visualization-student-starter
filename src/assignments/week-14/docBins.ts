import type { SiteDoc } from './siteDocs';

// Pure helpers for the condensed timeline (no React, so they are easy to test).
export interface DocBin {
  key: string; // stable while the bin size stays the same
  label: string;
  docs: SiteDoc[]; // newest first
}

// months per bin, finest first. Each one divides a year or is a whole number of years,
// so bins line up with calendar months / quarters / years / decades.
const STEPS = [1, 2, 3, 6, 12, 24, 36, 60, 120, 240, 600];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// dates are stored at UTC midnight, so everything here works in UTC
const monthIndex = (ms: number) => {
  const d = new Date(ms);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
};

function labelFor(first: number, step: number): string {
  const y = Math.floor(first / 12);
  const m = first % 12;
  if (step === 1) return `${MONTHS[m]} ${y}`;
  if (step < 12) return `${MONTHS[m]}–${MONTHS[m + step - 1]} ${y}`;
  if (step === 12) return String(y);
  return `${y}–${y + step / 12 - 1}`;
}

export function unitLabel(step: number): string {
  if (step === 1) return 'month';
  if (step === 3) return 'quarter';
  if (step === 12) return 'year';
  return step < 12 ? `${step} months` : `${step / 12} years`;
}

/**
 * Groups documents into the finest calendar bins that still fit in maxBins rows (empty bins in between
 * are kept, so spacing reflects time). Newest bin first; undated documents get one bin at the end.
 */
export function makeBins(docs: SiteDoc[], maxBins: number): { bins: DocBin[]; step: number } {
  const dated = docs.filter((d) => d.date !== null);
  const undated = docs.filter((d) => d.date === null);
  const bins: DocBin[] = [];
  let step = STEPS[0];

  if (dated.length > 0) {
    const idx = dated.map((d) => monthIndex(d.date as number));
    const lo = idx.reduce((a, b) => Math.min(a, b));
    const hi = idx.reduce((a, b) => Math.max(a, b));
    const room = Math.max(1, maxBins - (undated.length > 0 ? 1 : 0));
    step =
      STEPS.find((s) => Math.floor(hi / s) - Math.floor(lo / s) + 1 <= room) ??
      STEPS[STEPS.length - 1];
    const first = Math.floor(lo / step);
    const last = Math.floor(hi / step);
    for (let b = last; b >= first; b--)
      bins.push({ key: `${step}:${b}`, label: labelFor(b * step, step), docs: [] });
    for (const d of dated) bins[last - Math.floor(monthIndex(d.date as number) / step)].docs.push(d);
  }
  if (undated.length > 0) bins.push({ key: 'undated', label: 'Undated', docs: undated });
  return { bins, step };
}

// "Jan 23, 2020" (year, month and day)
export const fmtYMD = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

export const metaOf = (d: SiteDoc): string =>
  [d.collections[0], d.ou && d.ou !== '00' ? `OU ${d.ou}` : null, d.pages ? `${d.pages} pp` : null, d.size]
    .filter(Boolean)
    .join(' · ');
