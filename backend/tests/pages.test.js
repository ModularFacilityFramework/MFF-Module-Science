// Which of Science's pages (module.manifest.json "pages") guards each route.
// Core's requirePage itself asks read on GET and write on anything else.
const test = require('node:test');
const assert = require('node:assert/strict');
const manifest = require('../../module.manifest.json');
const { ALL_PAGES } = require('../services/pages');

function fakeCore() {
  return {
    authenticateToken: (req, res, next) => next(),
    requirePage: (keys) => {
      const guard = (req, res, next) => next();
      guard.pageKeys = [].concat(keys);
      return guard;
    },
    pool: {}
  };
}

// "METHOD /path" -> the page keys guarding it, or null when there is no page check.
function guards(buildRouter) {
  const out = {};
  for (const layer of buildRouter(fakeCore()).stack) {
    if (!layer.route) continue;
    const guard = layer.route.stack.find((l) => l.handle.pageKeys);
    for (const method of Object.keys(layer.route.methods)) {
      out[`${method.toUpperCase()} ${layer.route.path}`] = guard ? guard.handle.pageKeys : null;
    }
  }
  return out;
}

test('the manifest declares every page the code checks, with access levels', () => {
  assert.equal(manifest.accessLevels, true);
  assert.deepEqual(manifest.pages.map((p) => p.key).sort(), [...ALL_PAGES].sort());
  // Nothing changes for people until an administrator sets grants: the screens
  // stay open (write) to everyone with Science; approving stays closed.
  for (const p of manifest.pages) assert.equal(!!p.openByDefault, p.key !== 'project_approvals', p.key);
  assert.deepEqual(manifest.readRoutes, [{ method: 'POST', path: '/requests/seen' }]);
});

test('every Science screen route is guarded by its page', () => {
  const routes = {
    ...guards(require('../routes/projectRoutes')),
    ...guards(require('../routes/materialRoutes')),
    ...guards(require('../routes/sampleRoutes')),
    ...guards(require('../routes/requestRoutes'))
  };
  // The sample routes for other modules (/external/...) are checked in the next test.
  for (const route of Object.keys(routes)) if (route.split(' ')[1].startsWith('/external')) delete routes[route];
  for (const [route, keys] of Object.entries(routes)) {
    assert.ok(keys && keys.length, `${route} has no page check`);
    const path = route.split(' ')[1];
    if (path === '/status') assert.deepEqual(keys, ALL_PAGES);
    else if (path.startsWith('/approvals')) assert.deepEqual(keys, ['project_approvals'], route);
    else if (route === 'GET /materials') assert.deepEqual(keys, ['materials', 'projects']);
    else if (route.startsWith('GET /samples')) assert.deepEqual(keys, ['samples', 'projects'], route);
    else if (path.startsWith('/projects') || path === '/share-targets') assert.deepEqual(keys, ['projects'], route);
    else if (path.startsWith('/materials')) assert.deepEqual(keys, ['materials'], route);
    else if (path.startsWith('/samples')) assert.deepEqual(keys, ['samples'], route);
    else if (path.startsWith('/request')) assert.deepEqual(keys, ['requests'], route);
    else assert.fail(`${route} is not expected`);
  }
  assert.ok(Object.keys(routes).length >= 30);
});

test('the routes for other modules and for Nucleo have no Science page check', () => {
  for (const keys of Object.values(guards(require('../routes/externalRoutes')))) assert.equal(keys, null);
  const sampleRoutes = guards(require('../routes/sampleRoutes'));
  const forModules = Object.entries(sampleRoutes).filter(([route]) => route.split(' ')[1].startsWith('/external'));
  assert.ok(forModules.length >= 10);
  for (const [, keys] of forModules) assert.equal(keys, null);
  for (const keys of Object.values(guards(require('../routes/serviceRoutes')))) assert.equal(keys, null);
});
