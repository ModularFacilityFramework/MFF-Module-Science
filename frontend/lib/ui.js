// Inline styles following core's layout (docs/MFF-Core_module-ui-guide.md, "Theme and layout (core v0.1.275)").
// Colours are core's CSS variables only, never hex: core redefines them for dark mode.
// No UI library on purpose.

// Colour names used by buttons and chips. --danger is for delete and errors only.
const C = {
  brand: 'var(--brand)',
  danger: 'var(--danger)',
  info: 'var(--info)',
  ink: 'var(--ink)',
  muted: 'var(--ink-muted)',
  surface: 'var(--surface)',
  surfaceAlt: 'var(--surface-alt)',
  line: 'var(--line)',
  onColour: 'var(--on-chrome)',
  ok: 'var(--status-ok)',
  warn: 'var(--status-warn)',
  bad: 'var(--status-danger)'
};

// kind: 'primary' (the main action), 'secondary' (other actions) or 'danger' (delete only).
function button(kind = 'primary') {
  const base = { padding: '4px 10px', borderRadius: '4px', cursor: 'pointer', fontSize: '12px' };
  if (kind === 'secondary') return { ...base, color: C.ink, backgroundColor: 'transparent', border: `1px solid ${C.line}` };
  return { ...base, color: C.onColour, border: 'none', backgroundColor: kind === 'danger' ? C.danger : C.brand };
}

// kind: 'brand', 'ok', 'warn', 'bad', 'info' or 'muted'.
const CHIP = { brand: C.brand, ok: C.ok, warn: C.warn, bad: C.bad, info: C.info, muted: C.muted };
function chip(kind = 'muted') {
  return { display: 'inline-block', padding: '2px 6px', margin: '1px 3px 1px 0', borderRadius: '3px', fontSize: '11px', color: C.onColour, backgroundColor: CHIP[kind] || CHIP.muted };
}

export const ui = {
  // Sub-tabs: same rules as core's tab row.
  tabBar: { display: 'flex', borderBottom: `1px solid ${C.line}`, backgroundColor: C.surfaceAlt },
  tab: (active) => ({
    padding: '6px 14px',
    cursor: 'pointer',
    fontSize: '13px',
    color: active ? C.brand : C.ink,
    backgroundColor: active ? C.surface : 'transparent',
    borderBottom: active ? `2px solid ${C.brand}` : '2px solid transparent',
    fontWeight: active ? 600 : 'normal'
  }),
  // Content under a sub-tab bar: no outer padding of its own (core pads the page).
  panel: { paddingTop: '10px' },
  wrapper: { border: `1px solid ${C.line}`, borderRadius: '4px', overflow: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', color: C.ink },
  thead: { backgroundColor: C.surfaceAlt },
  th: { padding: '12px', textAlign: 'left', borderBottom: `1px solid ${C.line}`, fontSize: '13px' },
  td: { padding: '12px', textAlign: 'left', borderBottom: `1px solid ${C.line}`, fontSize: '13px' },
  loading: { textAlign: 'center', padding: '20px', color: C.muted },
  error: { padding: '8px 12px', color: C.danger, border: `1px solid ${C.danger}`, borderRadius: '4px', margin: '0 0 10px', fontSize: '13px' },
  empty: { padding: '20px', color: C.muted, fontStyle: 'italic', border: `1px solid ${C.line}`, borderRadius: '4px', fontSize: '13px' },
  hint: { fontSize: '12px', color: C.ink, backgroundColor: C.surfaceAlt, border: `1px solid ${C.warn}`, borderLeft: `4px solid ${C.warn}`, borderRadius: '4px', padding: '6px 10px', display: 'inline-block', marginBottom: '10px' },
  toolbar: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', marginBottom: '10px' },
  input: { padding: '5px 8px', border: `1px solid ${C.line}`, borderRadius: '4px', fontSize: '13px', color: C.ink, backgroundColor: C.surface },
  textarea: { padding: '5px 8px', border: `1px solid ${C.line}`, borderRadius: '4px', fontSize: '13px', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', color: C.ink, backgroundColor: C.surface },
  label: { display: 'block', fontSize: '12px', color: C.muted, margin: '10px 0 3px' },
  // The open item's name above its sub-tabs (not a page heading: core's tab names the page).
  title: { fontSize: '14px', fontWeight: 600, color: C.ink, margin: '4px 0 0' },
  text: { fontSize: '13px', color: C.ink },
  mutedText: { fontSize: '13px', color: C.muted },
  dangerText: { fontSize: '13px', color: C.danger },
  dangerBox: { border: `1px solid ${C.danger}`, borderRadius: '4px', padding: '12px' },
  separator: { borderTop: `1px solid ${C.line}` },
  button,
  chip,
  meta: { color: C.muted, fontSize: '12px' },
  greyedRow: { opacity: 0.5 },
  linkButton: { background: 'none', border: 'none', padding: 0, color: C.brand, cursor: 'pointer', fontSize: '13px', textAlign: 'left' }
};

// Chip kinds for access levels.
export const ACCESS_COLORS = { owner: 'brand', admin: 'brand', write: 'ok', read: 'muted' };
export const ACCESS_LABELS = { owner: 'Owner', admin: 'Admin', write: 'Write', read: 'Read' };

export function errorText(err) {
  return (err && err.response && err.response.data && err.response.data.error) || (err && err.message) || 'Something went wrong';
}
