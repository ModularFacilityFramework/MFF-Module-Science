// Deleting a project for good: owner, administrators and developers. Says first
// what goes and what stays, and asks for the project number to be typed.
import React, { useState } from 'react';
import { errorText } from '../lib/ui';

function DeletePanel({ coreApi, project, onDeleted }) {
  const { api } = coreApi;
  const [preview, setPreview] = useState(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function open() {
    setBusy(true);
    setError('');
    api.get(`/science/projects/${project.id}/delete-preview`)
      .then((res) => { setPreview(res.data); setTyped(''); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setBusy(false));
  }

  function remove() {
    setBusy(true);
    setError('');
    api.post(`/science/projects/${project.id}/delete`, { confirm_number: typed.trim() })
      .then(() => onDeleted())
      .catch((err) => { setError(errorText(err)); setBusy(false); });
  }

  const matches = typed.trim().toUpperCase() === String(project.number || '').toUpperCase();
  return (
    <div style={{ borderTop: '1px solid var(--line)', marginTop: '16px', paddingTop: '10px' }}>
      {error && <div className="mff-error">{error}</div>}
      {preview === null ? (
        <button className="mff-btn mff-btn-danger mff-btn-small" disabled={busy} onClick={open}>Delete project...</button>
      ) : (
        <div className="mff-box mff-box-danger">
          <strong className="mff-danger-text">Delete {preview.number} &middot; {preview.title} for good</strong>
          <p style={{ fontSize: '13px', margin: '8px 0 4px' }}>This removes, and cannot be undone:</p>
          <ul style={{ fontSize: '13px', margin: '0 0 8px 18px', padding: 0 }}>
            <li>the project itself, so nobody can open or choose it any more, in Science or any other module;</li>
            <li>its sharing ({preview.shares.length ? preview.shares.map((s) => s.label).join(', ') : 'shared with nobody'});</li>
            <li>its list of items ({preview.item_count ? preview.items_by_module.map((m) => `${m.count} from ${m.module_id}`).join(', ') : 'none'});</li>
            <li>its links to {preview.material_count} protein, complex and ligand record{preview.material_count === 1 ? '' : 's'} (the records themselves stay).</li>
          </ul>
          <p style={{ fontSize: '13px', margin: '0 0 8px' }}>
            Nothing else is deleted: each module keeps its own data and files (for example CryoEM exports or Moorhen sessions), which then belong to no project;
            no file or folder is touched{preview.folder_path ? ` (the folder ${preview.folder_path} stays)` : ''}; raw data is never deleted. The project's history is kept.
            {preview.sample_count ? ` Its ${preview.sample_count} sample declaration${preview.sample_count === 1 ? ' is' : 's are'} kept, in no project: the people who made them or are named on them still see them.` : ''}
          </p>
          {/* HelpIcon is a button: kept outside the label (core's rule); HelpTip may sit inside. */}
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '6px' }}>
            <label className="mff-label">Type the project number ({preview.number}) to confirm <coreApi.ui.HelpTip module="science" tab="science" tipKey="delete.confirm_number" anchor="delete" /></label>
            <coreApi.ui.HelpIcon module="science" page="science" anchor="delete" label="Deleting a project" />
          </div>
          <input className="mff-input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={preview.number} />
          <div style={{ marginTop: '10px' }}>
            <button className="mff-btn mff-btn-danger mff-btn-small" disabled={busy || !matches} onClick={remove}>{busy ? 'Deleting...' : 'Delete for good'}</button>
            <button className="mff-btn mff-btn-small" style={{ marginLeft: '6px' }} disabled={busy} onClick={() => setPreview(null)}>Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default DeletePanel;
