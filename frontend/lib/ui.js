// What the screens share besides core's own classes (docs/MFF-Core_module-ui-guide.md,
// "Shared styles"): the colour of each access level, and the chip class for a colour.
// Colours come only from core's classes; this module writes none.

// Chip kinds for access levels.
export const ACCESS_COLORS = { owner: 'brand', admin: 'brand', write: 'ok', read: 'muted' };
export const ACCESS_LABELS = { owner: 'Owner', admin: 'Admin', write: 'Write', read: 'Read' };

// kind: 'brand', 'ok', 'warn', 'danger', 'info' or 'muted'.
export const chip = (kind = 'muted') => `mff-chip mff-chip-${kind}`;

export function errorText(err) {
  return (err && err.response && err.response.data && err.response.data.error) || (err && err.message) || 'Something went wrong';
}
