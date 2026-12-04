// Sample declarations (ported from the old NUSBF app's "Sample Details", 04/12/2026).
// A declaration says what a sample is (name or acronym, function, source and
// expression organism) and who it belongs to (PIs and users), inside a project.
//
// Who may do what (pure functions, unit-tested):
//  - see: anyone who can read its project; the person who made it; anyone named
//    on it; administrators and developers.
//  - add, change, delete: Write access on its project (owner, write members,
//    administrators and developers). A declaration whose project was deleted:
//    its maker, administrators and developers.
// Every add, change and delete is recorded in the project's history.
const { HttpError, cleanString, parseId } = require('./http');
const { isStaff, canWrite, canRead } = require('./access');
const { userLabel } = require('./people');

const MAX_PEOPLE = 100;

// People offered in the pickers: active accounts (no-login contacts included, as
// they can be PIs or collaborators). PIs: job position "PI" (core's is_pi).
function pickable(u) {
  return !u.registration_pending && u.status !== 'inactive';
}
function isPi(u) {
  return u.is_pi === true || String(u.job_position || '').trim().toLowerCase() === 'pi';
}
function peopleChoices(people) {
  const all = people.users.filter(pickable).map((u) => ({ id: Number(u.id), label: userLabel(u), is_pi: isPi(u) }));
  return { pis: all.filter((u) => u.is_pi), users: all };
}

function idList(value, field, people, check) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, `${field} must be a list`);
  if (value.length > MAX_PEOPLE) throw new HttpError(400, `${field}: at most ${MAX_PEOPLE} people`);
  const out = [];
  for (const v of value) {
    const id = parseId(v, field);
    const u = people.usersById.get(id);
    if (!u) throw new HttpError(400, `${field}: unknown user ${id}`);
    if (check && !check(u)) throw new HttpError(400, `${field}: ${userLabel(u)} cannot be chosen here`);
    if (!out.includes(id)) out.push(id); // the same person twice counts once
  }
  return out;
}

// { project_id, sample_name, function, source_organism, expression_organism, pi_ids, user_ids }
// People already on the declaration stay allowed even if they have since left or
// changed position (keep), so an edit never fails because of them.
function parseSample(body, people, keep = { pi: [], user: [] }) {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'The body must be a JSON object');
  const kept = (ids) => (u) => ids.includes(Number(u.id));
  return {
    projectId: parseId(body.project_id, 'project'),
    sampleName: cleanString(body.sample_name, { max: 100, required: true, field: 'Sample name' }),
    sampleFunction: cleanString(body.function, { max: 255, field: 'Function' }),
    sourceOrganism: cleanString(body.source_organism, { max: 255, field: 'Source organism' }),
    expressionOrganism: cleanString(body.expression_organism, { max: 255, field: 'Expression organism' }),
    piIds: idList(body.pi_ids, 'PIs', people, (u) => (pickable(u) && isPi(u)) || kept(keep.pi)(u)),
    userIds: idList(body.user_ids, 'Users', people, (u) => pickable(u) || kept(keep.user)(u))
  };
}

// sample: { created_by, project_id }; projectAccess: the user's level on its project
// ('none' when there is no project); named: is the user named on it.
function canSeeSample(sample, projectAccess, user, named) {
  if (isStaff(user)) return true;
  if (Number(sample.created_by) === Number(user.id) || named) return true;
  return sample.project_id !== null && sample.project_id !== undefined && canRead(projectAccess);
}
function canChangeSample(sample, projectAccess, user) {
  if (isStaff(user)) return true;
  if (sample.project_id === null || sample.project_id === undefined) return Number(sample.created_by) === Number(user.id);
  return canWrite(projectAccess);
}

module.exports = { MAX_PEOPLE, pickable, isPi, peopleChoices, parseSample, canSeeSample, canChangeSample };
