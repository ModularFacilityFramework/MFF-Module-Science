// The record of what happened to a project (table science_project_log): who did
// what and when. Written in the same transaction as the change it records, so a
// change is never made without its record. Rows are kept after a project is
// deleted (no foreign key), with the project's number and title.
const { describeUser } = require('./people');

const ACTIONS = {
  created: 'Created the project',
  shared: 'Shared',
  access_changed: 'Changed access',
  unshared: 'Removed access',
  handed_over: 'Handed the project over',
  renamed: 'Renamed',
  description_changed: 'Changed the description',
  archived: 'Archived',
  restored: 'Restored from archive',
  deleted: 'Deleted the project',
  marked_all: 'Made it their ALL place',
  sample_declared: 'Declared a sample',
  sample_changed: 'Changed a sample declaration',
  sample_removed: 'Deleted a sample declaration',
  sample_moved_in: 'Moved a sample declaration here',
  sample_moved_out: 'Moved a sample declaration to another project'
};

const cut = (v, max = 255) => (v === null || v === undefined ? null : String(v).slice(0, max));

// project: a science_projects row ({ id, number, title }). actorId: the user doing it.
function logChange(conn, project, actorId, action, { targetType = null, targetId = null, targetLabel = null, oldValue = null, newValue = null, detail = null } = {}) {
  if (!ACTIONS[action]) throw new Error(`Unknown project log action ${action}`);
  return conn.query(
    `INSERT INTO science_project_log
       (project_id, project_number, project_title, actor_user_id, action, target_type, target_id, target_label, old_value, new_value, detail)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      project.id, cut(project.number, 20), cut(project.title), actorId, action, targetType,
      targetId === null ? null : Number(targetId), cut(targetLabel), cut(oldValue), cut(newValue),
      detail === null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail)
    ]
  );
}

// One line of text a person reads, e.g. "Shared with Ann Lee (al1): Write".
const LEVELS = { read: 'Read', write: 'Write' };
const level = (v) => LEVELS[v] || v;
function describeEntry(row) {
  const t = row.target_label || '';
  switch (row.action) {
    case 'shared': return `Shared with ${t}: ${level(row.new_value)}`;
    case 'access_changed': return `Changed access for ${t}: ${level(row.old_value)} -> ${level(row.new_value)}`;
    case 'unshared': return `Removed access for ${t}${row.old_value ? ` (was ${level(row.old_value)})` : ''}`;
    case 'handed_over': return `Handed the project over to ${t}${row.old_value ? ` (owner was ${row.old_value})` : ''}`;
    case 'renamed': return `Renamed: ${row.old_value} -> ${row.new_value}`;
    case 'sample_declared': return `Declared sample ${t}`;
    case 'sample_changed': return `Changed sample declaration ${t}${row.old_value && row.old_value !== t ? ` (was ${row.old_value})` : ''}`;
    case 'sample_removed': return `Deleted sample declaration ${t}`;
    case 'sample_moved_in': return `Sample declaration ${t} moved here${row.old_value ? ` from ${row.old_value}` : ''}`;
    case 'sample_moved_out': return `Sample declaration ${t} moved to ${row.new_value || 'another project'}`;
    case 'marked_all': return `Made it their ALL place${row.old_value ? ` (title was ${row.old_value})` : ''}`;
    default: return ACTIONS[row.action] || row.action;
  }
}

async function listLog(conn, projectId, people) {
  const rows = await conn.query(
    `SELECT id, project_id, project_number, project_title, actor_user_id, action, target_type, target_id, target_label, old_value, new_value, detail, created_at
       FROM science_project_log WHERE project_id = ? ORDER BY created_at DESC, id DESC`,
    [projectId]
  );
  return rows.map((r) => ({
    id: Number(r.id),
    action: r.action,
    text: describeEntry(r),
    actor_user_id: Number(r.actor_user_id),
    actor_label: describeUser(people, r.actor_user_id).label,
    target_type: r.target_type,
    target_label: r.target_label,
    old_value: r.old_value,
    new_value: r.new_value,
    created_at: r.created_at
  }));
}

module.exports = { ACTIONS, logChange, describeEntry, listLog };
