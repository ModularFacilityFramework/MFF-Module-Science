// One project: overview (with delete), the items other modules registered, linked
// materials, sharing, and its history (owner, administrators and developers).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import SharingPanel from './SharingPanel';
import HistoryPanel from './HistoryPanel';
import DeletePanel from './DeletePanel';
import ProjectMaterialsPanel from './ProjectMaterialsPanel';
import SamplesPanel from './SamplesPanel';
import { ui, ACCESS_COLORS, ACCESS_LABELS, errorText } from '../lib/ui';
import { projectsChanged } from '../lib/projectsChanged';
import { usePageAccess, PAGES } from '../lib/access';

const SUBTABS = [
  ['overview', 'Overview'],
  ['items', 'Items'],
  ['materials', 'Proteins, complexes & ligands'],
  ['samples', 'Samples'],
  ['sharing', 'Sharing'],
  ['history', 'History']
];
// The section of the help page (docs/help/science/science.md) for each sub-tab.
// Read-only on core's Projects page: the project as seen, with every change switched off.
// History stays visible to those who manage the project: it is reading.
const readOnly = (p) => ({ ...p, can_write: false, can_manage: false, can_delete: false, can_mark_personal: false, page_read_only: true });

const HELP_ANCHOR = { overview: 'overview', items: 'items', materials: 'project-materials', samples: 'project-samples', sharing: 'sharing', history: 'history' };

// One registered item. A module the viewer can't use is listed greyed out and can't be opened.
function ItemRow({ coreApi, item }) {
  const access = coreApi.useModuleAccess(item.module_id);
  const blocked = !access.loading && !access.visible;
  return (
    <tr style={blocked ? ui.greyedRow : undefined} title={blocked ? `No access to ${item.module_id}` : undefined}>
      <td style={ui.td}>{item.module_id}</td>
      <td style={ui.td}>{item.item_type}</td>
      <td style={ui.td}>
        {/* An in-app path: the router adds the base path of a sub-path install, a plain <a> would not. */}
        {!blocked && item.link ? <Link to={item.link}>{item.title}</Link> : item.title}
        {blocked && <div style={ui.meta}>No access to {item.module_id}</div>}
      </td>
      <td style={ui.td}>{item.status || ''}</td>
      <td style={ui.td}>{item.created_by_label}</td>
      <td style={ui.td}>{coreApi.dates.formatDateTime(item.updated_at, '')}</td>
    </tr>
  );
}

const ITEM_HEADERS = [['module_id', 'Module'], ['item_type', 'Type'], ['title', 'Title'], ['status', 'Status', 'items.status'], ['created_by_label', 'Created by'], ['updated_at', 'Updated']];
const ITEM_COLUMNS = {
  module_id: { type: 'text' },
  item_type: { type: 'text' },
  title: { type: 'text' },
  status: { type: 'text' },
  created_by_label: { type: 'text' },
  updated_at: { type: 'date' }
};

function ItemsPanel({ coreApi, project }) {
  const table = coreApi.useSortedRows(project.items, ITEM_COLUMNS, { rememberAs: 'science.project.items', defaultSort: { column: 'updated_at', direction: 'desc' } });
  const ownOnly = project.items_own_only && <div style={ui.hint}>In the Project template you see only the items you made.</div>;
  if (!project.items.length) {
    return <div>{ownOnly}<div style={ui.empty}>Nothing has been run or recorded in this project yet. Other modules add their jobs here.</div></div>;
  }
  return (
    <div>
      {ownOnly}
      <div style={ui.wrapper}>
        <table style={ui.table}>
          <thead style={ui.thead}><tr>{ITEM_HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label} style={ui.th}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}</tr></thead>
          <tbody>{table.rows.map((i) => <ItemRow key={i.id} coreApi={coreApi} item={i} />)}</tbody>
        </table>
      </div>
    </div>
  );
}

