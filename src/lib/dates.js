// Dates as people say them: "today", "3 days ago", "2 weeks ago", then the
// date itself ("4 Nov 2026") once it's more than about a month old.

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY = 24 * 60 * 60 * 1000;

export function shortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function ago(iso, now = Date.now()) {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const ms = Math.max(0, now - then);
  const hours = Math.floor(ms / (60 * 60 * 1000));
  const days = Math.floor(ms / DAY);
  if (hours < 1) return "just now";
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  if (days < 2) return "yesterday";
  if (days < 7) return `${days} days ago`;
  if (days < 35) {
    const weeks = Math.floor(days / 7);
    return `${weeks} ${weeks === 1 ? "week" : "weeks"} ago`;
  }
  return shortDate(iso);
}

// A <time> element: relative text, with the full date on hover.
export function when(iso, now = Date.now()) {
  if (!iso) return "";
  return `<time datetime="${String(iso).replace(/[^0-9TZ:.\-]/g, "")}" title="${shortDate(iso)}">${ago(iso, now)}</time>`;
}
