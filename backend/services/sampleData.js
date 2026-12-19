// Reading and writing a sample's rows: the sample, its people and its components.
const { DETAIL_TEXT, DETAIL_FLAGS, totals } = require('./samples');
const { describeUser } = require('./people');

const DETAIL_COLUMNS = [...Object.keys(DETAIL_TEXT), ...DETAIL_FLAGS, 'visibility'];
const COMPONENT_SELECT = `id, sample_id, sort_order, kind, name, component_function, sequence, uniprot_id, kda, copies,
  model_source, model_label, model_format, (model_data IS NOT NULL) AS has_model, model_at, model_job, model_status, model_error`;

async function peopleOn(conn, sampleIds) {
  const byId = new Map(sampleIds.map((id) => [Number(id), { pi: [], user: [] }]));
  if (!sampleIds.length) return byId;
  const rows = await conn.query(`SELECT sample_id, user_id, role FROM science_sample_people WHERE sample_id IN (${sampleIds.map(() => '?').join(',')}) ORDER BY id`, sampleIds);
  for (const r of rows) byId.get(Number(r.sample_id))[r.role].push(Number(r.user_id));
  return byId;
}

async function componentsOf(conn, sampleIds) {
  const byId = new Map(sampleIds.map((id) => [Number(id), []]));
  if (!sampleIds.length) return byId;
  const rows = await conn.query(
    `SELECT ${COMPONENT_SELECT} FROM science_sample_components WHERE sample_id IN (${sampleIds.map(() => '?').join(',')}) ORDER BY sort_order, id`,
    sampleIds
  );
  for (const r of rows) byId.get(Number(r.sample_id)).push(r);
  return byId;
}

function presentComponent(c) {
  const hasModel = !!Number(c.has_model);
  return {
    id: Number(c.id),
    kind: c.kind,
    name: c.name,
    function: c.component_function,
    sequence: c.sequence,
    uniprot_id: c.uniprot_id,
    kda: c.kda === null || c.kda === undefined ? null : Number(c.kda),
    copies: Number(c.copies),
    model: c.model_status || hasModel
      ? { status: hasModel ? 'ready' : c.model_status, source: c.model_source, label: c.model_label, format: c.model_format, at: c.model_at, job: c.model_job, error: c.model_error }
      : null
  };
}

// The details of a row, in the shape the screens and other modules use.
function presentDetails(s) {
  const out = {};
  for (const k of Object.keys(DETAIL_TEXT)) out[k] = s[k];
  for (const k of DETAIL_FLAGS) out[k] = !!Number(s[k]);
  out.visibility = s.visibility || 'private';
  return out;
}

function presentPeople(named, people) {
  const label = (id) => describeUser(people, id).label;
  return { pis: named.pi.map((id) => ({ id, label: label(id) })), users: named.user.map((id) => ({ id, label: label(id) })) };
}

// Replaces a sample's components. Those with an id keep their model; the ones left out are deleted.
async function saveComponents(conn, sampleId, components) {
  const existing = await conn.query('SELECT id, sequence, kind FROM science_sample_components WHERE sample_id = ?', [sampleId]);
  const old = new Map(existing.map((r) => [Number(r.id), r]));
  const kept = new Set(components.filter((c) => c.id !== null).map((c) => c.id));
  for (const id of old.keys()) {
    if (!kept.has(id)) await conn.query('DELETE FROM science_sample_components WHERE id = ?', [id]);
  }
  let order = 0;
  for (const c of components) {
    order += 1;
    if (c.id === null) {
      await conn.query(
        `INSERT INTO science_sample_components (sample_id, sort_order, kind, name, component_function, sequence, uniprot_id, kda, copies)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [sampleId, order, c.kind, c.name, c.function, c.sequence, c.uniprotId, c.kda, c.copies]
      );
    } else {
      await conn.query(
        `UPDATE science_sample_components SET sort_order = ?, kind = ?, name = ?, component_function = ?, sequence = ?, uniprot_id = ?, kda = ?, copies = ? WHERE id = ? AND sample_id = ?`,
        [order, c.kind, c.name, c.function, c.sequence, c.uniprotId, c.kda, c.copies, c.id, sampleId]
      );
      // A changed sequence or kind makes the kept model (or its running job) belong to something else.
      const before = old.get(c.id);
      if (before && (before.sequence !== c.sequence || before.kind !== c.kind)) {
        await conn.query(
          `UPDATE science_sample_components SET model_source = NULL, model_label = NULL, model_format = NULL, model_data = NULL, model_at = NULL,
             model_job = NULL, model_job_project = NULL, model_status = NULL, model_error = NULL WHERE id = ?`,
          [c.id]
        );
      }
    }
  }
}

module.exports = { DETAIL_COLUMNS, peopleOn, componentsOf, presentComponent, presentDetails, presentPeople, saveComponents, totals };
