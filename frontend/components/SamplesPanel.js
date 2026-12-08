// Sample declarations (ported from the old NUSBF app's "Sample Details"): what a
// sample is, in which project, with its PIs and users. Used twice:
//  - the "Sample declarations" tab: every declaration the user may see, all projects;
//  - a project's "Samples" sub-tab (projectId set): that project's declarations.
// Rules are the server's (backend/services/samples.js); can_change comes from it.
// Search, project filter, sort and an unsaved form are kept per user.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDateTime } from '../lib/dates';
import { ui, errorText } from '../lib/ui';
import { Tip } from '../lib/help';
import { usePageStateSafe } from '../lib/usePageStateSafe';
import { useSortedRowsSafe, sortHeaders } from '../lib/sorting';
import { usePageAccess, PAGES } from '../lib/access';

const names = (list) => list.map((p) => p.label).join(', ');
const projectText = (p) => (p ? (p.is_personal ? p.title : `${p.number} ${p.title}`) : 'No project (deleted)');

const COLUMNS = {
  sample_name: { type: 'text' },
  function: { type: 'text' },
  source_organism: { type: 'text' },
  expression_organism: { type: 'text' },
  pis: { value: (s) => names(s.pis), type: 'text' },
  users: { value: (s) => names(s.users), type: 'text' },
  project: { value: (s) => projectText(s.project), type: 'text' },
  updated_at: { type: 'date' }
};
const headersFor = (withProject) => [
  ['sample_name', 'Sample', 'samples.sample_name'],
  ['function', 'Function', 'samples.function'],
  ['source_organism', 'Source organism', 'samples.source_organism'],
  ['expression_organism', 'Expression organism', 'samples.expression_organism'],
  ['pis', 'PIs', 'samples.pis'],
  ['users', 'Users', 'samples.users'],
  ...(withProject ? [['project', 'Project', 'samples.project']] : []),
  ['updated_at', 'Updated']
];

const EMPTY = { id: null, project_id: '', sample_name: '', function: '', source_organism: '', expression_organism: '', pi_ids: [], user_ids: [] };
const ids = (v) => Array.isArray(v) && v.every((n) => Number.isInteger(n));
const validDraft = (d) => d === null || (d && typeof d === 'object' && typeof d.sample_name === 'string' && ids(d.pi_ids) && ids(d.user_ids));

