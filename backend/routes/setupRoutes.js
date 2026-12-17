// The Setup tab (services/settings.js). Core's page "setup": administrators and
// developers, and whoever core's Access page grants it to.
//   GET /setup   { folder, source }
//   PUT /setup   { folder }   "" goes back to the .env value
const express = require('express');
const { route } = require('../services/http');
const { dataFolder, saveDataFolder } = require('../services/settings');
const { PAGES } = require('../services/pages');

module.exports = function buildRouter(coreApi) {
  const router = express.Router();
  const pool = coreApi.pool;
  // Settings are changed by a person, in Science: requirePage would let another
  // module's delegated call through.
  const inPerson = (req, res, next) => {
    if (req.delegatedFrom || (req.user && req.user.backgroundBy)) return res.status(403).json({ error: 'This can only be done in Science' });
    return next();
  };
  const setup = [coreApi.authenticateToken, inPerson, coreApi.requirePage(PAGES.setup)];

  router.get('/setup', setup, route(pool, async (req, res, conn) => {
    res.json(await dataFolder(conn, coreApi));
  }));

  router.put('/setup', setup, route(pool, async (req, res, conn) => {
    await saveDataFolder(conn, (req.body || {}).folder, req.user.id);
    res.json(await dataFolder(conn, coreApi));
  }));

  return router;
};
