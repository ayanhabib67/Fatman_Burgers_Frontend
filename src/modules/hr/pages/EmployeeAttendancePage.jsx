import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { hrClient } from '@/shared/api/hrClient';
import { useHrAuth } from '@/shared/hr/HrAuthContext';
import { toast } from '@/shared/components/Toast';
import { Avatar, CountUp, fmtHours, fmtTime } from '@/shared/components/ui';
import {
  KINDS,
  dayTags,
  fmtDay,
  monthLabel,
  monthOf,
  monthRange,
  shiftMonth,
  summarize,
  todayYmd,
  weekdayOf,
  workedMinutes,
} from '@/modules/hr/lib/attendance';

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function startMonth(search, today) {
  const m = /^(\d{4})-(\d{1,2})$/.exec(search.get('month') || '');
  if (m) return { year: Number(m[1]), month: Number(m[2]) };
  return monthOf(search.get('date') || today);
}

export default function EmployeeAttendancePage() {
  const { employeeId: param } = useParams();
  const { user } = useHrAuth();
  const [search] = useSearchParams();
  const today = todayYmd();
  const employeeId = param === 'me' ? user?._id : param;
  const isAdmin = user?.hrRole === 'admin';

  const [month, setMonth] = useState(() => startMonth(search, today));
  const [employee, setEmployee] = useState(null);
  const [byDate, setByDate] = useState(null);
  const range = useMemo(() => monthRange(month), [month]);
  const isCurrent = range.start <= today && today <= range.end;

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

  const lead = (weekdayOf(range.start) + 6) % 7; // Monday first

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
          {isAdmin ? (
            <>
              <Link to="/hr/timesheets" className="btn-ghost">
                ← All
              </Link>
              <Link to={`/hr/directory/${employeeId}`} className="btn-ghost">
                ✎ Edit
              </Link>
            </>
          ) : null}
        </div>
      </div>

      <div className="tiles">
        <div className="tile rise tone-green" style={{ '--i': 1 }}>
          <span className="tile-n">
            <CountUp value={sum.present} />
          </span>
          <span className="tile-l">Present</span>
        </div>
        <div className="tile rise tone-amber" style={{ '--i': 2 }}>
          <span className="tile-n">
            <CountUp value={sum.late} />
          </span>
          <span className="tile-l">Late</span>
        </div>
        <div className="tile rise tone-red" style={{ '--i': 3 }}>
          <span className="tile-n">
            <CountUp value={sum.absent} />
          </span>
          <span className="tile-l">Absent</span>
        </div>
        <div className="tile rise tone-gold" style={{ '--i': 4 }}>
          <span className="tile-n">
            <CountUp value={Math.round((sum.minutes / 60) * 10) / 10} decimals={1} />
            <small>hrs</small>
          </span>
          <span className="tile-l">
            Worked{sum.leave ? ` · ${sum.leave} leave` : ''}
          </span>
        </div>
      </div>

      {!byDate || !employee ? (
        <div className="skeleton h-[480px]" />
      ) : (
        <div className="cal">
          {DOW.map((d) => (
            <div key={d} className="cal-dow">
              {d}
            </div>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <div key={`pad-${i}`} className="cal-day pad" aria-hidden />
          ))}
          {kinds.map(({ ymd, kind, row }, d) => {
            const k = ymd === today && kind === 'today' ? 'today' : kind;
            const dayNum = Number(ymd.slice(8));
            const tags = dayTags(row);
            return (
              <div key={ymd} className={`cal-day k-${k}`} style={{ '--d': d }}>
                <div className="cal-date">
                  <b>{dayNum}</b>
                  <span>
                    {dayNum === 1 || d === 0 ? fmtDay(ymd, { month: 'short' }) : fmtDay(ymd, { weekday: 'short' })}
                  </span>
                </div>
                {KINDS[kind]?.label ? (
                  <span className={`pill ${KINDS[kind].pill} self-start`}>{KINDS[kind].label}</span>
                ) : null}
                {row?.timeIn ? (
                  <span className="cal-times">
                    {fmtTime(row.timeIn)} → {row.currentlyInside ? 'inside' : fmtTime(row.timeOut)}
                  </span>
                ) : null}
                {tags.length ? <span className="text-[11.5px] font-bold text-[var(--amber)]">{tags.join(' · ')}</span> : null}
                {row?.timeIn ? <span className="cal-hours">{fmtHours(workedMinutes(row))}</span> : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
