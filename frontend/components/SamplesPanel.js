// Sample declarations (ported from the old NUSBF app's "Sample Details"): what a
// sample is, in which project, with its PIs and users. Used twice:
//  - the "Sample declarations" tab: every declaration the user may see, all projects;
//  - a project's "Samples" sub-tab (projectId set): that project's declarations.
// Rules are the server's (backend/services/samples.js); can_change comes from it.
// Search, project filter, sort and an unsaved form are kept per user.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { chip, errorText } from '../lib/ui';
import SampleForm, { KIND_NAMES, emptyDraft, draftFromSample, bodyFromDraft, validDraft, completeDraft } from './SampleForm';
import { usePageAccess, PAGES } from '../lib/access';

const names = (list) => list.map((p) => p.label).join(', ');
const projectText = (p) => (p ? (p.is_personal ? p.title : `${p.number} ${p.title}`) : 'No project (deleted)');

// "Spo (protein) x2, Strand (dna), 3-mer": what it is made of, for the table.
const componentsText = (s) => (s.components.length
  ? `${s.components.map((c) => `${c.name} (${KIND_NAMES[c.kind]}${c.copies > 1 ? ` x${c.copies}` : ''})`).join(', ')}; ${s.total_mers}-mer`
  : '');
const HAZARDS = [['hazard_biological', 'Biological'], ['hazard_chemical', 'Chemical'], ['hazard_radiological', 'Radiological'], ['hazard_none', 'Non-hazardous']];
const hazardsText = (s) => HAZARDS.filter(([k]) => s[k]).map(([, label]) => label).join(', ');

const COLUMNS = {
  sample_name: { type: 'text' },
  function: { type: 'text' },
  source_organism: { type: 'text' },
  expression_organism: { type: 'text' },
  components: { value: (s) => componentsText(s), type: 'text' },
  hazards: { value: (s) => hazardsText(s), type: 'text' },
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
  ['components', 'Components', 'samples.components'],
  ['hazards', 'Hazards', 'samples.hazards'],
  ['pis', 'PIs', 'samples.pis'],
  ['users', 'Users', 'samples.users'],
  ...(withProject ? [['project', 'Project', 'samples.project']] : []),
  ['updated_at', 'Updated']
];

