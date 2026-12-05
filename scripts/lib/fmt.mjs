// Locale formatting with each formatter made once. Date#toLocaleDateString and Number#toLocaleString build a new
// Intl formatter on every call, and with a date or number on most of the site's ~37,000 pages that was seconds of
// every build. The output is the same, down to an invalid date reading "Invalid Date" rather than throwing.
const made = new Map();

/** A date formatter for these Intl options, in en-CA: (Date) → text. */
export function dateFmt(opts) {
  const key = JSON.stringify(opts);
  let f = made.get(key);
  if (!f) made.set(key, (f = new Intl.DateTimeFormat('en-CA', opts)));
  return (d) => (Number.isNaN(d.getTime()) ? 'Invalid Date' : f.format(d));
}

const NUM = new Intl.NumberFormat('en-CA');
/** 1234 → "1,234", as Number#toLocaleString('en-CA'). */
export const num = (n) => NUM.format(n);
