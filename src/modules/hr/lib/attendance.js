// Shared date + status helpers for Attendance and Timesheets.
// Attendance months are calendar months: 1st to the last day (HR setting attendanceCutoffDay = 1).

export const CUTOFF = 1;

export const pad = (n) => String(n).padStart(2, '0');

export const ymdOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A moment as a Pakistan date, whatever the browser's clock zone is. */
export function karachiYmd(when = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(when));
  } catch {
    return ymdOf(new Date(when));
  }
}

export const todayYmd = () => karachiYmd();

/** First day that counts: joining date, else the day they were added. */
export function startDate(emp) {
  if (emp?.joiningDate) return emp.joiningDate;
  return emp?.createdAt ? karachiYmd(emp.createdAt) : null;
}

/** Time now in Pakistan as "HH:mm". */
export function nowHm() {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    const d = new Date();
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
}

/** Today's duty is over (day shifts only), so no punch means absent. */
function dutyOver(emp) {
  const start = (emp?.dutyStart || '09:00').slice(0, 5);
  const end = (emp?.dutyEnd || '17:00').slice(0, 5);
  if (end <= start) return false;
  return nowHm() > end;
}

export function addDays(ymd, n) {
  const d = new Date(`${ymd}T12:00:00`);
  d.setDate(d.getDate() + n);
  return ymdOf(d);
}

export const weekdayOf = (ymd) => new Date(`${ymd}T12:00:00`).getDay();

export function fmtDay(ymd, opts = { weekday: 'short', day: 'numeric', month: 'short' }) {
  try {
    return new Intl.DateTimeFormat('en-GB', opts).format(new Date(`${ymd}T12:00:00`));
  } catch {
    return ymd;
  }
}

/** Which attendance month a date falls in (with a cutoff of 26: 26 Nov → December). */
export function monthOf(ymd, cutoff = CUTOFF) {
  const [y, m, d] = String(ymd).split('-').map(Number);
  let year = y;
  let month = m;
  if (cutoff > 1 && d >= cutoff) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return { year, month };
}