// Chosen people as a list with Remove, and a picker to add more.
function PeoplePicker({ coreApi, label, tipKey, options, chosen, onChange, emptyText }) {
  const [pick, setPick] = useState('');
  const byId = new Map(options.map((o) => [o.id, o]));
  const left = options.filter((o) => !chosen.includes(o.id));
  return (
    <div>
      <label style={ui.label}>{label} <Tip coreApi={coreApi} tipKey={tipKey} /></label>
      <div style={{ ...ui.toolbar, marginBottom: '4px' }}>
        {chosen.length === 0 && <span style={ui.meta}>Nobody chosen.</span>}
        {chosen.map((id) => (
          <span key={id} style={{ ...ui.text, border: '1px solid var(--line)', borderRadius: '3px', padding: '2px 6px' }}>
            {byId.has(id) ? byId.get(id).label : `User #${id}`}
            <button style={{ ...ui.linkButton, marginLeft: '6px' }} aria-label="Remove" onClick={() => onChange(chosen.filter((x) => x !== id))}>&times;</button>
          </span>
        ))}
      </div>
      <div style={ui.toolbar}>
        <select style={{ ...ui.input, minWidth: '260px' }} value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">{left.length ? 'Choose...' : emptyText}</option>
          {left.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
        <button style={ui.button('secondary')} disabled={!pick} onClick={() => { onChange([...chosen, Number(pick)]); setPick(''); }}>Add</button>
      </div>
    </div>
  );
}

function SampleForm({ coreApi, draft, setDraft, choices, fixedProject, onSave, onCancel, saving }) {
  const set = (key, value) => setDraft({ ...draft, [key]: value });
  const text = (key, label, tipKey, max, required = false) => (
    <>
      <label style={ui.label}>{label}{required ? ' *' : ''} <Tip coreApi={coreApi} tipKey={tipKey} /></label>
      <input style={{ ...ui.input, width: '100%', boxSizing: 'border-box' }} maxLength={max} value={draft[key]} onChange={(e) => set(key, e.target.value)} />
    </>
  );
  // An existing declaration may sit in a project the user can no longer choose: keep it on offer.
  const projects = choices.projects.some((p) => p.id === Number(draft.project_id)) || !draft.project_label
    ? choices.projects
    : [{ id: Number(draft.project_id), label: draft.project_label }, ...choices.projects];
  return (
    <div style={{ ...ui.wrapper, padding: '12px', marginBottom: '12px', overflow: 'visible', maxWidth: '720px' }}>
      <strong style={ui.text}>{draft.id ? 'Edit sample declaration' : 'New sample declaration'}</strong>
      {!fixedProject && (
        <>
          <label style={ui.label}>Project * <Tip coreApi={coreApi} tipKey="samples.project" /></label>
          <select style={{ ...ui.input, minWidth: '300px' }} value={draft.project_id} onChange={(e) => set('project_id', e.target.value)}>
            <option value="">Choose...</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </>
      )}
      {text('sample_name', 'Sample name (acronym)', 'samples.sample_name', 100, true)}
      {text('function', 'Function', 'samples.function', 255)}
      {text('source_organism', 'Source organism', 'samples.source_organism', 255)}
      {text('expression_organism', 'Expression organism', 'samples.expression_organism', 255)}
      <PeoplePicker coreApi={coreApi} label="Principal investigators (PIs)" tipKey="samples.pis" options={withKept(choices.pis, draft.kept_pis)} chosen={draft.pi_ids}
        onChange={(v) => set('pi_ids', v)} emptyText="No more PIs to add" />
      <PeoplePicker coreApi={coreApi} label="Users" tipKey="samples.users" options={withKept(choices.users, draft.kept_users)} chosen={draft.user_ids}
        onChange={(v) => set('user_ids', v)} emptyText="No more people to add" />
      <div style={{ marginTop: '12px' }}>
        <button style={ui.button()} disabled={saving || !draft.sample_name.trim() || !draft.project_id} onClick={onSave}>{saving ? 'Saving...' : draft.id ? 'Save' : 'Create'}</button>
        <button style={{ ...ui.button('secondary'), marginLeft: '6px' }} onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// People already on a declaration stay listed even if they can no longer be chosen.
function withKept(options, kept) {
  const known = new Set(options.map((o) => o.id));
  return [...options, ...(kept || []).filter((p) => !known.has(p.id))];
}

function SamplesPanel({ coreApi, projectId = null, canWrite = true }) {
  const { api } = coreApi;
  const scopeKey = projectId ? `science.project.samples` : 'science.samples';
  const [search, setSearch] = usePageStateSafe(coreApi, `${scopeKey}.search`, '', (v) => typeof v === 'string');
  const [projectFilter, setProjectFilter] = usePageStateSafe(coreApi, 'science.samples.project', '', (v) => typeof v === 'string');
  const [draft, setDraft, resetDraft] = usePageStateSafe(coreApi, projectId ? `science.project:${projectId}.sampleDraft` : 'science.samples.draft', null, validDraft);
  const [rows, setRows] = useState(null);
  const [choices, setChoices] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // Core's page level: write on Sample declarations to add, edit or delete.
  const canWritePage = usePageAccess(coreApi).canWrite(PAGES.samples);

  const load = useCallback(() => {
    setError('');
    api.get('/science/samples', { params: projectId ? { project_id: projectId } : {} })
      .then((res) => setRows(res.data))
      .catch((err) => { setError(errorText(err)); setRows([]); });
  }, [api, projectId]);
  useEffect(load, [load]);
  useEffect(() => {
    api.get('/science/samples/choices').then((res) => setChoices(res.data)).catch((err) => setError(errorText(err)));
  }, [api]);

  // The project filter (main tab) offers the projects that have declarations; a saved
  // choice whose project has gone shows everything.
  const projectOptions = useMemo(() => {
    const seen = new Map();
    for (const s of rows || []) seen.set(s.project ? String(s.project.id) : 'none', projectText(s.project));
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [rows]);
  const activeFilter = !projectId && projectOptions.some(([k]) => k === projectFilter) ? projectFilter : '';

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (rows || []).filter((s) => {
      if (activeFilter && (s.project ? String(s.project.id) : 'none') !== activeFilter) return false;
      if (!needle) return true;
      return [s.sample_name, s.function, s.source_organism, s.expression_organism, names(s.pis), names(s.users), projectText(s.project)]
        .join(' ').toLowerCase().includes(needle);
    });
  }, [rows, search, activeFilter]);
  const table = useSortedRowsSafe(coreApi, filtered, COLUMNS, { rememberAs: projectId ? 'science.project.samples.table' : 'science.samples.table', defaultSort: { column: 'updated_at', direction: 'desc' } });

  const writable = choices ? choices.projects : [];
  const canAdd = canWritePage && (projectId ? canWrite && writable.some((p) => p.id === Number(projectId)) : writable.length > 0);

  function startNew() {
    setDraft({ ...EMPTY, project_id: projectId ? String(projectId) : activeFilter && activeFilter !== 'none' && writable.some((p) => String(p.id) === activeFilter) ? activeFilter : '' });
  }
  function edit(s) {
    setDraft({
      id: s.id,
      project_id: s.project ? String(s.project.id) : '',
      project_label: s.project ? projectText(s.project) : '',
      sample_name: s.sample_name || '',
      function: s.function || '',
      source_organism: s.source_organism || '',
      expression_organism: s.expression_organism || '',
      pi_ids: s.pis.map((p) => p.id),
      user_ids: s.users.map((p) => p.id),
      kept_pis: s.pis,
      kept_users: s.users
    });
  }
  function save() {
    setSaving(true);
    setError('');
    const body = {
      project_id: Number(draft.project_id),
      sample_name: draft.sample_name,
      function: draft.function,
      source_organism: draft.source_organism,
      expression_organism: draft.expression_organism,
      pi_ids: draft.pi_ids,
      user_ids: draft.user_ids
    };
    (draft.id ? api.put(`/science/samples/${draft.id}`, body) : api.post('/science/samples', body))
      .then(() => { resetDraft(); load(); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setSaving(false));
  }
  function remove(s) {
    if (!window.confirm(`Delete the sample declaration "${s.sample_name}"? This cannot be undone.`)) return;
    setError('');
    api.delete(`/science/samples/${s.id}`).then(load).catch((err) => setError(errorText(err)));
  }

  return (
    <div>
      {error && <div style={ui.error}>{error}</div>}
      {draft !== null && choices && (
        <SampleForm coreApi={coreApi} draft={draft} setDraft={setDraft} choices={choices} fixedProject={!!projectId} onSave={save} onCancel={resetDraft} saving={saving} />
      )}
      <div style={ui.toolbar}>
        {draft === null && canAdd && <button style={ui.button()} onClick={startNew}>+ New sample declaration</button>}
        <input style={{ ...ui.input, minWidth: '240px' }} placeholder="Search sample, organism, PI, user" value={search} onChange={(e) => setSearch(e.target.value)} />
        {!projectId && (
          <select style={ui.input} value={activeFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="">All projects</option>
            {projectOptions.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        )}
      </div>
      {!projectId && choices && writable.length === 0 && <div style={ui.hint}>You need Write access to a project to declare a sample.</div>}
      {rows === null ? (
        <div style={ui.loading}>Loading...</div>
      ) : table.rows.length === 0 ? (
        <div style={ui.empty}>{rows.length ? 'No sample declaration matches.' : 'No sample declarations yet.'}</div>
      ) : (
        <div style={ui.wrapper}>
          <table style={ui.table}>
            <thead style={ui.thead}><tr>{sortHeaders(coreApi, table, headersFor(!projectId), ui.th)}<th style={ui.th} /></tr></thead>
            <tbody>
              {table.rows.map((s) => (
                <tr key={s.id}>
                  <td style={ui.td}><strong>{s.sample_name}</strong></td>
                  <td style={ui.td}>{s.function}</td>
                  <td style={ui.td}>{s.source_organism}</td>
                  <td style={ui.td}>{s.expression_organism}</td>
                  <td style={ui.td}>{names(s.pis)}</td>
                  <td style={ui.td}>{names(s.users)}</td>
                  {!projectId && <td style={ui.td}>{projectText(s.project)}</td>}
                  <td style={{ ...ui.td, whiteSpace: 'nowrap' }}>{formatDateTime(coreApi, s.updated_at)}</td>
                  <td style={{ ...ui.td, whiteSpace: 'nowrap' }}>
                    {canWritePage && s.can_change && draft === null && <button style={ui.button('secondary')} onClick={() => edit(s)}>Edit</button>}
                    {canWritePage && s.can_change && <button style={{ ...ui.button('danger'), marginLeft: '6px' }} onClick={() => remove(s)}>Delete</button>}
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

export default SamplesPanel;
