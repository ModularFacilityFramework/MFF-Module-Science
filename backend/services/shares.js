// Checking the shares someone asks for, on a new project or an existing one.
// Pure: people is loadPeople()'s result, so it is unit-tested directly.
const { HttpError } = require('./http');
const { isSelectable, userLabel } = require('./people');

const MAX_SHARES = 200;

// One share: { member_type: 'user'|'group', member_id, access: 'read'|'write' (default read) }.
// Returns { type, id, access, label }. ownerId: the project's owner, who needs no share.
function parseShare(body, people, ownerId) {
  const type = body && body.member_type;
  if (type !== 'user' && type !== 'group') throw new HttpError(400, 'member_type must be "user" or "group"');
  const id = Number(body.member_id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'member_id must be a positive whole number');
  const access = body.access === undefined || body.access === null ? 'read' : body.access;
  if (access !== 'read' && access !== 'write') throw new HttpError(400, 'access must be "read" or "write"');
  if (type === 'user') {
    const u = people.usersById.get(id);
    if (!u || !isSelectable(u)) throw new HttpError(400, 'Unknown user');
    if (ownerId !== null && id === Number(ownerId)) throw new HttpError(400, 'The owner already has full access');
    return { type, id, access, label: userLabel(u) };
  }
  const g = people.groupsById.get(id);
  if (!g || g.archived_at) throw new HttpError(400, 'Unknown group');
  return { type, id, access, label: g.group_name };
}

// A list of shares for a new project. Missing = none. The same person or group
// twice: the higher level wins.
function parseShares(list, people, ownerId) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new HttpError(400, 'shares must be a list');
  if (list.length > MAX_SHARES) throw new HttpError(400, `At most ${MAX_SHARES} shares at once`);
  const byKey = new Map();
  for (const body of list) {
    const s = parseShare(body, people, ownerId);
    const key = `${s.type}:${s.id}`;
    const seen = byKey.get(key);
    if (!seen || (seen.access === 'read' && s.access === 'write')) byKey.set(key, s);
  }
  return [...byKey.values()];
}

// The label of an existing share row, for the record.
function shareLabel(row, people) {
  if (row.member_type === 'group') {
    const g = people.groupsById.get(Number(row.member_id));
    return g ? g.group_name : `Group #${row.member_id}`;
  }
  const u = people.usersById.get(Number(row.member_id));
  return u ? userLabel(u) : `User #${row.member_id}`;
}

module.exports = { MAX_SHARES, parseShare, parseShares, shareLabel };
