// Sample declarations: who may see and change them, input checks, people choices.
const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers/coreStub');
const { peopleChoices, parseSample, parseComponents, totals, canSeeSample, canChangeSample, MAX_PEOPLE } = require('../services/samples');
const { describeEntry } = require('../services/projectLog');

const users = [
  { id: 1, username: 'pi1', first_name: 'Pia', last_name: 'One', job_position: 'PI', is_pi: true, status: 'active' },
  { id: 2, username: 'stu', first_name: 'Stu', last_name: 'Dent', job_position: 'PhD student', is_pi: false, status: 'active' },
  { id: 3, username: 'oldpi', first_name: 'Old', last_name: 'Pi', job_position: 'PI', is_pi: true, status: 'inactive' },
  { id: 4, username: 'ext', first_name: 'Ex', last_name: 'Ternal', job_position: 'pi', account_type: 'no_login', status: 'active' },
  { id: 5, username: '~reg-1', first_name: 'Pen', last_name: 'Ding', registration_pending: 1, status: 'active' }
];
const people = { users, usersById: new Map(users.map((u) => [u.id, u])) };
const admin = { id: 9, roles: ['administrator'] };
const me = { id: 2, roles: ['facility_user'] };

test('choices: PIs by job position, active accounts only, no-login contacts included', () => {
  const c = peopleChoices(people);
  assert.deepEqual(c.pis.map((u) => u.id), [1, 4]);
  assert.deepEqual(c.users.map((u) => u.id), [1, 2, 4]);
  assert.equal(c.users[0].label, 'Pia One (pi1)');
});

test('parse: fields, required name, people checked and de-duplicated', () => {
  const f = parseSample({ project_id: 7, sample_name: ' SpoIIQ ', function: 'Sporulation', source_organism: 'B. subtilis', expression_organism: 'E. coli', pi_ids: [1, 1], user_ids: [2, 4] }, people);
  assert.equal(f.projectId, 7);
  assert.equal(f.sampleName, 'SpoIIQ');
  assert.equal(f.sampleFunction, 'Sporulation');
  assert.equal(f.sourceOrganism, 'B. subtilis');
  assert.equal(f.expressionOrganism, 'E. coli');
  assert.deepEqual(f.piIds, [1]);
  assert.deepEqual(f.userIds, [2, 4]);
  assert.equal(f.components, undefined);
  assert.throws(() => parseSample({ project_id: 7, sample_name: '  ' }, people), /Sample name is required/);
  assert.throws(() => parseSample({ project_id: 7, sample_name: 'x'.repeat(101) }, people), /too long/);
  assert.throws(() => parseSample({ sample_name: 'A' }, people), /project is invalid/);
  assert.throws(() => parseSample({ project_id: 7, sample_name: 'A', pi_ids: [2] }, people), /PIs: Stu Dent \(stu\) cannot be chosen/);
  assert.throws(() => parseSample({ project_id: 7, sample_name: 'A', pi_ids: [3] }, people), /cannot be chosen/);
  assert.throws(() => parseSample({ project_id: 7, sample_name: 'A', user_ids: [5] }, people), /cannot be chosen/);
  assert.throws(() => parseSample({ project_id: 7, sample_name: 'A', user_ids: [99] }, people), /unknown user 99/);
  assert.throws(() => parseSample({ project_id: 7, sample_name: 'A', user_ids: 'x' }, people), /must be a list/);
  assert.throws(() => parseSample({ project_id: 7, sample_name: 'A', user_ids: Array.from({ length: MAX_PEOPLE + 1 }, () => 1) }, people), /at most/);
});

test('parse: someone already named may stay after leaving or changing position', () => {
  const f = parseSample({ project_id: 7, sample_name: 'A', pi_ids: [3] }, people, { pi: [3], user: [] });
  assert.deepEqual(f.piIds, [3]);
});

test('see: project readers, the maker, people named on it, staff', () => {
  const s = { project_id: 7, created_by: 1 };
  assert.equal(canSeeSample(s, 'read', me, false), true);
  assert.equal(canSeeSample(s, 'none', me, false), false);
  assert.equal(canSeeSample(s, 'none', me, true), true);
  assert.equal(canSeeSample({ ...s, created_by: 2 }, 'none', me, false), true);
  assert.equal(canSeeSample(s, 'none', admin, false), true);
  assert.equal(canSeeSample({ project_id: null, created_by: 1 }, 'none', me, false), false);
});

