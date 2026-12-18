// The proteins, complexes and ligands linked to one project. One record can be
// in many projects. Anyone with write access links or unlinks; a private
// material can only be linked into projects owned by its own owner.
import React, { useEffect, useState } from 'react';
import { chip, errorText } from '../lib/ui';

export const KIND_LABELS = { protein: 'Protein', complex: 'Complex', ligand: 'Ligand' };
const HEADERS = [['kind', 'Kind'], ['name', 'Name'], ['uniprot_id', 'UniProt'], ['owner_label', 'Owner'], ['visibility', 'Visibility']];
const COLUMNS = {
  kind: { value: (m) => KIND_LABELS[m.kind], type: 'text' },
  name: { type: 'text' },
  uniprot_id: { type: 'text' },
  owner_label: { type: 'text' },
  visibility: { type: 'text' }
};

function ProjectMaterialsPanel({ coreApi, project, reload }) {
  const { api } = coreApi;
  const [candidates, setCandidates] = useState([]);
  const [pick, setPick] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const table = coreApi.useSortedRows(project.materials, COLUMNS, { rememberAs: 'science.project.materials', defaultSort: { column: 'name', direction: 'asc' } });

  useEffect(() => {
    if (!project.can_write) return;
    api.get('/science/materials', { params: { linkable_project: project.id } })
      .then((res) => setCandidates(res.data))
      .catch((err) => setError(errorText(err)));
  }, [api, project.id, project.can_write, project.materials]);

  function run(request) {
    setBusy(true);
    setError('');
    return request.then(reload).catch((err) => setError(errorText(err))).finally(() => setBusy(false));
  }

  return (
    <div>
      {error && <div className="mff-error">{error}</div>}
      {project.materials.length === 0 ? (
        <div className="mff-empty">No proteins, complexes or ligands in this project yet.</div>
      ) : (
        <div className="mff-table-wrap">
          <table className="mff-table">
            <thead><tr>{HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}{project.can_write && <th />}</tr></thead>
            <tbody>
              {table.rows.map((m) => (
                <tr key={m.id}>
                  <td>{KIND_LABELS[m.kind]}</td>
                  <td>{m.name}</td>
                  <td>{m.uniprot_id || ''}</td>
                  <td>{m.owner_label}</td>
                  <td><span className={chip(m.visibility === 'public' ? 'info' : 'muted')}>{m.visibility}</span></td>
                  {project.can_write && <td><button className="mff-btn mff-btn-danger mff-btn-small" disabled={busy} onClick={() => run(api.delete(`/science/projects/${project.id}/materials/${m.id}`))}>Remove</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {project.can_write && (
        <div className="mff-toolbar" style={{ marginTop: '16px' }}>
          <select className="mff-input" style={{ minWidth: '300px' }} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">{candidates.length ? 'Add an existing record...' : 'No other records available - create one in the Materials tab'}</option>
            {candidates.map((m) => <option key={m.id} value={m.id}>{KIND_LABELS[m.kind]}: {m.name} ({m.owner_label}, {m.visibility})</option>)}
          </select>
          <button className="mff-btn mff-btn-primary mff-btn-small" disabled={busy || !pick} onClick={() => run(api.post(`/science/projects/${project.id}/materials`, { material_id: Number(pick) }).then(() => setPick('')))}>Add to project</button>
        </div>
      )}
    </div>
  );
}

export default ProjectMaterialsPanel;
