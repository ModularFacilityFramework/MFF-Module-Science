// Proteins and complexes in Materials become samples (services/materialMigration.js), once.
const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers/coreStub');
const { migrateMaterials, refOf, MODULE } = require('../services/materialMigration');
const { canSeeSample } = require('../services/samples');

// A small fake of the database connection: rows in memory, the few statements the migration uses.
function fakeConn({ materials, links, templateIds = [], imports = [] }) {
  const state = { samples: [], components: [], imports: [...imports], began: 0, committed: 0 };
  return {
    state,
    beginTransaction: async () => { state.began += 1; },
    commit: async () => { state.committed += 1; },
    rollback: async () => {},
    query: async (sql, params = []) => {
      if (sql.startsWith('SELECT * FROM science_materials')) return materials;
      if (sql.startsWith('SELECT old_id FROM science_sample_imports')) return state.imports.map((old_id) => ({ old_id }));
      if (sql.startsWith('SELECT project_id FROM science_template')) return templateIds.map((project_id) => ({ project_id }));
      if (sql.startsWith('SELECT project_id FROM science_project_materials')) return (links[params[0]] || []).map((project_id) => ({ project_id }));
      if (sql.includes('INSERT INTO science_samples')) { state.samples.push(params); return { insertId: state.samples.length }; }
      if (sql.includes('INSERT INTO science_sample_components')) { state.components.push(params); return {}; }
      if (sql.includes('INSERT INTO science_sample_imports')) { state.imports.push(params[1]); return {}; }
      throw new Error(`unexpected: ${sql}`);
    }
  };
}

const material = (id, over = {}) => ({ id, kind: 'protein', name: `Protein ${id}`, description: 'A note', sequence: 'MK V\nLA', uniprot_id: 'P12345', owner_user_id: 7, visibility: 'private', created_at: '2026-01-02', updated_at: '2026-02-03', ...over });

test('a record becomes one sample per project it was in, with its data kept', async () => {
  const conn = fakeConn({ materials: [material(1, { visibility: 'public' })], links: { 1: [10, 11] } });
  assert.equal(await migrateMaterials(conn), 2);
  assert.deepEqual(conn.state.samples.map((p) => p[0]), [10, 11]);
  const [project, name, notes, maker, created, updated, visibility] = conn.state.samples[0];
  assert.deepEqual([project, name, notes, maker, created, updated, visibility], [10, 'Protein 1', 'A note', 7, '2026-01-02', '2026-02-03', 'public']);
  const [sample, name2, sequence, uniprot] = conn.state.components[0];
  assert.deepEqual([sample, name2, sequence, uniprot], [1, 'Protein 1', 'MKVLA', 'P12345']);
  assert.deepEqual(conn.state.imports, [refOf(1, 10), refOf(1, 11)]);
});

test('no project, or only the Project template: one sample with no project', async () => {
  const conn = fakeConn({ materials: [material(1), material(2, { kind: 'complex' }), material(3)], links: { 2: [5], 3: [5, 6] }, templateIds: [5] });
  assert.equal(await migrateMaterials(conn), 4);
  assert.deepEqual(conn.state.samples.map((p) => p[0]), [null, null, null, 6]);
});

test('a long name is cut for the sample and kept whole on the component; a second run does nothing', async () => {
  const long = 'x'.repeat(150);
  const conn = fakeConn({ materials: [material(1, { name: long })], links: {} });
  assert.equal(await migrateMaterials(conn), 1);
  assert.equal(conn.state.samples[0][1].length, 100);
  assert.equal(conn.state.components[0][1], long);
  const again = fakeConn({ materials: [material(1, { name: long })], links: {}, imports: [refOf(1, 0)] });
  assert.equal(await migrateMaterials(again), 0);
  assert.equal(MODULE, 'science-materials');
});

test('a public sample can be seen by anyone, a private one only by those who may', () => {
  const me = { id: 2, roles: ['facility_user'] };
  assert.equal(canSeeSample({ project_id: null, created_by: 1, visibility: 'public' }, 'none', me, false), true);
  assert.equal(canSeeSample({ project_id: null, created_by: 1, visibility: 'private' }, 'none', me, false), false);
});
