import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { hrClient } from '@/shared/api/hrClient';
import { toast } from '@/shared/components/Toast';
import { MonthReport } from '@/modules/hr/components/AttendanceReport';
import { Avatar, BigTime, CountUp, Empty, fmtHours } from '@/shared/components/ui';
import { KINDS, addDays, dayKind, dayTags, fmtDay, isInsideNow, monthOf, todayYmd, workedMinutes } from '@/modules/hr/lib/attendance';

const FILTERS = [
  { key: 'came', label: 'Came in', tone: 'green', test: (r) => ['present', 'late', 'early', 'half'].includes(r.kind) },
  { key: 'inside', label: 'Inside now', tone: 'ink', test: (r) => isInsideNow(r.day) },
  { key: 'late', label: 'Late', tone: 'amber', test: (r) => r.kind === 'late' },
  { key: 'absent', label: 'Absent', tone: 'red', test: (r) => r.kind === 'absent' },
];

const ORDER = { present: 0, late: 0, early: 0, half: 1, leave: 2, today: 3, absent: 4, off: 5, holiday: 5, before: 6, future: 7 };

export default function AttendancePage() {
  const today = todayYmd();
  const [workDate, setWorkDate] = useState(today);
  const [employees, setEmployees] = useState(null);
  const [days, setDays] = useState({});
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('');
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    Promise.all([
      hrClient.get('/employees?status=active&limit=200&page=1'),
      hrClient.get(`/attendance?workDate=${workDate}&limit=1000`),
    ])
      .then(([empRes, attRes]) => {
        if (!alive) return;
        const map = {};
        for (const row of attRes.data || []) {
          const id = String(row.employee?._id || row.employee || '');
          if (id) map[id] = row;
        }
        setDays(map);
        setEmployees(empRes.data.items || []);
      })
      .catch((err) => {
        toast(err.message, 'error');
        if (alive) setEmployees([]);
      });
    return () => {
      alive = false;
    };
  }, [workDate]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const rows = useMemo(() => {
    return (employees || [])
      .map((emp) => {
        const day = days[emp._id] || null;
        return { emp, day, kind: dayKind(day, emp, workDate, today) };
      })
      .sort((a, b) => {
        const k = (ORDER[a.kind] ?? 9) - (ORDER[b.kind] ?? 9);
        if (k) return k;
        if (a.day?.timeIn && b.day?.timeIn) return a.day.timeIn.localeCompare(b.day.timeIn);
        return a.emp.displayName.localeCompare(b.emp.displayName);
      });
  }, [employees, days, workDate, today]);

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.key, rows.filter(f.test).length])),
    [rows]
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const f = FILTERS.find((x) => x.key === filter);
    return rows.filter(
      (r) =>
        (!f || f.test(r)) &&
        (!needle ||
          r.emp.displayName.toLowerCase().includes(needle) ||
          String(r.emp.employeeNumber).toLowerCase().includes(needle))
    );
  }, [rows, q, filter]);

  const isToday = workDate === today;

  return (
    <section className="stack">
      <div className="page-head animate-fade-in">
        <div>
          <h2>Attendance</h2>
          <p>Who came, when, and for how long.</p>
        </div>
        <div className="page-head-actions">
          <div className="stepper">
            <button type="button" onClick={() => setWorkDate(addDays(workDate, -1))} aria-label="Day before">
              ‹
            </button>
            <label className="stepper-label" title="Pick a date">
              <b>{isToday ? 'Today' : workDate === addDays(today, -1) ? 'Yesterday' : fmtDay(workDate, { weekday: 'long' })}</b>
              <span>{fmtDay(workDate, { day: 'numeric', month: 'long', year: 'numeric' })}</span>
              <input
                type="date"
                value={workDate}
                max={today}
                onChange={(e) => e.target.value && setWorkDate(e.target.value)}
                aria-label="Pick a date"
              />
            </label>
            <button
              type="button"
              onClick={() => setWorkDate(addDays(workDate, 1))}
              disabled={isToday}
              aria-label="Next day"
              className="disabled:opacity-25"
            >
              ›
            </button>
          </div>
          {!isToday ? (
            <button type="button" className="today-btn" onClick={() => setWorkDate(today)}>
              Today
            </button>
          ) : null}
        </div>
      </div>

      <div className="tiles">
        {FILTERS.map((f, i) => (
          <button
            key={f.key}
            type="button"
            className={`tile rise tone-${f.tone}${filter === f.key ? ' on' : ''}`}
            style={{ '--i': i + 1 }}
            onClick={() => setFilter(filter === f.key ? '' : f.key)}
            aria-pressed={filter === f.key}
          >
            <span className="tile-n">
              <CountUp value={counts[f.key] || 0} />
              {f.key === 'came' ? <small>/ {rows.length}</small> : null}
            </span>
            <span className="tile-l">
              {f.key === 'inside' && counts.inside ? <span className="live-dot" /> : null}
              {f.label}
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="search-big">
          <span aria-hidden>⌕</span>
          <input placeholder="Find someone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        </label>
        {filter ? (
          <button type="button" className="btn-ghost" onClick={() => setFilter('')}>
            Show everyone ✕
          </button>
        ) : null}
      </div>

      <MonthReport key={workDate.slice(0, 7)} start={monthOf(workDate)} />

      {!employees ? (
        <div className="att-list">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="skeleton h-[76px]" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="page-card">
          <Empty
            title={rows.length ? 'Nobody here' : 'No staff yet'}
            hint={rows.length ? 'No one matches this filter.' : 'Add staff first, then their gate punches show here.'}
          />
        </div>
      ) : (
        <div className="att-list">
          <div className="att-row head" aria-hidden>
            <span>Person</span>
            <span>In</span>
            <span>Out</span>
            <span>Hours</span>
            <span className="text-right">Status</span>
          </div>
          {shown.map(({ emp, day, kind }, idx) => {
            const inside = isInsideNow(day, now);
            const tags = dayTags(day);
            return (
              <Link
                key={emp._id}
                to={`/hr/timesheets/${emp._id}?date=${workDate}`}
                className="att-row rise"
                style={{ '--i': Math.min(idx, 12) }}
                title={`Open ${emp.displayName}'s timesheet`}
              >
                <div className="att-who">
                  <Avatar name={emp.displayName} src={emp.photoUrl} size={46} dim={!day?.timeIn} />
                  <div className="min-w-0">
                    <b>{emp.displayName}</b>
                    <span>
                      #{emp.employeeNumber}
                      {emp.designation ? ` · ${emp.designation}` : ''}
                    </span>
                  </div>
                </div>
                <div>
                  <span className="att-cell-l">In</span>
                  <BigTime hm={day?.timeIn} />
                </div>
                <div>
                  <span className="att-cell-l">Out</span>
                  {inside ? (
                    <span className="flex items-center gap-2 font-extrabold text-[var(--matcha)]">
                      <span className="live-dot" /> Inside
                    </span>
                  ) : (
                    <BigTime hm={day?.timeOut} />
                  )}
                </div>
                <div>
                  <span className="att-cell-l">Hours</span>
                  <span className={`att-time${(day?.timeIn && day?.timeOut) || inside ? '' : ' muted'}`}>
                    {(day?.timeIn && day?.timeOut) || inside ? fmtHours(workedMinutes(day, now)) : '—'}
                  </span>
                </div>
                <div className="att-status">
                  {tags.map((t) => (
                    <span key={t} className="att-tag">
                      {t}
                    </span>
                  ))}
                  {KINDS[kind]?.label ? <span className={`pill ${KINDS[kind].pill}`}>{KINDS[kind].label}</span> : null}
                  <span className="att-go" aria-hidden>
                    ›
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}
