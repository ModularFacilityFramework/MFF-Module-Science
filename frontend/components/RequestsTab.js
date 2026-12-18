// "Request a project": the form and the person's own requests, and for approvers
// the requests to decide. Core's page levels say who sees and changes what here
// ("requests", "project_approvals"); the backend checks every call.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { chip, errorText } from '../lib/ui';
import { projectsChanged } from '../lib/projectsChanged';
import { usePageAccess, PAGES } from '../lib/access';

const STATUS_LABELS = { pending: 'Waiting', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };
const STATUS_COLORS = { pending: 'warn', approved: 'ok', declined: 'danger', cancelled: 'muted' };
const FILTERS = [['pending', 'Waiting'], ['approved', 'Approved'], ['declined', 'Declined'], ['cancelled', 'Cancelled'], ['all', 'All']];
const EMPTY_DRAFT = { title: '', description: '', group_id: null, pi_user_id: null };
const validDraft = (d) => !!d && typeof d === 'object' && typeof d.title === 'string' && typeof d.description === 'string';
const validNotes = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => typeof x === 'string');


const status = (r) => <span className={chip(STATUS_COLORS[r.status])}>{STATUS_LABELS[r.status]}</span>;

const COLUMNS = {
  requester_label: { type: 'text' },
  title: { type: 'text' },
  group_label: { type: 'text' },
  pi_label: { type: 'text' },
  created_at: { type: 'date' },
  status: { value: (r) => STATUS_LABELS[r.status], type: 'text' }
};
const MINE_HEADERS = [['title', 'Request'], ['group_label', 'Group', 'requests.group'], ['pi_label', 'PI', 'requests.pi'], ['created_at', 'Asked'], ['status', 'Status', 'requests.status']];
const REVIEW_HEADERS = [['requester_label', 'Asked by'], ...MINE_HEADERS];

function Title({ r }) {
  return (
    <td style={{ maxWidth: '360px' }}>
      <strong>{r.title}</strong>
      <div className="mff-meta" style={{ whiteSpace: 'pre-wrap' }}>{r.description}</div>
    </td>
  );
}

function Decision({ coreApi, r }) {
  if (r.status !== 'approved' && r.status !== 'declined') return null;
  return (
    <div className="mff-meta">
      {r.decided_by_label ? `by ${r.decided_by_label}` : ''}{r.decided_at ? `, ${coreApi.dates.formatDateTime(r.decided_at, '')}` : ''}
      {r.decision_note && <div style={{ whiteSpace: 'pre-wrap' }}>{r.decision_note}</div>}
    </div>
  );
}

function RequestForm({ coreApi, onSent, onClose }) {
  const { api } = coreApi;
  const [draft, setDraft, resetDraft] = coreApi.usePageState('science.requests.draft', EMPTY_DRAFT, validDraft);
  const [options, setOptions] = useState({ groups: [], pis: [] });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { GroupPicker, UserPicker } = coreApi.ui;
  // The PIs, as the server lists them (core's picker does not know who is one).
  const piIds = new Set(options.pis.map((p) => p.id));

  useEffect(() => {
    api.get('/science/request-options').then((res) => setOptions(res.data)).catch((err) => setError(errorText(err)));
  }, [api]);

  const set = (field, value) => setDraft({ ...draft, [field]: value });
  const cancel = () => { resetDraft(); onClose(); };
  function send() {
    setBusy(true);
    setError('');
    api.post('/science/requests', draft)
      .then(() => { resetDraft(); onClose(); onSent(); })
      .catch((err) => setError(errorText(err)))
      .finally(() => setBusy(false));
  }

  return (
    <coreApi.ui.Dialog
      title="Request a project"
      onClose={cancel}
      width={640}
      actions={(
        <>
          <button className="mff-btn mff-btn-primary" disabled={busy || !draft.title.trim() || !draft.description.trim()} onClick={send}>{busy ? 'Sending...' : 'Send request'}</button>
          <button className="mff-btn" onClick={cancel}>Cancel</button>
        </>
      )}
    >
      <label className="mff-label">Title <coreApi.ui.HelpTip module="science" tab="science" tipKey="requests.title" /></label>
      <input className="mff-input mff-input-block" maxLength={255} value={draft.title} onChange={(e) => set('title', e.target.value)} />
      <label className="mff-label">What is it for? (a few lines) <coreApi.ui.HelpTip module="science" tab="science" tipKey="requests.purpose" /></label>
      <textarea className="mff-input" rows={4} maxLength={2000} value={draft.description} onChange={(e) => set('description', e.target.value)} />
      {/* Core's pickers draw their own labels; mayOffer keeps the PI picker to PIs. */}
      <div style={{ marginTop: '8px' }}><GroupPicker value={draft.group_id} onChange={(id) => set('group_id', id)} /></div>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '6px', marginTop: '8px' }}>
        <UserPicker mode="single" label="PI (optional)" value={draft.pi_user_id || null} onChange={(id) => set('pi_user_id', id)}
          includeNoLogin mayOffer={(user) => piIds.has(Number(user.id))} />
        <coreApi.ui.HelpTip module="science" tab="science" tipKey="requests.pi" />
      </div>
      {error && <div className="mff-error">{error}</div>}
    </coreApi.ui.Dialog>
  );
}

