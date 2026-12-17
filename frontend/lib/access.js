// Science's pages (module.manifest.json "pages"), as core's Access page sets
// them per person: none, read or write. Administrators and developers always
// have write. Page level says which screens a person may use or change;
// project access still says whose data.
export const PAGES = { projects: 'projects', materials: 'materials', samples: 'samples', requests: 'requests', approvals: 'project_approvals' };

// { has(key), canWrite(key) }. While core is still loading, everything is
// allowed so that saved tabs are not reset; the server checks every call anyway.
// A core without canWrite (before v0.1.328) has no read-only pages.
export function usePageAccess(coreApi) {
  const access = coreApi.useModuleAccess('science');
  const ready = !!access && !access.loading;
  const pages = ready && Array.isArray(access.pages) ? access.pages : null;
  const has = (key) => !ready || pages === null || pages.includes(key);
  const canWrite = (key) => has(key) && (!ready || typeof access.canWrite !== 'function' || access.canWrite(key) !== false);
  return { has, canWrite };
}
