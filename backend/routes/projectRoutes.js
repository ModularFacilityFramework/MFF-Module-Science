// Projects, sharing and the materials linked to a project. Who may do what is
// decided in services/access.js: read sees, write adds items and links
// materials, only the owner (or an administrator/developer) renames, archives,
// shares and hands the project over. A project the caller cannot read answers
// 404, so its existence is not leaked.
const express = require('express');
const { route, HttpError, cleanString, parseId } = require('../services/http');
const { canWrite, canManage, itemsLimitedTo, materialLinkableTo, isStaff } = require('../services/access');
const { loadPeople, describeUser, userLabel, isSelectable } = require('../services/people');
const { loadProjectAccess, accessFlags, listProjects, createProject } = require('../services/projects');
const { parseShare, parseShares, shareLabel } = require('../services/shares');
const { logChange, listLog } = require('../services/projectLog');
const { personalOwner, personalProjectOf, refuseIfPersonal } = require('../services/personal');
const { findTemplateId, ensureTemplateQuietly } = require('../services/template');
const { requireMayCreate, removalImpact } = require('../services/membership');
const { askCoreMayCreate } = require('../services/coreExtras');
const { listItems } = require('../services/items');
const { buildNotice, sendNotice } = require('../services/accessNotice');

const { PAGES, pageAuth } = require('../services/pages');

