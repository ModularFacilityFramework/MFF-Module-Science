// A project's history: who did what and when (creation, sharing, hand-over,
// rename, archive). Owner, administrators and developers only.
import React, { useEffect, useMemo, useState } from 'react';
import { errorText } from '../lib/ui';

const HEADERS = [['created_at', 'When'], ['actor_label', 'Who'], ['text', 'What']];
const COLUMNS = {
  created_at: { type: 'date' },
  actor_label: { type: 'text' },
  text: { type: 'text' }
};

function HistoryPanel({ coreApi, project }) {
  const { api } = coreApi;
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = coreApi.usePageState('science.project.historySearch', '', (v) => typeof v === 'string');

  useEffect(() => {
    api.get(`/science/projects/${project.id}/log`)
      .then((res) => setRows(res.data))
      .catch((err) => { setError(errorText(err)); setRows([]); });
  }, [api, project.id, project.updated_at]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return (rows || []).filter((r) => !needle || `${r.actor_label} ${r.text}`.toLowerCase().includes(needle));
  }, [rows, search]);
  const table = coreApi.useSortedRows(filtered, COLUMNS, { rememberAs: 'science.project.history', defaultSort: { column: 'created_at', direction: 'desc' } });

  return (
    <div>
      {error && <div className="mff-error">{error}</div>}
      <div className="mff-toolbar">
        <input className="mff-input" style={{ minWidth: '220px' }} placeholder="Search who or what" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className="mff-meta">Recorded from Science 0.1.20 on; earlier changes were not recorded.</span>
      </div>
      {rows === null ? (
        <div className="mff-loading">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="mff-empty">Nothing recorded yet.</div>
      ) : (
        <div className="mff-table-wrap">
          <table className="mff-table">
            <thead><tr>{HEADERS.map(([key, label, tipKey]) => (
                <coreApi.ui.SortHeader key={key} table={table} column={key} label={label}>
                  {tipKey ? <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey}>{label}</coreApi.ui.HelpTip> : label}
                </coreApi.ui.SortHeader>
              ))}</tr></thead>
            <tbody>
              {table.rows.map((r) => (
                <tr key={r.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{coreApi.dates.formatDateTime(r.created_at, '')}</td>
                  <td>{r.actor_label}</td>
                  <td>{r.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default HistoryPanel;
