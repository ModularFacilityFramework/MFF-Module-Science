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

test('hand-over: the new owner gets write, the old one keeps write as a member; both are sent', () => {
  const before = { project: project(), members: [share('user', 2, 'read')] };
  const after = { project: project({ owner_user_id: 2 }), members: [share('user', 1, 'write')] };
  const n = buildNotice(before, after, people);
  assert.deepEqual(changes(n), [[2, 'read', 'write'], [1, 'write', 'write']]);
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
  assert.equal(await sendNotice(core, 'Bearer t', n), 0);
});

const removal = () => buildNotice({ project: project(), members: [share('group', 7, 'write')] }, { project: project(), members: [] }, people);
const quiet = async (fn) => {
  const warn = console.warn;
  const warned = [];
  console.warn = (m) => warned.push(m);
  try {
    await fn();
  } finally {
    console.warn = warn;
  }
  return warned;
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

test('one call per person to slurm, with the caller\'s token and SLURM\'s body', async () => {
  const seen = [];
  const core = { callModule: async (...args) => { seen.push(args); return { ok: true, status: 200 }; } };
  assert.equal(await sendNotice(core, 'Bearer t', removal()), 0);
  assert.deepEqual(seen.map((a) => a.slice(0, 4)), [['Bearer t', 'slurm', 'POST', PATH], ['Bearer t', 'slurm', 'POST', PATH]]);
  assert.deepEqual(seen.map((a) => a[4].body), [{ projectId: 12, userId: 2, access: 'none' }, { projectId: 12, userId: 3, access: 'none' }]);
  assert.equal(await sendNotice(core, null, removal()), 0); // no token: nothing sent
  assert.equal(await sendNotice({}, 'Bearer t', removal()), 0); // no callModule: nothing sent
});

test('slurm not installed: silent; a refusal that would come back the same (400, 401, 403): logged, not tried again', async () => {
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  const warned = await quiet(async () => {
    assert.equal(await sendNotice({ callModule: async () => ({ ok: false, status: 0, notInstalled: true }) }, 'Bearer t', removal(), { wait }), 0);
    for (const status of [400, 401, 403]) {
      assert.equal(await sendNotice({ callModule: async () => ({ ok: false, status, error: 'no' }) }, 'Bearer t', removal(), { wait }), 0);
    }
    await settle();
  });
  assert.deepEqual(waits, []);
  assert.equal(warned.length, 6); // one per person per refusal
});

test('a failed call is tried again later, only for the people it failed for', async () => {
  const calls = [];
  let failUser3 = 2;
  const core = {
    callModule: async (t, m, method, p, { body }) => {
      calls.push(body.userId);
      if (body.userId === 3 && failUser3-- > 0) return { ok: false, status: 503, error: 'busy' };
      return { ok: true, status: 200 };
    }
  };
  const waits = [];
  const warned = await quiet(async () => {
    assert.equal(await sendNotice(core, 'Bearer t', removal(), { wait: async (ms) => { waits.push(ms); }, delays: [1, 2, 3] }), 1);
    for (let k = 0; k < 10; k += 1) await settle();
  });
  assert.deepEqual(calls, [2, 3, 3, 3]);
  assert.deepEqual(waits, [1, 2]);
  assert.equal(warned.length, 0);
});

test('after the last try it gives up and logs once; a thrown error counts as a failure', async () => {
  const core = { callModule: async () => { throw new Error('boom'); } };
  const warned = await quiet(async () => {
    await sendNotice(core, 'Bearer t', removal(), { wait: async () => {}, delays: [1, 2] });
    for (let k = 0; k < 20; k += 1) await settle();
  });
  assert.equal(warned.length, 1);
  assert.match(warned[0], /project 12 for user\(s\) 2, 3; gave up after 3 tries/);
});

test('no retry once the backend is stopping', async () => {
  let n = 0;
  const core = { isShuttingDown: () => true, callModule: async () => { n += 1; return { ok: false, status: 500 }; } };
  await quiet(async () => {
    await sendNotice(core, 'Bearer t', removal(), { wait: async () => {}, delays: [1] });
    for (let k = 0; k < 5; k += 1) await settle();
  });
  assert.equal(n, 2); // the first try only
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
