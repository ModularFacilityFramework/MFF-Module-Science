// The route Nucleo calls with a core service token (routes/serviceRoutes.js).
// Core's token check and findServiceUser are stood in with stubs, as the
// service-token doc says; the database part is a stub connection.
const test = require('node:test');
const assert = require('node:assert/strict');
require('./helpers/coreStub');
const express = require('express');
const http = require('node:http');
const buildRouter = require('../routes/serviceRoutes');
const { parseServiceBody, serviceRow, isServiceCall } = require('../services/serviceProjects');

const PROJECTS = [
  { id: 1, number: 'P-0001', title: 'Project template', owner_user_id: 9, archived: 0, everyone_access: 'read', is_template: 1, is_personal: 0, member_level: null },
  { id: 2, number: 'P-0002', title: 'Mine', owner_user_id: 5, archived: 0, everyone_access: null, is_template: 0, is_personal: 0, member_level: null },
  { id: 3, number: 'P-0003', title: 'Old', owner_user_id: 9, archived: 1, everyone_access: null, is_template: 0, is_personal: 0, member_level: 2 },
  { id: 4, number: 'P-0004', title: 'Read only', owner_user_id: 9, archived: 0, everyone_access: null, is_template: 0, is_personal: 0, member_level: 1 },
  { id: 5, number: 'P-0005', title: 'Not mine', owner_user_id: 9, archived: 0, everyone_access: null, is_template: 0, is_personal: 0, member_level: null }
];

function fakeConn() {
  return {
    query: async (sql, params = []) => {
      if (/FROM science_template/.test(sql) && !/science_projects p/.test(sql)) return [{ project_id: 1 }];
      // Shares (member_level) are alice's (user 5) only.
      if (/FROM science_projects p/.test(sql)) return PROJECTS.map((p) => ({ ...p, member_level: Number(params[0]) === 5 ? p.member_level : null }));
      return [];
    },
    release() {}
  };
}

function coreStub({ service = { name: 'nucleo', tokenId: 3 }, serviceTokens = true, users = { alice: { id: 5, username: 'alice', group_id: null, roles: [] } } } = {}) {
  const seen = [];
  return {
    seen,
    serviceTokens,
    pool: { getConnection: async () => fakeConn() },
    listUsers: async () => [{ id: 5, username: 'alice', first_name: 'Alice', last_name: 'A' }, { id: 9, username: 'bob', first_name: 'Bob', last_name: 'B' }],
    listGroups: async () => [],
    findServiceUser: async (req, who, opts) => { seen.push([who, opts]); return users[String(who.username).toLowerCase()] || null; },
    service
  };
}

async function call(core, body) {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => { if (core.service) req.service = core.service; next(); });
  app.use(buildRouter(core));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/service/projects`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('lists every project the user may read, archived and the template included, in order', async () => {
  const core = coreStub();
  const { status, body } = await call(core, { user: 'alice', app: 'crystaleye', quick: 'links.projects', args: { scope: 'mine', who: 'alice' } });
  assert.equal(status, 200);
  assert.deepEqual(body.rows.map((r) => r.id), [1, 2, 3, 4]);
  const [template, mine, old, readOnly] = body.rows;
  assert.deepEqual(mine, { id: 2, number: 'P-0002', title: 'Mine', owner_label: mine.owner_label, access: 'owner', can_write: true, archived: false, is_template: false, is_personal: false });
  assert.equal(template.is_template, true);
  assert.equal(template.can_write, false);
  assert.equal(old.archived, true);
  assert.equal(old.access, 'full');
  assert.equal(readOnly.access, 'read');
  assert.equal(readOnly.can_write, false);
  // The account is checked without the Science grant condition.
  assert.deepEqual(core.seen, [[{ username: 'alice' }, { moduleAccess: false }]]);
});

test('types are JSON booleans and an integer id', async () => {
  const { body } = await call(coreStub(), { user: 'alice', app: 'crystaleye', quick: 'links.view', args: {} });
  for (const r of body.rows) {
    assert.equal(typeof r.id, 'number');
    for (const k of ['can_write', 'archived', 'is_template', 'is_personal']) assert.equal(typeof r[k], 'boolean', k);
  }
});

test('unknown or refused user: 404 unknown_user', async () => {
  const { status, body } = await call(coreStub(), { user: 'nobody', app: 'crystaleye', quick: 'links.projects', args: {} });
  assert.equal(status, 404);
  assert.equal(body.error.code, 'unknown_user');
});

test('a user who sees no project gets an empty list', async () => {
  const core = coreStub({ users: { carol: { id: 77, username: 'carol', group_id: null, roles: [] } } });
  PROJECTS[0].everyone_access = null;
  try {
    const { status, body } = await call(core, { user: 'carol', app: 'crystaleye', quick: 'links.projects', args: {} });
    assert.equal(status, 200);
    assert.deepEqual(body.rows, []);
  } finally {
    PROJECTS[0].everyone_access = 'read';
  }
});

test('bad body: 400 bad_request', async () => {
  for (const b of [{}, { user: '' }, { user: 42 }, [1]]) {
    const { status, body } = await call(coreStub(), b);
    assert.equal(status, 400, JSON.stringify(b));
    assert.equal(body.error.code, 'bad_request');
  }
});

test('no service token, another service, or an older core: 401', async () => {
  for (const core of [coreStub({ service: null }), coreStub({ service: { name: 'other', tokenId: 1 } }), Object.assign(coreStub(), { serviceTokens: undefined })]) {
    const { status, body } = await call(core, { user: 'alice' });
    assert.equal(status, 401);
    assert.equal(body.error.code, 'unauthorized');
    assert.deepEqual(core.seen, []);
  }
});

test('pure helpers', () => {
  assert.deepEqual(parseServiceBody({ user: '  alice ', app: 'crystaleye', quick: 'links.set' }), { username: 'alice', app: 'crystaleye', quick: 'links.set' });
  assert.equal(serviceRow({ id: '7', number: 'P-0007', title: 'X', owner_label: 'B', access: 'admin', can_write: true, archived: 0 }).id, 7);
  assert.equal(serviceRow({ id: 7, number: 'P-0007', title: 'X', access: 'admin', can_write: true }).access, 'full');
  assert.equal(isServiceCall({ serviceTokens: true }, { service: { name: 'nucleo' } }, 'nucleo'), true);
  assert.equal(isServiceCall({ serviceTokens: true }, { user: { id: 1 } }, 'nucleo'), false);
});
