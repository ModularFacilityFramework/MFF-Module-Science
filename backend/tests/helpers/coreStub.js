// What core's coreApi.isAdministrator answers (core 0.1.394): developer and administrator.
// Requiring this file gives the access rules that answer.
const ADMIN = ['administrator', 'developer'];
require('../../services/access').setCore({
  isAdministrator: (user) => ((user && user.roles) || []).some((r) => ADMIN.includes(String(r).toLowerCase()))
});
