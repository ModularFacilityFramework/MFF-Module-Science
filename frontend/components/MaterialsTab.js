// The Materials tab: proteins, complexes (e.g. ribosomes) and ligands. Every
// record has an owner and is private or public. Public: other users can find it
// and link it into their own projects. Private: only usable in its owner's
// projects, so others create their own record.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { chip, errorText } from '../lib/ui';
import { usePageAccess, PAGES } from '../lib/access';
import { KIND_LABELS } from './ProjectMaterialsPanel';

const KINDS = ['protein', 'complex', 'ligand'];
const SCOPES = [['visible', 'All I can see'], ['mine', 'Mine'], ['public', 'Public']];
const EMPTY = { id: null, kind: 'protein', name: '', description: '', sequence: '', uniprot_id: '', smiles: '', visibility: 'private' };
const HEADERS = [['kind', 'Kind', 'materials.kind'], ['name', 'Name'], ['uniprot_id', 'UniProt', 'materials.uniprot_id'], ['owner_label', 'Owner'], ['visibility', 'Visibility', 'materials.visibility'], ['project_count', 'In projects', 'materials.in_projects']];
const COLUMNS = {
  kind: { value: (m) => KIND_LABELS[m.kind], type: 'text' },
  name: { type: 'text' },
  uniprot_id: { type: 'text' },
  owner_label: { type: 'text' },
  visibility: { type: 'text' },
  project_count: { type: 'number' }
};
const validForm = (f) => f === null || (f && typeof f === 'object' && KINDS.includes(f.kind) && typeof f.name === 'string');

function MaterialForm({ coreApi, form, setForm, onSave, onCancel, saving }) {
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  return (
    <div className="mff-box" style={{ marginBottom: '16px' }}>
      <strong style={{ fontSize: '13px' }}>{form.id ? 'Edit' : 'New'} {KIND_LABELS[form.kind].toLowerCase()}</strong>
      {!form.id && (
        <div>
          <label className="mff-label">Kind <coreApi.ui.HelpTip module="science" tab="science" tipKey="materials.kind" /></label>
          <select className="mff-input" value={form.kind} onChange={set('kind')}>{KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}</select>
        </div>
      )}
      <label className="mff-label">Name</label>
      <input className="mff-input mff-input-block" maxLength={255} value={form.name} onChange={set('name')} />
      {form.kind === 'protein' && (
        <div>
          <label className="mff-label">UniProt ID (optional) <coreApi.ui.HelpTip module="science" tab="science" tipKey="materials.uniprot_id" /></label>
          <input className="mff-input" maxLength={40} value={form.uniprot_id} onChange={set('uniprot_id')} />
        </div>
      )}
      {form.kind !== 'ligand' && (
        <div>
          <label className="mff-label">Sequence (optional) <coreApi.ui.HelpTip module="science" tab="science" tipKey="materials.sequence" /></label>
          <textarea className="mff-input" style={{ fontFamily: 'monospace' }} rows={4} value={form.sequence} onChange={set('sequence')} />
        </div>
      )}
      {form.kind === 'ligand' && (
        <div>
          <label className="mff-label">SMILES (optional) <coreApi.ui.HelpTip module="science" tab="science" tipKey="materials.smiles" /></label>
          <input className="mff-input mff-input-block" style={{ fontFamily: 'monospace' }} value={form.smiles} onChange={set('smiles')} />
        </div>
      )}
      <label className="mff-label">Description (optional){form.kind === 'complex' ? ' - e.g. which components it is made of' : ''}</label>
      <textarea className="mff-input" rows={3} value={form.description} onChange={set('description')} />
      <label className="mff-label">Visibility <coreApi.ui.HelpTip module="science" tab="science" tipKey="materials.visibility" /></label>
      <select className="mff-input" value={form.visibility} onChange={set('visibility')}>
        <option value="private">Private - only usable in my own projects</option>
        <option value="public">Public - others can find it and use it in their projects</option>
      </select>
      <div style={{ marginTop: '10px' }}>
        <button className="mff-btn mff-btn-primary mff-btn-small" disabled={saving || !form.name.trim()} onClick={onSave}>{saving ? 'Saving...' : 'Save'}</button>
        <button className="mff-btn mff-btn-small" style={{ marginLeft: '6px' }} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function MaterialsTab({ coreApi }) {
  const { api, useAuth, useRoles } = coreApi;
  const { userData } = useAuth();
  const { isAdministrator } = useRoles(userData);
  const myId = userData && userData.user ? userData.user.id : null;
  const canWritePage = usePageAccess(coreApi).canWrite(PAGES.materials);

  const [kind, setKind] = coreApi.usePageState('science.materials.kind', 'all', ['all', ...KINDS]);
  const [scope, setScope] = coreApi.usePageState('science.materials.scope', 'visible', SCOPES.map((s) => s[0]));
  const [search, setSearch] = coreApi.usePageState('science.materials.search', '', (v) => typeof v === 'string');
  const [form, setForm, resetForm] = coreApi.usePageState('science.materials.form', null, validForm);
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    const params = { scope };
    if (kind !== 'all') params.kind = kind;
    api.get('/science/materials', { params })
      .then((res) => { setRows(res.data); setError(''); })
      .catch((err) => { setError(errorText(err)); setRows([]); });
  }, [api, kind, scope]);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (rows || []).filter((m) => !needle || `${m.name} ${m.uniprot_id || ''} ${m.owner_label}`.toLowerCase().includes(needle));
  }, [rows, search]);
  const table = coreApi.useSortedRows(shown, COLUMNS, { rememberAs: 'science.materials.table', defaultSort: { column: 'name', direction: 'asc' } });

  function save() {
    setSaving(true);
    setError('');
    const body = { name: form.name, description: form.description, sequence: form.sequence, uniprot_id: form.uniprot_id, smiles: form.smiles, visibility: form.visibility };
    const request = form.id ? api.put(`/science/materials/${form.id}`, body) : api.post('/science/materials', { ...body, kind: form.kind });
    request
      .then(() => { resetForm(); load(); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setSaving(false));
  }

  function edit(m) {
    setForm({ id: m.id, kind: m.kind, name: m.name, description: m.description || '', sequence: m.sequence || '', uniprot_id: m.uniprot_id || '', smiles: m.smiles || '', visibility: m.visibility });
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
        <select className="mff-input" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="all">All kinds</option>
          {KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}s</option>)}
        </select>
        <select className="mff-input" value={scope} onChange={(e) => setScope(e.target.value)}>
          {SCOPES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <input className="mff-input" style={{ minWidth: '220px' }} placeholder="Search name, UniProt or owner" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span style={{ flex: 1 }} />
        {canWritePage && form === null && <button className="mff-btn mff-btn-primary mff-btn-small" onClick={() => setForm({ ...EMPTY, kind: kind === 'all' ? 'protein' : kind })}>+ New record</button>}
      </div>

      {form !== null && <MaterialForm coreApi={coreApi} form={form} setForm={setForm} onSave={save} onCancel={resetForm} saving={saving} />}
      {error && <div className="mff-error">{error}</div>}

      {rows === null ? (
        <div className="mff-loading">Loading...</div>
      ) : shown.length === 0 ? (
        <div className="mff-empty">No records to show.</div>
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
                  <td>{KIND_LABELS[m.kind]}</td>
                  <td>{m.name}</td>
                  <td>{m.uniprot_id || ''}</td>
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
