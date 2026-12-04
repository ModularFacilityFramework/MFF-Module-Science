// Routes another program calls with a core service token, never a person
// (manifest "serviceRoutes": path /service, service nucleo; docs/MFF-Core_service-tokens.md).
// Core checks the token before anything here runs and refuses every user's token.
//
// POST /service/projects { user, app, quick, args } -> 200 { rows: [...] }
//   Every project the MFF user `user` may read (services/serviceProjects.js).
//   404 unknown_user when that account does not exist, cannot sign in or may not use Science.
const express = require('express');
const { loadPeople } = require('../services/people');
const { listProjects } = require('../services/projects');
const { ensureTemplateQuietly } = require('../services/template');
const { ServiceError, parseServiceBody, serviceRow, isServiceCall } = require('../services/serviceProjects');

const SERVICE = 'nucleo';

module.exports = function buildRouter(coreApi) {
  const router = express.Router();

  router.post('/service/projects', async (req, res) => {
    let conn;
    try {
      if (!isServiceCall(coreApi, req, SERVICE)) throw new ServiceError(401, 'unauthorized', 'This route takes a Nucleo service token only');
      const { username, app, quick } = parseServiceBody(req.body);
      // moduleAccess: false (core 0.1.301 on): the account counts if it may sign in, with or
      // without a Science grant, because project members need none; what they see is Science's
      // rule. An older core ignores it and refuses people without a grant (fails closed).
      const user = await coreApi.findServiceUser(req, { username }, { moduleAccess: false });
      if (!user) {
        console.warn(`[science] service ${req.service.name} (token ${req.service.tokenId}) asked for the projects of "${username}" (${app} ${quick}): no such MFF account that may use Science`);
        throw new ServiceError(404, 'unknown_user', `No active MFF account "${username}" that may use Science`);
      }
      conn = await coreApi.pool.getConnection();
      await ensureTemplateQuietly(conn, coreApi);
      const projects = await listProjects(conn, user, await loadPeople(coreApi), { includeArchived: true });
      res.json({ rows: projects.map(serviceRow) });
    } catch (err) {
      if (err instanceof ServiceError) {
        res.status(err.status).json({ error: { code: err.code, message: err.message } });
      } else {
        console.error('[science] POST /service/projects failed:', err);
        res.status(500).json({ error: { code: 'internal', message: 'Science could not list the projects' } });
      }
    } finally {
      if (conn) conn.release();
    }
  });

  return router;
};
