// Dates on screen are day month year (the user's order, 30/11/2026): core's
// coreApi.dates (core 0.1.247 or later). On an older core, the same shape is
// written here so nothing ever shows the browser's own order.
const pad = (n) => String(n).padStart(2, '0');

function fallback(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const day = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  return `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateTime(coreApi, value) {
  const dates = coreApi && coreApi.dates;
  if (dates && typeof dates.formatDateTime === 'function') return dates.formatDateTime(value, '');
  return fallback(value);
}
