/**
 * HR portal navigation. Kept short on purpose: four big tabs, the rest under "More".
 * POS till stays at /till/ (static).
 */
export const TILL_URL = '/till/';

/* `perms`: any of these opens the page (Department permissions, 22 Dec 2026). `own`: the page as staff see
   it, only their own things; it is left out for someone who has the full page. */
const mainNav = [
  { key: 'home', label: 'Home', path: '/hr', end: true, perms: ['hr.home', 'hr.mine'] },
  { key: 'staff', label: 'Staff', path: '/hr/directory', perms: ['hr.staff'] },
  { key: 'attendance', label: 'Attendance', path: '/hr/attendance', end: true, perms: ['hr.attendance'] },
  { key: 'mine', label: 'My timesheet', path: '/hr/timesheets/me', perms: ['hr.mine'], own: true },
  { key: 'leave-me', label: 'Leave', path: '/hr/leave', perms: ['hr.mine'], own: true, unless: 'hr.leave' },
  { key: 'permissions', label: 'Permissions', path: '/hr/permissions', superOnly: true },
  { key: 'activity', label: 'Activity', path: '/hr/activity', superOnly: true },
];

const moreNav = [
  { key: 'leave', label: 'Leave & approvals', path: '/hr/leave', perms: ['hr.leave'] },
  { key: 'overtime', label: 'Overtime', path: '/hr/overtime', perms: ['hr.overtime'] },
  { key: 'corrections', label: 'Attendance corrections', path: '/hr/corrections', perms: ['hr.corrections', 'hr.mine'] },
  { key: 'board', label: 'Who is in (live board)', path: '/hr/staff', perms: ['hr.board'] },
  { key: 'logs', label: 'Punch logs', path: '/hr/logs', perms: ['hr.logs'] },
  { key: 'devices', label: 'Gate machines', path: '/hr/devices', perms: ['hr.devices'] },
  { key: 'shifts', label: 'Shifts', path: '/hr/shifts', perms: ['hr.shifts'] },
];

const openFor = (user, can) => (item) => {
  if (item.superOnly) return Boolean(user?.isSuper);
  if (item.own && (user?.isSuper || (item.unless && can(item.unless)))) return false;
  return can(...item.perms);
};

export const mainNavFor = (user, can) => mainNav.filter(openFor(user, can));
export const moreNavFor = (user, can) => {
  const items = moreNav.filter(openFor(user, can));
  const onTill = user?.isSuper || (user?.perms || []).some((k) => !k.startsWith('hr.'));
  return onTill ? [...items, { key: 'till', label: 'Open POS till', path: TILL_URL, external: true }] : items;
};

/** Where HR opens for this person; '' when they have nothing in HR. */
export const firstPageFor = (user, can) => [...mainNavFor(user, can), ...moreNavFor(user, can)].find((i) => !i.external)?.path || '';
