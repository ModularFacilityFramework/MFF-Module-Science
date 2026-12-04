// Projects for another program that calls Science with a core service token
// (docs/MFF-Core_service-tokens.md). First use: Nucleo, before CrystalEye's
// links.* quick requests ([service_source.science_projects] in Nucleo's config,
// Nucleo docs/app-tables.md section 3.3). The caller names the person; Science checks
// the account with core and answers every project that person may read, by the
// same rules as everywhere else (listProjects, services/access.js).
//
// Contract agreed with nucleo and crystaleye (04/12/2026):
//   body   { user: "<MFF username>", app, quick, args }  (args come from CrystalEye's
//          registration and do not change the answer)
//   answer 200 { rows: [{ id, number, title, owner_label, access, can_write, archived,
//          is_template, ... }] } - archived, read-only and the Project template included,
//          with real JSON booleans and an integer id; CrystalEye filters and explains.
//   errors { error: { code, message } }: 400 bad_request, 404 unknown_user; Nucleo shows the text.

class ServiceError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const MAX_USERNAME = 128;

function parseServiceBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ServiceError(400, 'bad_request', 'The body must be a JSON object');
  const user = typeof body.user === 'string' ? body.user.trim() : '';
  if (!user) throw new ServiceError(400, 'bad_request', 'user is required (the MFF username)');
  if (user.length > MAX_USERNAME) throw new ServiceError(400, 'bad_request', 'user is too long');
  return {
    username: user,
    // Kept for the log only.
    app: typeof body.app === 'string' ? body.app.slice(0, 64) : '',
    quick: typeof body.quick === 'string' ? body.quick.slice(0, 64) : ''
  };
}

// CrystalEye's access words: owner, full (may write or manage), read.
const ACCESS_WORD = { owner: 'owner', admin: 'full', write: 'full', read: 'read' };

// One row per project, from listProjects' summary.
function serviceRow(p) {
  return {
    id: Number(p.id),
    number: String(p.number),
    title: String(p.title),
    owner_label: String(p.owner_label || ''),
    access: ACCESS_WORD[p.access] || 'read',
    can_write: p.can_write === true,
    archived: !!p.archived,
    is_template: !!p.is_template,
    // An ALL place is shown as "ALL" (its title) only, without its number.
    is_personal: !!p.is_personal
  };
}

// Is this call one that core vouched for with a service token of `service`?
// An older core ignores serviceRoutes and would let a signed-in person through
// without req.service, so both checks are needed.
function isServiceCall(coreApi, req, service) {
  return coreApi.serviceTokens === true && !!req.service && req.service.name === service;
}

module.exports = { ServiceError, parseServiceBody, serviceRow, isServiceCall, ACCESS_WORD };