function SamplesPanel({ coreApi, projectId = null, canWrite = true }) {
  const { api } = coreApi;
  const scopeKey = projectId ? `science.project.samples` : 'science.samples';
  const [projectFilter, setProjectFilter] = coreApi.usePageState('science.samples.project', '', (v) => typeof v === 'string');
  const [savedDraft, setDraft, resetDraft] = coreApi.usePageState(projectId ? `science.project:${projectId}.sampleDraft` : 'science.samples.draft', null, validDraft);
  const [viewId, setViewId, resetView] = coreApi.usePageState(projectId ? `science.project:${projectId}.sampleView` : 'science.samples.view', null, (v) => v === null || Number.isInteger(v));
  // A draft saved before the sample had these parts still opens.
  const draft = savedDraft === null ? null : completeDraft(savedDraft);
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

  const inProject = useMemo(
    () => (rows || []).filter((s) => !activeFilter || (s.project ? String(s.project.id) : 'none') === activeFilter),
    [rows, activeFilter]
  );
  const search = coreApi.useSearchedRows(inProject, {
    rememberAs: `${scopeKey}.find`,
    text: (s) => [s.sample_name, s.function, s.source_organism, s.immediate_source_organism, s.expression_organism, componentsText(s), hazardsText(s), s.symmetry, s.buffer, s.scientific_question, names(s.pis), names(s.users), projectText(s.project)].join(' ')
  });
  const table = coreApi.useSortedRows(search.rows, COLUMNS, { rememberAs: projectId ? 'science.project.samples.table' : 'science.samples.table', defaultSort: { column: 'updated_at', direction: 'desc' } });

  // The sample being looked at (read-only); one that has gone is dropped quietly.
  const viewing = viewId !== null && rows ? rows.find((r) => r.id === viewId) || null : null;
  useEffect(() => {
    if (viewId !== null && rows && !rows.some((r) => r.id === viewId)) resetView();
  }, [viewId, rows, resetView]);

  const writable = choices ? choices.projects : [];
  const canAdd = canWritePage && (projectId ? canWrite && writable.some((p) => p.id === Number(projectId)) : writable.length > 0);

  function startNew() {
    setDraft(emptyDraft(projectId ? String(projectId) : activeFilter && activeFilter !== 'none' && writable.some((p) => String(p.id) === activeFilter) ? activeFilter : ''));
  }
  const edit = (s) => setDraft(draftFromSample(s, projectText));
  function save() {
    setSaving(true);
    setError('');
    const body = bodyFromDraft(draft);
    (draft.id ? api.put(`/science/samples/${draft.id}`, body) : api.post('/science/samples', body))
      .then(() => { resetDraft(); load(); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setSaving(false));
  }
  function remove(s) {
    if (!window.confirm(`Delete the sample "${s.sample_name}"? This cannot be undone.`)) return;
    setError('');
    api.delete(`/science/samples/${s.id}`).then(load).catch((err) => setError(errorText(err)));
  }

  return (
    <div>
      {error && draft === null && <div className="mff-error">{error}</div>}
      {draft !== null && choices && (
        <SampleForm coreApi={coreApi} draft={draft} setDraft={setDraft} choices={choices} fixedProject={!!projectId} onSave={save} onCancel={resetDraft} saving={saving} error={error} />
      )}
      {draft === null && viewing && choices && (
        <SampleForm coreApi={coreApi} draft={draftFromSample(viewing, projectText)} setDraft={() => {}} choices={choices} fixedProject={!!projectId} onCancel={resetView} readOnly />
      )}
      <div className="mff-toolbar">
        {canAdd && <button className="mff-btn mff-btn-primary" onClick={startNew}>+ New sample</button>}
        <coreApi.ui.SearchBox search={search} placeholder="Search sample, organism, PI, user" />
        {!projectId && (
          <select className="mff-input" value={activeFilter} onChange={(e) => setProjectFilter(e.target.value)}>
            <option value="">All projects</option>
            {projectOptions.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
          </select>
        )}
      </div>
      {!projectId && choices && writable.length === 0 && <div className="mff-hint">You need Write access to a project to declare a sample.</div>}
      {rows === null ? (
        <div className="mff-loading">Loading...</div>
      ) : table.rows.length === 0 ? (
        <div className="mff-empty">{rows.length ? 'No sample matches.' : 'No samples yet.'}</div>
      ) : (
        <div className="mff-table-wrap">
          <table className="mff-table">
            <thead><tr>{headersFor(!projectId).map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}<th /></tr></thead>
            <tbody>
              {table.rows.map((s) => (
                <tr key={s.id}>
                  <td><button className="mff-btn mff-btn-link" onClick={() => setViewId(s.id)}>{s.sample_name}</button></td>
                  <td>{s.function}</td>
                  <td>{s.source_organism}</td>
                  <td>{s.expression_organism}</td>
                  <td>{componentsText(s)}</td>
                  <td>{HAZARDS.filter(([k]) => s[k]).map(([k, label]) => <span key={k} className={chip(k === 'hazard_none' ? 'ok' : 'warn')}>{label}</span>)}</td>
                  <td>{names(s.pis)}</td>
                  <td>{names(s.users)}</td>
                  {!projectId && <td>{projectText(s.project)}</td>}
                  <td style={{ whiteSpace: 'nowrap' }}>{coreApi.dates.formatDateTime(s.updated_at, '')}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {canWritePage && s.can_change && <button className="mff-btn mff-btn-small" onClick={() => edit(s)}>Edit</button>}
                    {canWritePage && s.can_change && <button className="mff-btn mff-btn-danger mff-btn-small" style={{ marginLeft: '6px' }} onClick={() => remove(s)}>Delete</button>}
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
