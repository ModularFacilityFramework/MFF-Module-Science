// Homology models: the AlphaFold DB lookup and the ABCFold job, with the network faked.
const test = require('node:test');
const assert = require('node:assert/strict');
const { findAlphaFold, startAbcfold, readAbcfold } = require('../services/models');

const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, text: async () => body });

test('AlphaFold DB: the model of a UniProt ID, a missing one, an unreachable one', async () => {
  const seen = [];
  const fetchFn = async (url) => {
    seen.push(url);
    if (url.endsWith('/P12345')) return reply(200, JSON.stringify([{ entryId: 'AF-P12345-F1', cifUrl: 'https://alphafold.ebi.ac.uk/files/AF-P12345-F1-model_v4.cif' }]));
    if (url.endsWith('/Q99999')) return reply(404, '');
    return reply(200, 'data_AF');
  };
  assert.deepEqual(await findAlphaFold('P12345', fetchFn), { format: 'cif', label: 'AlphaFold DB AF-P12345-F1', data: 'data_AF' });
  assert.equal(await findAlphaFold('Q99999', fetchFn), null);
  await assert.rejects(() => findAlphaFold('P1 2', fetchFn), /not allowed/);
  await assert.rejects(() => findAlphaFold('P12345', async () => { throw new Error('down'); }), /Could not reach/);
});

test('AlphaFold DB: a file link that is not on its own host is never followed', async () => {
  const fetchFn = async () => reply(200, JSON.stringify([{ entryId: 'X', cifUrl: 'https://evil.example/x.cif' }]));
  assert.equal(await findAlphaFold('P12345', fetchFn), null);
});

function abcfold(routes) {
  return { callModule: async (token, module, method, path, opts) => { const r = routes[`${method} ${path}`]; return typeof r === 'function' ? r(opts) : r || { ok: false, status: 404, data: null, error: 'no' }; } };
}

test('ABCFold: start sends one protein in the sample project; refusals say why', async () => {
  let sent;
  const core = abcfold({ 'POST /jobs': (opts) => { sent = opts.body; return { ok: true, status: 201, data: { id: 12 } }; } });
  assert.equal(await startAbcfold(core, 't', { name: 'S - P', projectId: 5, sequence: 'MKV', copies: 2 }), '12');
  assert.deepEqual(sent, { name: 'S - P', projectId: 5, models: ['alphafold3'], noVisuals: true, sequences: [{ type: 'protein', sequence: 'MKV', copies: 2 }] });
  await assert.rejects(() => startAbcfold(abcfold({ 'POST /jobs': { ok: false, status: 403, data: null, error: 'No access to run' } }), 't', {}), /No access to run/);
  await assert.rejects(() => startAbcfold(abcfold({ 'POST /jobs': { ok: false, status: 0, data: null, notInstalled: true } }), 't', {}), /not available/);
});

test('ABCFold: running, failed, and done with the best model read as text', async () => {
  const job = (status, extra = {}) => ({ ok: true, status: 200, data: { status, ...extra } });
  assert.deepEqual(await readAbcfold(abcfold({ 'GET /jobs/1': job('queued') }), 't', 1), { state: 'running' });
  assert.deepEqual(await readAbcfold(abcfold({ 'GET /jobs/1': job('RUNNING') }), 't', 1), { state: 'running' });
  assert.deepEqual(await readAbcfold(abcfold({ 'GET /jobs/1': job('FAILED', { failure_reason: 'out of memory' }) }), 't', 1), { state: 'failed', error: 'out of memory' });
  const done = abcfold({
    'GET /jobs/1': job('COMPLETED'),
    'GET /jobs/1/scores': { ok: true, status: 200, data: { engines: [{ best: { modelFile: 'output/m.cif' } }] } },
    'GET /jobs/1/download': (opts) => (opts.params.file === 'output/m.cif' ? { ok: true, status: 200, data: Buffer.from('data_model') } : { ok: false, status: 404 })
  });
  assert.deepEqual(await readAbcfold(done, 't', 1), { state: 'ready', format: 'cif', data: 'data_model' });
  const none = abcfold({ 'GET /jobs/1': job('COMPLETED'), 'GET /jobs/1/scores': { ok: true, status: 200, data: { engines: [] } } });
  assert.equal((await readAbcfold(none, 't', 1)).state, 'failed');
});
