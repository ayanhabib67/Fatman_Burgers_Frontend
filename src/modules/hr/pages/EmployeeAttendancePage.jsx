import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { hrClient } from '@/shared/api/hrClient';
import { useHrAuth } from '@/shared/hr/HrAuthContext';
import { toast } from '@/shared/components/Toast';
import { ReportButton } from '@/modules/hr/components/AttendanceReport';
import { Avatar, CountUp, Empty, fmtHours, fmtTime } from '@/shared/components/ui';
import {
  fmtDay,
  isInsideNow,
  monthLabel,
  monthOf,
  monthRange,
  shiftMonth,
  summarize,
  todayYmd,
  workedMinutes,
} from '@/modules/hr/lib/attendance';

/* One word and one colour a day. */
const STATUS = {
  present: ['Present', 'p-green'],
  late: ['Late', 'p-amber'],
  early: ['Left early', 'p-gold'],
  half: ['Half day', 'p-purple'],
  absent: ['Absent', 'p-red'],
  leave: ['Leave', 'p-blue'],
  off: ['Day off', 'p-grey'],
  holiday: ['Holiday', 'p-grey'],
  today: ['Not in yet', 'p-grey'],
};

const fmtMins = (m) => (m < 60 ? `${m} min` : fmtHours(m));

function noteFor(row) {
  if (!row) return '';
  const bits = [];
  if (row.lateMinutes > 0) bits.push(`${fmtMins(row.lateMinutes)} late`);
  if (row.earlyMinutes > 0 && row.timeIn && row.timeOut) bits.push(`left ${fmtMins(row.earlyMinutes)} early`);
  return bits.join(' · ');
}

function DayRow({ ymd, kind, row, today, now }) {
  const inside = isInsideNow(row, now);
  const [label, pill] = STATUS[kind] || ['', ''];
  const note = noteFor(row);
  const done = row?.timeIn && row?.timeOut;
  return (
    <tr className={`${kind === 'off' || kind === 'holiday' ? 'ts-off' : ''}${ymd === today ? ' ts-today' : ''}`}>
      <td className="ts-date">
        <b>{fmtDay(ymd, { day: 'numeric', month: 'short' })}</b>
        <span>{fmtDay(ymd, { weekday: 'short' })}</span>
      </td>
      <td className="ts-time">
        {row?.timeIn ? fmtTime(row.timeIn) : row?.timeOut ? <span className="ts-miss">No check-in</span> : <span className="ts-none">—</span>}
      </td>
      <td className="ts-time">
        {inside ? (
          <span className="ts-inside">
            <span className="live-dot" /> Inside
          </span>
        ) : row?.timeOut ? (
          fmtTime(row.timeOut)
        ) : row?.timeIn ? (
          <span className="ts-miss">No check-out</span>
        ) : (
          <span className="ts-none">—</span>
        )}
      </td>
      <td className="ts-hours">{done || inside ? fmtHours(workedMinutes(row, now)) : <span className="ts-none">—</span>}</td>
      <td>
        {label ? <span className={`pill ${pill}`}>{label}</span> : null}
        {note ? <span className="ts-note">{note}</span> : null}
      </td>
    </tr>
  );
}

function startMonth(search, today) {
  const m = /^(\d{4})-(\d{1,2})$/.exec(search.get('month') || '');
  if (m) return { year: Number(m[1]), month: Number(m[2]) };
  return monthOf(search.get('date') || today);
}

