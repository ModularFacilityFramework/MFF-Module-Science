// Science's part of core's daily report ("A module's part of the daily report"
// in docs/MFF-Core_module-core-api.md): counts only, never a project name.
// New projects and samples declared on the day that ended, and the project
// requests still waiting for an answer. Nothing to say: null, and core lists
// Science under "Nothing to report".
const { SCIENCE_LINK } = require('./services/membership');

const AREA = 'data';

const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
const sentenceList = (parts) => (parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0]);

// { projects, samples, waiting } -> what core shows, or null.
function reportFrom({ projects, samples, waiting }) {
  const parts = [];
  if (projects) parts.push(many(projects, 'new project', 'new projects'));
  if (samples) parts.push(many(samples, 'sample declared', 'samples declared'));
  if (waiting) parts.push(`${many(waiting, 'project request', 'project requests')} waiting for an answer`);
  if (!parts.length) return null;
  const needs = waiting
    ? [{ text: `${many(waiting, 'project request is', 'project requests are')} waiting for an answer`, link: { label: 'Science', path: SCIENCE_LINK } }]
    : [];
  return { light: waiting ? 'watch' : 'ok', sentence: `${sentenceList(parts)}.`, needs, figures: [], links: [] };
}

// The Project template and ALL places are not anybody's new project.
async function countDay(conn, from, to) {
  const count = async (sql, args) => Number((await conn.query(sql, args))[0].n);
  return {
    projects: await count(
      `SELECT COUNT(*) AS n FROM science_projects p WHERE p.created_at >= ? AND p.created_at < ?
          AND NOT EXISTS (SELECT 1 FROM science_template t WHERE t.project_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM science_personal_projects pp WHERE pp.project_id = p.id)`,
      [from, to]
    ),
    samples: await count('SELECT COUNT(*) AS n FROM science_samples WHERE created_at >= ? AND created_at < ?', [from, to]),
    waiting: await count("SELECT COUNT(*) AS n FROM science_project_requests WHERE status = 'pending'", [])
  };
}

// A fault here must not stop the module; a failing build is core's "did not answer".
function registerDailyReport(coreApi) {
  if (!coreApi.registerDailyReport) return;
  try {
    coreApi.registerDailyReport(async ({ from, to }) => {
      const conn = await coreApi.pool.getConnection();
      try {
        return reportFrom(await countDay(conn, from, to));
      } finally {
        conn.release();
      }
    }, { area: AREA });
  } catch (err) {
    console.warn(`[science] could not register the daily report: ${err.message}`);
  }
}

module.exports = { registerDailyReport };
