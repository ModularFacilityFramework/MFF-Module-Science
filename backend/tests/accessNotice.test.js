// Telling SLURM who lost or gained access to a project (services/accessNotice.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildNotice, sendNotice, accessByUser, PATH } = require('../services/accessNotice');

const user = (id, over = {}) => ({ id, username: `u${id}`, group_id: null, account_type: 'standard', roles: [], ...over });
const users = [user(1), user(2, { group_id: 7 }), user(3, { group_id: 7 }), user(4, { roles: ['administrator'] }), user(5, { account_type: 'no_login' })];
const people = { users, usersById: new Map(users.map((u) => [u.id, u])) };
const project = (over = {}) => ({ id: 12, number: 'P-0012', owner_user_id: 1, everyone_access: null, ...over });
const share = (type, id, access) => ({ member_type: type, member_id: id, access });
const changes = (n) => n.changes.map((c) => [c.user_id, c.was, c.access]);

test('access per person: the owner counts as write, roles and no-login records are left out', () => {
  const map = accessByUser(project(), [share('user', 2, 'read')], people);
  assert.deepEqual([...map], [[1, 'write'], [2, 'read'], [3, 'none'], [4, 'none']]);
});

test('removing a share: that person goes to none', () => {
  const n = buildNotice({ project: project(), members: [share('user', 2, 'write')] }, { project: project(), members: [] }, people);
  assert.deepEqual(changes(n), [[2, 'write', 'none']]);
  assert.deepEqual([n.project_id, n.number, n.owner_id, n.previous_owner_id, n.deleted], [12, 'P-0012', 1, null, false]);
  assert.equal(n.changes[0].username, 'u2');
});

test('write lowered to read, and a share added', () => {
  const lowered = buildNotice({ project: project(), members: [share('user', 2, 'write')] }, { project: project(), members: [share('user', 2, 'read')] }, people);
  assert.deepEqual(changes(lowered), [[2, 'write', 'read']]);
  const added = buildNotice({ project: project(), members: [] }, { project: project(), members: [share('user', 3, 'write')] }, people);
  assert.deepEqual(changes(added), [[3, 'none', 'write']]);
});

test('a group share covers every member of the group; a personal share above it stays', () => {
  const before = { project: project(), members: [share('group', 7, 'write'), share('user', 3, 'read')] };
  const n = buildNotice(before, { project: project(), members: [share('user', 3, 'read')] }, people);
  assert.deepEqual(changes(n), [[2, 'write', 'none'], [3, 'write', 'read']]);
});

test('"everyone" removed from the Project template: everybody but the owner goes to none', () => {
  const n = buildNotice({ project: project({ everyone_access: 'read' }), members: [] }, { project: project(), members: [] }, people);
  assert.deepEqual(changes(n), [[2, 'read', 'none'], [3, 'read', 'none'], [4, 'read', 'none']]);
});

test('hand-over: the new owner gets write, the old one keeps write as a member', () => {
  const before = { project: project(), members: [share('user', 2, 'read')] };
  const after = { project: project({ owner_user_id: 2 }), members: [share('user', 1, 'write')] };
  const n = buildNotice(before, after, people);
  assert.deepEqual(changes(n), [[2, 'read', 'write']]);
  assert.deepEqual([n.owner_id, n.previous_owner_id], [2, 1]);
});

test('delete: every member goes to none, the owner keeps their own storage', () => {
  const n = buildNotice({ project: project(), members: [share('group', 7, 'read'), share('user', 4, 'write')] }, null, people);
  assert.deepEqual(changes(n), [[2, 'read', 'none'], [3, 'read', 'none'], [4, 'write', 'none']]);
  assert.equal(n.deleted, true);
});

test('nothing changed: nothing is sent', async () => {
  const n = buildNotice({ project: project(), members: [] }, { project: project(), members: [] }, people);
  assert.deepEqual(n.changes, []);
  const core = { callModule: () => assert.fail('must not call') };
  assert.equal(await sendNotice(core, 'Bearer t', n), null);
});

test('the notice goes to slurm with the caller\'s token, and a failure is only logged', async () => {
  const n = buildNotice({ project: project(), members: [share('user', 2, 'write')] }, { project: project(), members: [] }, people);
  const seen = [];
  const core = { callModule: async (...args) => { seen.push(args); return { ok: true, status: 200 }; } };
  await sendNotice(core, 'Bearer t', n);
  assert.deepEqual(seen[0].slice(0, 4), ['Bearer t', 'slurm', 'POST', PATH]);
  assert.equal(seen[0][4].body, n);
  assert.equal(await sendNotice(core, null, n), null); // no token: nothing sent
  assert.equal(await sendNotice({}, 'Bearer t', n), null); // no callModule: nothing sent
  const warn = console.warn;
  const warned = [];
  console.warn = (m) => warned.push(m);
  try {
    await sendNotice({ callModule: async () => ({ ok: false, status: 0, notInstalled: true }) }, 'Bearer t', n);
    assert.equal(warned.length, 0); // slurm not installed: silent
    await sendNotice({ callModule: async () => ({ ok: false, status: 500, error: 'down' }) }, 'Bearer t', n);
    await sendNotice({ callModule: async () => { throw new Error('boom'); } }, 'Bearer t', n);
    assert.equal(warned.length, 2);
  } finally {
    console.warn = warn;
  }
});

test('every route that changes shares, the owner or deletes a project tells slurm', () => {
  const src = fs.readFileSync(path.join(__dirname, '../routes/projectRoutes.js'), 'utf8');
  const routes = [
    "router.post('/projects/:id/transfer'",
    "router.post('/projects/:id/members'",
    "router.put('/projects/:id/members/:memberRowId'",
    "router.delete('/projects/:id/members/:memberRowId'",
    "router.post('/projects/:id/delete'"
  ];
  const starts = [...src.matchAll(/router\.(get|post|put|delete)\(/g)].map((m) => m.index);
  for (const r of routes) {
    const i = src.indexOf(r);
    assert.ok(i >= 0, r);
    const end = starts.find((s) => s > i) || src.length;
    const body = src.slice(i, end);
    const answers = (body.match(/res\.(status\(\d+\)\.)?json\(/g) || []).length;
    const tells = (body.match(/await tellSlurm\(/g) || []).length;
    assert.equal(tells, answers, r);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../../module.manifest.json'), 'utf8'));
  assert.deepEqual(manifest.optionalCalls, ['slurm']);
});