function MyRequests({ coreApi, rows, onCancel, busy, canChange }) {
  const table = coreApi.useSortedRows(rows, COLUMNS, { rememberAs: 'science.requests.mine', defaultSort: { column: 'created_at', direction: 'desc' } });
  return (
    <div className="mff-table-wrap">
      <table className="mff-table">
        <thead><tr>{MINE_HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}<th /></tr></thead>
        <tbody>
          {table.rows.map((r) => (
            <tr key={r.id}>
              <Title r={r} />
              <td>{r.group_label || ''}</td>
              <td>{r.pi_label || ''}</td>
              <td>{coreApi.dates.formatDateTime(r.created_at, '')}</td>
              <td>{status(r)}{r.unseen && <span className={chip('info')}>new</span>}<Decision coreApi={coreApi} r={r} /></td>
              <td>{canChange && r.status === 'pending' && <button className="mff-btn mff-btn-small" disabled={busy} onClick={() => onCancel(r)}>Cancel request</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReviewPanel({ coreApi, onDecided, canDecide }) {
  const { api } = coreApi;
  const [filter, setFilter] = coreApi.usePageState('science.requests.filter', 'pending', FILTERS.map((f) => f[0]));
  const [notes, setNotes] = coreApi.usePageState('science.requests.notes', {}, validNotes);
  const [search, setSearch] = coreApi.usePageState('science.requests.search', '', (v) => typeof v === 'string');
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const needle = search.trim().toLowerCase();
  const shown = (rows || []).filter((r) => !needle || `${r.requester_label} ${r.title} ${r.description} ${r.group_label || ''} ${r.pi_label || ''}`.toLowerCase().includes(needle));
  const table = coreApi.useSortedRows(shown, COLUMNS, { rememberAs: 'science.requests.review', defaultSort: { column: 'created_at', direction: 'asc' } });

  const load = useCallback(() => {
    api.get('/science/approvals', { params: { status: filter } })
      .then((res) => setRows(res.data.requests))
      .catch((err) => { setError(errorText(err)); setRows([]); });
  }, [api, filter]);
  useEffect(load, [load]);

  function decide(r, action) {
    setBusy(true);
    setError('');
    api.post(`/science/approvals/${r.id}/${action}`, { note: notes[r.id] || '' })
      .then(() => {
        const rest = { ...notes };
        delete rest[r.id];
        setNotes(rest);
        onDecided();
      })
      .catch((err) => setError(errorText(err)))
      .finally(() => { setBusy(false); load(); });
  }

  return (
    <div style={{ marginBottom: '16px' }}>
      <div className="mff-toolbar">
        <strong style={{ fontSize: '13px' }}>Requests to decide</strong>
        <select className="mff-input" value={filter} onChange={(e) => setFilter(e.target.value)}>
          {FILTERS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <input className="mff-input" style={{ minWidth: '220px' }} placeholder="Search person, title, group or PI" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <p className="mff-meta">{canDecide ? 'Approving creates the project, with the person who asked as its owner.' : 'You can see the requests but not decide them.'}</p>
      {error && <div className="mff-error">{error}</div>}
      {rows === null ? (
        <div className="mff-loading">Loading...</div>
      ) : shown.length === 0 ? (
        <div className="mff-empty">{rows.length && needle ? 'No request matches.' : filter === 'pending' ? 'No request is waiting.' : 'No requests to show.'}</div>
      ) : (
        <div className="mff-table-wrap">
          <table className="mff-table">
            <thead><tr>{REVIEW_HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}<th>Decision</th></tr></thead>
            <tbody>
              {table.rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.requester_label}</td>
                  <Title r={r} />
                  <td>{r.group_label || ''}</td>
                  <td>{r.pi_label || ''}</td>
                  <td>{coreApi.dates.formatDateTime(r.created_at, '')}</td>
                  <td>{status(r)}</td>
                  <td>
                    {r.status === 'pending' && canDecide ? (
                      <div>
                        <input className="mff-input" style={{ minWidth: '180px' }} placeholder="Note to the person (optional)" maxLength={1000} value={notes[r.id] || ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} />
                        <div style={{ marginTop: '6px' }}>
                          <button className="mff-btn mff-btn-primary mff-btn-small" disabled={busy} onClick={() => decide(r, 'approve')}>Approve</button>
                          <button className="mff-btn mff-btn-small" style={{ marginLeft: '6px' }} disabled={busy} onClick={() => decide(r, 'decline')}>Decline</button>
                        </div>
                      </div>
                    ) : <Decision coreApi={coreApi} r={r} />}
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

// info: GET /science/status (kept by Dashboard); refresh() reads it again.
function RequestsTab({ coreApi, info, isApprover, refresh }) {
  const { api } = coreApi;
  const [mine, setMine] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen, resetFormOpen] = coreApi.usePageState('science.requests.formOpen', false, (v) => typeof v === 'boolean');
  const pages = usePageAccess(coreApi);
  const ownRequests = pages.has(PAGES.requests);
  const canChange = pages.canWrite(PAGES.requests);

  // Reading the list is seeing the decisions: they are marked as seen, and stay
  // labelled "new" until the tab is opened again. The ids are kept here because a
  // later load of the list (React's development mode makes two) already says seen.
  const fresh = useRef(new Set());
  const core = useRef(coreApi); // for load(), which must not change with coreApi
  core.current = coreApi;
  const load = useCallback(() => {
    if (!ownRequests) { setMine([]); return; }
    api.get('/science/requests/mine')
      .then((res) => {
        const ids = res.data.filter((r) => r.unseen).map((r) => r.id);
        ids.forEach((id) => fresh.current.add(id));
        setMine(res.data.map((r) => ({ ...r, unseen: fresh.current.has(r.id) })));
        // A decision the person has not seen may have given them a project.
        if (ids.length) {
          projectsChanged(core.current);
          api.post('/science/requests/seen', { ids }).then(refresh).catch(() => {});
        }
      })
      .catch((err) => { setError(errorText(err)); setMine([]); });
  }, [api, refresh, ownRequests]);
  useEffect(load, [load]);

  // A request sent, cancelled or decided.
  const changed = () => { projectsChanged(coreApi); load(); refresh(); };
  function cancel(r) {
    setBusy(true);
    setError('');
    api.post(`/science/requests/${r.id}/cancel`)
      .catch((err) => setError(errorText(err)))
      .finally(() => { setBusy(false); changed(); });
  }

  const waiting = !!(mine && mine.some((r) => r.status === 'pending'));
  return (
    <div>
      {isApprover && <ReviewPanel coreApi={coreApi} onDecided={changed} canDecide={pages.canWrite(PAGES.approvals)} />}
      {error && <div className="mff-error">{error}</div>}
      {canChange && info && info.can_request && mine !== null && !waiting && (
        <div className="mff-toolbar"><button className="mff-btn mff-btn-primary" onClick={() => setFormOpen(true)}>+ Request a project</button></div>
      )}
      {formOpen && canChange && info && info.can_request && mine !== null && !waiting && <RequestForm coreApi={coreApi} onSent={changed} onClose={resetFormOpen} />}
      {ownRequests && info && info.can_create && (
        <p className="mff-meta">You can create a project yourself with "+ New project" on the Projects tab.</p>
      )}
      {mine === null ? (
        <div className="mff-loading">Loading...</div>
      ) : mine.length > 0 && (
        <div>
          <p style={{ fontSize: '13px' }}><strong>My requests</strong></p>
          <MyRequests coreApi={coreApi} rows={mine} onCancel={cancel} busy={busy} canChange={canChange} />
        </div>
      )}
    </div>
  );
}

export default RequestsTab;
