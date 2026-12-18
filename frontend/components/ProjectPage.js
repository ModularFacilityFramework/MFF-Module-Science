// One project: overview (with delete), the items other modules registered, linked
// materials, sharing, and its history (owner, administrators and developers).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import SharingPanel from './SharingPanel';
import HistoryPanel from './HistoryPanel';
import DeletePanel from './DeletePanel';
import ProjectMaterialsPanel from './ProjectMaterialsPanel';
import SamplesPanel from './SamplesPanel';
import { chip, ACCESS_COLORS, ACCESS_LABELS, errorText } from '../lib/ui';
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
    <tr className={blocked ? 'mff-row-off' : undefined} title={blocked ? `No access to ${item.module_id}` : undefined}>
      <td>{item.module_id}</td>
      <td>{item.item_type}</td>
      <td>
        {/* An in-app path: the router adds the base path of a sub-path install, a plain <a> would not. */}
        {!blocked && item.link ? <Link to={item.link}>{item.title}</Link> : item.title}
        {blocked && <div className="mff-meta">No access to {item.module_id}</div>}
      </td>
      <td>{item.status || ''}</td>
      <td>{item.created_by_label}</td>
      <td>{coreApi.dates.formatDateTime(item.updated_at, '')}</td>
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
  const [search, setSearch] = coreApi.usePageState('science.project.itemsSearch', '', (v) => typeof v === 'string');
  const needle = search.trim().toLowerCase();
  const shown = project.items.filter((i) => !needle || `${i.module_id} ${i.item_type} ${i.title} ${i.status || ''} ${i.created_by_label}`.toLowerCase().includes(needle));
  const table = coreApi.useSortedRows(shown, ITEM_COLUMNS, { rememberAs: 'science.project.items', defaultSort: { column: 'updated_at', direction: 'desc' } });
  const ownOnly = project.items_own_only && <div className="mff-hint">In the Project template you see only the items you made.</div>;
  if (!project.items.length) {
    return <div>{ownOnly}<div className="mff-empty">Nothing has been run or recorded in this project yet. Other modules add their jobs here.</div></div>;
  }
  return (
    <div>
      {ownOnly}
      <div className="mff-toolbar">
        <input className="mff-input" style={{ minWidth: '240px' }} placeholder="Search module, type, title or person" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {shown.length === 0 && <div className="mff-empty">No item matches.</div>}
      {shown.length > 0 && <div className="mff-table-wrap">
        <table className="mff-table">
          <thead><tr>{ITEM_HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}</tr></thead>
          <tbody>{table.rows.map((i) => <ItemRow key={i.id} coreApi={coreApi} item={i} />)}</tbody>
        </table>
      </div>}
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
      {error && draft === null && <div className="mff-error">{error}</div>}
      <div>
        <div className="mff-box-title" style={{ margin: '0 0 6px' }}>{project.title}</div>
        <div style={{ whiteSpace: 'pre-wrap', marginBottom: '10px' }}>{project.description || <span className="mff-muted" style={{ fontStyle: 'italic' }}>No description.</span>}</div>
        {project.can_manage && <button className="mff-btn mff-btn-primary" onClick={() => setDraft({ title: project.title, description: project.description || '' })}>Edit</button>}
        {project.can_manage && !project.is_personal && (
          <button className="mff-btn" style={{ marginLeft: '6px' }} disabled={saving} onClick={() => save({ archived: !project.archived })}>
            {project.archived ? 'Restore from archive' : 'Archive'}
          </button>
        )}
        {project.can_mark_personal && (
          <button className="mff-btn" style={{ marginLeft: '6px' }} disabled={saving} onClick={markAll}>Make this my ALL place</button>
        )}
        {project.is_personal && <div className="mff-hint" style={{ display: 'block', marginTop: '10px' }}>This is an ALL place: it is for its owner only, and cannot be shared, handed over, archived or deleted.</div>}
      </div>
      {draft !== null && (
        <coreApi.ui.Dialog
          title="Edit project"
          onClose={resetDraft}
          width={640}
          actions={(
            <>
              <button className="mff-btn mff-btn-primary" disabled={saving || !draft.title.trim()} onClick={() => save({ title: draft.title, description: draft.description }, resetDraft)}>{saving ? 'Saving...' : 'Save'}</button>
              <button className="mff-btn" onClick={resetDraft}>Cancel</button>
            </>
          )}
        >
          <label className="mff-label">Title</label>
          <input className="mff-input mff-input-block" maxLength={255} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          <label className="mff-label">Description</label>
          <textarea className="mff-input" rows={5} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          {error && <div className="mff-error">{error}</div>}
        </coreApi.ui.Dialog>
      )}
      <table className="mff-table" style={{ marginTop: '12px', maxWidth: '640px' }}>
        <tbody>
          {[
            ...(project.is_personal ? [] : [['Number', project.number]]),
            ['Owner', project.owner.label],
            ['Folder', project.folder_path || 'Not set (the administrator has not configured a data folder)'],
            ['Created', coreApi.dates.formatDateTime(project.created_at, '')]
          ].map(([k, v]) => (
            <tr key={k}><td style={{ color: 'var(--ink-muted)', width: '120px' }}>{k === 'Folder' ? <coreApi.ui.HelpTip module="science" tab="science" tipKey="project.folder">{k}</coreApi.ui.HelpTip> : k === 'Number' ? <coreApi.ui.HelpTip module="science" tab="science" tipKey="project_number">{k}</coreApi.ui.HelpTip> : k}</td><td>{v}</td></tr>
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

  if (error) return <div><button className="mff-btn mff-btn-link" onClick={onBack}>&larr; Projects</button><div className="mff-error">{error}</div></div>;
  if (!project) return <div className="mff-loading">Loading...</div>;
  const shownProject = pageWrite ? project : readOnly(project);

  return (
    <div>
      <div style={{ marginBottom: '8px' }}>
        <button className="mff-btn mff-btn-link" onClick={onBack}>&larr; Projects</button>
        <div className="mff-box-title">
          {project.is_personal ? project.title : <>{project.number} &middot; {project.title}</>}
          <span className={chip(ACCESS_COLORS[project.access])} style={{ marginLeft: '10px' }}>{ACCESS_LABELS[project.access]}</span>
          {project.archived && <span className={chip('muted')}>archived</span>}
        </div>
        {!shownProject.can_write && <div className="mff-hint">{shownProject.page_read_only ? 'You have read-only access to Projects.' : 'You can view this project but not add to it.'}</div>}
      </div>
      <div className="mff-tabs mff-subtabs" role="tablist" style={{ marginBottom: '10px' }}>
        {tabs.map(([key, label]) => <button key={key} type="button" className="mff-tab" role="tab" aria-selected={shown === key} onClick={() => setTab(key)}>{label}</button>)}
        <span className="mff-spacer" />
        <div style={{ alignSelf: 'center', padding: '0 8px' }}><coreApi.ui.HelpIcon module="science" page="science" anchor={HELP_ANCHOR[shown]} label={(tabs.find(([key]) => key === shown) || [])[1]} /></div>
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