test('change: Write on the project, staff; with no project only the maker and staff', () => {
  const s = { project_id: 7, created_by: 1 };
  assert.equal(canChangeSample(s, 'write', me), true);
  assert.equal(canChangeSample(s, 'owner', me), true);
  assert.equal(canChangeSample(s, 'read', me), false);
  assert.equal(canChangeSample({ ...s, created_by: 2 }, 'read', me), false);
  assert.equal(canChangeSample(s, 'none', admin), true);
  assert.equal(canChangeSample({ project_id: null, created_by: 2 }, 'none', me), true);
  assert.equal(canChangeSample({ project_id: null, created_by: 1 }, 'none', me), false);
});

test('history text', () => {
  assert.equal(describeEntry({ action: 'sample_declared', target_label: 'SpoIIQ' }), 'Declared sample SpoIIQ');
  assert.equal(describeEntry({ action: 'sample_changed', target_label: 'SpoIIQ2', old_value: 'SpoIIQ' }), 'Changed sample declaration SpoIIQ2 (was SpoIIQ)');
  assert.equal(describeEntry({ action: 'sample_changed', target_label: 'SpoIIQ', old_value: 'SpoIIQ' }), 'Changed sample declaration SpoIIQ');
  assert.equal(describeEntry({ action: 'sample_removed', target_label: 'SpoIIQ' }), 'Deleted sample declaration SpoIIQ');
  assert.equal(describeEntry({ action: 'sample_moved_out', target_label: 'A', new_value: 'P-0003 B' }), 'Sample declaration A moved to P-0003 B');
  assert.equal(describeEntry({ action: 'sample_moved_in', target_label: 'A', old_value: 'P-0002 C' }), 'Sample declaration A moved here from P-0002 C');
});

test('parse: the sample data and the safety fields', () => {
  const f = parseSample({ project_id: 7, sample_name: 'A', buffer: '20 mM HEPES', ph: 7.5, symmetry: 'C3', hazard_chemical: true, schedule5: 1, human_cells: 'true', containment_level: 'CL2' }, people);
  assert.equal(f.details.buffer, '20 mM HEPES');
  assert.equal(f.details.ph, '7.5');
  assert.equal(f.details.symmetry, 'C3');
  assert.equal(f.details.hazard_chemical, 1);
  assert.equal(f.details.hazard_biological, 0);
  assert.equal(f.details.schedule5, 1);
  assert.equal(f.details.human_cells, 1);
  assert.equal(f.details.genetically_modified, 0);
  assert.equal(f.details.containment_level, 'CL2');
  assert.throws(() => parseSample({ project_id: 7, sample_name: 'A', hazard_none: true, hazard_biological: true }, people), /Non-hazardous/);
  assert.equal(parseSample({ project_id: 7, sample_name: 'A', hazard_none: true, hazard_biological: true }, people, undefined, { lenient: true }).details.hazard_none, 0);
});

test('components: kinds, sequences cleaned, copies and kDa, own ids only', () => {
  const list = parseComponents([
    { kind: 'protein', name: ' Spo ', sequence: '>sp|X\nMKV LA\n 10 TT', uniprot_id: 'P12345', kda: '25.5', copies: 2 },
    { kind: 'DNA', name: 'Strand', sequence: 'acgt' },
    { id: 4, kind: 'rna', name: 'Guide' }
  ], { keepIds: [4] });
  assert.equal(list[0].name, 'Spo');
  assert.equal(list[0].sequence, 'MKVLATT');
  assert.equal(list[0].uniprotId, 'P12345');
  assert.equal(list[0].kda, 25.5);
  assert.equal(list[0].copies, 2);
  assert.equal(list[1].kind, 'dna');
  assert.equal(list[1].sequence, 'ACGT');
  assert.equal(list[1].copies, 1);
  assert.equal(list[2].id, 4);
  assert.throws(() => parseComponents([{ kind: 'dna', name: 'x', sequence: 'ACGZ' }]), /not allowed for a dna/);
  assert.equal(parseComponents([{ kind: 'dna', name: 'x', sequence: 'ACGZ' }], { lenient: true })[0].sequence, 'ACGZ');
  assert.throws(() => parseComponents([{ kind: 'lipid', name: 'x' }]), /protein, DNA or RNA/);
  assert.throws(() => parseComponents([{ kind: 'protein', name: '' }]), /name is required/);
  assert.throws(() => parseComponents([{ id: 9, kind: 'protein', name: 'x' }], { keepIds: [4] }), /not part of this sample/);
  assert.throws(() => parseComponents([{ kind: 'protein', name: 'x', copies: 0 }]), /copies/);
  assert.throws(() => parseComponents('x'), /must be a list/);
});

test('totals: the biological unit as mers and its mass', () => {
  assert.deepEqual(totals([{ copies: 2, kda: 25.5 }, { copies: 1, kda: 10 }, { copies: 3, kda: null }]), { total_mers: 6, total_kda: 61 });
  assert.deepEqual(totals([]), { total_mers: 0, total_kda: 0 });
});
