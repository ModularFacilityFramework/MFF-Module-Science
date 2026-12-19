// Homology models of a sample's proteins: found online, or calculated by ABCFold.
//  - Online: the AlphaFold DB, by the protein's UniProt ID (public, read-only).
//  - Calculated: a job in ABCFold, started and read through coreApi.callModule
//    ('abcfold' is in the manifest's optionalCalls). The job runs in the Science
//    project of the sample and shows there as an item (ABCFold registers it).
// The model file is kept on the protein (science_sample_components.model_data).
const { HttpError } = require('./http');

const ALPHAFOLD_API = 'https://alphafold.ebi.ac.uk/api/prediction/';
const ALPHAFOLD_HOST = 'https://alphafold.ebi.ac.uk/';
const MAX_MODEL_BYTES = 30 * 1024 * 1024;
const TIMEOUT_MS = 20000;

async function fetchText(url, fetchFn) {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: '*/*' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new HttpError(502, `The AlphaFold DB answered ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_MODEL_BYTES) throw new HttpError(502, 'The model file is too large');
  return text;
}

// The AlphaFold DB model for a UniProt accession: { format, label, data } or null when it has none.
async function findAlphaFold(uniprotId, fetchFn = fetch) {
  const id = String(uniprotId || '').trim();
  if (!/^[A-Za-z0-9_.-]+$/.test(id)) throw new HttpError(400, 'The UniProt ID has characters that are not allowed');
  try {
    const raw = await fetchText(`${ALPHAFOLD_API}${encodeURIComponent(id)}`, fetchFn);
    if (raw === null) return null;
    let entries;
    try { entries = JSON.parse(raw); } catch (err) { throw new HttpError(502, 'The AlphaFold DB answered something unreadable'); }
    const entry = Array.isArray(entries) ? entries[0] : null;
    if (!entry) return null;
    const pick = [['cif', entry.cifUrl], ['pdb', entry.pdbUrl]].find(([, url]) => typeof url === 'string' && url.startsWith(ALPHAFOLD_HOST));
    if (!pick) return null;
    const data = await fetchText(pick[1], fetchFn);
    if (data === null) return null;
    return { format: pick[0], label: `AlphaFold DB ${entry.entryId || id}`, data };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(502, 'Could not reach the AlphaFold DB');
  }
}

const body = (r) => (Buffer.isBuffer(r.data) ? r.data.toString('utf8') : r.data);
const reason = (r, what) => (r.notInstalled || r.status === 0 ? `ABCFold is not available (${what})` : r.error || `ABCFold answered ${r.status} (${what})`);

// Start a job for one protein. Returns the ABCFold job id.
async function startAbcfold(coreApi, token, { name, projectId, sequence, copies }) {
  const r = await coreApi.callModule(token, 'abcfold', 'POST', '/jobs', {
    body: { name, projectId, models: ['alphafold3'], noVisuals: true, sequences: [{ type: 'protein', sequence, copies: copies || 1 }] }
  });
  if (!r.ok || !r.data || r.data.id === undefined) throw new HttpError(r.status === 403 ? 403 : 502, reason(r, 'start'));
  return String(r.data.id);
}

// Where the job is: { state: 'running' | 'ready' | 'failed', error?, format?, data? }.
async function readAbcfold(coreApi, token, jobId) {
  const job = await coreApi.callModule(token, 'abcfold', 'GET', `/jobs/${encodeURIComponent(jobId)}`);
  if (!job.ok || !job.data) throw new HttpError(job.status === 404 ? 404 : 502, reason(job, 'job'));
  const status = String(job.data.status || '').toUpperCase();
  if (status !== 'COMPLETED') {
    if (!status || status === 'QUEUED' || ['PENDING', 'RUNNING', 'CONFIGURING', 'COMPLETING', 'SUSPENDED', 'REQUEUED'].includes(status)) return { state: 'running' };
    return { state: 'failed', error: String(job.data.failure_reason || `The job ended as ${status}`).slice(0, 500) };
  }
  const scores = await coreApi.callModule(token, 'abcfold', 'GET', `/jobs/${encodeURIComponent(jobId)}/scores`);
  const best = scores.ok && scores.data && Array.isArray(scores.data.engines) && scores.data.engines[0] && scores.data.engines[0].best;
  if (!best || !best.modelFile) return { state: 'failed', error: 'The job finished without a model' };
  const file = await coreApi.callModule(token, 'abcfold', 'GET', `/jobs/${encodeURIComponent(jobId)}/download`, { params: { file: best.modelFile } });
  const text = file.ok ? body(file) : null;
  if (typeof text !== 'string' || !text) throw new HttpError(502, reason(file, 'model file'));
  return { state: 'ready', format: /\.pdb$/i.test(best.modelFile) ? 'pdb' : 'cif', data: text };
}

module.exports = { findAlphaFold, startAbcfold, readAbcfold, MAX_MODEL_BYTES };
