// Choosing who a NEW project is shared with, before it exists: core's boxes of
// names (Write, Read, not shared) for users and groups. Nobody is chosen at
// first. The choice lives in the form's draft (kept per user), and is sent with
// "Create".
import React, { useEffect, useState } from 'react';
import { errorText } from '../lib/ui';
import { SHARE_BOXES, shareChoices } from '../lib/shareBoxes';

export const validShares = (v) => Array.isArray(v) && v.every((s) => s && (s.member_type === 'user' || s.member_type === 'group') &&
  Number.isInteger(s.member_id) && (s.access === 'read' || s.access === 'write') && typeof s.label === 'string');

function ShareChooser({ coreApi, ownerId, shares, onChange }) {
  const { api } = coreApi;
  const [targets, setTargets] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/science/share-targets').then((res) => setTargets(res.data)).catch((err) => { setError(errorText(err)); setTargets({ users: [], groups: [] }); });
  }, [api]);

  const choices = shareChoices(targets, ownerId);
  const inBox = (access) => shares.filter((s) => s.access === access).map((s) => ({ type: s.member_type, id: s.member_id, label: s.label }));
  // The boxes' value back into the draft's list, each with the name it is shown by.
  function change(value) {
    const names = new Map(choices.map((c) => [`${c.type}:${c.id}`, c.name]));
    onChange(SHARE_BOXES.flatMap(({ key }) => (value[key] || []).map((i) => ({
      member_type: i.type, member_id: Number(i.id), access: key, label: i.label || i.name || names.get(`${i.type}:${i.id}`) || `#${i.id}`
    }))));
  }

  return (
    <div>
      <label className="mff-label">Share with (optional; you can change this later on the project's Sharing tab) <coreApi.ui.HelpTip module="science" tab="science" tipKey="projects.share_with" /></label>
      {error && <div className="mff-error">{error}</div>}
      {shares.length === 0 && <div className="mff-meta">Nobody yet: only you{' '}(and administrators and developers) will see it.</div>}
      <coreApi.ui.PeopleBoxes boxes={SHARE_BOXES} value={{ write: inBox('write'), read: inBox('read') }} onChange={change} choices={choices} outTitle="Not shared" />
    </div>
  );
}

export default ShareChooser;
