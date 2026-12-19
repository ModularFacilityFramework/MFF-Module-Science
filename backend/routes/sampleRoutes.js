// Samples (services/samples.js for the rules): the one place for sample information
// for every module. The same routes are served twice:
//   - for Science's own screens, under /samples (core's page access: Sample declarations, or Projects);
//   - for other modules' backends, under /external/samples (coreApi.callModule; project
//     access decides, as on the screens).
//   GET    /samples?project_id=&ids=1,2&light=1   the samples this user may see (of one project, or all; only those ids; light: no components)
//   GET    /samples/choices       { projects, pis, users } for the form
//   GET    /samples/:id           one sample
//   POST   /samples               { project_id, sample_name, function, source_organism, expression_organism, pi_ids, user_ids,
//                                   buffer, ph, quantity, concentration, leftover, scientific_question, symmetry, construct_notes,
//                                   hazard_biological|chemical|radiological|none, immediate_source_organism, sample_type, holder,
//                                   schedule5, genetically_modified, human_cells, hazard_group, specific_hazards, containment_level,
//                                   control_measures, components: [{ id?, kind, name, function, sequence, uniprot_id, kda, copies }] }
//   PUT    /samples/:id           the same fields: they replace the old ones (components left out of the body stay as they are)
//   DELETE /samples/:id
//   The model of a protein component (kept on it):
//   POST   /samples/:id/components/:cid/model/find       from the AlphaFold DB, by its UniProt ID: { found }
//   POST   /samples/:id/components/:cid/model/calculate  starts an ABCFold job in the sample's project
//   POST   /samples/:id/components/:cid/model/check      reads the running job; keeps the model when it is done
//   GET    /samples/:id/components/:cid/model            { format, label, data } (the model file as text)
//   DELETE /samples/:id/components/:cid/model
//   Modules only:
//   POST   /external/sample-imports   { old_id, created_at?, ...the same fields } -> { id, created }; once per (module, old_id)
//   GET    /external/sample-imports   { <old_id>: <sample id> } for the calling module
const express = require('express');
const { route, HttpError, parseId } = require('../services/http');
const { loadPeople, describeUser } = require('../services/people');
const { loadProjectAccess, listProjects } = require('../services/projects');
const { ensureTemplateQuietly } = require('../services/template');
const { logChange } = require('../services/projectLog');
const { peopleChoices, parseSample, canSeeSample, canChangeSample, totals } = require('../services/samples');
const { DETAIL_COLUMNS, peopleOn, componentsOf, presentComponent, presentDetails, presentPeople, saveComponents } = require('../services/sampleData');
const { findAlphaFold, startAbcfold, readAbcfold } = require('../services/models');
const { PAGES, pageAuth } = require('../services/pages');

const projectLabel = (p) => (p ? (p.is_personal ? p.title : `${p.number} ${p.title}`) : '');
const projectRef = (p) => (p ? { id: Number(p.id), number: p.number, title: p.title, is_personal: !!p.is_personal, label: projectLabel(p) } : null);
const COLUMN_LIST = DETAIL_COLUMNS.join(', ');
const COLUMN_MARKS = DETAIL_COLUMNS.map(() => '?').join(', ');
const COLUMN_SET = DETAIL_COLUMNS.map((c) => `${c} = ?`).join(', ');
const detailValues = (d) => DETAIL_COLUMNS.map((c) => d[c]);

