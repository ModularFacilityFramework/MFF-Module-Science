// Sample declarations: who may see and change them, input checks, people choices.
const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers/coreStub');
const { peopleChoices, parseSample, canSeeSample, canChangeSample, MAX_PEOPLE } = require('../services/samples');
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
  assert.deepEqual(f, { projectId: 7, sampleName: 'SpoIIQ', sampleFunction: 'Sporulation', sourceOrganism: 'B. subtilis', expressionOrganism: 'E. coli', piIds: [1], userIds: [2, 4] });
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
