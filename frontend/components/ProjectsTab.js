// The Projects tab: the list of projects the user can reach, and the project page.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ProjectPage from './ProjectPage';
import ShareChooser, { validShares } from './ShareChooser';
import { chip, ACCESS_COLORS, ACCESS_LABELS, errorText } from '../lib/ui';
import { projectsChanged } from '../lib/projectsChanged';
import { usePageAccess, PAGES } from '../lib/access';

const SCOPES = [
  ['all', 'All I can see'],
  ['mine', 'My projects'],
  ['shared', 'Shared with me']
];
const HEADERS = [['number', 'Number', 'project_number'], ['title', 'Title'], ['owner_label', 'Owner'], ['item_count', 'Items', 'projects.items'], ['updated_at', 'Updated'], ['access', 'Your access', 'projects.your_access']];
const COLUMNS = {
  number: { value: (p) => (p.is_personal ? '' : p.number), type: 'text' },
  title: { type: 'text' },
  owner_label: { type: 'text' },
  item_count: { type: 'number' },
  updated_at: { type: 'date' },
  access: { value: (p) => ACCESS_LABELS[p.access], type: 'text' }
};
// A saved draft from before sharing at creation has no shares: it is still valid (none chosen).
const validDraft = (d) => d === null || (d && typeof d === 'object' && typeof d.title === 'string' && typeof d.description === 'string' &&
  (d.shares === undefined || validShares(d.shares)));

function ProjectList({ coreApi, onOpen, canCreate, refresh }) {
  const { api, useAuth } = coreApi;
  const { userData } = useAuth();
  const myId = userData && userData.user ? userData.user.id : null;
  const [scope, setScope] = coreApi.usePageState('science.projects.scope', 'all', SCOPES.map((s) => s[0]));
  const [search, setSearch] = coreApi.usePageState('science.projects.search', '', (v) => typeof v === 'string');
  const [archived, setArchived] = coreApi.usePageState('science.projects.archived', false, (v) => typeof v === 'boolean');
  const [draft, setDraft, resetDraft] = coreApi.usePageState('science.projects.draft', null, validDraft);
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError('');
    api.get('/science/projects', { params: { scope, archived: archived ? 1 : 0 } })
      .then((res) => setProjects(res.data))
      .catch((err) => { setError(errorText(err)); setProjects([]); });
  }, [api, scope, archived]);
  useEffect(load, [load]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (projects || []).filter((p) => !needle || `${p.is_personal ? '' : p.number} ${p.title} ${p.owner_label}`.toLowerCase().includes(needle));
  }, [projects, search]);
  const table = coreApi.useSortedRows(filtered, COLUMNS, { rememberAs: 'science.projects.table', defaultSort: { column: 'updated_at', direction: 'desc' } });

  function create() {
    setSaving(true);
    setError('');
    const shares = (draft.shares || []).map(({ member_type, member_id, access }) => ({ member_type, member_id, access }));
    api.post('/science/projects', { title: draft.title, description: draft.description, shares })
      .then((res) => { resetDraft(); projectsChanged(coreApi); if (refresh) refresh(); onOpen(res.data.id); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setSaving(false));
  }

  return (
    <div>
      <div className="mff-toolbar">
        <select className="mff-input" value={scope} onChange={(e) => setScope(e.target.value)}>
          {SCOPES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <input className="mff-input" style={{ minWidth: '220px' }} placeholder="Search number, title or owner" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="mff-meta"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Show archived <coreApi.ui.HelpTip module="science" tab="science" tipKey="projects.show_archived" /></label>
        <span style={{ flex: 1 }} />
        {canCreate && draft === null && <button className="mff-btn mff-btn-primary mff-btn-small" onClick={() => setDraft({ title: '', description: '', shares: [] })}>+ New project</button>}
      </div>

      {canCreate && draft !== null && (
        <div className="mff-box" style={{ marginBottom: '16px' }}>
          <strong style={{ fontSize: '13px' }}>New project</strong>
          <label className="mff-label">Title <coreApi.ui.HelpTip module="science" tab="science" tipKey="projects.title" /></label>
          <input className="mff-input mff-input-block" value={draft.title} maxLength={255} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <label className="mff-label">Description (optional) <coreApi.ui.HelpTip module="science" tab="science" tipKey="projects.description" /></label>
          <textarea className="mff-input" rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          <ShareChooser coreApi={coreApi} ownerId={myId} shares={draft.shares || []} onChange={(shares) => setDraft({ ...draft, shares })} />
          <div style={{ marginTop: '10px' }}>
            <button className="mff-btn mff-btn-primary mff-btn-small" disabled={saving || !draft.title.trim()} onClick={create}>{saving ? 'Creating...' : 'Create'}</button>
            <button className="mff-btn mff-btn-small" style={{ marginLeft: '6px' }} onClick={resetDraft}>Cancel</button>
          </div>
        </div>
      )}

      {error && <div className="mff-error">{error}</div>}
      {projects === null ? (
        <div className="mff-loading">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="mff-empty">No projects to show.</div>
      ) : (
        <div className="mff-table-wrap">
          <table className="mff-table">
            <thead>
              <tr>{HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}</tr>
            </thead>
            <tbody>
              {table.rows.map((p) => (
                <tr key={p.id} className={p.archived ? 'mff-row-off' : undefined}>
                  <td>{p.is_personal ? '' : p.number}</td>
                  <td><button className="mff-btn mff-btn-link" onClick={() => onOpen(p.id)}>{p.title}</button>{p.archived && <span className={chip('muted')}>archived</span>}</td>
                  <td>{p.owner_label}</td>
                  <td>{p.item_count}</td>
                  <td>{coreApi.dates.formatDateTime(p.updated_at, '')}</td>
                  <td><span className={chip(ACCESS_COLORS[p.access])}>{ACCESS_LABELS[p.access]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// info is GET /science/status: someone with no project yet asks for one instead of creating it.
function ProjectsTab({ coreApi, info, refresh }) {
  const canWritePage = usePageAccess(coreApi).canWrite(PAGES.projects);
  // The open project survives leaving the tab and a reload. If it was deleted or
  // the user lost access, ProjectPage reports it missing and we fall back to the list.
  const [selected, setSelected] = coreApi.usePageState('science.projects.selected', null, (v) => v === null || Number.isInteger(v));
  if (selected !== null) {
    return <ProjectPage key={selected} coreApi={coreApi} projectId={selected} onBack={() => setSelected(null)} />;
  }
  return <ProjectList coreApi={coreApi} onOpen={setSelected} canCreate={canWritePage && !!(info && info.can_create)} refresh={refresh} />;
}

export default ProjectsTab;
