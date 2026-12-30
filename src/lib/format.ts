const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts });
export const formatDate = (d: Date) => fmt({ day: 'numeric', month: 'long', year: 'numeric' }).format(d);
export const formatMonthYear = (d: Date) => fmt({ month: 'long', year: 'numeric' }).format(d);
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** Build-time "today". ZAC_NOW=YYYY-MM-DD lets tests build as if on another date. */
export function buildNow(): Date {
  const o = process.env.ZAC_NOW;
  return o ? new Date(`${o}T12:00:00Z`) : new Date();
}
