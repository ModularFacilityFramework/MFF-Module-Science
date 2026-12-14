// Telling SLURM who lost or gained access to a project (master's decision of
// 14/12/2026). Work in a shared project runs in the owner's storage, and SLURM
// gives each member's account file access to their job folders there. SLURM holds
// that privilege, so it also takes the access away; Science only says what
// changed, after every share added, changed or removed, a hand-over and a delete.
// Science itself never touches files or permissions.
//
// SLURM's route (agreed with mff-slurm 14/12/2026): POST /external/project-access
// on the slurm module, one call per person, through coreApi.callModule with the
// token of whoever made the change (slurm is in the manifest's optionalCalls):
//   { projectId, userId, access: 'none' | 'read' | 'write' }
// sent once the database shows the new state. SLURM (0.1.83) asks core what the
// person may do now and applies that, so repeating is safe. No answer or a 5xx
// (503: send it again) is tried again later; any other refusal (400 bad body, 401,
// 403 not from science) would fail the same way again, so it is only logged. SLURM
// also rechecks everything it gave against core every 10 minutes, which covers a
// dropped call and changes made in core (someone leaving a group, deactivated).
//
// buildNotice works out who changed: access and was are what the person's own shares, their
// group's and "everyone" give them (the owner counts as write). Administrator and
// developer roles are left out: they see every project in the app, which does not
// mean they need file access. No-login records have no Linux account and are left
// out. Only people whose access changed are listed, plus both owners on a hand-over
// (SLURM asked for them); nothing is sent when nobody's changed.
const { resolveAccess } = require('./access');

const TARGET = 'slurm';
const PATH = '/external/project-access';
const TIMEOUT_MS = 10000;
// Waits before trying a failed call again: 1, 5 and 15 minutes, then it is logged and dropped.
const RETRY_DELAYS_MS = [60000, 300000, 900000];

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
  if (previous !== ownerId) {
    for (const id of [previous, ownerId]) {
      if (changes.some((c) => c.user_id === id) || !b.has(id)) continue;
      const u = people.usersById.get(id);
      changes.push({ user_id: id, username: u ? u.username : null, access: b.get(id), was: a.get(id) || 'none' });
    }
  }
  return {
    project_id: Number(was.id),
    number: was.number || null,
    owner_id: ownerId,
    previous_owner_id: previous === ownerId ? null : previous,
    deleted,
    changes
  };
}

// One call; true when there is nothing more to do (done, slurm not installed, or a
// refusal that would come back the same), false to try again later.
async function sendOne(coreApi, token, projectId, change) {
  const body = { projectId, userId: change.user_id, access: change.access };
  let r;
  try {
    r = await coreApi.callModule(token, TARGET, 'POST', PATH, { body, timeoutMs: TIMEOUT_MS });
  } catch (err) {
    r = { ok: false, status: 0, error: err.message };
  }
  if (!r || r.ok || r.notInstalled) return true;
  if (r.status === 0 || r.status >= 500) return false;
  console.warn(`[science] slurm refused the access notice for user ${change.user_id} on project ${projectId}: ${r.error || `HTTP ${r.status}`}`);
  return true;
}

// Sends one call per changed person and never throws: the change is already
// saved. Failed calls are tried again later (RETRY_DELAYS_MS), with the same token;
// the last failure is logged. Resolves with the number of calls that did not go
// through on the first try. wait: how to wait between tries (tests replace it).
async function sendNotice(coreApi, token, notice, { wait = defaultWait, delays = RETRY_DELAYS_MS } = {}) {
  if (!notice || !notice.changes.length || !token || typeof coreApi.callModule !== 'function') return 0;
  const pending = [];
  for (const change of notice.changes) {
    if (!(await sendOne(coreApi, token, notice.project_id, change))) pending.push(change);
  }
  const failedFirst = pending.length;
  if (pending.length) retry(coreApi, token, notice.project_id, pending, delays, wait);
  return failedFirst;
}

function retry(coreApi, token, projectId, pending, delays, wait) {
  (async () => {
    let left = pending;
    for (const delay of delays) {
      await wait(delay);
      if (typeof coreApi.isShuttingDown === 'function' && coreApi.isShuttingDown()) return;
      const still = [];
      for (const change of left) {
        if (!(await sendOne(coreApi, token, projectId, change))) still.push(change);
      }
      left = still;
      if (!left.length) return;
    }
    console.warn(`[science] slurm was not told about access to project ${projectId} for user(s) ${left.map((c) => c.user_id).join(', ')}; gave up after ${delays.length + 1} tries`);
  })().catch((err) => console.warn(`[science] retrying the slurm access notice failed: ${err.message}`));
}

function defaultWait(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    if (t && typeof t.unref === 'function') t.unref();
  });
}

module.exports = { TARGET, PATH, RETRY_DELAYS_MS, accessByUser, buildNotice, sendNotice };
