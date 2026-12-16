export const NPL_STATUS_LABELS: Record<string, string> = {
  F: 'Final NPL',
  P: 'Proposed NPL',
  D: 'Deleted from NPL',
  N: 'Not on NPL',
};
export const ALL_STATUSES = Object.keys(NPL_STATUS_LABELS);

const DAY = 86_400_000;
export const TIME_OPTIONS = [
  { key: 'any', label: 'Any time', ms: Infinity },
  { key: '30d', label: 'Last 30 days', ms: 30 * DAY },
  { key: '1y', label: 'Last year', ms: 365 * DAY },
  { key: '5y', label: 'Last 5 years', ms: 5 * 365 * DAY },
] as const;
// a preset, or a calendar range "range:YYYY-MM-DD:YYYY-MM-DD" (either date may be empty = open ended)
export type TimeKey = (typeof TIME_OPTIONS)[number]['key'] | `range:${string}:${string}`;

export const rangeKey = (from: string, to: string): TimeKey =>
  from || to ? `range:${from}:${to}` : 'any';

export function rangeOf(key: TimeKey): { from: string; to: string } {
  const [kind, from = '', to = ''] = key.split(':');
  return kind === 'range' ? { from, to } : { from: '', to: '' };
}

const fmtDay = (day: string) =>
  new Date(day).toLocaleDateString(undefined, {
    year: '2-digit',
    month: 'numeric',
    day: 'numeric',
    timeZone: 'UTC',
  });

export function timeLabel(key: TimeKey): string {
  const preset = TIME_OPTIONS.find((o) => o.key === key);
  if (preset) return preset.label;
  const { from, to } = rangeOf(key);
  if (from && to) return `${fmtDay(from)} – ${fmtDay(to)}`;
  return from ? `since ${fmtDay(from)}` : `up to ${fmtDay(to)}`;
}

export function siteMatchesFilters(
  props: any,
  statusFilter: Set<string>,
  timeFilter: TimeKey,
): boolean {
  const code = props?.NPL_STATUS;
  const status = code && code in NPL_STATUS_LABELS ? code : 'N';
  if (!statusFilter.has(status)) return false;

  if (timeFilter === 'any') return true;
  const changed = props?.LAST_CHANG;
  const opt = TIME_OPTIONS.find((o) => o.key === timeFilter);
  if (opt) return typeof changed === 'number' && changed >= Date.now() - opt.ms;
  const { from, to } = rangeOf(timeFilter);
  // both days are included
  return (
    typeof changed === 'number' &&
    (!from || changed >= Date.parse(from)) &&
    (!to || changed < Date.parse(to) + DAY)
  );
}
