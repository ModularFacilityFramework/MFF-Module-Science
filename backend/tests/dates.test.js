// Date columns sort by real date (the user's order of 09/12/2026). Every table
// sorts through core's useSortedRows; Science only hands it the raw value with
// type 'date', never the dd/MM/yyyy text shown on screen, and the server lists
// by real timestamp columns.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { shapeRequest, listMine, listAll } = require('../services/requests');

// The test rows, as the database driver gives them (Date objects), in a muddled order.
const DATES = ['2026-12-05T10:00:00', '2026-12-09T14:59:00', '2025-12-31T08:00:00', '2026-12-09T09:00:00', '2026-11-10T16:30:00'];
const ASC = ['31/12/2025', '10/11/2026', '05/12/2026', '09/12/2026 09:00', '09/12/2026 14:59'];
const show = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  const day = `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
  // The two rows of 09/12/2026 are told apart by their time.
  return day === '09/12/2026' ? `${day} ${p(d.getHours())}:${p(d.getMinutes())}` : day;
};

// Every table with a date column, and that column.
const TABLES = [
  ['HistoryPanel.js', 'COLUMNS', 'created_at'],
  ['ProjectsTab.js', 'COLUMNS', 'updated_at'],
  ['ProjectPage.js', 'ITEM_COLUMNS', 'updated_at'],
  ['RequestsTab.js', 'COLUMNS', 'created_at'],
  ['SamplesPanel.js', 'COLUMNS', 'updated_at']
];
const source = (file) => fs.readFileSync(path.join(__dirname, '../../frontend/components', file), 'utf8');

test('every date column hands core the raw value with type date', () => {
  for (const [file, name, column] of TABLES) {
    const block = source(file).match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\n\\};`));
    assert.ok(block, `${file}: ${name} not found`);
    // `column: { type: 'date' }` exactly: no value() that could give formatted text.
    assert.match(block[1], new RegExp(`\\n  ${column}: \\{ type: 'date' \\},?\\n|\\n  ${column}: \\{ type: 'date' \\}$`), `${file} ${column}`);
  }
});

test('no table sorts by itself: every one goes through core', () => {
  const dir = path.join(__dirname, '../../frontend/components');
  for (const file of fs.readdirSync(dir)) {
    const text = fs.readFileSync(path.join(dir, file), 'utf8');
    // The only sort left is the project filter's labels (text, not a table).
    const sorts = text.match(/\.sort\(/g) || [];
    assert.ok(sorts.length === 0 || (file === 'SamplesPanel.js' && sorts.length === 1), `${file} sorts by itself`);
    assert.doesNotMatch(text, /formatDateTime\([^)]*\)\s*\.localeCompare|sortRows\([^)]*formatDate/, file);
  }
});

test('raw dates order by date both ways; the shown text would not', () => {
  // What the browser receives: the server's Date objects through JSON.
  const rows = DATES.map((d, i) => ({ id: i + 1, created_at: JSON.parse(JSON.stringify(new Date(d))) }));
  const byDate = (dir) => [...rows].sort((a, b) => dir * (Date.parse(a.created_at) - Date.parse(b.created_at)));
  assert.deepEqual(byDate(1).map((r) => show(new Date(r.created_at))), ASC);
  assert.deepEqual(byDate(-1).map((r) => show(new Date(r.created_at))), [...ASC].reverse());
  // The dd/MM/yyyy text compared as text puts 05/12/2026 first: why only the raw value is used.
  const asText = rows.map((r) => show(new Date(r.created_at))).sort();
  assert.notDeepEqual(asText, ASC);
});

test('the server keeps request dates raw and lists them by date', async () => {
  const people = { usersById: new Map(), groupsById: new Map() };
  const raw = new Date('2026-12-09T14:59:00');
  const shaped = shapeRequest({ id: 1, requester_user_id: 2, title: 't', description: 'd', group_id: null, pi_user_id: null, status: 'pending', decided_by: null, decided_at: null, decision_note: null, project_id: null, seen_by_requester: 0, created_at: raw }, people);
  assert.equal(shaped.created_at, raw);

  const sql = [];
  const conn = { query: async (q) => { sql.push(q); return []; } };
  await listMine(conn, 2, people);
  await listAll(conn, people);
  await listAll(conn, people, 'pending');
  const listed = sql.filter((s) => /science_project_requests/.test(s));
  assert.equal(listed.length, 3);
  for (const q of listed) assert.match(q, /ORDER BY created_at DESC, id DESC/);
});

test('the other server lists order by their timestamp columns', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  assert.match(read('services/projectLog.js'), /FROM science_project_log WHERE project_id = \? ORDER BY created_at DESC, id DESC/);
  assert.match(read('services/items.js'), /ORDER BY updated_at DESC, id DESC/);
  assert.match(read('routes/sampleRoutes.js'), /ORDER BY created_at DESC, id DESC/);
  // Those columns are real TIMESTAMPs, not text.
  const schema = read('db/schema.sql');
  assert.doesNotMatch(schema, /(created|updated)_at\s+(VARCHAR|CHAR|TEXT)/i);
});
