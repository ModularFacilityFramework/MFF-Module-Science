// Telling SLURM who lost or gained access to a project (master's decision of
// 14/12/2026). Work in a shared project runs in the owner's storage, and SLURM
// gives each member's account file access to their job folders there. SLURM holds
// that privilege, so it also takes the access away; Science only says what
// changed, after every share added, changed or removed, a hand-over and a delete.
// Science itself never touches files or permissions.
//
// The notice is POST /external/project-access on the slurm module, through
// coreApi.callModule (slurm is in the manifest's optionalCalls):
//   { project_id, number, owner_id, previous_owner_id, deleted,
//     changes: [{ user_id, username, access, was }] }
// access and was are 'write', 'read' or 'none': what the person's own shares, their
// group's and "everyone" give them (the owner counts as write). Administrator and
// developer roles are left out: they see every project in the app, which does not
// mean they need file access. No-login records have no Linux account and are left
// out. Only people whose access changed are listed; nothing is sent when nobody's did.
const { resolveAccess } = require('./access');

const TARGET = 'slurm';
const PATH = '/external/project-access';
const TIMEOUT_MS = 10000;

// Map user id -> 'write' | 'read' | 'none' for every login account.
function accessByUser(project, members, people) {
  const out = new Map();
  for (const u of people.users || []) {
    if (u.account_type === 'no_login') continue;
    const level = project ? resolveAccess({ project, members: members || [], user: { id: Number(u.id), group_id: u.group_id, roles: [] } }) : 'none';
    out.set(Number(u.id), level === 'owner' || level === 'admin' ? 'write' : level);
  }
  return out;
}

// before / after: { project, members } around the change. after null: the project
// was deleted; its owner keeps their own storage, so they stay at write and
// everyone else goes to none.
function buildNotice(before, after, people) {
  const was = before.project;
  const deleted = !after;
  const now = deleted ? { project: { ...was, everyone_access: null }, members: [] } : after;
  const a = accessByUser(was, before.members, people);
  const b = accessByUser(now.project, now.members, people);
  const changes = [];
  for (const [userId, old] of a) {
    const level = b.get(userId) || 'none';
    if (level !== old) {
      const u = people.usersById.get(userId);
      changes.push({ user_id: userId, username: u ? u.username : null, access: level, was: old });
    }
  }
  const ownerId = Number(now.project.owner_user_id);
  const previous = Number(was.owner_user_id);
  return {
    project_id: Number(was.id),
    number: was.number || null,
    owner_id: ownerId,
    previous_owner_id: previous === ownerId ? null : previous,
    deleted,
    changes
  };
}

// Sends the notice and never throws: the share change is already saved. A slurm
// that is not installed is silent; any other failure is logged. Returns the
// callModule answer, or null when nothing was sent.
async function sendNotice(coreApi, token, notice) {
  if (!notice || !notice.changes.length || !token || typeof coreApi.callModule !== 'function') return null;
  try {
    const r = await coreApi.callModule(token, TARGET, 'POST', PATH, { body: notice, timeoutMs: TIMEOUT_MS });
    if (r && !r.ok && !r.notInstalled) {
      console.warn(`[science] slurm was not told about access to project ${notice.project_id}: ${r.error || `HTTP ${r.status}`}`);
    }
    return r || null;
  } catch (err) {
    console.warn(`[science] slurm was not told about access to project ${notice.project_id}: ${err.message}`);
    return null;
  }
}

module.exports = { TARGET, PATH, accessByUser, buildNotice, sendNotice };
