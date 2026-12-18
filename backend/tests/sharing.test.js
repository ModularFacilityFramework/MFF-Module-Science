// Shares at creation, the project history's text, and the ALL place's refusals.
const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers/coreStub');
const { parseShare, parseShares, shareLabel, MAX_SHARES } = require('../services/shares');
const { describeEntry, logChange, ACTIONS } = require('../services/projectLog');
const { refuseIfPersonal, BLOCKED } = require('../services/personal');

const user = (id, over = {}) => ({ id, username: `u${id}`, first_name: `N${id}`, last_name: 'X', account_type: 'standard', registration_pending: 0, ...over });
const people = {
  users: [user(1), user(2), user(3, { account_type: 'no_login' }), user(4, { registration_pending: 1 })],
  groups: [{ id: 10, group_name: 'Lab A' }, { id: 11, group_name: 'Old lab', archived_at: '2026-01-01' }]
};
people.usersById = new Map(people.users.map((u) => [u.id, u]));
people.groupsById = new Map(people.groups.map((g) => [g.id, g]));

test('a share names a real user or active group, read by default', () => {
  assert.deepEqual(parseShare({ member_type: 'user', member_id: 2 }, people, 1), { type: 'user', id: 2, access: 'read', label: 'N2 X (u2)' });
  assert.deepEqual(parseShare({ member_type: 'group', member_id: '10', access: 'write' }, people, 1), { type: 'group', id: 10, access: 'write', label: 'Lab A' });
  const bad = [
    [{ member_type: 'everyone' }, /member_type/],
    [{ member_type: 'user', member_id: 0 }, /member_id/],
    [{ member_type: 'user', member_id: 2, access: 'owner' }, /access/],
    [{ member_type: 'user', member_id: 99 }, /Unknown user/],
    [{ member_type: 'user', member_id: 3 }, /Unknown user/], // no-login record
    [{ member_type: 'user', member_id: 4 }, /Unknown user/], // registration not approved
    [{ member_type: 'user', member_id: 1 }, /owner/],
    [{ member_type: 'group', member_id: 11 }, /Unknown group/], // archived
    [{ member_type: 'group', member_id: 12 }, /Unknown group/]
  ];
  for (const [body, message] of bad) assert.throws(() => parseShare(body, people, 1), (e) => e.status === 400 && message.test(e.message), JSON.stringify(body));
});

test('shares for a new project: none by default, duplicates keep the higher level, a cap', () => {
  assert.deepEqual(parseShares(undefined, people, 1), []);
  assert.deepEqual(parseShares(null, people, 1), []);
  assert.deepEqual(parseShares([], people, 1), []);
  assert.throws(() => parseShares('x', people, 1), /list/);
  const out = parseShares([
    { member_type: 'user', member_id: 2, access: 'read' },
    { member_type: 'user', member_id: 2, access: 'write' },
    { member_type: 'user', member_id: 2, access: 'read' },
    { member_type: 'group', member_id: 10 }
  ], people, 1);
  assert.deepEqual(out.map((s) => `${s.type}:${s.id}:${s.access}`), ['user:2:write', 'group:10:read']);
  assert.throws(() => parseShares(new Array(MAX_SHARES + 1).fill({ member_type: 'user', member_id: 2 }), people, 1), /At most/);
  // One bad share refuses the whole list (nothing is created).
  assert.throws(() => parseShares([{ member_type: 'user', member_id: 2 }, { member_type: 'user', member_id: 99 }], people, 1), /Unknown user/);
});

test('an existing share row is labelled, even when the person or group is gone', () => {
  assert.equal(shareLabel({ member_type: 'user', member_id: 2 }, people), 'N2 X (u2)');
  assert.equal(shareLabel({ member_type: 'group', member_id: 10 }, people), 'Lab A');
  assert.equal(shareLabel({ member_type: 'user', member_id: 77 }, people), 'User #77');
  assert.equal(shareLabel({ member_type: 'group', member_id: 77 }, people), 'Group #77');
});

test('history lines read as sentences', () => {
  const line = (over) => describeEntry({ target_label: 'Ann (a1)', old_value: null, new_value: null, ...over });
  assert.equal(line({ action: 'shared', new_value: 'write' }), 'Shared with Ann (a1): Write');
  assert.equal(line({ action: 'access_changed', old_value: 'read', new_value: 'write' }), 'Changed access for Ann (a1): Read -> Write');
  assert.equal(line({ action: 'unshared', old_value: 'read' }), 'Removed access for Ann (a1) (was Read)');
  assert.equal(line({ action: 'handed_over', old_value: 'Bob (b1)' }), 'Handed the project over to Ann (a1) (owner was Bob (b1))');
  assert.equal(line({ action: 'renamed', old_value: 'Old', new_value: 'New' }), 'Renamed: Old -> New');
  assert.equal(line({ action: 'deleted' }), 'Deleted the project');
  assert.equal(line({ action: 'marked_all', old_value: 'Sphingo' }), 'Made it their ALL place (title was Sphingo)');
  for (const action of Object.keys(ACTIONS)) assert.equal(typeof line({ action }), 'string');
});

test('a history row keeps the project number and title, and refuses unknown actions', async () => {
  const seen = [];
  const conn = { query: async (sql, params) => { seen.push(params); return {}; } };
  await logChange(conn, { id: 5, number: 'P-0005', title: 'T' }, 9, 'deleted', { detail: { item_count: 3 } });
  assert.deepEqual(seen[0], [5, 'P-0005', 'T', 9, 'deleted', null, null, null, null, null, '{"item_count":3}']);
  assert.throws(() => logChange(conn, { id: 5 }, 9, 'nonsense'), /Unknown/);
});

test('an ALL place refuses sharing, hand-over, archive and delete; other projects do not', async () => {
  const conn = (marked) => ({ query: async () => (marked ? [{ user_id: 1 }] : []) });
  for (const what of Object.keys(BLOCKED)) {
    await assert.rejects(refuseIfPersonal(conn(true), 2, what), (e) => e.status === 409 && /ALL place/.test(e.message));
    await refuseIfPersonal(conn(false), 2, what);
  }
});

test('a project summary says whether it is an ALL place (shown without its number)', () => {
  const { summarise } = require('../services/projects');
  const base = { id: 2, number: 'P-0002', title: 'ALL', owner_user_id: 1, archived: 0, is_template: 0 };
  assert.equal(summarise({ ...base, is_personal: 1 }, 'owner', people).is_personal, true);
  assert.equal(summarise({ ...base, is_personal: 0 }, 'owner', people).is_personal, false);
  assert.equal(summarise(base, 'owner', people).is_personal, false);
  assert.equal(summarise({ ...base, is_personal: 1 }, 'owner', people).number, 'P-0002'); // kept in the data
});

test('every project summary carries owner_id, a number, for core\'s owner storage', () => {
  const { summarise } = require('../services/projects');
  const base = { id: 2, number: 'P-0002', title: 'T', archived: 0, is_template: 0 };
  assert.equal(summarise({ ...base, owner_user_id: '7' }, 'read', people).owner_id, 7);
  assert.equal(summarise({ ...base, owner_user_id: 7n }, 'read', people).owner_id, 7);
  assert.equal(summarise({ ...base, owner_user_id: 3, is_template: 1 }, 'read', people).owner_id, 3); // the Project template
  assert.equal(summarise({ ...base, owner_user_id: 4, is_personal: 1 }, 'owner', people).owner_id, 4); // an ALL place
});
