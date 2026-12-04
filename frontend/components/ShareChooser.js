// Choosing who a NEW project is shared with, before it exists: people and/or
// groups, each Read or Write. Nobody is chosen at first. The choice lives in the
// form's draft (kept per user), and is sent with "Create".
import React, { useEffect, useMemo, useState } from 'react';
import { ui, errorText } from '../lib/ui';
import { Tip } from '../lib/help';
import { useSortedRowsSafe, sortHeaders } from '../lib/sorting';

const TYPE_LABELS = { user: 'User', group: 'Group' };
const HEADERS = [['label', 'Name'], ['member_type', 'Type'], ['access', 'Access']];
const COLUMNS = {
  label: { type: 'text' },
  member_type: { value: (s) => TYPE_LABELS[s.member_type], type: 'text' },
  access: { type: 'text' }
};

export const validShares = (v) => Array.isArray(v) && v.every((s) => s && (s.member_type === 'user' || s.member_type === 'group') &&
  Number.isInteger(s.member_id) && (s.access === 'read' || s.access === 'write') && typeof s.label === 'string');

function ShareChooser({ coreApi, ownerId, shares, onChange }) {
  const { api } = coreApi;
  const [targets, setTargets] = useState(null);
  const [error, setError] = useState('');
  const [type, setType] = useState('user');
  const [search, setSearch] = useState('');
  const [pick, setPick] = useState('');
  const [level, setLevel] = useState('read');
  const table = useSortedRowsSafe(coreApi, shares, COLUMNS, { rememberAs: 'science.projects.newShares', defaultSort: { column: 'label', direction: 'asc' } });

  useEffect(() => {
    api.get('/science/share-targets').then((res) => setTargets(res.data)).catch((err) => { setError(errorText(err)); setTargets({ users: [], groups: [] }); });
  }, [api]);

  const taken = useMemo(() => new Set(shares.map((s) => `${s.member_type}:${s.member_id}`)), [shares]);
  const options = useMemo(() => {
    if (!targets) return [];
    const needle = search.trim().toLowerCase();
    const list = type === 'user' ? targets.users.filter((u) => u.id !== ownerId) : targets.groups;
    return list.filter((t) => !taken.has(`${type}:${t.id}`) && (!needle || t.label.toLowerCase().includes(needle)));
  }, [targets, type, search, taken, ownerId]);

  function add() {
    const t = options.find((o) => String(o.id) === pick);
    if (!t) return;
    onChange([...shares, { member_type: type, member_id: t.id, access: level, label: t.label }]);
    setPick('');
  }
  const setAccess = (s, access) => onChange(shares.map((x) => (x === s ? { ...x, access } : x)));
  const remove = (s) => onChange(shares.filter((x) => x !== s));

  return (
    <div>
      <label style={ui.label}>Share with (optional; you can change this later on the project's Sharing tab) <Tip coreApi={coreApi} tipKey="projects.share_with" /></label>
      {error && <div style={ui.error}>{error}</div>}
      {shares.length === 0 ? (
        <div style={ui.meta}>Nobody yet: only you{' '}(and administrators and developers) will see it.</div>
      ) : (
        <div style={{ ...ui.wrapper, marginBottom: '8px' }}>
          <table style={ui.table}>
            <thead style={ui.thead}><tr>{sortHeaders(coreApi, table, HEADERS, ui.th)}<th style={ui.th} /></tr></thead>
            <tbody>
              {table.rows.map((s) => (
                <tr key={`${s.member_type}:${s.member_id}`}>
                  <td style={ui.td}>{s.label}</td>
                  <td style={ui.td}>{TYPE_LABELS[s.member_type]}</td>
                  <td style={ui.td}>
                    <select style={ui.input} value={s.access} onChange={(e) => setAccess(s, e.target.value)}>
                      <option value="read">Read</option>
                      <option value="write">Write (can run jobs)</option>
                    </select>
                  </td>
                  <td style={ui.td}><button style={ui.button('danger')} onClick={() => remove(s)}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div style={{ ...ui.toolbar, marginTop: '8px' }}>
        <select style={ui.input} value={type} onChange={(e) => { setType(e.target.value); setPick(''); }}>
          <option value="user">A user</option>
          <option value="group">A group</option>
        </select>
        <input style={ui.input} placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select style={{ ...ui.input, minWidth: '240px' }} value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">{targets === null ? 'Loading...' : options.length ? 'Choose...' : 'Nobody left to add'}</option>
          {options.map((t) => <option key={t.id} value={String(t.id)}>{t.label}</option>)}
        </select>
        <select style={ui.input} value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="read">Read</option>
          <option value="write">Write (can run jobs)</option>
        </select>
        <button style={ui.button()} disabled={!pick} onClick={add}>Add</button>
      </div>
    </div>
  );
}

export default ShareChooser;