module.exports = function buildRouter(coreApi) {
  const router = express.Router();
  const auth = pageAuth(coreApi, PAGES.samples);
  // Reading also serves a project's Samples tab.
  const readAuth = pageAuth(coreApi, [PAGES.samples, PAGES.projects]);
  // No Science page check for other modules: project access decides.
  const moduleAuth = coreApi.authenticateToken;
  const pool = coreApi.pool;

  // The module that is calling, as core vouches for it.
  function callerModule(req) {
    const id = req.delegatedFrom || (req.user && req.user.backgroundBy);
    if (!id) throw new HttpError(400, 'This route is for modules: call it through coreApi.callModule');
    return String(id);
  }

  // Every project the user can read, by id, with their access (archived included).
  async function readableProjects(conn, user, people) {
    await ensureTemplateQuietly(conn, coreApi);
    const list = await listProjects(conn, user, people, { includeArchived: true });
    return new Map(list.map((p) => [Number(p.id), p]));
  }

  // light: no components (and so no sequences); the totals are still there.
  function present(s, named, components, projects, people, user, light = false) {
    const p = s.project_id === null ? null : projects.get(Number(s.project_id)) || null;
    const access = p ? p.access : 'none';
    const comps = components.map(presentComponent);
    return {
      id: Number(s.id),
      project: s.project_id === null ? null : projectRef(p || { id: s.project_id, number: '', title: 'A project you cannot open' }),
      sample_name: s.sample_name,
      function: s.sample_function,
      source_organism: s.source_organism,
      expression_organism: s.expression_organism,
      ...presentDetails(s),
      ...presentPeople(named, people),
      ...(light ? { component_count: comps.length } : { components: comps }),
      ...totals(comps),
      created_by: Number(s.created_by),
      created_by_label: describeUser(people, s.created_by).label,
      created_at: s.created_at,
      updated_at: s.updated_at,
      can_change: canChangeSample(s, access, user)
    };
  }

  // A project a sample may go into: Write access, not the Project template, not archived.
  async function targetProject(conn, projectId, user) {
    const loaded = await loadProjectAccess(conn, projectId, user);
    if (!loaded || loaded.access === 'none') throw new HttpError(404, 'Project not found');
    if (!canChangeSample({ project_id: projectId }, loaded.access, user)) throw new HttpError(403, 'You need Write access to this project');
    const [{ n }] = await conn.query('SELECT COUNT(*) AS n FROM science_template WHERE project_id = ?', [projectId]);
    if (Number(n)) throw new HttpError(409, 'Samples go into a real project, not the Project template');
    if (loaded.project.archived) throw new HttpError(409, 'This project is archived: restore it first');
    return loaded.project;
  }

  async function loadSample(conn, req, people) {
    const rows = await conn.query('SELECT * FROM science_samples WHERE id = ?', [parseId(req.params.id, 'sample id')]);
    const s = rows[0];
    if (!s) throw new HttpError(404, 'Sample not found');
    const named = (await peopleOn(conn, [s.id])).get(Number(s.id));
    const projects = await readableProjects(conn, req.user, people);
    const p = s.project_id === null ? null : projects.get(Number(s.project_id));
    const access = p ? p.access : 'none';
    const isNamed = [...named.pi, ...named.user].includes(Number(req.user.id));
    if (!canSeeSample(s, access, req.user, isNamed)) throw new HttpError(404, 'Sample not found');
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

  async function componentIds(conn, sampleId) {
    return (await conn.query('SELECT id FROM science_sample_components WHERE sample_id = ?', [sampleId])).map((r) => Number(r.id));
  }

  // One component of a sample the user may change, with its model.
  async function loadComponent(conn, req, people) {
    const loaded = await loadSample(conn, req, people);
    if (!canChangeSample(loaded.s, loaded.access, req.user)) throw new HttpError(403, 'You need Write access to its project to change this sample');
    const rows = await conn.query('SELECT * FROM science_sample_components WHERE id = ? AND sample_id = ?', [parseId(req.params.cid, 'component id'), loaded.s.id]);
    if (!rows[0]) throw new HttpError(404, 'Component not found');
    return { ...loaded, c: rows[0] };
  }

  const token = (req) => req.headers.authorization;

  // Everything below is mounted for the screens and for modules.
  function mount(prefix, authForWrite, authForRead, external) {
    const at = (path) => `${prefix}${path}`;

    router.get(at('/samples'), authForRead, route(pool, async (req, res, conn) => {
      const people = await loadPeople(coreApi);
      const projects = await readableProjects(conn, req.user, people);
      const only = req.query.project_id === undefined || req.query.project_id === '' ? null : parseId(req.query.project_id, 'project');
      if (only !== null && !projects.has(only)) throw new HttpError(404, 'Project not found');
      const light = req.query.light === '1' || req.query.light === 'true';
      let wanted = null;
      if (req.query.ids !== undefined && req.query.ids !== '') {
        wanted = String(req.query.ids).split(',').map((v) => parseId(v.trim(), 'ids'));
        if (wanted.length > 500) throw new HttpError(400, 'ids: at most 500');
      }
      const where = [];
      const params = [];
      if (only !== null) { where.push('project_id = ?'); params.push(only); }
      if (wanted) { where.push(`id IN (${wanted.map(() => '?').join(',')})`); params.push(...wanted); }
      const rows = await conn.query(`SELECT * FROM science_samples ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC, id DESC`, params);
      const named = await peopleOn(conn, rows.map((r) => Number(r.id)));
      const comps = await componentsOf(conn, rows.map((r) => Number(r.id)));
      const me = Number(req.user.id);
      const out = [];
      for (const s of rows) {
        const n = named.get(Number(s.id));
        const p = s.project_id === null ? null : projects.get(Number(s.project_id));
        if (!canSeeSample(s, p ? p.access : 'none', req.user, [...n.pi, ...n.user].includes(me))) continue;
        out.push(present(s, n, comps.get(Number(s.id)), projects, people, req.user, light));
      }
      res.json(out);
    }));

    router.get(at('/samples/choices'), authForRead, route(pool, async (req, res, conn) => {
      const people = await loadPeople(coreApi);
      const projects = await readableProjects(conn, req.user, people);
      const writable = [...projects.values()]
        .filter((p) => p.can_write && !p.archived && !p.is_template)
        .map((p) => ({ ...projectRef(p), label: projectLabel(p) }));
      res.json({ projects: writable, ...peopleChoices(people) });
    }));

    router.get(at('/samples/:id'), authForRead, route(pool, async (req, res, conn) => {
      const people = await loadPeople(coreApi);
      const { s, named, projects } = await loadSample(conn, req, people);
      const comps = (await componentsOf(conn, [s.id])).get(Number(s.id));
      res.json(present(s, named, comps, projects, people, req.user));
    }));

    router.post(at('/samples'), authForWrite, route(pool, async (req, res, conn) => {
      const people = await loadPeople(coreApi);
      const f = parseSample(req.body, people);
      const project = await targetProject(conn, f.projectId, req.user);
      const id = await inTransaction(conn, async () => {
        const r = await conn.query(
          `INSERT INTO science_samples (project_id, sample_name, sample_function, source_organism, expression_organism, created_by, ${COLUMN_LIST})
           VALUES (?, ?, ?, ?, ?, ?, ${COLUMN_MARKS})`,
          [project.id, f.sampleName, f.sampleFunction, f.sourceOrganism, f.expressionOrganism, req.user.id, ...detailValues(f.details)]
        );
        const newId = Number(r.insertId);
        await savePeople(conn, newId, f.piIds, f.userIds);
        if (f.components) await saveComponents(conn, newId, f.components);
        await logChange(conn, project, req.user.id, 'sample_declared', { targetType: 'sample', targetId: newId, targetLabel: f.sampleName });
        return newId;
      });
      res.status(201).json({ id });
    }));

    router.put(at('/samples/:id'), authForWrite, route(pool, async (req, res, conn) => {
      const people = await loadPeople(coreApi);
      const { s, named, access } = await loadSample(conn, req, people);
      if (!canChangeSample(s, access, req.user)) throw new HttpError(403, 'You need Write access to its project to change this sample');
      const f = parseSample(req.body, people, named, { keepComponentIds: await componentIds(conn, s.id) });
      const moving = s.project_id === null || Number(s.project_id) !== f.projectId;
      const project = await targetProject(conn, f.projectId, req.user);
      const before = s.project_id === null ? null : (await conn.query('SELECT id, number, title FROM science_projects WHERE id = ?', [s.project_id]))[0];
      await inTransaction(conn, async () => {
        await conn.query(
          `UPDATE science_samples SET project_id = ?, sample_name = ?, sample_function = ?, source_organism = ?, expression_organism = ?, updated_by = ?, ${COLUMN_SET}
            WHERE id = ?`,
          [project.id, f.sampleName, f.sampleFunction, f.sourceOrganism, f.expressionOrganism, req.user.id, ...detailValues(f.details), s.id]
        );
        await savePeople(conn, s.id, f.piIds, f.userIds);
        if (f.components) await saveComponents(conn, s.id, f.components);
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

    router.delete(at('/samples/:id'), authForWrite, route(pool, async (req, res, conn) => {
      const people = await loadPeople(coreApi);
      const { s, access } = await loadSample(conn, req, people);
      if (!canChangeSample(s, access, req.user)) throw new HttpError(403, 'You need Write access to its project to delete this sample');
      const project = s.project_id === null ? null : (await conn.query('SELECT id, number, title FROM science_projects WHERE id = ?', [s.project_id]))[0];
      await inTransaction(conn, async () => {
        await conn.query('DELETE FROM science_samples WHERE id = ?', [s.id]);
        if (project) await logChange(conn, project, req.user.id, 'sample_removed', { targetType: 'sample', targetId: Number(s.id), targetLabel: s.sample_name });
      });
      res.status(204).end();
    }));

    // The model of a protein: found online.
    router.post(at('/samples/:id/components/:cid/model/find'), authForWrite, route(pool, async (req, res, conn) => {
      const { c } = await loadComponent(conn, req, await loadPeople(coreApi));
      if (c.kind !== 'protein') throw new HttpError(400, 'Only a protein has a model');
      if (!c.uniprot_id) throw new HttpError(400, 'Enter the UniProt ID of the protein first');
      const found = await findAlphaFold(c.uniprot_id);
      if (!found) return res.json({ found: false });
      await conn.query(
        `UPDATE science_sample_components SET model_source = 'alphafold', model_label = ?, model_format = ?, model_data = ?, model_at = NOW(),
           model_job = NULL, model_job_project = NULL, model_status = NULL, model_error = NULL WHERE id = ?`,
        [found.label, found.format, found.data, c.id]
      );
      return res.json({ found: true });
    }));

    // The model of a protein: calculated by ABCFold, in the project of the sample.
    router.post(at('/samples/:id/components/:cid/model/calculate'), authForWrite, route(pool, async (req, res, conn) => {
      const { s, c } = await loadComponent(conn, req, await loadPeople(coreApi));
      if (c.kind !== 'protein') throw new HttpError(400, 'Only a protein has a model');
      if (!c.sequence) throw new HttpError(400, 'Enter the sequence of the protein first');
      if (s.project_id === null) throw new HttpError(409, 'The sample has no project to run the job in');
      if (c.model_status === 'running') throw new HttpError(409, 'A job for this protein is already running');
      const jobId = await startAbcfold(coreApi, token(req), { name: `${s.sample_name} - ${c.name}`.slice(0, 100), projectId: Number(s.project_id), sequence: c.sequence, copies: 1 });
      await conn.query(
        `UPDATE science_sample_components SET model_job = ?, model_job_project = ?, model_status = 'running', model_error = NULL WHERE id = ?`,
        [jobId, s.project_id, c.id]
      );
      res.json({ job: jobId });
    }));

    // Reads the running job; keeps the model when it is done.
    router.post(at('/samples/:id/components/:cid/model/check'), authForWrite, route(pool, async (req, res, conn) => {
      const { c } = await loadComponent(conn, req, await loadPeople(coreApi));
      if (c.model_status !== 'running' || !c.model_job) return res.json({ status: c.model_status || (c.model_data ? 'ready' : null) });
      const r = await readAbcfold(coreApi, token(req), c.model_job);
      if (r.state === 'ready') {
        await conn.query(
          `UPDATE science_sample_components SET model_source = 'abcfold', model_label = ?, model_format = ?, model_data = ?, model_at = NOW(), model_status = NULL, model_error = NULL WHERE id = ?`,
          [`ABCFold job ${c.model_job}`.slice(0, 255), r.format, r.data, c.id]
        );
      } else if (r.state === 'failed') {
        await conn.query(`UPDATE science_sample_components SET model_status = 'failed', model_error = ? WHERE id = ?`, [r.error, c.id]);
      }
      return res.json({ status: r.state });
    }));

    router.get(at('/samples/:id/components/:cid/model'), authForRead, route(pool, async (req, res, conn) => {
      const people = await loadPeople(coreApi);
      const { s } = await loadSample(conn, req, people);
      const rows = await conn.query('SELECT model_data, model_format, model_label FROM science_sample_components WHERE id = ? AND sample_id = ?', [parseId(req.params.cid, 'component id'), s.id]);
      if (!rows[0] || rows[0].model_data === null) throw new HttpError(404, 'This protein has no model');
      res.json({ format: rows[0].model_format, label: rows[0].model_label, data: rows[0].model_data });
    }));

    router.delete(at('/samples/:id/components/:cid/model'), authForWrite, route(pool, async (req, res, conn) => {
      const { c } = await loadComponent(conn, req, await loadPeople(coreApi));
      await conn.query(
        `UPDATE science_sample_components SET model_source = NULL, model_label = NULL, model_format = NULL, model_data = NULL, model_at = NULL,
           model_job = NULL, model_job_project = NULL, model_status = NULL, model_error = NULL WHERE id = ?`,
        [c.id]
      );
      res.status(204).end();
    }));

    if (!external) return;

    // A module's old sample, brought in with its own data, once. The user it acts for is the maker.
    // The project is the Science project (none, the Project template, or one that is gone or not writable, keeps the sample without one).
    router.post('/external/sample-imports', moduleAuth, route(pool, async (req, res, conn) => {
      const moduleId = callerModule(req);
      const body = req.body || {};
      const oldId = typeof body.old_id === 'string' || typeof body.old_id === 'number' ? String(body.old_id).trim() : '';
      if (!oldId || oldId.length > 128) throw new HttpError(400, 'old_id is required');
      const already = await conn.query('SELECT sample_id FROM science_sample_imports WHERE module_id = ? AND old_id = ?', [moduleId, oldId]);
      if (already[0]) return res.json({ id: Number(already[0].sample_id), created: false });
      const people = await loadPeople(coreApi);
      let projectId = body.project_id === undefined || body.project_id === null || body.project_id === '' ? null : parseId(body.project_id, 'project');
      if (projectId !== null) {
        const [{ n }] = await conn.query('SELECT COUNT(*) AS n FROM science_template WHERE project_id = ?', [projectId]);
        if (Number(n)) projectId = null;
      }
      const f = parseSample({ ...body, project_id: projectId }, people, undefined, { lenient: true });
      // An import is never refused for its project: one that is gone, archived, or the person cannot
      // write to leaves the sample with no project (seen by its maker, people named, staff), so nothing is lost.
      let project = null;
      if (projectId !== null) {
        try {
          project = await targetProject(conn, projectId, req.user);
        } catch (err) {
          if (!(err instanceof HttpError)) throw err;
        }
      }
      const made = body.created_at ? new Date(body.created_at) : null;
      if (body.created_at && Number.isNaN(made.getTime())) throw new HttpError(400, 'created_at is not a date');
      const id = await inTransaction(conn, async () => {
        const r = await conn.query(
          `INSERT INTO science_samples (project_id, sample_name, sample_function, source_organism, expression_organism, created_by, created_at, ${COLUMN_LIST})
           VALUES (?, ?, ?, ?, ?, ?, ?, ${COLUMN_MARKS})`,
          [project ? project.id : null, f.sampleName, f.sampleFunction, f.sourceOrganism, f.expressionOrganism, req.user.id, made || new Date(), ...detailValues(f.details)]
        );
        const newId = Number(r.insertId);
        await savePeople(conn, newId, f.piIds, f.userIds);
        if (f.components) await saveComponents(conn, newId, f.components);
        await conn.query('INSERT INTO science_sample_imports (module_id, old_id, sample_id) VALUES (?, ?, ?)', [moduleId, oldId, newId]);
        if (project) await logChange(conn, project, req.user.id, 'sample_declared', { targetType: 'sample', targetId: newId, targetLabel: f.sampleName });
        return newId;
      });
      res.status(201).json({ id, created: true });
    }));

    router.get('/external/sample-imports', moduleAuth, route(pool, async (req, res, conn) => {
      const rows = await conn.query('SELECT old_id, sample_id FROM science_sample_imports WHERE module_id = ?', [callerModule(req)]);
      const out = {};
      for (const r of rows) out[r.old_id] = Number(r.sample_id);
      res.json(out);
    }));
  }

  mount('', auth, readAuth, false);
  mount('/external', moduleAuth, moduleAuth, true);

  return router;
};
