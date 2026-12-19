// The sample's window: what it is, its components (protein, DNA, RNA, each with a
// homology model for a protein), its own data and the safety declaration Diamond's
// UAS asks for. Used to add, to edit and (read-only) to look at a sample.
// The unsaved draft is kept per user by the caller (SamplesPanel).
import React, { useEffect, useRef, useState } from 'react';
import { errorText } from '../lib/ui';

export const KIND_NAMES = { protein: 'Protein', dna: 'DNA', rna: 'RNA' };
const SYMMETRIES = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'T', 'O', 'I'];
const SAMPLE_TYPES = ['Solid', 'Liquid / solution', 'Suspension', 'Powder', 'Crystal', 'Gel', 'Other'];
const HOLDERS = ['Cryo-EM grid', 'Capillary', 'Crystal loop', 'Crystallisation plate', 'Cuvette', 'Vial / tube', 'Other'];
const HAZARD_GROUPS = ['1', '2', '3', '4'];
const LEFTOVER = [['removed_by_user', 'Removed by the user'], ['stored_minus80', 'Stored at -80 C']];
const CONTAINMENT = ['CL1', 'CL2', 'CL3', 'CL4'];
const TEXT_KEYS = ['visibility', 'buffer', 'ph', 'quantity', 'quantity_unit', 'concentration', 'concentration_unit', 'leftover', 'leftover_notes', 'scientific_question', 'tundra_expectation', 'symmetry', 'assembly_size_angstrom', 'nomenclature_override', 'construct_notes', 'immediate_source_organism', 'sample_type', 'holder', 'hazard_group', 'specific_hazards', 'containment_level', 'control_measures'];
const FLAG_KEYS = ['hazard_biological', 'hazard_chemical', 'hazard_radiological', 'hazard_none', 'schedule5', 'genetically_modified', 'human_cells'];

let counter = 0;
const newKey = () => { counter += 1; return `new-${Date.now()}-${counter}`; };

export const emptyComponent = (kind = 'protein') => ({ key: newKey(), id: null, kind, name: '', function: '', sequence: '', uniprot_id: '', kda: '', copies: 1, model: null });

export function emptyDraft(projectId = '') {
  const d = { id: null, project_id: projectId, sample_name: '', function: '', source_organism: '', expression_organism: '', pi_ids: [], user_ids: [], components: [] };
  for (const k of TEXT_KEYS) d[k] = '';
  d.visibility = 'private';
  for (const k of FLAG_KEYS) d[k] = false;
  return d;
}

const text = (v) => (v === null || v === undefined ? '' : String(v));

// A sample as the server sends it, as a draft to edit.
export function draftFromSample(s, projectLabelOf) {
  const d = {
    ...emptyDraft(s.project ? String(s.project.id) : ''),
    id: s.id,
    project_label: s.project ? projectLabelOf(s.project) : '',
    sample_name: text(s.sample_name),
    function: text(s.function),
    source_organism: text(s.source_organism),
    expression_organism: text(s.expression_organism),
    pi_ids: s.pis.map((p) => p.id),
    user_ids: s.users.map((p) => p.id),
    kept_pis: s.pis,
    kept_users: s.users,
    components: s.components.map((c) => ({ key: `c-${c.id}`, id: c.id, kind: c.kind, name: text(c.name), function: text(c.function), sequence: text(c.sequence), uniprot_id: text(c.uniprot_id), kda: text(c.kda), copies: c.copies, model: c.model }))
  };
  for (const k of TEXT_KEYS) d[k] = text(s[k]);
  for (const k of FLAG_KEYS) d[k] = !!s[k];
  return d;
}

// A draft as the server takes it.
export function bodyFromDraft(d) {
  const body = { project_id: Number(d.project_id), sample_name: d.sample_name, function: d.function, source_organism: d.source_organism, expression_organism: d.expression_organism, pi_ids: d.pi_ids, user_ids: d.user_ids };
  for (const k of TEXT_KEYS) body[k] = d[k];
  for (const k of FLAG_KEYS) body[k] = !!d[k];
  body.components = d.components.map((c) => ({ id: c.id, kind: c.kind, name: c.name, function: c.function, sequence: c.sequence, uniprot_id: c.uniprot_id, kda: c.kda === '' ? null : c.kda, copies: c.copies === '' ? 1 : c.copies }));
  return body;
}