export function shiftMonth({ year, month }, delta) {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

export function monthRange({ year, month }, cutoff = CUTOFF) {
  const prev = shiftMonth({ year, month }, -1);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const start = cutoff > 1 ? `${prev.year}-${pad(prev.month)}-${pad(cutoff)}` : `${year}-${pad(month)}-01`;
  const end = cutoff > 1 ? `${year}-${pad(month)}-${pad(cutoff - 1)}` : `${year}-${pad(month)}-${pad(last)}`;
  const days = [];
  for (let d = start; d <= end; d = addDays(d, 1)) days.push(d);
  return { start, end, days };
}

export function monthLabel({ year, month }) {
  try {
    return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(
      new Date(`${year}-${pad(month)}-01T12:00:00`)
    );
  } catch {
    return `${month}/${year}`;
  }
}

/** Off day from the person's weekly roster, else their shift's working days (Mon–Sat). */
export function isOffDay(emp, ymd) {
  return isOffWeekday(emp, weekdayOf(ymd));
}

/** Weekdays (0 = Sunday) this person has off. */
export const offWeekdays = (emp) => [0, 1, 2, 3, 4, 5, 6].filter((wd) => isOffWeekday(emp, wd));

export function isOffWeekday(emp, wd) {
  const roster = (emp?.weeklyRoster || []).find((r) => Number(r.weekday) === wd);
  if (roster) return Boolean(roster.off);
  const working = emp?.shift?.workingDays;
  const days = Array.isArray(working) && working.length ? working : [1, 2, 3, 4, 5, 6];
  return !days.includes(wd);
}

export const KINDS = {
  present: { label: 'Present', pill: 'p-green' },
  late: { label: 'Late', pill: 'p-amber' },
  early: { label: 'Left early', pill: 'p-gold' },
  half: { label: 'Half day', pill: 'p-purple' },
  absent: { label: 'Absent', pill: 'p-red' },
  leave: { label: 'Leave', pill: 'p-blue' },
  off: { label: 'Day off', pill: 'p-grey' },
  holiday: { label: 'Holiday', pill: 'p-grey' },
  today: { label: 'Not in yet', pill: 'p-grey' },
  future: { label: '', pill: '' },
  before: { label: 'Not joined', pill: 'p-grey' },
};

/** One simple word for a day: present, late, absent, leave, off… */
export function dayKind(row, emp, ymd, today = todayYmd()) {
  const from = startDate(emp);
  // Before the joining date, unless the gate machine shows them at work that day (the machine's
  // history often starts before HR added the person).
  if (from && ymd < from && !(row && (row.timeIn || row.timeOut))) return 'before';
  if (row) {
    const s = row.status;
    if (s === 'Leave' || s === 'Lieu' || s === 'Official-leave') return 'leave';
    if (s === 'Public-holiday') return 'holiday';
    if (s === 'Half-day') return 'half';
    if (s === 'Absent') return 'absent';
    if (s === 'Early-departure') return 'early';
    if (row.timeIn) return row.lateMinutes > 0 || s === 'Late' ? 'late' : 'present';
    // Left at night but the check-in never came through: they worked, the check-in is missing.
    if (s === 'Missing Check-In') return 'present';
    if (s === 'Weekend') return 'off';
  }
  if (ymd > today) return 'future';
  if (isOffDay(emp, ymd)) return 'off';
  if (ymd === today) return dutyOver(emp) ? 'absent' : 'today';
  return 'absent';
}

/** Small extra notes shown next to the status. */
export function dayTags(row) {
  if (!row) return [];
  const tags = [];
  if (row.lateMinutes > 0) tags.push(`${row.lateMinutes}m late`);
  if (row.earlyMinutes > 0 && row.timeOut) tags.push(`Left ${row.earlyMinutes}m early`);
  if (row.status === 'Missing Check-Out') tags.push('No check-out');
  if (row.status === 'Missing Check-In') tags.push('No check-in');
  return tags;
}

/* A night duty is at most ~12 hours: "inside" older than this is a day the server has not closed yet,
   not someone still at work. */
const INSIDE_FRESH_MS = 18 * 60 * 60 * 1000;

/** Checked in and still at work right now. */
export function isInsideNow(row, now = Date.now()) {
  if (!row?.currentlyInside || !row.timeInAt) return false;
  const since = now - new Date(row.timeInAt).getTime();
  return since >= 0 && since < INSIDE_FRESH_MS;
}

/** Minutes worked; for someone still inside, counts up to now. */
export function workedMinutes(row, now = Date.now()) {
  if (!row) return 0;
  if (row.workingMinutes) return row.workingMinutes;
  if (isInsideNow(row, now)) {
    return Math.max(0, Math.round((now - new Date(row.timeInAt).getTime()) / 60000));
  }
  return row.grossMinutesInside || 0;
}

/** Month totals for one person. */
export function summarize(emp, rowsByDate, days, today = todayYmd()) {
  const sum = { present: 0, late: 0, early: 0, absent: 0, leave: 0, half: 0, off: 0, minutes: 0, overtime: 0 };
  const kinds = days.map((ymd) => {
    const row = rowsByDate[ymd];
    const kind = dayKind(row, emp, ymd, today);
    if (kind === 'present' || kind === 'late' || kind === 'early') sum.present += 1;
    if (kind === 'late') sum.late += 1;
    if (kind === 'early') sum.early += 1;
    if (kind === 'absent') sum.absent += 1;
    if (kind === 'leave') sum.leave += 1;
    if (kind === 'half') sum.half += 1;
    if (kind === 'off' || kind === 'holiday') sum.off += 1;
    sum.minutes += workedMinutes(row);
    sum.overtime += row?.overtimeMinutes || 0;
    return { ymd, kind, row };
  });
  return { sum, kinds };
}
