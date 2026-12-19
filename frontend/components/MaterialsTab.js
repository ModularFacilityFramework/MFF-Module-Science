// The Materials tab: ligands. (Proteins, DNA and RNA are samples with components.) Every
// record has an owner and is private or public. Public: other users can find it
// and link it into their own projects. Private: only usable in its owner's
// projects, so others create their own record.
import React, { useCallback, useEffect, useState } from 'react';
import { chip, errorText } from '../lib/ui';
import { usePageAccess, PAGES } from '../lib/access';

const SCOPES = [['visible', 'All I can see'], ['mine', 'Mine'], ['public', 'Public']];
const EMPTY = { id: null, name: '', description: '', smiles: '', visibility: 'private' };
const HEADERS = [['name', 'Name'], ['owner_label', 'Owner'], ['visibility', 'Visibility', 'materials.visibility'], ['project_count', 'In projects', 'materials.in_projects']];
const COLUMNS = {
  name: { type: 'text' },
  owner_label: { type: 'text' },
  visibility: { type: 'text' },
  project_count: { type: 'number' }
};
const validForm = (f) => f === null || (!!f && typeof f === 'object' && typeof f.name === 'string');

function MaterialForm({ coreApi, form, setForm, onSave, onCancel, saving, error }) {
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <coreApi.ui.Dialog
      title={form.id ? 'Edit ligand' : 'New ligand'}
      onClose={onCancel}
      width={640}
      actions={(
        <>
          <button className="mff-btn mff-btn-primary" disabled={saving || !form.name.trim()} onClick={onSave}>{saving ? 'Saving...' : 'Save'}</button>
          <button className="mff-btn" onClick={onCancel}>Cancel</button>
        </>
      )}
    >
      <label className="mff-label">Name</label>
      <input className="mff-input mff-input-block" maxLength={255} value={form.name} onChange={set('name')} />
      <div>
          <label className="mff-label">SMILES (optional) <coreApi.ui.HelpTip module="science" tab="science" tipKey="materials.smiles" /></label>
          <input className="mff-input mff-input-block" style={{ fontFamily: 'monospace' }} value={form.smiles} onChange={set('smiles')} />
        </div>
      <label className="mff-label">Description (optional)</label>
      <textarea className="mff-input" rows={3} value={form.description} onChange={set('description')} />
      <label className="mff-label">Visibility <coreApi.ui.HelpTip module="science" tab="science" tipKey="materials.visibility" /></label>
      <select className="mff-input" value={form.visibility} onChange={set('visibility')}>
        <option value="private">Private - only usable in my own projects</option>
        <option value="public">Public - others can find it and use it in their projects</option>
      </select>
      {error && <div className="mff-error">{error}</div>}
    </coreApi.ui.Dialog>
  );
}

function MaterialsTab({ coreApi }) {
  const { api, useAuth, useRoles } = coreApi;
  const { userData } = useAuth();
  const { isAdministrator } = useRoles(userData);
  const myId = userData && userData.user ? userData.user.id : null;
  const canWritePage = usePageAccess(coreApi).canWrite(PAGES.materials);

  const [scope, setScope] = coreApi.usePageState('science.materials.scope', 'visible', SCOPES.map((s) => s[0]));
  const [form, setForm, resetForm] = coreApi.usePageState('science.materials.form', null, validForm);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    api.get('/science/materials', { params: { scope } })
      .then((res) => { setRows(res.data); setError(''); })
      .catch((err) => { setError(errorText(err)); setRows([]); });
  }, [api, scope]);
  useEffect(load, [load]);

  const search = coreApi.useSearchedRows(rows || [], { rememberAs: 'science.materials.find' });
  const table = coreApi.useSortedRows(search.rows, COLUMNS, { rememberAs: 'science.materials.table', defaultSort: { column: 'name', direction: 'asc' } });

  function save() {
    setSaving(true);
    setError('');
    const body = { name: form.name, description: form.description, smiles: form.smiles, visibility: form.visibility };
    const request = form.id ? api.put(`/science/materials/${form.id}`, body) : api.post('/science/materials', body);
    request
      .then(() => { resetForm(); load(); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setSaving(false));
  }

  function edit(m) {
    setForm({ id: m.id, name: m.name, description: m.description || '', smiles: m.smiles || '', visibility: m.visibility });
  }

  function remove(m) {
    if (!window.confirm(`Delete "${m.name}"?`)) return;
    setError('');
    api.delete(`/science/materials/${m.id}`).then(load).catch((err) => setError(errorText(err)));
  }

  // Core's page level (write on Materials), then whose record it is.
  const canChange = (m) => canWritePage && (isAdministrator || m.owner_user_id === myId);

  return (
    <div>
      <div className="mff-toolbar">
        <select className="mff-input" value={scope} onChange={(e) => setScope(e.target.value)}>
          {SCOPES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <coreApi.ui.SearchBox search={search} placeholder="Search name or owner" />
        <span style={{ flex: 1 }} />
        {canWritePage && <button className="mff-btn mff-btn-primary" onClick={() => setForm(EMPTY)}>+ New ligand</button>}
      </div>

      {form !== null && <MaterialForm coreApi={coreApi} form={form} setForm={setForm} onSave={save} onCancel={resetForm} saving={saving} error={error} />}
      {error && form === null && <div className="mff-error">{error}</div>}

      {rows === null ? (
        <div className="mff-loading">Loading...</div>
      ) : search.rows.length === 0 ? (
        <div className="mff-empty">No ligands to show.</div>
      ) : (
        <div className="mff-table-wrap">
          <table className="mff-table">
            <thead><tr>{HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}<th /></tr></thead>
            <tbody>
              {table.rows.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  <td>{m.owner_label}</td>
                  <td><span className={chip(m.visibility === 'public' ? 'info' : 'muted')}>{m.visibility}</span></td>
                  <td>{m.project_count}</td>
                  <td>
                    {canChange(m) && <button className="mff-btn mff-btn-primary mff-btn-small" onClick={() => edit(m)}>Edit</button>}
                    {canChange(m) && <button className="mff-btn mff-btn-danger mff-btn-small" style={{ marginLeft: '6px' }} onClick={() => remove(m)}>Delete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default MaterialsTab;