const isList = (v) => Array.isArray(v);
export const validDraft = (d) => d === null || (!!d && typeof d === 'object' && typeof d.sample_name === 'string' && isList(d.pi_ids) && isList(d.user_ids) && (d.components === undefined || isList(d.components)));
// A draft saved before the sample had these parts still opens.
export const completeDraft = (d) => ({ ...emptyDraft(d.project_id || ''), ...d, components: (d.components || []).map((c) => ({ key: newKey(), ...c })) });

// The people of one kind on a sample, in core's boxes of names (core 0.1.389).
function PeopleChoice({ coreApi, label, boxTitle, tipKey, options, chosen, onChange, readOnly }) {
  const byId = new Map(options.map((o) => [o.id, o.label]));
  return (
    <div>
      <label className="mff-label">{label} <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey} /></label>
      <coreApi.ui.PeopleBoxes
        boxes={[{ key: 'chosen', title: boxTitle, main: true, empty: 'Nobody chosen.' }]}
        value={{ chosen: chosen.map((id) => ({ type: 'user', id, label: byId.get(id) || `User #${id}` })) }}
        onChange={(value) => onChange(value.chosen.map((p) => Number(p.id)))}
        choices={options.map((o) => ({ type: 'user', id: o.id, name: o.label }))}
        outTitle="Not chosen"
        readOnly={readOnly}
      />
    </div>
  );
}

// People already on a sample stay listed even if they can no longer be chosen.
function withKept(options, kept) {
  const known = new Set(options.map((o) => o.id));
  return [...options, ...(kept || []).filter((p) => !known.has(p.id))];
}

