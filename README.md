# MFF-Module-Science

The `science` module of MFF (display name **Science**): research work per project.

## What it does today

- **Projects**: a number (P-0001), title, optional text, one owner (who can hand it over) and a stored folder path. The Projects tab lists the projects a user can reach and opens the project page (overview, items, materials, sharing).
- **Sharing**: share a project with a user or a group, read by default, raised to write, already in the "New project" form (nobody chosen at first) and afterwards on the project's Sharing tab, where the owner, administrators and developers add, change and remove shares at once. Access adds up (the highest grant wins). Administrators and developers see and manage every project. Access control is at the application level only; this module sets no file permissions.
- **History**: every creation, share, level change, unshare, hand-over, rename, archive, restore and deletion is recorded with who and when (`science_project_log`, `backend/services/projectLog.js`), and shown on the project's History tab to its owner, administrators and developers. The rows outlive a deleted project.
- **Delete**: the owner, administrators and developers delete a project after typing its number. Gone: the project, its shares, its list of items and its links to materials. Kept: the material records, every module's own data and files, the project folder, all raw data (Science never deletes files) and the history. The Project template and an ALL place cannot be deleted.
- **ALL place** (`science_personal_projects`, `backend/services/personal.js`): an administrator or developer can make an unshared project they own their ALL place ("Make this my ALL place"): it is renamed ALL, shown in Science without its number, and can then not be shared, handed over, archived or deleted. One per person. The view of everything the person can read is not built yet.
- **Materials**: proteins, complexes and ligands. Each record has an owner and is private or public. Public records can be linked into anyone's projects; private ones only into projects owned by their owner. One record can be in many projects.
- **A project before project work**: someone who can write in no project (the Project template and archived projects do not count) cannot create one. Exceptions, who create directly with no request and no approval even with no project yet (the user's order of 03/12/2026): administrators, developers, the core roles facility_staff, facility_manager and facility_superuser, and anyone whose core job position is PI, Staff, Postdoc, Senior Postdoc, RA, SRA, Technician, SO or SSO (`DIRECT_POSITIONS` in `backend/services/membership.js`). Students, "Other", any other position and no position set still need an approved request for their first project. Someone who has a project may create as many as they want: there is no limit on the number, and disk quotas, later, are the only limit planned. On core 0.1.227 or later, core's rule (this one, plus core's setting "people with a project may create more") decides who may create, in Science too, except for the direct creators above, whom Science always lets create. The rules are in `backend/services/membership.js`; modules ask `GET /external/project-status`.
- **Request a project**: such a person asks on the "Project requests" tab (title, a short text, optionally a group and a PI). An approver creates it, with the requester as owner, or declines, with an optional note. Approvers are administrators, developers and whoever is granted the page "Approve project requests" (Setup -> Preferences -> Access). A decision is shown inside Science until seen, and on core 0.1.227 or later the requester is also notified through core (`backend/services/coreExtras.js`). Removing or lowering a share is always allowed, with a warning when it leaves someone with no project.
- **Old local projects**: a module can import the projects it kept itself before using Science, each owned by the user it acts for (`POST /external/project-imports`). Only modules can call it, never people. No approval is needed, even for someone's first project. It is safe to repeat, and each import is recorded with the module that made it (`backend/services/imports.js`). Science cannot check that a project really is old: that is the calling module's duty.
- **Items**: every job or object another module records against a project, shown on the project page. An item from a module the viewer cannot use is greyed out.
- **Project template**: one project that Science creates itself, once, on a new or an existing installation (`backend/services/template.js`). Its owner is the first administrator or developer; everyone has read access, which the owner can change. It is the example project, and it holds the work modules did before projects existed. In it each person sees only the items they made; its owner, administrators and developers see all.
- **API for other modules** (`/external/...`, call it through `coreApi.callModule` with `"science"` in the module's `requires`): list projects, ask whether a user has a project, check a user's access to one, read, register and remove items, move older work into the Project template, and import old local projects. See `backend/routes/externalRoutes.js`.
- **Projects provider** (feeds core's shared project picker): `backend/services/projectsProvider.js` is registered with core where it serves projects itself (so a project member needs no Science grant). It also answers core 0.1.271's `createsDirectly(user)` with the same direct-creator list, so core's project tabs let those people create too, and offers per-module item counts, a project's items, the same status, project requests, and the calls for core's registration approval screen, used by core 0.1.227 or later. `frontend/projectsProvider.js` is the fallback for an older core. After a change to who sees or writes a project, Science's pages tell core, so its project tabs refresh (`frontend/lib/projectsChanged.js`).

Look: core's layout of v0.1.275. Every colour is one of core's theme variables (`var(--brand)`, `var(--line)` ...), set in `frontend/lib/ui.js`, so dark mode works; no hex colours anywhere. Buttons are primary, secondary or danger (delete only). No page headings and no outer padding of its own (core pads the page). Its left-menu icon is "Sc". User help (core 0.1.303 on): the text is in MFF-docs `docs/help/science/` (written through mff-docs); `frontend/lib/help.js` puts core's "?" (`HelpIcon`) at the right of each tab row, opening that tab's section, and "i" tips (`HelpTip`, keys from `tips.md`) on form fields and column headers (third element of a `sortHeaders` column). A new field or column gets its tip in `tips.md` in the same change. On an older core they draw nothing. On an older core the variables do not exist and the pages show with the browser's plain colours.

- **Sample declarations** (ported from the old NUSBF app's "Sample Details", 04/12/2026): tab "Sample declarations" (all projects) and a project's "Samples" sub-tab. A declaration has a sample name (acronym, required), function, source and expression organism (free text), its PIs (people whose core job position is PI) and users, and one project. Seen by anyone who can read its project, its maker, the people named on it, administrators and developers; added, changed and deleted with Write access on the project (not the Project template, not an archived project). Every add, change, move and delete is in the project's History. Deleting a project keeps its declarations, with no project (its maker, the people named, administrators and developers still see them). Tables `science_samples`, `science_sample_people`; rules in `backend/services/samples.js`, routes in `backend/routes/sampleRoutes.js` (`GET/POST /samples`, `GET /samples/choices`, `PUT/DELETE /samples/:id`).
- **Nucleo's project list** (for CrystalEye's plate links): `POST /science/service/projects` `{user, app, quick, args}` -> `{rows: [{id, number, title, owner_label, access: owner|full|read, can_write, archived, is_template, is_personal}]}`, every project that MFF user may read, archived ones and the Project template included (CrystalEye filters). Only a core service token for service `nucleo` opens it (manifest `serviceRoutes`, path `/service`; `backend/routes/serviceRoutes.js`); a person's token is refused. Errors are `{error: {code, message}}`: 400 `bad_request`, 401 `unauthorized`, 404 `unknown_user` (no such account, or it cannot sign in). Needs core 0.1.301 or later for people without a Science grant (`findServiceUser` with `moduleAccess: false`); an older core refuses them. The token is issued on the server with core's `node App_backend/install/service-token.js issue --service nucleo --module science --out FILE`; no `.env` key.

Every table sorts with core's shared helpers (two buttons per column, natural order, the choice saved per user; core 0.1.223 or later). The module has no sorting of its own for tables: use `frontend/lib/sorting.js` for any new one.

Not built yet: sample declarations, BAG, shipments.

## Quick start

```bash
nvm exec 20 npm install
nvm exec 20 npm run lint
nvm exec 20 npm test
```

There is no local dev harness and no `npm run dev`: to run the module, `git clone` it into a real mff-core checkout's `App_frontend/src/core/science/` (see `docs/MFF-Core_module-database-provisioning.md`).

## Structure

```
module.manifest.json    # id, label, version, tablePrefix, mountPath
backend/
  db/schema.sql         # the single source of truth for this module's tables
  routes/               # projectRoutes, requestRoutes, materialRoutes (UI), externalRoutes (other modules)
  services/             # access rules (pure, unit-tested), people, project queries, membership, requests, approval assignment, newer core features, items, the Project template, old-project imports
  tests/                # node --test unit tests
frontend/
  components/           # Dashboard, ProjectsTab, ProjectPage, SharingPanel, MaterialsTab, RequestsTab ...
  lib/                  # shared styles, page-state and table-sorting wrappers, project-tabs refresh
docs/                   # link to the shared docs repo
```

Optional setting: `MODULE_SCIENCE_DATA_BASE_DIR` in core's `.env` (an absolute path). When set, each new project gets the stored path `<base>/projects/P-0001_<short-title>`.