function OverviewPanel({ coreApi, project, reload, onDeleted }) {
  const { api } = coreApi;
  const [draft, setDraft, resetDraft] = coreApi.usePageState(`science.project:${project.id}.editDraft`, null,
    (d) => d === null || (d && typeof d.title === 'string' && typeof d.description === 'string'));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  function markAll() {
    setSaving(true);
    setError('');
    api.post(`/science/projects/${project.id}/personal`)
      .then(() => { projectsChanged(coreApi); reload(); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setSaving(false));
  }

  function save(body, done) {
    setSaving(true);
    setError('');
    api.put(`/science/projects/${project.id}`, body)
      .then(() => { if (done) done(); projectsChanged(coreApi); reload(); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setSaving(false));
  }

  return (
    <div>
      {error && <div style={ui.error}>{error}</div>}
      {draft === null ? (
        <div>
          <div style={{ ...ui.title, margin: '0 0 6px' }}>{project.title}</div>
          <div style={{ ...ui.text, whiteSpace: 'pre-wrap', marginBottom: '10px' }}>{project.description || <span style={{ ...ui.mutedText, fontStyle: 'italic' }}>No description.</span>}</div>
          {project.can_manage && <button style={ui.button()} onClick={() => setDraft({ title: project.title, description: project.description || '' })}>Edit</button>}
          {project.can_manage && !project.is_personal && (
            <button style={{ ...ui.button('secondary'), marginLeft: '6px' }} disabled={saving} onClick={() => save({ archived: !project.archived })}>
              {project.archived ? 'Restore from archive' : 'Archive'}
            </button>
          )}
          {project.can_mark_personal && (
            <button style={{ ...ui.button('secondary'), marginLeft: '6px' }} disabled={saving} onClick={markAll}>Make this my ALL place</button>
          )}
          {project.is_personal && <div style={{ ...ui.hint, display: 'block', marginTop: '10px' }}>This is an ALL place: it is for its owner only, and cannot be shared, handed over, archived or deleted.</div>}
        </div>
      ) : (
        <div>
          <label style={ui.label}>Title</label>
          <input style={{ ...ui.input, width: '100%', boxSizing: 'border-box' }} maxLength={255} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <label style={ui.label}>Description</label>
          <textarea style={ui.textarea} rows={5} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          <div style={{ marginTop: '10px' }}>
            <button style={ui.button()} disabled={saving || !draft.title.trim()} onClick={() => save({ title: draft.title, description: draft.description }, resetDraft)}>{saving ? 'Saving...' : 'Save'}</button>
            <button style={{ ...ui.button('secondary'), marginLeft: '6px' }} onClick={resetDraft}>Cancel</button>
          </div>
        </div>
      )}
      <table style={{ ...ui.table, marginTop: '12px', maxWidth: '640px' }}>
        <tbody>
          {[
            ...(project.is_personal ? [] : [['Number', project.number]]),
            ['Owner', project.owner.label],
            ['Folder', project.folder_path || 'Not set (the administrator has not configured a data folder)'],
            ['Created', coreApi.dates.formatDateTime(project.created_at, '')]
          ].map(([k, v]) => (
            <tr key={k}><td style={{ ...ui.td, color: 'var(--ink-muted)', width: '120px' }}>{k === 'Folder' ? <coreApi.ui.HelpTip module="science" tab="science" tipKey="project.folder">{k}</coreApi.ui.HelpTip> : k === 'Number' ? <coreApi.ui.HelpTip module="science" tab="science" tipKey="project_number">{k}</coreApi.ui.HelpTip> : k}</td><td style={ui.td}>{v}</td></tr>
          ))}
        </tbody>
      </table>
      {project.can_delete && <DeletePanel coreApi={coreApi} project={project} onDeleted={onDeleted} />}
    </div>
  );
}

function ProjectPage({ coreApi, projectId, onBack }) {
  const { api } = coreApi;
  const [project, setProject] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = coreApi.usePageState('science.project.tab', 'overview', SUBTABS.map((t) => t[0]));
  const pageWrite = usePageAccess(coreApi).canWrite(PAGES.projects);

  // The parent passes a fresh onBack every render; keep it in a ref so it never retriggers the load.
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  const load = useCallback(() => (
    api.get(`/science/projects/${projectId}`)
      .then((res) => { setProject(res.data); setError(''); })
      .catch((err) => {
        // Deleted, or the user lost access: forget the saved selection and show the list again.
        if (err && err.response && err.response.status === 404) onBackRef.current();
        else setError(errorText(err));
      })
  ), [api, projectId]);
  useEffect(() => { load(); }, [load]);

  // The History tab is for those who manage the project; a saved choice falls back quietly.
  const tabs = SUBTABS.filter(([key]) => key !== 'history' || (project && project.can_manage));
  const shown = tabs.some(([key]) => key === tab) ? tab : 'overview';
  const deleted = () => { projectsChanged(coreApi); onBackRef.current(); };

  if (error) return <div><button style={ui.linkButton} onClick={onBack}>&larr; Projects</button><div style={ui.error}>{error}</div></div>;
  if (!project) return <div style={ui.loading}>Loading...</div>;
  const shownProject = pageWrite ? project : readOnly(project);

  return (
    <div>
      <div style={{ marginBottom: '8px' }}>
        <button style={ui.linkButton} onClick={onBack}>&larr; Projects</button>
        <div style={ui.title}>
          {project.is_personal ? project.title : <>{project.number} &middot; {project.title}</>}
          <span style={{ ...ui.chip(ACCESS_COLORS[project.access]), marginLeft: '10px' }}>{ACCESS_LABELS[project.access]}</span>
          {project.archived && <span style={ui.chip('muted')}>archived</span>}
        </div>
        {!shownProject.can_write && <div style={ui.hint}>{shownProject.page_read_only ? 'You have read-only access to Projects.' : 'You can view this project but not add to it.'}</div>}
      </div>
      <div style={{ ...ui.tabBar, marginBottom: '10px' }}>
        {tabs.map(([key, label]) => <div key={key} style={ui.tab(shown === key)} onClick={() => setTab(key)}>{label}</div>)}
        <div style={{ marginLeft: 'auto', alignSelf: 'center', padding: '0 8px' }}><coreApi.ui.HelpIcon module="science" page="science" anchor={HELP_ANCHOR[shown]} label={(tabs.find(([key]) => key === shown) || [])[1]} /></div>
      </div>
      {shown === 'overview' && <OverviewPanel coreApi={coreApi} project={shownProject} reload={load} onDeleted={deleted} />}
      {shown === 'items' && <ItemsPanel coreApi={coreApi} project={shownProject} />}
      {shown === 'materials' && <ProjectMaterialsPanel coreApi={coreApi} project={shownProject} reload={load} />}
      {shown === 'samples' && <SamplesPanel coreApi={coreApi} projectId={project.id} canWrite={project.can_write && !project.archived && !project.is_template} />}
      {shown === 'sharing' && <SharingPanel coreApi={coreApi} project={shownProject} reload={load} />}
      {shown === 'history' && <HistoryPanel coreApi={coreApi} project={shownProject} />}
    </div>
  );
}

export default ProjectPage;
