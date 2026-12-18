// The Projects tab: the list of projects the user can reach, and the project page.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ProjectPage from './ProjectPage';
import ShareChooser, { validShares } from './ShareChooser';
import { ui, ACCESS_COLORS, ACCESS_LABELS, errorText } from '../lib/ui';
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
      <div style={ui.toolbar}>
        <select style={ui.input} value={scope} onChange={(e) => setScope(e.target.value)}>
          {SCOPES.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <input style={{ ...ui.input, minWidth: '220px' }} placeholder="Search number, title or owner" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label style={ui.meta}><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Show archived <coreApi.ui.HelpTip module="science" tab="science" tipKey="projects.show_archived" /></label>
        <span style={{ flex: 1 }} />
        {canCreate && draft === null && <button style={ui.button()} onClick={() => setDraft({ title: '', description: '', shares: [] })}>+ New project</button>}
      </div>

      {canCreate && draft !== null && (
        <div style={{ ...ui.wrapper, padding: '12px', marginBottom: '16px', overflow: 'visible' }}>
          <strong style={{ fontSize: '13px' }}>New project</strong>
          <label style={ui.label}>Title <coreApi.ui.HelpTip module="science" tab="science" tipKey="projects.title" /></label>
          <input style={{ ...ui.input, width: '100%', boxSizing: 'border-box' }} value={draft.title} maxLength={255} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <label style={ui.label}>Description (optional) <coreApi.ui.HelpTip module="science" tab="science" tipKey="projects.description" /></label>
          <textarea style={ui.textarea} rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          <ShareChooser coreApi={coreApi} ownerId={myId} shares={draft.shares || []} onChange={(shares) => setDraft({ ...draft, shares })} />
          <div style={{ marginTop: '10px' }}>
            <button style={ui.button()} disabled={saving || !draft.title.trim()} onClick={create}>{saving ? 'Creating...' : 'Create'}</button>
            <button style={{ ...ui.button('secondary'), marginLeft: '6px' }} onClick={resetDraft}>Cancel</button>
          </div>
        </div>
      )}

      {error && <div style={ui.error}>{error}</div>}
      {projects === null ? (
        <div style={ui.loading}>Loading...</div>
      ) : filtered.length === 0 ? (
        <div style={ui.empty}>No projects to show.</div>
      ) : (
        <div style={ui.wrapper}>
          <table style={ui.table}>
            <thead style={ui.thead}>
              <tr>{HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label} style={ui.th}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}</tr>
            </thead>
            <tbody>
              {table.rows.map((p) => (
                <tr key={p.id} style={p.archived ? ui.greyedRow : undefined}>
                  <td style={ui.td}>{p.is_personal ? '' : p.number}</td>
                  <td style={ui.td}><button style={ui.linkButton} onClick={() => onOpen(p.id)}>{p.title}</button>{p.archived && <span style={ui.chip('muted')}>archived</span>}</td>
                  <td style={ui.td}>{p.owner_label}</td>
                  <td style={ui.td}>{p.item_count}</td>
                  <td style={ui.td}>{coreApi.dates.formatDateTime(p.updated_at, '')}</td>
                  <td style={ui.td}><span style={ui.chip(ACCESS_COLORS[p.access])}>{ACCESS_LABELS[p.access]}</span></td>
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