// One protein's model: found online or calculated by ABCFold, kept on the protein.
// It works on the saved protein; every change is saved at once on the server.
function ModelControls({ coreApi, sampleId, component, onModel, readOnly }) {
  const { api } = coreApi;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const base = `/science/samples/${sampleId}/components/${component.id}`;
  const model = component.model;

  async function run(fn) {
    setBusy(true);
    setError('');
    setNote('');
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  // The model as it is now on the server.
  const refresh = async () => {
    const res = await api.get(`/science/samples/${sampleId}`);
    const fresh = res.data.components.find((c) => c.id === component.id);
    onModel(component.id, fresh ? fresh.model : null);
  };
  const find = () => run(async () => {
    const res = await api.post(`${base}/model/find`);
    if (res.data.found) await refresh();
    else setNote('The AlphaFold DB has no model for this UniProt ID. You can calculate one with ABCFold.');
  });
  const calculate = () => run(async () => { await api.post(`${base}/model/calculate`); await refresh(); });
  const check = () => run(async () => { await api.post(`${base}/model/check`); await refresh(); });
  const remove = () => run(async () => { await api.delete(`${base}/model`); await refresh(); });
  const download = () => run(async () => {
    const res = await api.get(`${base}/model`);
    const url = URL.createObjectURL(new Blob([res.data.data], { type: 'text/plain' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(component.name || 'model').replace(/[^\w.-]+/g, '_')}.${res.data.format === 'pdb' ? 'pdb' : 'cif'}`;
    link.click();
    URL.revokeObjectURL(url);
  });

  // A running job is read once when the window opens.
  const checked = useRef(false);
  useEffect(() => {
    if (!checked.current && !readOnly && model && model.status === 'running') {
      checked.current = true;
      check();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="mff-meta" style={{ marginTop: '6px' }}>
      <strong>Homology model <coreApi.ui.HelpTip module="science" tab="science" tipKey="samples.model" /></strong>{' '}
      {model && model.status === 'ready' && <span>{model.label} ({model.format})</span>}
      {model && model.status === 'running' && <span>ABCFold job {model.job} is running.</span>}
      {model && model.status === 'failed' && <span className="mff-danger-text">The ABCFold job failed{model.error ? `: ${model.error}` : ''}.</span>}
      {!model && <span>None yet.</span>}
      <div className="mff-actions" style={{ marginTop: '4px' }}>
        {model && model.status === 'ready' && <button type="button" className="mff-btn" disabled={busy} onClick={download}>Download</button>}
        {!readOnly && model && model.status === 'running' && <button type="button" className="mff-btn" disabled={busy} onClick={check}>Check the job</button>}
        {!readOnly && (!model || model.status !== 'ready') && !(model && model.status === 'running') && (
          <>
            <button type="button" className="mff-btn" disabled={busy || !component.uniprot_id} title={component.uniprot_id ? undefined : 'Enter the UniProt ID first'} onClick={find}>Find online</button>
            <button type="button" className="mff-btn" disabled={busy || !component.sequence} title={component.sequence ? undefined : 'Enter the sequence first'} onClick={calculate}>Calculate with ABCFold</button>
          </>
        )}
        {!readOnly && model && model.status !== 'running' && <button type="button" className="mff-btn mff-btn-danger" disabled={busy} onClick={remove}>Remove the model</button>}
      </div>
      {note && <div className="mff-hint">{note}</div>}
      {error && <div className="mff-error">{error}</div>}
    </div>
  );
}

function Component({ coreApi, sampleId, c, index, onChange, onRemove, onModel, readOnly }) {
  const set = (k) => (e) => onChange({ ...c, [k]: e.target.value });
  return (
    <div className="mff-box" style={{ marginBottom: '8px' }}>
      <div className="mff-toolbar">
        <select className="mff-input" value={c.kind} onChange={set('kind')} disabled={readOnly} aria-label="Kind">
          {Object.entries(KIND_NAMES).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
        <input className="mff-input" style={{ minWidth: '220px' }} maxLength={255} placeholder="Name" aria-label={`Name of component ${index + 1}`} value={c.name} onChange={set('name')} readOnly={readOnly} />
        <input className="mff-input" style={{ minWidth: '200px' }} maxLength={255} placeholder="Function" aria-label="Function" value={c.function} onChange={set('function')} readOnly={readOnly} />
        {c.kind === 'protein' && <input className="mff-input" style={{ width: '120px' }} maxLength={40} placeholder="UniProt ID" aria-label="UniProt ID" value={c.uniprot_id} onChange={set('uniprot_id')} readOnly={readOnly} />}
        <input className="mff-input mff-num" style={{ width: '90px' }} type="number" min="0" step="any" placeholder="kDa" aria-label="kDa" value={c.kda} onChange={set('kda')} readOnly={readOnly} />
        <input className="mff-input mff-num" style={{ width: '70px' }} type="number" min="1" max="1000" step="1" placeholder="Copies" aria-label="Copies" value={c.copies} onChange={set('copies')} readOnly={readOnly} />
        {!readOnly && <button type="button" className="mff-btn mff-btn-danger" onClick={onRemove}>Remove</button>}
      </div>
      <textarea className="mff-input mff-input-block" style={{ fontFamily: 'monospace' }} rows={3} placeholder="Sequence (letters only; a FASTA header and spaces are ignored)" aria-label="Sequence" value={c.sequence} onChange={set('sequence')} readOnly={readOnly} />
      {c.kind === 'protein' && (c.id
        ? <ModelControls coreApi={coreApi} sampleId={sampleId} component={c} onModel={onModel} readOnly={readOnly} />
        : <div className="mff-hint">Save the sample first, then the model can be found or calculated.</div>)}
    </div>
  );
}

function SampleForm({ coreApi, draft, setDraft, choices, fixedProject, onSave, onCancel, saving, error, readOnly = false }) {
  const set = (key, value) => setDraft({ ...draft, [key]: value });
  // The draft changes while a model is being fetched: always build on the latest one.
  const latest = useRef(draft);
  latest.current = draft;
  const field = (key, label, tipKey, max, extra = {}) => (
    <div>
      <label className="mff-label">{label}{extra.required ? ' *' : ''} <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey || `samples.${key}`} /></label>
      <input className="mff-input mff-input-block" maxLength={max} value={draft[key]} readOnly={readOnly} onChange={(e) => set(key, e.target.value)} />
    </div>
  );
  const area = (key, label, rows = 3, tipKey) => (
    <div>
      <label className="mff-label">{label} <coreApi.ui.HelpTip module="science" tab="science" tipKey={tipKey || `samples.${key}`} /></label>
      <textarea className="mff-input mff-input-block" rows={rows} value={draft[key]} readOnly={readOnly} onChange={(e) => set(key, e.target.value)} />
    </div>
  );
  // A drop-down that also keeps a value that is not in the list (typed by another module).
  const pick = (key, label, options, empty = 'Not stated') => (
    <div>
      <label className="mff-label">{label} <coreApi.ui.HelpTip module="science" tab="science" tipKey={`samples.${key}`} /></label>
      <select className="mff-input" value={draft[key]} disabled={readOnly} onChange={(e) => set(key, e.target.value)}>
        <option value="">{empty}</option>
        {draft[key] && !options.includes(draft[key]) && <option value={draft[key]}>{draft[key]}</option>}
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </div>
  );
  // Like pick, for values that differ from the words shown.
  const choose = (key, label, options) => (
    <div>
      <label className="mff-label">{label} <coreApi.ui.HelpTip module="science" tab="science" tipKey={`samples.${key}`} /></label>
      <select className="mff-input" value={draft[key]} disabled={readOnly} onChange={(e) => set(key, e.target.value)}>
        <option value="">Not stated</option>
        {draft[key] && !options.some(([v]) => v === draft[key]) && <option value={draft[key]}>{draft[key]}</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
  const flag = (key, label) => (
    <label className="mff-meta" style={{ display: 'block' }}>
      <input type="checkbox" checked={!!draft[key]} disabled={readOnly} onChange={(e) => set(key, e.target.checked)} /> {label}
    </label>
  );
  // Non-hazardous excludes the other hazards.
  const hazard = (key, label) => (
    <label className="mff-meta" style={{ display: 'block' }}>
      <input type="checkbox" checked={!!draft[key]} disabled={readOnly || (key === 'hazard_none' ? draft.hazard_biological || draft.hazard_chemical || draft.hazard_radiological : draft.hazard_none)} onChange={(e) => set(key, e.target.checked)} /> {label}
    </label>
  );

  // An existing sample may sit in a project the user can no longer choose: keep it on offer.
  const projects = choices.projects.some((p) => p.id === Number(draft.project_id)) || !draft.project_label
    ? choices.projects
    : [{ id: Number(draft.project_id), label: draft.project_label }, ...choices.projects];

  const components = draft.components || [];
  const setComponent = (i, c) => set('components', components.map((x, j) => (j === i ? c : x)));
  const setModel = (id, model) => {
    const cur = latest.current;
    setDraft({ ...cur, components: cur.components.map((x) => (x.id === id ? { ...x, model } : x)) });
  };
  const mers = components.reduce((n, c) => n + (Number(c.copies) || 1), 0);
  const kda = components.reduce((n, c) => n + (c.kda === '' || c.kda === null ? 0 : Number(c.kda) * (Number(c.copies) || 1)), 0);

  const section = (title, children) => (
    <div className="mff-box" style={{ marginBottom: '10px' }}>
      <div className="mff-box-head"><span className="mff-box-title">{title}</span></div>
      {children}
    </div>
  );

  return (
    <coreApi.ui.Dialog
      title={readOnly ? draft.sample_name : draft.id ? 'Edit sample' : 'New sample'}
      onClose={onCancel}
      width={980}
      actions={readOnly ? <button className="mff-btn" onClick={onCancel}>Close</button> : (
        <>
          <button className="mff-btn mff-btn-primary" disabled={saving || !draft.sample_name.trim() || !draft.project_id} onClick={onSave}>{saving ? 'Saving...' : draft.id ? 'Save' : 'Create'}</button>
          <button className="mff-btn" onClick={onCancel}>Cancel</button>
        </>
      )}
    >
      {section('Sample', (
        <>
          {!fixedProject && (
            <div>
              <label className="mff-label">Project * <coreApi.ui.HelpTip module="science" tab="science" tipKey="samples.project" /></label>
              <select className="mff-input" style={{ minWidth: '300px' }} value={draft.project_id} disabled={readOnly} onChange={(e) => set('project_id', e.target.value)}>
                <option value="">Choose...</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
          )}
          {field('sample_name', 'Sample name (acronym)', 'samples.sample_name', 100, { required: true })}
          {field('function', 'Function', 'samples.function', 255)}
          <div className="mff-form-grid">
            {field('source_organism', 'Source organism', 'samples.source_organism', 255)}
            {field('immediate_source_organism', 'Immediate source organism', 'samples.immediate_source_organism', 255)}
            {field('expression_organism', 'Expression organism', 'samples.expression_organism', 255)}
          </div>
          <div>
            <label className="mff-label">Who can see it <coreApi.ui.HelpTip module="science" tab="science" tipKey="samples.visibility" /></label>
            <select className="mff-input" value={draft.visibility} disabled={readOnly} onChange={(e) => set('visibility', e.target.value)}>
              <option value="private">Private - the people who can see its project, and those named on it</option>
              <option value="public">Public - everyone with the Samples page can see it</option>
            </select>
          </div>
          <PeopleChoice coreApi={coreApi} label="Principal investigators (PIs)" boxTitle="PIs" tipKey="samples.pis" options={withKept(choices.pis, draft.kept_pis)}
            chosen={draft.pi_ids} onChange={(v) => set('pi_ids', v)} readOnly={readOnly} />
          <PeopleChoice coreApi={coreApi} label="Users" boxTitle="Users" tipKey="samples.users" options={withKept(choices.users, draft.kept_users)}
            chosen={draft.user_ids} onChange={(v) => set('user_ids', v)} readOnly={readOnly} />
        </>
      ))}

      {section('Components', (
        <>
          <p className="mff-meta" style={{ marginTop: 0 }}>
            Proteins, DNA and RNA in the sample. Copies give the biological unit as a number of mers. <coreApi.ui.HelpTip module="science" tab="science" tipKey="samples.components" />
          </p>
          {components.length === 0 && <div className="mff-empty">No component yet.</div>}
          {components.map((c, i) => (
            <Component key={c.key} coreApi={coreApi} sampleId={draft.id} c={c} index={i} readOnly={readOnly}
              onChange={(next) => setComponent(i, next)} onRemove={() => set('components', components.filter((_, j) => j !== i))} onModel={setModel} />
          ))}
          {!readOnly && (
            <div className="mff-actions">
              {Object.entries(KIND_NAMES).map(([k, label]) => <button key={k} type="button" className="mff-btn" onClick={() => set('components', [...components, emptyComponent(k)])}>+ {label}</button>)}
            </div>
          )}
          {components.length > 0 && <p className="mff-meta">Biological unit: {mers}-mer{kda > 0 ? `, ${Math.round(kda * 1000) / 1000} kDa` : ''}</p>}
        </>
      ))}

      {section('Construct', (
        <>
          <div className="mff-form-grid">
            {pick('symmetry', 'Possible symmetry (for cryo-EM)', SYMMETRIES, 'Not known')}
            {field('assembly_size_angstrom', 'Assembly size (Angstrom)', 'samples.assembly_size_angstrom', 32)}
            {field('nomenclature_override', 'Name of the assembly, if not worked out from the components', 'samples.nomenclature_override', 255)}
          </div>
          {area('construct_notes', 'Notes about the construct', 4)}
        </>
      ))}

      {section('Sample data', (
        <>
          <div className="mff-form-grid">
            {field('buffer', 'Buffer', 'samples.buffer', 4000)}
            {field('ph', 'pH', 'samples.ph', 32)}
            {field('quantity', 'Quantity', 'samples.quantity', 100)}
            {field('quantity_unit', 'Quantity unit', 'samples.quantity_unit', 32)}
            {field('concentration', 'Concentration', 'samples.concentration', 100)}
            {field('concentration_unit', 'Concentration unit', 'samples.concentration_unit', 32)}
            {choose('leftover', 'What happens to what is left', LEFTOVER)}
          </div>
          {area('leftover_notes', 'Notes on what is left', 2)}
          {area('scientific_question', 'Scientific question', 3)}
          {area('tundra_expectation', 'What is expected on the Tundra (cryo-EM)', 2)}
        </>
      ))}

      {section('Safety (the sample declaration for Diamond)', (
        <>
          <div>
            <label className="mff-label">Hazards <coreApi.ui.HelpTip module="science" tab="science" tipKey="samples.hazards" /></label>
            {hazard('hazard_biological', 'Biological')}
            {hazard('hazard_chemical', 'Chemical')}
            {hazard('hazard_radiological', 'Radiological')}
            {hazard('hazard_none', 'Non-hazardous')}
          </div>
          <div className="mff-form-grid">
            {pick('sample_type', 'Sample type', SAMPLE_TYPES)}
            {pick('holder', 'Holder', HOLDERS)}
            {pick('hazard_group', 'Hazard group', HAZARD_GROUPS)}
            {pick('containment_level', 'Containment level', CONTAINMENT)}
          </div>
          <div>
            {flag('schedule5', 'Schedule 5 (a listed biological agent or toxin)')}
            {flag('genetically_modified', 'Genetically modified')}
            {flag('human_cells', 'Human cells')}
          </div>
          {area('specific_hazards', 'Specific hazards', 3)}
          {area('control_measures', 'Control measures', 3)}
        </>
      ))}
      {error && <div className="mff-error">{error}</div>}
    </coreApi.ui.Dialog>
  );
}

export default SampleForm;
