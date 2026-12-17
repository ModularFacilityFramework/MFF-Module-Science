// Science's settings: the data folder new projects get their stored path under
// (backend/services/settings.js). An unsaved path is kept per user.
import React, { useCallback, useEffect, useState } from 'react';
import { ui, errorText } from '../lib/ui';
import { Tip } from '../lib/help';
import { usePageStateSafe } from '../lib/usePageStateSafe';
import { usePageAccess, PAGES } from '../lib/access';

const SOURCES = {
  setup: 'Saved here. Empty it and save to go back to the value in the server settings.',
  env: 'This comes from the server settings. A folder saved here replaces it.',
  none: 'No folder is set: new projects get no folder path.'
};

function SetupTab({ coreApi }) {
  const { api } = coreApi;
  const [draft, setDraft, resetDraft] = usePageStateSafe(coreApi, 'science.setup.dataFolder', null, (v) => v === null || typeof v === 'string');
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const canWrite = usePageAccess(coreApi).canWrite(PAGES.setup);

  const load = useCallback(() => {
    api.get('/science/setup').then((res) => setSaved(res.data)).catch((err) => setError(errorText(err)));
  }, [api]);
  useEffect(load, [load]);

  if (!saved) return error ? <div style={ui.error}>{error}</div> : <div style={ui.loading}>Loading...</div>;
  const value = draft !== null ? draft : saved.folder;

  function save() {
    setBusy(true);
    setError('');
    api.put('/science/setup', { folder: value })
      .then((res) => { setSaved(res.data); resetDraft(); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setBusy(false));
  }

  return (
    <div style={{ maxWidth: '720px' }}>
      <label style={ui.label}>Data folder on the server <Tip coreApi={coreApi} tipKey="setup.data_folder" anchor="setup" /></label>
      <input style={{ ...ui.input, width: '100%', boxSizing: 'border-box' }} maxLength={900} value={value} disabled={!canWrite} onChange={(e) => setDraft(e.target.value)} />
      <p style={ui.meta}>{SOURCES[saved.source]} Projects that already exist keep their folder path.</p>
      {error && <div style={ui.error}>{error}</div>}
      {canWrite && <button style={ui.button()} disabled={busy || value === saved.folder} onClick={save}>{busy ? 'Saving...' : 'Save'}</button>}
    </div>
  );
}

export default SetupTab;
