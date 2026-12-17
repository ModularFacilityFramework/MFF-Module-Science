// What both sharing screens give core's boxes of names (coreApi.ui.PeopleBoxes,
// core 0.1.389): the boxes and who may be added.

export const SHARE_BOXES = [
  { key: 'write', title: 'Write (can run jobs)', empty: 'Nobody can write.' },
  { key: 'read', title: 'Read', main: true, empty: 'Nobody can only read.' }
];

// Users and groups in one list, from GET /science/share-targets; never the owner.
export function shareChoices(targets, ownerId) {
  if (!targets) return [];
  return [
    ...targets.users.filter((u) => u.id !== ownerId).map((u) => ({ type: 'user', id: u.id, name: u.label })),
    ...targets.groups.map((g) => ({ type: 'group', id: g.id, name: g.label }))
  ];
}
