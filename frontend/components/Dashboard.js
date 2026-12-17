// This module's top-level content - the component passed to registerDashboardTab
// in frontend/index.js. Core's Dashboard wrapper already pads the page, so this
// starts directly with its own sub-tab bar (docs/MFF-Core_module-ui-guide.md).
// Who may open the module, and each of its pages (none, read or write), is core's
// decision on its Access page; whose data someone may see or change is decided
// by the module's backend (project access).
import React, { useCallback, useEffect, useState } from 'react';
import ProjectsTab from './ProjectsTab';
import MaterialsTab from './MaterialsTab';
import RequestsTab from './RequestsTab';
import SamplesPanel from './SamplesPanel';
import SetupTab from './SetupTab';
import { ui } from '../lib/ui';
import { Help } from '../lib/help';
import { usePageStateSafe } from '../lib/usePageStateSafe';
import { usePageAccess, PAGES } from '../lib/access';

const TABS = [
  { key: 'projects', label: 'Projects', component: ProjectsTab },
  { key: 'materials', label: 'Materials', component: MaterialsTab },
  { key: 'samples', label: 'Sample declarations', component: SamplesPanel },
  { key: 'requests', label: 'Project requests', component: RequestsTab },
  { key: 'setup', label: 'Setup', component: SetupTab }
];
const TAB_KEYS = TABS.map((t) => t.key);
// The section of the help page (docs/help/science/science.md) for each tab.
const HELP_ANCHOR = { projects: 'projects', materials: 'materials', samples: 'samples', requests: 'requests', setup: 'setup' };

// The Project requests tab also holds the approvers' list. Setup is closed unless granted.
const tabVisible = (pages, key) => {
  if (key === 'requests') return pages.has(PAGES.requests) || pages.has(PAGES.approvals);
  return key === 'setup' ? pages.granted(PAGES.setup) : pages.has(PAGES[key]);
};

// What the user should know about their projects, above every tab but Requests.
function Notices({ info, isApprover, waitingForApprover, open }) {
  const lines = [];
  if (info && info.new_decisions.length) {
    for (const r of info.new_decisions) {
      lines.push([`d${r.id}`, `Your project request "${r.title}" was ${r.status}.`, 'See it']);
    }
  } else if (info && !info.has_project && info.can_request) {
    if (info.pending_request) {
      lines.push(['waiting', `Your project request "${info.pending_request.title}" is waiting for a decision.`, 'See it']);
    } else {
      lines.push(['none', 'You have no project yet. You need one before you can run or record project work.', 'Request a project']);
    }
  }
  if (isApprover && waitingForApprover > 0) {
    lines.push(['review', `${waitingForApprover} project request${waitingForApprover === 1 ? ' is' : 's are'} waiting for a decision.`, 'Review']);
  }
  return lines.map(([key, text, button]) => (
    <div key={key} style={{ ...ui.hint, display: 'block' }}>
      {text} <button style={{ ...ui.button(), marginLeft: '8px' }} onClick={open}>{button}</button>
    </div>
  ));
}

function Dashboard({ coreApi }) {
  const { api } = coreApi;
  const [activeTab, setActiveTab] = usePageStateSafe(coreApi, 'science.main.tab', 'projects', TAB_KEYS);
  const pages = usePageAccess(coreApi);
  const tabs = TABS.filter((t) => tabVisible(pages, t.key));
  const current = tabs.find((t) => t.key === activeTab) || tabs[0] || null;
  const Active = current ? current.component : null;
  // May this user see project requests to decide (core's "project_approvals" page)?
  const isApprover = pages.has(PAGES.approvals);
  const [info, setInfo] = useState(null);
  const [waitingForApprover, setWaiting] = useState(0);

  const refresh = useCallback(() => {
    // A failure leaves what was there: the tabs report their own errors.
    api.get('/science/status').then((res) => setInfo(res.data)).catch(() => {});
    if (isApprover) api.get('/science/approvals').then((res) => setWaiting(res.data.pending)).catch(() => {});
  }, [api, isApprover]);
  const currentKey = current ? current.key : null;
  useEffect(refresh, [refresh, currentKey]);

  if (!current) return <div style={ui.empty}>You have no Science pages. An administrator can give you access on core's Access page.</div>;

  return (
    <div>
      <div style={ui.tabBar}>
        {tabs.map((tab) => (
          <div key={tab.key} style={ui.tab(tab.key === current.key)} onClick={() => setActiveTab(tab.key)}>
            {tab.label}{tab.key === 'requests' && isApprover && waitingForApprover > 0 && <span style={ui.chip('warn')}>{waitingForApprover}</span>}
          </div>
        ))}
        <div style={{ marginLeft: 'auto', alignSelf: 'center', padding: '0 8px' }}><Help coreApi={coreApi} anchor={HELP_ANCHOR[current.key]} label={current.label} /></div>
      </div>
      <div style={ui.panel}>
        {current.key !== 'requests' && tabVisible(pages, 'requests') && <Notices info={info} isApprover={isApprover} waitingForApprover={waitingForApprover} open={() => setActiveTab('requests')} />}
        <Active coreApi={coreApi} info={info} isApprover={isApprover} refresh={refresh} />
      </div>
    </div>
  );
}

export default Dashboard;
