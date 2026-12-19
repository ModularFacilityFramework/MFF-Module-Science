// Sample declarations (ported from the old NUSBF app's "Sample Details", 04/12/2026).
// A sample says what it is (name or acronym, function, organisms, components, its
// own data and the safety declaration) and who it belongs to (PIs and users), inside a project.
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

// The sample's own data and safety fields: body key -> column, and the longest text.
const DETAIL_TEXT = {
  buffer: 4000, ph: 32, quantity: 100, quantity_unit: 32, concentration: 100, concentration_unit: 32, leftover: 255, leftover_notes: 4000,
  scientific_question: 4000, tundra_expectation: 4000,
  symmetry: 32, assembly_size_angstrom: 32, nomenclature_override: 255, construct_notes: 20000,
  immediate_source_organism: 255, sample_type: 64, holder: 128, hazard_group: 16,
  specific_hazards: 4000, containment_level: 16, control_measures: 4000
};
const DETAIL_FLAGS = ['hazard_biological', 'hazard_chemical', 'hazard_radiological', 'hazard_none', 'schedule5', 'genetically_modified', 'human_cells'];
const KINDS = ['protein', 'dna', 'rna'];
const MAX_COMPONENTS = 50;
const MAX_SEQUENCE = 200000;
// Letters a sequence of each kind may hold (IUPAC codes; X and U also in proteins).
const SEQUENCE_LETTERS = { protein: /^[A-Z*-]+$/, dna: /^[ACGTRYKMSWBDHVNU-]+$/, rna: /^[ACGURYKMSWBDHVNT-]+$/ };

const flag = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);

// A sequence as typed or pasted (FASTA header, spaces, line breaks, numbers): letters only, upper case.
function cleanSequence(value, kind, lenient) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new HttpError(400, 'Sequence must be text');
  const seq = value.replace(/^>.*$/gm, '').replace(/[\s\d]/g, '').toUpperCase();
  if (!seq) return null;
  if (seq.length > MAX_SEQUENCE) throw new HttpError(400, `Sequence is too long (max ${MAX_SEQUENCE} letters)`);
  if (!lenient && !SEQUENCE_LETTERS[kind].test(seq)) throw new HttpError(400, `The ${kind} sequence has letters that are not allowed for a ${kind}`);
  return seq;
}

function cleanNumber(value, { field, max, integer = false, min = 0 }) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) throw new HttpError(400, `${field} must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}`);
  return n;
}

// The components of a sample: [{ id?, kind, name, function, sequence, uniprot_id, kda, copies }].
// An id must be one of the sample's own components (keepIds).
function parseComponents(list, { keepIds = [], lenient = false } = {}) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new HttpError(400, 'Components must be a list');
  if (list.length > MAX_COMPONENTS) throw new HttpError(400, `At most ${MAX_COMPONENTS} components`);
  const seen = new Set();
  return list.map((c, i) => {
    if (!c || typeof c !== 'object') throw new HttpError(400, 'Each component must be an object');
    const kind = String(c.kind || '').toLowerCase();
    if (!KINDS.includes(kind)) throw new HttpError(400, `Component ${i + 1}: kind must be protein, DNA or RNA`);
    let id = null;
    if (c.id !== undefined && c.id !== null && c.id !== '') {
      id = parseId(c.id, 'component id');
      if (!keepIds.includes(id)) throw new HttpError(400, `Component ${i + 1}: that component is not part of this sample`);
      if (seen.has(id)) throw new HttpError(400, `Component ${i + 1} appears twice`);
      seen.add(id);
    }
    const label = `Component ${i + 1}`;
    const uniprot = kind === 'protein' ? cleanString(c.uniprot_id, { max: 40, field: `${label} UniProt ID` }) : null;
    if (uniprot && !/^[A-Za-z0-9_.-]+$/.test(uniprot)) throw new HttpError(400, `${label}: the UniProt ID has characters that are not allowed`);
    return {
      id,
      kind,
      name: cleanString(c.name, { max: 255, required: true, field: `${label} name` }),
      function: cleanString(c.function, { max: 255, field: `${label} function` }),
      sequence: cleanSequence(c.sequence, kind, lenient),
      uniprotId: uniprot,
      kda: cleanNumber(c.kda, { field: `${label} kDa`, max: 1000000000 }),
      copies: c.copies === undefined || c.copies === null || c.copies === '' ? 1 : cleanNumber(c.copies, { field: `${label} copies`, min: 1, max: 1000, integer: true })
    };
  });
}

