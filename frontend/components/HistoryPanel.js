// A project's history: who did what and when (creation, sharing, hand-over,
// rename, archive). Owner, administrators and developers only.
import React, { useEffect, useState } from 'react';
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

  useEffect(() => {
    api.get(`/science/projects/${project.id}/log`)
      .then((res) => setRows(res.data))
      .catch((err) => { setError(errorText(err)); setRows([]); });
  }, [api, project.id, project.updated_at]);

  const search = coreApi.useSearchedRows(rows || [], { rememberAs: 'science.project.historyFind' });
  const table = coreApi.useSortedRows(search.rows, COLUMNS, { rememberAs: 'science.project.history', defaultSort: { column: 'created_at', direction: 'desc' } });

  return (
    <div>
      {error && <div className="mff-error">{error}</div>}
      <div className="mff-toolbar">
        <coreApi.ui.SearchBox search={search} placeholder="Search who or what" />
        <span className="mff-meta">Recorded from Science 0.1.20 on; earlier changes were not recorded.</span>
      </div>
      {rows === null ? (
        <div className="mff-loading">Loading...</div>
      ) : search.rows.length === 0 ? (
        <div className="mff-empty">{rows.length ? 'Nothing matches.' : 'Nothing recorded yet.'}</div>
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
