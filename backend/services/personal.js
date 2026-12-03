// A person's own place, ALL (table science_personal_projects; the user's answer of
// 01/12/2026: ALL is the user's project P-0002 renamed, "a special place for me
// only where I see all"). Marked here, never by title or id in code. While marked,
// a project cannot be shared, handed over, archived or deleted. The rest of ALL
// (the view of everything the person can read) is built later.
const { HttpError } = require('./http');

async function personalOwner(conn, projectId) {
  const rows = await conn.query('SELECT user_id FROM science_personal_projects WHERE project_id = ?', [projectId]);
  return rows.length ? Number(rows[0].user_id) : null;
}

async function personalProjectOf(conn, userId) {
  const rows = await conn.query('SELECT project_id FROM science_personal_projects WHERE user_id = ?', [userId]);
  return rows.length ? Number(rows[0].project_id) : null;
}

const BLOCKED = {
  share: 'This is an ALL place: it cannot be shared',
  hand_over: 'This is an ALL place: it cannot be handed over',
  archive: 'This is an ALL place: it cannot be archived',
  delete: 'This is an ALL place: it cannot be deleted'
};

// Throws 409 when `what` (a BLOCKED key) is not allowed on this project.
async function refuseIfPersonal(conn, projectId, what) {
  if ((await personalOwner(conn, projectId)) !== null) throw new HttpError(409, BLOCKED[what]);
}

module.exports = { BLOCKED, personalOwner, personalProjectOf, refuseIfPersonal };