// The biological unit as a number of mers, and the mass of it (kDa): from the components.
function totals(components) {
  let mers = 0;
  let kda = 0;
  for (const c of components) {
    const copies = Number(c.copies) || 1;
    mers += copies;
    if (c.kda !== null && c.kda !== undefined) kda += Number(c.kda) * copies;
  }
  return { total_mers: mers, total_kda: Math.round(kda * 1000) / 1000 };
}

// { project_id, sample_name, function, source_organism, expression_organism, pi_ids, user_ids, ...details, components }
// People already on the declaration stay allowed even if they have since left or
// changed position (keep), so an edit never fails because of them.
// components: undefined when the body has none (the caller then leaves them alone).
// lenient (imports from another module): unknown people and odd letters are dropped or kept, not refused.
function parseSample(body, people, keep = { pi: [], user: [] }, { keepComponentIds = [], lenient = false } = {}) {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'The body must be a JSON object');
  const kept = (ids) => (u) => ids.includes(Number(u.id));
  const known = (ids) => (Array.isArray(ids) ? ids.filter((id) => people.usersById.has(Number(id))) : ids);
  const details = {};
  // A number (a pH, a quantity) from another module is kept as its text.
  for (const [key, max] of Object.entries(DETAIL_TEXT)) details[key] = cleanString(typeof body[key] === 'number' ? String(body[key]) : body[key], { max, field: key.replace(/_/g, ' ') });
  for (const key of DETAIL_FLAGS) details[key] = flag(body[key]);
  const otherHazard = details.hazard_biological || details.hazard_chemical || details.hazard_radiological;
  if (details.hazard_none && otherHazard) {
    if (!lenient) throw new HttpError(400, 'Non-hazardous cannot be combined with another hazard');
    details.hazard_none = 0;
  }
  const visibility = body.visibility === undefined || body.visibility === null || body.visibility === '' ? 'private' : body.visibility;
  if (!['private', 'public'].includes(visibility)) throw new HttpError(400, 'Visibility must be private or public');
  details.visibility = visibility;
  return {
    projectId: body.project_id === null && lenient ? null : parseId(body.project_id, 'project'),
    sampleName: cleanString(body.sample_name, { max: 100, required: true, field: 'Sample name' }),
    sampleFunction: cleanString(body.function, { max: 255, field: 'Function' }),
    sourceOrganism: cleanString(body.source_organism, { max: 255, field: 'Source organism' }),
    expressionOrganism: cleanString(body.expression_organism, { max: 255, field: 'Expression organism' }),
    piIds: idList(lenient ? known(body.pi_ids) : body.pi_ids, 'PIs', people, lenient ? null : (u) => (pickable(u) && isPi(u)) || kept(keep.pi)(u)),
    userIds: idList(lenient ? known(body.user_ids) : body.user_ids, 'Users', people, lenient ? null : (u) => pickable(u) || kept(keep.user)(u)),
    details,
    components: body.components === undefined ? undefined : parseComponents(body.components, { keepIds: keepComponentIds, lenient })
  };
}

// sample: { created_by, project_id }; projectAccess: the user's level on its project
// ('none' when there is no project); named: is the user named on it.
function canSeeSample(sample, projectAccess, user, named) {
  if (isStaff(user) || sample.visibility === 'public') return true;
  if (Number(sample.created_by) === Number(user.id) || named) return true;
  return sample.project_id !== null && sample.project_id !== undefined && canRead(projectAccess);
}
function canChangeSample(sample, projectAccess, user) {
  if (isStaff(user)) return true;
  if (sample.project_id === null || sample.project_id === undefined) return Number(sample.created_by) === Number(user.id);
  return canWrite(projectAccess);
}

module.exports = { MAX_PEOPLE, MAX_COMPONENTS, KINDS, DETAIL_TEXT, DETAIL_FLAGS, pickable, isPi, peopleChoices, parseSample, parseComponents, totals, cleanSequence, canSeeSample, canChangeSample };
