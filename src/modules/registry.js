/**
 * HR portal navigation. Kept short on purpose: four big tabs, the rest under "More".
 * POS till stays at /till/ (static).
 */
export const TILL_URL = '/till/';

const ALL = ['admin', 'employee'];

export const mainNav = [
  { key: 'home', label: 'Home', path: '/hr', end: true, roles: ALL },
  { key: 'staff', label: 'Staff', path: '/hr/directory', roles: ['admin'] },
  { key: 'attendance', label: 'Attendance', path: '/hr/attendance', end: true, roles: ['admin'] },
  { key: 'timesheets', label: 'Timesheets', path: '/hr/timesheets', roles: ['admin'] },
  // Staff who sign in see their own month instead
  { key: 'mine', label: 'My timesheet', path: '/hr/timesheets/me', roles: ['employee'] },
  { key: 'leave-me', label: 'Leave', path: '/hr/leave', roles: ['employee'] },
];

export const moreNav = [
  { key: 'leave', label: 'Leave & approvals', path: '/hr/leave', roles: ['admin'] },
  { key: 'overtime', label: 'Overtime', path: '/hr/overtime', roles: ALL },
  { key: 'corrections', label: 'Attendance corrections', path: '/hr/corrections', roles: ALL },
  { key: 'board', label: 'Who is in (live board)', path: '/hr/staff', roles: ALL },
  { key: 'logs', label: 'Punch logs', path: '/hr/logs', roles: ['admin'] },
  { key: 'devices', label: 'Gate machines', path: '/hr/devices', roles: ['admin'] },
  { key: 'shifts', label: 'Shifts', path: '/hr/shifts', roles: ['admin'] },
  { key: 'till', label: 'Open POS till', path: TILL_URL, external: true, roles: ALL },
];

const forRole = (items, role) => items.filter((i) => i.roles.includes(role || 'employee'));

export const mainNavFor = (role) => forRole(mainNav, role);
export const moreNavFor = (role) => forRole(moreNav, role);

export function isPosOnly(role) {
  return role === 'pos';
}