export default function EmployeeAttendancePage() {
  const { employeeId: param } = useParams();
  const { user, can } = useHrAuth();
  const [search] = useSearchParams();
  const today = todayYmd();
  const employeeId = param === 'me' ? user?._id : param;

  const [month, setMonth] = useState(() => startMonth(search, today));
  const [employee, setEmployee] = useState(null);
  const [byDate, setByDate] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const range = useMemo(() => monthRange(month), [month]);
  const isCurrent = range.start <= today && today <= range.end;

  // Keeps "Inside" and its hours current while the page stays open.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!employeeId) return;
    hrClient
      .get(`/employees/${employeeId}`)
      .then((res) => setEmployee(res.data))
      .catch((err) => toast(err.message, 'error'));
  }, [employeeId]);

  useEffect(() => {
    if (!employeeId) return undefined;
    let alive = true;
    hrClient
      .get(`/attendance?employeeId=${employeeId}&from=${range.start}&to=${range.end}&limit=100`)
      .then((res) => {
        if (!alive) return;
        const map = {};
        for (const row of res.data || []) map[row.workDate] = row;
        setByDate(map);
      })
      .catch((err) => toast(err.message, 'error'));
    return () => {
      alive = false;
    };
  }, [employeeId, range.start, range.end]);

  const { sum, kinds } = useMemo(
    () => summarize(employee, byDate || {}, range.days, today),
    [employee, byDate, range.days, today]
  );

  // Newest day first; nothing after today, nothing before they joined.
  const shown = useMemo(
    () => kinds.filter(({ ymd, kind }) => ymd <= today && kind !== 'before' && kind !== 'future').reverse(),
    [kinds, today]
  );

  return (
    <section className="stack">
      <div className="page-head animate-fade-in">
        <div className="flex items-center gap-4">
          <Avatar name={employee?.displayName} src={employee?.photoUrl} size={72} />
          <div>
            <h2>{employee?.displayName || '…'}</h2>
            <p>
              {employee ? (
                <>
                  <b className="num text-[var(--ink)]">#{employee.employeeNumber}</b>
                  {employee.designation ? ` · ${employee.designation}` : ''} · Duty {fmtTime(employee.dutyStart)} –{' '}
                  {fmtTime(employee.dutyEnd)}
                </>
              ) : (
                'Loading…'
              )}
            </p>
          </div>
        </div>
        <div className="page-head-actions">
          <div className="stepper">
            <button type="button" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label="Month before">
              ‹
            </button>
            <div className="stepper-label">
              <b>{monthLabel(month)}</b>
              <span>
                {fmtDay(range.start, { day: 'numeric', month: 'short' })} – {fmtDay(range.end, { day: 'numeric', month: 'short' })}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMonth((m) => shiftMonth(m, 1))}
              disabled={isCurrent}
              className="disabled:opacity-25"
              aria-label="Next month"
            >
              ›
            </button>
          </div>
          {employeeId ? (
            <ReportButton month={month} employeeId={employeeId}>
              Download PDF
            </ReportButton>
          ) : null}
          {can('hr.attendance') ? (
            <Link to="/hr/attendance" className="btn-ghost">
              ← Attendance
            </Link>
          ) : null}
          {can('hr.staff.edit') ? (
            <Link to={`/hr/directory/${employeeId}`} className="btn-ghost">
              ✎ Edit
            </Link>
          ) : null}
        </div>
      </div>

      <div className="ts-stats">
        {[
          ['Present', sum.present, 'var(--matcha)'],
          ['Late', sum.late, '#e0a21c'],
          ['Left early', sum.early, 'var(--mustard)'],
          ['Half day', sum.half, 'var(--plum)'],
          ['Absent', sum.absent, 'var(--ketchup)'],
          ['Leave', sum.leave, 'var(--sky)'],
        ].map(([label, n, c], i) => (
          <div key={label} className={`ts-stat rise${n ? '' : ' zero'}`} style={{ '--c': c, '--i': i + 1 }}>
            <b>
              <CountUp value={n} />
            </b>
            <span>{label}</span>
          </div>
        ))}
        <div className="ts-stat rise" style={{ '--c': 'var(--ink)', '--i': 7 }}>
          <b>
            <CountUp value={Math.round((sum.minutes / 60) * 10) / 10} decimals={1} />
            <small>hrs</small>
          </b>
          <span>Worked</span>
        </div>
      </div>

      {!byDate || !employee ? (
        <div className="skeleton h-[480px]" />
      ) : shown.length ? (
        <div className="data-card overflow-x-auto">
          <table className="data-table ts-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>In</th>
                <th>Out</th>
                <th>Hours</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ ymd, kind, row }) => (
                <DayRow key={ymd} ymd={ymd} kind={kind} row={row} today={today} now={now} />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="No days yet" hint="Nothing to show for this month." />
      )}
    </section>
  );
}
