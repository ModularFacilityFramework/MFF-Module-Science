// Sample declarations (services/samples.js for the rules).
//   GET    /samples?project_id=   the declarations this user may see (of one project, or all)
//   GET    /samples/choices       { projects, pis, users } for the form
//   POST   /samples               { project_id, sample_name, function, source_organism, expression_organism, pi_ids, user_ids }
//   PUT    /samples/:id           the same fields; people lists replace the old ones
//   DELETE /samples/:id
const express = require('express');
const { route, HttpError, parseId } = require('../services/http');
const { loadPeople, describeUser } = require('../services/people');
const { loadProjectAccess, listProjects } = require('../services/projects');
const { ensureTemplateQuietly } = require('../services/template');
const { logChange } = require('../services/projectLog');
const { peopleChoices, parseSample, canSeeSample, canChangeSample } = require('../services/samples');

const projectRef = (p) => (p ? { id: Number(p.id), number: p.number, title: p.title, is_personal: !!p.is_personal } : null);
const projectLabel = (p) => (p ? (p.is_personal ? p.title : `${p.number} ${p.title}`) : '');

const { PAGES, pageAuth } = require('../services/pages');

module.exports = function buildRouter(coreApi) {
  const router = express.Router();
  const auth = pageAuth(coreApi, PAGES.samples);
  // Reading also serves a project's Samples tab.
  const readAuth = pageAuth(coreApi, [PAGES.samples, PAGES.projects]);
  const pool = coreApi.pool;

  // Every project the user can read, by id, with their access (archived included).
  async function readableProjects(conn, user, people) {
    await ensureTemplateQuietly(conn, coreApi);
    const list = await listProjects(conn, user, people, { includeArchived: true });
    return new Map(list.map((p) => [Number(p.id), p]));
  }

  async function peopleOn(conn, sampleIds) {
    const byId = new Map(sampleIds.map((id) => [Number(id), { pi: [], user: [] }]));
    if (!sampleIds.length) return byId;
    const rows = await conn.query(`SELECT sample_id, user_id, role FROM science_sample_people WHERE sample_id IN (${sampleIds.map(() => '?').join(',')}) ORDER BY id`, sampleIds);
    for (const r of rows) byId.get(Number(r.sample_id))[r.role].push(Number(r.user_id));
    return byId;
  }

  function present(s, named, projects, people, user) {
    const p = s.project_id === null ? null : projects.get(Number(s.project_id)) || null;
    const access = p ? p.access : 'none';
    const label = (id) => describeUser(people, id).label;
    return {
      id: Number(s.id),
      project: s.project_id === null ? null : projectRef(p || { id: s.project_id, number: '', title: 'A project you cannot open' }),
      sample_name: s.sample_name,
      function: s.sample_function,
      source_organism: s.source_organism,
      expression_organism: s.expression_organism,
      pis: named.pi.map((id) => ({ id, label: label(id) })),
      users: named.user.map((id) => ({ id, label: label(id) })),
      created_by: Number(s.created_by),
      created_by_label: label(s.created_by),
      created_at: s.created_at,
      updated_at: s.updated_at,
      can_change: canChangeSample(s, access, user)
    };
  }

  // A project a declaration may go into: Write access, not the Project template, not archived.
  async function targetProject(conn, projectId, user) {
    const loaded = await loadProjectAccess(conn, projectId, user);
    if (!loaded || loaded.access === 'none') throw new HttpError(404, 'Project not found');
    if (!canChangeSample({ project_id: projectId }, loaded.access, user)) throw new HttpError(403, 'You need Write access to this project');
    const [{ n }] = await conn.query('SELECT COUNT(*) AS n FROM science_template WHERE project_id = ?', [projectId]);
    if (Number(n)) throw new HttpError(409, 'Sample declarations go into a real project, not the Project template');
    if (loaded.project.archived) throw new HttpError(409, 'This project is archived: restore it first');
    return loaded.project;
  }

  async function loadSample(conn, req, people) {
    const rows = await conn.query('SELECT * FROM science_samples WHERE id = ?', [parseId(req.params.id, 'sample id')]);
    const s = rows[0];
    if (!s) throw new HttpError(404, 'Sample declaration not found');
    const named = (await peopleOn(conn, [s.id])).get(Number(s.id));
    const projects = await readableProjects(conn, req.user, people);
    const p = s.project_id === null ? null : projects.get(Number(s.project_id));
    const access = p ? p.access : 'none';
    const isNamed = [...named.pi, ...named.user].includes(Number(req.user.id));
    if (!canSeeSample(s, access, req.user, isNamed)) throw new HttpError(404, 'Sample declaration not found');
    return { s, named, projects, access };
  }

  async function savePeople(conn, sampleId, piIds, userIds) {
    await conn.query('DELETE FROM science_sample_people WHERE sample_id = ?', [sampleId]);
    for (const [role, ids] of [['pi', piIds], ['user', userIds]]) {
      for (const id of ids) await conn.query('INSERT INTO science_sample_people (sample_id, user_id, role) VALUES (?, ?, ?)', [sampleId, id, role]);
    }
  }

  async function inTransaction(conn, fn) {
    await conn.beginTransaction();
    try {
      const out = await fn();
      await conn.commit();
      return out;
    } catch (err) {
      await conn.rollback();
      throw err;
    }
  }

  router.get('/samples', readAuth, route(pool, async (req, res, conn) => {
    const people = await loadPeople(coreApi);
    const projects = await readableProjects(conn, req.user, people);
    const only = req.query.project_id === undefined || req.query.project_id === '' ? null : parseId(req.query.project_id, 'project');
    if (only !== null && !projects.has(only)) throw new HttpError(404, 'Project not found');
    const rows = await conn.query(
      `SELECT * FROM science_samples ${only === null ? '' : 'WHERE project_id = ?'} ORDER BY created_at DESC, id DESC`,
      only === null ? [] : [only]
    );
    const named = await peopleOn(conn, rows.map((r) => Number(r.id)));
    const me = Number(req.user.id);
    const out = [];
    for (const s of rows) {
      const n = named.get(Number(s.id));
      const p = s.project_id === null ? null : projects.get(Number(s.project_id));
      if (!canSeeSample(s, p ? p.access : 'none', req.user, [...n.pi, ...n.user].includes(me))) continue;
      out.push(present(s, n, projects, people, req.user));
    }
    res.json(out);
  }));

  router.get('/samples/choices', readAuth, route(pool, async (req, res, conn) => {
    const people = await loadPeople(coreApi);
    const projects = await readableProjects(conn, req.user, people);
    const writable = [...projects.values()]
      .filter((p) => p.can_write && !p.archived && !p.is_template)
      .map((p) => ({ ...projectRef(p), label: projectLabel(p) }));
    res.json({ projects: writable, ...peopleChoices(people) });
  }));

  router.post('/samples', auth, route(pool, async (req, res, conn) => {
    const people = await loadPeople(coreApi);
    const f = parseSample(req.body, people);
    const project = await targetProject(conn, f.projectId, req.user);
    const id = await inTransaction(conn, async () => {
      const r = await conn.query(
        `INSERT INTO science_samples (project_id, sample_name, sample_function, source_organism, expression_organism, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [project.id, f.sampleName, f.sampleFunction, f.sourceOrganism, f.expressionOrganism, req.user.id]
      );
      const newId = Number(r.insertId);
      await savePeople(conn, newId, f.piIds, f.userIds);
      await logChange(conn, project, req.user.id, 'sample_declared', { targetType: 'sample', targetId: newId, targetLabel: f.sampleName });
      return newId;
    });
    res.status(201).json({ id });
  }));

  router.put('/samples/:id', auth, route(pool, async (req, res, conn) => {
    const people = await loadPeople(coreApi);
    const { s, named, access } = await loadSample(conn, req, people);
    if (!canChangeSample(s, access, req.user)) throw new HttpError(403, 'You need Write access to its project to change this declaration');
    const f = parseSample(req.body, people, named);
    const moving = s.project_id === null || Number(s.project_id) !== f.projectId;
    const project = await targetProject(conn, f.projectId, req.user);
    const before = s.project_id === null ? null : (await conn.query('SELECT id, number, title FROM science_projects WHERE id = ?', [s.project_id]))[0];
    await inTransaction(conn, async () => {
      await conn.query(
        `UPDATE science_samples SET project_id = ?, sample_name = ?, sample_function = ?, source_organism = ?, expression_organism = ?, updated_by = ?
          WHERE id = ?`,
        [project.id, f.sampleName, f.sampleFunction, f.sourceOrganism, f.expressionOrganism, req.user.id, s.id]
      );
      await savePeople(conn, s.id, f.piIds, f.userIds);
      const target = { targetType: 'sample', targetId: Number(s.id), targetLabel: f.sampleName };
      if (moving) {
        if (before) await logChange(conn, before, req.user.id, 'sample_moved_out', { ...target, newValue: projectLabel(project) });
        await logChange(conn, project, req.user.id, 'sample_moved_in', { ...target, oldValue: before ? projectLabel(before) : null });
      } else {
        await logChange(conn, project, req.user.id, 'sample_changed', { ...target, oldValue: s.sample_name });
      }
    });
    res.json({ id: Number(s.id) });
  }));

  router.delete('/samples/:id', auth, route(pool, async (req, res, conn) => {
    const people = await loadPeople(coreApi);
    const { s, access } = await loadSample(conn, req, people);
    if (!canChangeSample(s, access, req.user)) throw new HttpError(403, 'You need Write access to its project to delete this declaration');
    const project = s.project_id === null ? null : (await conn.query('SELECT id, number, title FROM science_projects WHERE id = ?', [s.project_id]))[0];
    await inTransaction(conn, async () => {
      await conn.query('DELETE FROM science_samples WHERE id = ?', [s.id]);
      if (project) await logChange(conn, project, req.user.id, 'sample_removed', { targetType: 'sample', targetId: Number(s.id), targetLabel: s.sample_name });
    });
    res.status(204).end();
  }));

  return router;
};
