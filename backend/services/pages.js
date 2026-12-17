// Science's pages (module.manifest.json "pages"). Core's Access page sets each
// one per person to none, read or write; administrators and developers always
// have write. coreApi.requirePage asks for read on GET and write on any other
// method (POSTs that only look are listed in the manifest's "readRoutes").
// Page level says which screens; project access still says whose data.
const PAGES = {
  projects: 'projects',
  materials: 'materials',
  samples: 'samples',
  requests: 'requests',
  approvals: 'project_approvals',
  setup: 'setup'
};
const ALL_PAGES = Object.values(PAGES);

// Sign-in, then core's page check: one page key, or a list (any of them).
const pageAuth = (coreApi, keys) => [coreApi.authenticateToken, coreApi.requirePage(keys)];

module.exports = { PAGES, ALL_PAGES, pageAuth };
