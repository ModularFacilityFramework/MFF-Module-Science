// Sharing: who can open a project, as core's boxes of names: Write, Read and
// not shared, for users and groups, each move saved at once. "Everyone" (the
// Project template) and handing the project over are their own controls.
// Only the owner, administrators and developers can change anything here; the
// backend enforces it, the screen is read-only for everyone else.
import React, { useEffect, useState } from 'react';
import { ui, ACCESS_COLORS, ACCESS_LABELS, errorText } from '../lib/ui';
import { Tip } from '../lib/help';
import { projectsChanged } from '../lib/projectsChanged';
import { SHARE_BOXES, shareChoices } from '../lib/shareBoxes';

const NAMES_SHOWN = 5;
function strandedNote(people) {
  const more = people.length - NAMES_SHOWN;
  const names = people.slice(0, NAMES_SHOWN).join(', ') + (more > 0 ? ` and ${more} more` : '');
  return `${names} now ${people.length === 1 ? 'has' : 'have'} no project. They will have to ask for one before they can run or record project work.`;
}

const everyoneLabel = 'Everyone (all users)';

function SharingPanel({ coreApi, project, reload }) {
  const { api } = coreApi;
  const base = `/science/projects/${project.id}`;
  const [targets, setTargets] = useState({ users: [], groups: [] });
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [newOwner, setNewOwner] = useState('');
  const PeopleBoxes = coreApi.ui && coreApi.ui.PeopleBoxes;

  useEffect(() => {
    if (!project.can_manage) return;
    api.get('/science/share-targets').then((res) => setTargets(res.data)).catch((err) => setError(errorText(err)));
  }, [api, project.can_manage]);

  // One change, then the project again. Removing a share, or lowering it to read,
  // happens on the move; if it leaves someone with no project, a note says who
  // afterwards (asked before the change, when it can tell). Fails with the request's error.
  async function change(request, rowId = null, access = null) {
    setBusy(true);
    setError('');
    setNote('');
    try {
      const stranded = access
        ? await api.get(`${base}/members/${rowId}/impact`, { params: { access } }).then((res) => res.data.without_project, () => [])
        : [];
      await request();
      projectsChanged(coreApi);
      await reload();
      if (stranded.length) setNote(strandedNote(stranded));
    } finally {
      setBusy(false);
    }
  }

  // A name moved between the boxes (from/to: 'write', 'read' or null for not shared).
  // The boxes wait for the promise and show why it failed.
  function move(value, { item, from, to }) {
    const row = project.members.find((m) => m.member_type === item.type && Number(m.member_id) === Number(item.id));
    if (!row) {
      return to ? change(() => api.post(`${base}/members`, { member_type: item.type, member_id: Number(item.id), access: to })) : reload();
    }
    if (!to) return change(() => api.delete(`${base}/members/${row.id}`), row.id, 'none');
    return change(() => api.put(`${base}/members/${row.id}`, { access: to }), row.id, from === 'write' && to === 'read' ? 'read' : null);
  }

  const everyoneRow = project.members.find((m) => m.member_type === 'everyone');
  function setEveryone(access) {
    let request;
    if (!access) request = () => api.delete(`${base}/members/everyone`);
    else if (everyoneRow) request = () => api.put(`${base}/members/everyone`, { access });
    else request = () => api.post(`${base}/members`, { member_type: 'everyone', access });
    change(request).catch((err) => setError(errorText(err)));
  }

  function handOver() {
    const target = targets.users.find((u) => u.id === Number(newOwner));
    if (!target) return;
    change(() => api.post(`${base}/transfer`, { user_id: target.id }))
      .then(() => setNewOwner(''))
      .catch((err) => setError(errorText(err)));
  }

  const shared = project.members.filter((m) => m.member_type !== 'everyone');
  const inBox = (access) => shared.filter((m) => m.access === access).map((m) => ({ type: m.member_type, id: Number(m.member_id), label: m.label }));

  return (
    <div>
      {error && <div style={ui.error}>{error}</div>}
      {note && <div style={ui.hint}>{note}</div>}
      {!project.can_manage && !project.page_read_only && <div style={ui.hint}>Only the owner, administrators and developers can change who this project is shared with.</div>}
      {project.is_personal && <div style={ui.hint}>This is an ALL place: it is for its owner only and cannot be shared or handed over.</div>}
      <p style={{ ...ui.mutedText, marginTop: 0 }}>
        Owner: <strong>{project.owner.label}</strong>. Administrators and developers can always see and manage every project. Access adds up: if someone is shared directly and through a group, the higher level applies.{project.can_manage && ' Every change here applies at once and is recorded on the History tab.'}
      </p>

      {(project.is_template || everyoneRow) && (
        <div style={{ ...ui.toolbar, marginBottom: '12px' }}>
          <strong style={{ fontSize: '13px' }}>{everyoneLabel}</strong>
          {project.can_manage ? (
            <select style={ui.input} value={everyoneRow ? everyoneRow.access : ''} disabled={busy} onChange={(e) => setEveryone(e.target.value)}>
              <option value="">Not shared</option>
              <option value="read">Read</option>
              <option value="write">Write (can run jobs)</option>
            </select>
          ) : everyoneRow ? <span style={ui.chip(ACCESS_COLORS[everyoneRow.access])}>{ACCESS_LABELS[everyoneRow.access]}</span> : <span style={ui.meta}>Not shared</span>}
        </div>
      )}

      {!project.can_manage && shared.length === 0 ? (
        <div style={ui.empty}>Not shared with any user or group.</div>
      ) : PeopleBoxes ? (
        <>
          {project.can_manage && !project.is_personal && (
            <div><strong style={{ fontSize: '13px' }}>Share with</strong> <Tip coreApi={coreApi} tipKey="sharing.level" anchor="sharing" /></div>
          )}
          <PeopleBoxes
            boxes={SHARE_BOXES}
            value={{ write: inBox('write'), read: inBox('read') }}
            onChange={move}
            choices={project.can_manage && !project.is_personal ? shareChoices(targets, project.owner.id) : []}
            outTitle="Not shared"
            readOnly={!project.can_manage}
          />
        </>
      ) : (
        <div style={ui.hint}>Showing and changing shares needs MFF core 0.1.389 or newer.</div>
      )}

      {project.can_manage && !project.is_personal && (
        <div style={{ marginTop: '16px' }}>
          <strong style={{ fontSize: '13px' }}>Hand the project over</strong> <Tip coreApi={coreApi} tipKey="sharing.hand_over" anchor="sharing" />
          <div style={{ ...ui.toolbar, marginTop: '8px' }}>
            <select style={{ ...ui.input, minWidth: '240px' }} value={newOwner} onChange={(e) => setNewOwner(e.target.value)}>
              <option value="">New owner...</option>
              {targets.users.filter((u) => u.id !== project.owner.id).map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
            <button style={ui.button('secondary')} disabled={busy || !newOwner} onClick={handOver}>Hand over</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default SharingPanel;
