// Call after anything that changes who sees or writes which project (or what it
// is called), so core's project tabs and lock states read it again.
export function projectsChanged(coreApi) {
  coreApi.notifyProjectsChanged();
}