module.exports = function buildRouter(coreApi) {
  const router = express.Router();
  const auth = pageAuth(coreApi, PAGES.projects);
  const pool = coreApi.pool;

  async function requireProject(conn, req, need) {
    const loaded = await loadProjectAccess(conn, parseId(req.params.id, 'project id'), req.user);
    if (!loaded || loaded.access === 'none') throw new HttpError(404, 'Project not found');
    if (need === 'write' && !canWrite(loaded.access)) throw new HttpError(403, 'You need write access to this project');
    if (need === 'manage' && !canManage(loaded.access)) throw new HttpError(403, 'Only the owner can do this');
    return loaded;
  }

  const touch = (conn, id) => conn.query('UPDATE science_projects SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);

  // After a change to who may use a project: tell SLURM what changed, so it can
  // take away (or keep) file access in the owner's storage (services/accessNotice.js).
  // The answer does not wait for SLURM and never fails: the change is saved.
  async function tellSlurm(conn, req, before, { deleted = false } = {}) {
    try {
      const people = await loadPeople(coreApi);
      const after = deleted ? null : await loadProjectAccess(conn, before.project.id, req.user);
      sendNotice(coreApi, req.headers.authorization, buildNotice(before, after, people));
    } catch (err) {
      console.warn(`[science] could not work out access changes for project ${before.project.id}: ${err.message}`);
    }
  }

  // GET /projects?scope=mine|shared|all&search=&archived=1
  router.get('/projects', auth, route(pool, async (req, res, conn) => {
    const people = await loadPeople(coreApi);
    const scope = ['mine', 'shared', 'all'].includes(req.query.scope) ? req.query.scope : 'all';
    await ensureTemplateQuietly(conn, coreApi);
    res.json(await listProjects(conn, req.user, people, {
      scope,
      search: req.query.search,
      includeArchived: req.query.archived === '1'
    }));
  }));

  // POST /projects { title, description, shares?: [{ member_type: 'user'|'group', member_id, access: 'read'|'write' }] }
  // - the caller becomes the owner; the shares are added at once, in the same step.
  // Someone who may not create asks for a project instead (services/membership.js).
  router.post('/projects', auth, askCoreMayCreate(coreApi), route(pool, async (req, res, conn) => {
    await ensureTemplateQuietly(conn, coreApi);
    const people = await loadPeople(coreApi);
    await requireMayCreate(conn, req.user, people, req.coreMayCreate);
    const shares = parseShares((req.body || {}).shares, people, req.user.id);
    res.status(201).json(await createProject(conn, coreApi, req.user, req.body || {}, shares));
  }));

  // GET /projects/:id - the project page: members, linked materials and registered items.
  router.get('/projects/:id', auth, route(pool, async (req, res, conn) => {
    const { project, members, access } = await requireProject(conn, req);
    const people = await loadPeople(coreApi);
    const owner = describeUser(people, project.owner_user_id);
    
    const memberRows = members.map((m) => {
      if (m.member_type === 'group') {
        const g = people.groupsById.get(Number(m.member_id));
        return { id: m.id, member_type: 'group', member_id: m.member_id, access: m.access, name: g ? g.group_name : `Group #${m.member_id}`, username: null, label: g ? g.group_name : `Group #${m.member_id}` };
      }
      const u = describeUser(people, m.member_id);
      return { id: m.id, member_type: 'user', member_id: m.member_id, access: m.access, name: u.name, username: u.username, label: u.label };
    });

    if (project.everyone_access) {
      memberRows.push({ id: 'everyone', member_type: 'everyone', member_id: 0, access: project.everyone_access, name: 'Everyone', username: null, label: 'Everyone (all users)' });
    }

    const materials = await conn.query(
      `SELECT m.id, m.name, m.description, m.smiles, m.visibility, m.owner_user_id, pm.added_at
         FROM science_project_materials pm JOIN science_materials m ON m.id = pm.material_id
        WHERE pm.project_id = ? AND m.kind = 'ligand' ORDER BY m.name`,
      [project.id]
    );
    const isTemplate = (await findTemplateId(conn)) === Number(project.id);
    const personalOf = await personalOwner(conn, project.id);
    const onlyCreatedBy = itemsLimitedTo({ isTemplate, access, user: req.user });
    const items = await listItems(conn, project.id, people, { onlyCreatedBy });
    const flags = accessFlags(access);
    const isOwner = Number(project.owner_user_id) === Number(req.user.id);
    res.json({
      id: project.id,
      number: project.number,
      title: project.title,
      description: project.description,
      folder_path: project.folder_path,
      archived: !!project.archived,
      is_template: isTemplate,
      is_personal: personalOf !== null,
      created_at: project.created_at,
      updated_at: project.updated_at,
      owner,
      ...flags,
      can_delete: flags.can_manage && !isTemplate && personalOf === null,
      can_mark_personal: isOwner && isStaff(req.user) && !isTemplate && personalOf === null && !project.archived && !members.length && !project.everyone_access &&
        (await personalProjectOf(conn, req.user.id)) === null,
      members: memberRows,
      materials: materials.map((m) => ({ ...m, owner_label: describeUser(people, m.owner_user_id).label })),
      items,
      items_own_only: onlyCreatedBy !== null
    });
  }));

  // PUT /projects/:id { title?, description?, archived? } - owner / administrator / developer.
  router.put('/projects/:id', auth, route(pool, async (req, res, conn) => {
    const { project } = await requireProject(conn, req, 'manage');
    const title = req.body.title === undefined ? project.title : cleanString(req.body.title, { max: 255, required: true, field: 'title' });
    const description = req.body.description === undefined ? project.description : cleanString(req.body.description, { max: 20000, field: 'description' });
    const archived = req.body.archived === undefined ? Number(project.archived) : req.body.archived ? 1 : 0;
    if (archived && !Number(project.archived)) await refuseIfPersonal(conn, project.id, 'archive');
    await conn.beginTransaction();
    try {
      await conn.query('UPDATE science_projects SET title = ?, description = ?, archived = ? WHERE id = ?', [title, description, archived, project.id]);
      const now = { ...project, title };
      if (title !== project.title) await logChange(conn, now, req.user.id, 'renamed', { oldValue: project.title, newValue: title });
      if ((description || null) !== (project.description || null)) await logChange(conn, now, req.user.id, 'description_changed');
      if (archived !== Number(project.archived)) await logChange(conn, now, req.user.id, archived ? 'archived' : 'restored');
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    }
    res.json({ success: true });
  }));

  // POST /projects/:id/transfer { user_id } - hand the project to another user; the previous owner stays on as a write member.
  router.post('/projects/:id/transfer', auth, route(pool, async (req, res, conn) => {
    const { project, members } = await requireProject(conn, req, 'manage');
    await refuseIfPersonal(conn, project.id, 'hand_over');
    const newOwnerId = parseId(req.body.user_id, 'user_id');
    const people = await loadPeople(coreApi);
    const target = people.usersById.get(newOwnerId);
    if (!target || !isSelectable(target)) throw new HttpError(400, 'That user cannot own a project');
    if (newOwnerId === Number(project.owner_user_id)) throw new HttpError(400, 'That user already owns this project');
    await conn.beginTransaction();
    try {
      await conn.query('DELETE FROM science_project_members WHERE project_id = ? AND member_type = ? AND member_id = ?', [project.id, 'user', newOwnerId]);
      await conn.query('UPDATE science_projects SET owner_user_id = ? WHERE id = ?', [newOwnerId, project.id]);
      await conn.query(
        `INSERT INTO science_project_members (project_id, member_type, member_id, access, added_by) VALUES (?, 'user', ?, 'write', ?)
         ON DUPLICATE KEY UPDATE access = 'write'`,
        [project.id, project.owner_user_id, req.user.id]
      );
      await logChange(conn, project, req.user.id, 'handed_over', {
        targetType: 'user', targetId: newOwnerId, targetLabel: userLabel(target), oldValue: describeUser(people, project.owner_user_id).label
      });
      await conn.commit();
    } catch (err) {
      await conn.rollback();
      throw err;
    }
    await tellSlurm(conn, req, { project, members });
    res.json({ success: true });
  }));

  // GET /share-targets - the users and groups the sharing picker offers (sorted per the MFF people-list rule).
  router.get('/share-targets', auth, route(pool, async (req, res) => {
    const people = await loadPeople(coreApi);
    res.json({
      users: people.users.filter(isSelectable).map((u) => ({ id: u.id, username: u.username, label: userLabel(u) })),
      groups: people.groups
        .filter((g) => !g.archived_at)
        .map((g) => ({ id: g.id, label: g.group_name }))
        .sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()))
    });
  }));

  const setEveryone = (conn, id, access) => conn.query('UPDATE science_projects SET everyone_access = ? WHERE id = ?', [access, id]);

  const everyoneLabel = 'Everyone (all users)';
  // Runs fn inside a transaction on conn.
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

  // POST /projects/:id/members { member_type: 'user'|'group'|'everyone', member_id, access: 'read'|'write' } - add, or change the level of, a share.
  // Read by default. "everyone" (no member_id) is only offered on the Project template. Each change is recorded.
  router.post('/projects/:id/members', auth, route(pool, async (req, res, conn) => {
    const { project, members } = await requireProject(conn, req, 'manage');
    await refuseIfPersonal(conn, project.id, 'share');
    const body = req.body || {};
    if (body.member_type === 'everyone') {
      if ((await findTemplateId(conn)) !== Number(project.id)) throw new HttpError(400, 'Only the Project template can be shared with everyone');
      const level = body.access === undefined ? 'read' : body.access;
      if (level !== 'read' && level !== 'write') throw new HttpError(400, 'access must be "read" or "write"');
      await inTransaction(conn, async () => {
        await setEveryone(conn, project.id, level);
        if (project.everyone_access !== level) {
          await logChange(conn, project, req.user.id, project.everyone_access ? 'access_changed' : 'shared', { targetType: 'everyone', targetLabel: everyoneLabel, oldValue: project.everyone_access, newValue: level });
        }
      });
      await tellSlurm(conn, req, { project, members });
      res.status(201).json({ success: true });
      return;
    }
    const share = parseShare(body, await loadPeople(coreApi), project.owner_user_id);
    const before = members.find((m) => m.member_type === share.type && Number(m.member_id) === share.id);
    await inTransaction(conn, async () => {
      await conn.query(
        `INSERT INTO science_project_members (project_id, member_type, member_id, access, added_by) VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE access = VALUES(access)`,
        [project.id, share.type, share.id, share.access, req.user.id]
      );
      await touch(conn, project.id);
      if (!before || before.access !== share.access) {
        await logChange(conn, project, req.user.id, before ? 'access_changed' : 'shared', {
          targetType: share.type, targetId: share.id, targetLabel: share.label, oldValue: before ? before.access : null, newValue: share.access
        });
      }
    });
    await tellSlurm(conn, req, { project, members });
    res.status(201).json({ success: true });
  }));

  // PUT /projects/:id/members/:memberRowId { access }
  router.put('/projects/:id/members/:memberRowId', auth, route(pool, async (req, res, conn) => {
    const { project, members } = await requireProject(conn, req, 'manage');
    const access = req.body.access;
    if (access !== 'read' && access !== 'write') throw new HttpError(400, 'access must be "read" or "write"');
    if (req.params.memberRowId === 'everyone') {
      if (!project.everyone_access) throw new HttpError(404, 'Member not found');
      await inTransaction(conn, async () => {
        await setEveryone(conn, project.id, access);
        if (project.everyone_access !== access) {
          await logChange(conn, project, req.user.id, 'access_changed', { targetType: 'everyone', targetLabel: everyoneLabel, oldValue: project.everyone_access, newValue: access });
        }
      });
      await tellSlurm(conn, req, { project, members });
      res.json({ success: true });
      return;
    }
    const rowId = parseId(req.params.memberRowId, 'member');
    const row = members.find((m) => Number(m.id) === rowId);
    if (!row) throw new HttpError(404, 'Member not found');
    const people = await loadPeople(coreApi);
    await inTransaction(conn, async () => {
      await conn.query('UPDATE science_project_members SET access = ? WHERE id = ? AND project_id = ?', [access, rowId, project.id]);
      await touch(conn, project.id);
      if (row.access !== access) {
        await logChange(conn, project, req.user.id, 'access_changed', {
          targetType: row.member_type, targetId: row.member_id, targetLabel: shareLabel(row, people), oldValue: row.access, newValue: access
        });
      }
    });
    await tellSlurm(conn, req, { project, members });
    res.json({ success: true });
  }));

  // DELETE /projects/:id/members/:memberRowId - unshare. Always allowed (also on an ALL place).
  router.delete('/projects/:id/members/:memberRowId', auth, route(pool, async (req, res, conn) => {
    const { project, members } = await requireProject(conn, req, 'manage');
    if (req.params.memberRowId === 'everyone') {
      if (!project.everyone_access) throw new HttpError(404, 'Member not found');
      await inTransaction(conn, async () => {
        await setEveryone(conn, project.id, null);
        await logChange(conn, project, req.user.id, 'unshared', { targetType: 'everyone', targetLabel: everyoneLabel, oldValue: project.everyone_access });
      });
      await tellSlurm(conn, req, { project, members });
      res.json({ success: true });
      return;
    }
    const rowId = parseId(req.params.memberRowId, 'member');
    const row = members.find((m) => Number(m.id) === rowId);
    if (!row) throw new HttpError(404, 'Member not found');
    const people = await loadPeople(coreApi);
    await inTransaction(conn, async () => {
      await conn.query('DELETE FROM science_project_members WHERE id = ? AND project_id = ?', [rowId, project.id]);
      await touch(conn, project.id);
      await logChange(conn, project, req.user.id, 'unshared', {
        targetType: row.member_type, targetId: row.member_id, targetLabel: shareLabel(row, people), oldValue: row.access
      });
    });
    await tellSlurm(conn, req, { project, members });
    res.json({ success: true });
  }));

  // GET /projects/:id/log - what happened to the project, newest first. Owner, administrators, developers.
  router.get('/projects/:id/log', auth, route(pool, async (req, res, conn) => {
    const { project } = await requireProject(conn, req, 'manage');
    res.json(await listLog(conn, project.id, await loadPeople(coreApi)));
  }));

  // What deleting a project removes, for the confirmation and the record.
  async function deletionSummary(conn, project, members, people) {
    const items = await conn.query(
      'SELECT module_id, COUNT(*) AS n FROM science_project_items WHERE project_id = ? GROUP BY module_id ORDER BY module_id',
      [project.id]
    );
    const [{ n: materials }] = await conn.query(
      "SELECT COUNT(*) AS n FROM science_project_materials pm JOIN science_materials m ON m.id = pm.material_id WHERE pm.project_id = ? AND m.kind = 'ligand'",
      [project.id]
    );
    // Sample declarations are kept, with no project (science_samples.project_id SET NULL).
    const [{ n: samples }] = await conn.query('SELECT COUNT(*) AS n FROM science_samples WHERE project_id = ?', [project.id]);
    const shares = members.map((m) => ({ label: shareLabel(m, people), member_type: m.member_type, access: m.access }));
    if (project.everyone_access) shares.push({ label: everyoneLabel, member_type: 'everyone', access: project.everyone_access });
    return {
      number: project.number,
      title: project.title,
      items_by_module: items.map((r) => ({ module_id: r.module_id, count: Number(r.n) })),
      item_count: items.reduce((sum, r) => sum + Number(r.n), 0),
      material_count: Number(materials),
      sample_count: Number(samples),
      shares,
      folder_path: project.folder_path || null
    };
  }

  async function requireDeletable(conn, req) {
    const loaded = await requireProject(conn, req, 'manage');
    if ((await findTemplateId(conn)) === Number(loaded.project.id)) throw new HttpError(409, 'The Project template cannot be deleted');
    await refuseIfPersonal(conn, loaded.project.id, 'delete');
    return loaded;
  }

  // GET /projects/:id/delete-preview - what deleting would remove. Owner, administrators, developers.
  router.get('/projects/:id/delete-preview', auth, route(pool, async (req, res, conn) => {
    const { project, members } = await requireDeletable(conn, req);
    res.json(await deletionSummary(conn, project, members, await loadPeople(coreApi)));
  }));

  // POST /projects/:id/delete { confirm_number } - delete the project for good. Owner,
  // administrators, developers; confirm_number must be the project's number (e.g. P-0012).
  // Removed: the project, its shares, its list of items and its links to ligands.
  // Kept: the records themselves (materials), every module's own
  // data and files, the project's folder and all raw data (Science never deletes files),
  // its sample declarations (then in no project), and the project's history in science_project_log.
  router.post('/projects/:id/delete', auth, route(pool, async (req, res, conn) => {
    const { project, members } = await requireDeletable(conn, req);
    const typed = String((req.body || {}).confirm_number || '').trim().toUpperCase();
    if (!typed || typed !== String(project.number || '').toUpperCase()) {
      throw new HttpError(400, `Type the project number (${project.number}) to confirm`);
    }
    const summary = await deletionSummary(conn, project, members, await loadPeople(coreApi));
    await inTransaction(conn, async () => {
      await logChange(conn, project, req.user.id, 'deleted', { detail: summary });
      await conn.query('DELETE FROM science_projects WHERE id = ?', [project.id]);
    });
    await tellSlurm(conn, req, { project, members }, { deleted: true });
    res.json({ success: true, deleted: summary });
  }));

  // POST /projects/:id/personal - the owner makes this project their own ALL place:
  // renamed "ALL", and from then on it cannot be shared, handed over, archived or
  // deleted. One per person; only a project that is shared with nobody.
  router.post('/projects/:id/personal', auth, route(pool, async (req, res, conn) => {
    const { project, members } = await requireProject(conn, req, 'manage');
    // ALL is for the user only (01/12/2026): offered to administrators and developers, on a project they own.
    if (Number(project.owner_user_id) !== Number(req.user.id) || !isStaff(req.user)) throw new HttpError(403, 'Only its owner, as an administrator or developer, can make a project their ALL place');
    if ((await findTemplateId(conn)) === Number(project.id)) throw new HttpError(409, 'The Project template cannot be an ALL place');
    if (project.archived) throw new HttpError(409, 'Restore the project from the archive first');
    if (members.length || project.everyone_access) throw new HttpError(409, 'Remove all its shares first: an ALL place is for you only');
    if ((await personalProjectOf(conn, req.user.id)) !== null) throw new HttpError(409, 'You already have an ALL place');
    await inTransaction(conn, async () => {
      await conn.query('INSERT INTO science_personal_projects (user_id, project_id) VALUES (?, ?)', [req.user.id, project.id]);
      await conn.query("UPDATE science_projects SET title = 'ALL' WHERE id = ?", [project.id]);
      await logChange(conn, { ...project, title: 'ALL' }, req.user.id, 'marked_all', { oldValue: project.title === 'ALL' ? null : project.title });
    });
    res.json({ success: true });
  }));

  // GET /projects/:id/members/:memberRowId/impact?access=none|read - who would be left with no
  // project if that share were removed (none) or lowered to read. A warning only: it is allowed.
  router.get('/projects/:id/members/:memberRowId/impact', auth, route(pool, async (req, res, conn) => {
    const { project, members } = await requireProject(conn, req, 'manage');
    const wanted = req.query.access === 'read' ? 'read' : 'none';
    // "Everyone" exists on the Project template only, which never counts as someone's project.
    if (req.params.memberRowId === 'everyone') {
      res.json({ without_project: [] });
      return;
    }
    const rowId = parseId(req.params.memberRowId, 'member');
    const member = members.find((m) => Number(m.id) === rowId);
    if (!member || Number(member.project_id) !== Number(project.id)) throw new HttpError(404, 'Member not found');
    res.json({ without_project: await removalImpact(conn, member, wanted, await loadPeople(coreApi)) });
  }));

  // POST /projects/:id/materials { material_id } - link a material the caller can see. Private materials only go into projects owned by their owner.
  router.post('/projects/:id/materials', auth, route(pool, async (req, res, conn) => {
    const { project } = await requireProject(conn, req, 'write');
    const materialId = parseId(req.body.material_id, 'material_id');
    const rows = await conn.query("SELECT id, owner_user_id, visibility FROM science_materials WHERE id = ? AND kind = 'ligand'", [materialId]);
    const material = rows[0];
    const visible = material && (material.visibility === 'public' || Number(material.owner_user_id) === Number(req.user.id) || isStaff(req.user));
    if (!visible) throw new HttpError(404, 'Material not found');
    if (!materialLinkableTo(material, project)) throw new HttpError(409, 'This material is private: it can only be used in projects owned by its owner');
    await conn.query('INSERT IGNORE INTO science_project_materials (project_id, material_id, added_by) VALUES (?, ?, ?)', [project.id, materialId, req.user.id]);
    await touch(conn, project.id);
    res.status(201).json({ success: true });
  }));

  // DELETE /projects/:id/materials/:materialId
  router.delete('/projects/:id/materials/:materialId', auth, route(pool, async (req, res, conn) => {
    const { project } = await requireProject(conn, req, 'write');
    await conn.query('DELETE FROM science_project_materials WHERE project_id = ? AND material_id = ?', [project.id, parseId(req.params.materialId, 'material id')]);
    await touch(conn, project.id);
    res.json({ success: true });
  }));

  return router;
};
