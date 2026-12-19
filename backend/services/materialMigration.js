// Proteins and complexes used to be "materials". They are samples now, with
// components (user's order 19/12/2026: "they need to be in one place").
// Every protein or complex record becomes a sample, with one protein component
// that keeps its name and sequence and UniProt ID; its description goes to the
// notes on the construct; its owner is the maker; its visibility is kept; its
// created and updated dates are kept. Each project it was linked to gets one
// sample (a sample sits in one project); a record in no project, or only in
// the Project template (where a sample may not go), becomes one sample with no
// project (then seen by its owner, administrators and developers, or by everyone
// when public). The old rows stay in science_materials, unused, and so do their
// project links: nothing is deleted.
// Safe to repeat: science_sample_imports remembers each (record, project) once.
const MODULE = 'science-materials';

const noProject = 0;
const refOf = (materialId, projectId) => `${materialId}:${projectId}`;

// conn: a pooled connection. Returns how many samples it made.
async function migrateMaterials(conn) {
  const materials = await conn.query("SELECT * FROM science_materials WHERE kind IN ('protein', 'complex') ORDER BY id");
  if (!materials.length) return 0;
  const done = new Set((await conn.query('SELECT old_id FROM science_sample_imports WHERE module_id = ?', [MODULE])).map((r) => r.old_id));
  const templates = new Set((await conn.query('SELECT project_id FROM science_template')).map((r) => Number(r.project_id)));
  let made = 0;
  for (const m of materials) {
    const links = (await conn.query('SELECT project_id FROM science_project_materials WHERE material_id = ? ORDER BY project_id', [m.id])).map((r) => Number(r.project_id));
    const targets = [...new Set(links.map((id) => (templates.has(id) ? noProject : id)))];
    if (!targets.length) targets.push(noProject);
    for (const projectId of targets) {
      const ref = refOf(m.id, projectId);
      if (done.has(ref)) continue;
      await conn.beginTransaction();
      try {
        const r = await conn.query(
          `INSERT INTO science_samples (project_id, sample_name, construct_notes, created_by, created_at, updated_at, visibility)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [projectId === noProject ? null : projectId, String(m.name).slice(0, 100), m.description, m.owner_user_id, m.created_at, m.updated_at, m.visibility]
        );
        const sampleId = Number(r.insertId);
        const sequence = m.sequence ? String(m.sequence).replace(/\s+/g, '').toUpperCase() : null;
        await conn.query(
          `INSERT INTO science_sample_components (sample_id, sort_order, kind, name, sequence, uniprot_id, copies)
           VALUES (?, 1, 'protein', ?, ?, ?, 1)`,
          [sampleId, String(m.name).slice(0, 255), sequence, m.uniprot_id]
        );
        await conn.query('INSERT INTO science_sample_imports (module_id, old_id, sample_id) VALUES (?, ?, ?)', [MODULE, ref, sampleId]);
        await conn.commit();
        made += 1;
      } catch (err) {
        await conn.rollback();
        throw err;
      }
    }
  }
  return made;
}

// At startup: a failure is logged and the next start tries again.
async function migrateMaterialsQuietly(coreApi) {
  let conn;
  try {
    conn = await coreApi.pool.getConnection();
    const made = await migrateMaterials(conn);
    if (made) console.log(`[science] moved ${made} protein and complex record(s) from Materials into samples`);
  } catch (err) {
    console.warn(`[science] could not move the protein and complex records into samples yet: ${err.message} (after an update, apply the database schema)`);
  } finally {
    if (conn) conn.release();
  }
}

module.exports = { MODULE, refOf, migrateMaterials, migrateMaterialsQuietly };
