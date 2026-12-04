// Core's user help (core v0.1.303): HelpIcon opens the help panel at a section of
// this module's help page, HelpTip shows a field tip from docs/help/science/tips.md.
// The help text lives in MFF-docs (docs/help/science/), written through mff-docs.
// Science registers one dashboard tab, key "science", so every link goes to page
// "science" (sections by anchor) and every tip to the "## science" group, falling
// back to "## common". On an older core both draw nothing (a tip draws its children).
import React from 'react';

const MODULE = 'science';
const PAGE = 'science';

export function Help({ coreApi, anchor, label }) {
  const HelpIcon = coreApi.ui && coreApi.ui.HelpIcon;
  return HelpIcon ? <HelpIcon module={MODULE} page={PAGE} anchor={anchor} label={label} /> : null;
}

// Without children: a small "i" after a label.
export function Tip({ coreApi, tipKey, anchor, children }) {
  const HelpTip = coreApi.ui && coreApi.ui.HelpTip;
  if (!HelpTip) return children || null;
  return <HelpTip module={MODULE} tab={PAGE} tipKey={tipKey} anchor={anchor}>{children}</HelpTip>;
}
