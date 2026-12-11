import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { hrClient } from '@/shared/api/hrClient';
import { toast } from '@/shared/components/Toast';
import { Avatar, CountUp, Empty } from '@/shared/components/ui';
import {
  KINDS,
  fmtDay,
  monthLabel,
  monthOf,
  monthRange,
  shiftMonth,
  summarize,
  todayYmd,
} from '@/modules/hr/lib/attendance';

const LEGEND = ['present', 'late', 'absent', 'leave', 'half', 'off'];

function n(v, suffix) {
  return (
    <span className={`ts-n${v ? '' : ' zero'}`}>
      {v}
      {suffix ? <small>{suffix}</small> : null}
    </span>
  );
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export default function TimesheetsPage() {
  const today = todayYmd();
  const [month, setMonth] = useState(() => monthOf(today));
  const [data, setData] = useState({ key: '', employees: null, rows: [] });
  const [q, setQ] = useState('');
  const range = useMemo(() => monthRange(month), [month]);
  const isCurrent = range.start <= today && today <= range.end;
  // Until this month's data is in, show the loading state
  const employees = data.key === range.start ? data.employees : null;
  const rows = data.rows;

  useEffect(() => {
    let alive = true;
    Promise.all([
      hrClient.get('/employees?status=active&limit=200&page=1'),
      hrClient.get(`/attendance?from=${range.start}&to=${range.end}&limit=10000`),
    ])
      .then(([empRes, attRes]) => {
        if (!alive) return;
        setData({ key: range.start, employees: empRes.data.items || [], rows: attRes.data || [] });
      })
      .catch((err) => {
        toast(err.message, 'error');
        if (alive) setData({ key: range.start, employees: [], rows: [] });
      });
    return () => {
      alive = false;
    };
  }, [range.start, range.end]);

  const sheets = useMemo(() => {
    const byEmp = {};
    for (const row of rows) {
      const id = String(row.employee?._id || row.employee || '');
      if (!id) continue;
      (byEmp[id] ||= {})[row.workDate] = row;
    }
    return (employees || []).map((emp) => ({
      emp,
      ...summarize(emp, byEmp[emp._id] || {}, range.days, today),
    }));
  }, [employees, rows, range.days, today]);

  const totals = useMemo(
    () =>
      sheets.reduce(
        (t, s) => ({
          minutes: t.minutes + s.sum.minutes,
          present: t.present + s.sum.present,
          late: t.late + s.sum.late,
          absent: t.absent + s.sum.absent,
        }),
        { minutes: 0, present: 0, late: 0, absent: 0 }
      ),
    [sheets]
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sheets.filter(
      (s) =>
        !needle ||
        s.emp.displayName.toLowerCase().includes(needle) ||
        String(s.emp.employeeNumber).toLowerCase().includes(needle)
    );
  }, [sheets, q]);

  const exportCsv = () => {
    const head = ['Name', 'Employee ID', 'Present', 'Late', 'Absent', 'Leave', 'Half day', 'Days off', 'Hours worked', 'Overtime hours'];
    const lines = sheets.map(({ emp, sum }) =>
      [
        emp.displayName,
        emp.employeeNumber,
        sum.present,
        sum.late,
        sum.absent,
        sum.leave,
        sum.half,
        sum.off,
        (sum.minutes / 60).toFixed(2),
        (sum.overtime / 60).toFixed(2),
      ]
        .map(csvCell)
        .join(',')
    );
    const url = URL.createObjectURL(new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `timesheet-${month.year}-${String(month.month).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="stack">
      <div className="page-head animate-fade-in">
        <div>
          <h2>Timesheets</h2>
          <p>The whole month for everyone. Tap a person to see each day.</p>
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
          <button type="button" className="btn-ghost" onClick={exportCsv} disabled={!sheets.length}>
            ⇩ Export
          </button>
        </div>
      </div>

      <div className="tiles">
        <div className="tile rise tone-gold" style={{ '--i': 1 }}>
          <span className="tile-n">
            <CountUp value={Math.round(totals.minutes / 60)} />
            <small>hrs</small>
          </span>
          <span className="tile-l">Worked this month</span>
        </div>
        <div className="tile rise tone-green" style={{ '--i': 2 }}>
          <span className="tile-n">
            <CountUp value={totals.present} />
          </span>
          <span className="tile-l">Days present</span>
        </div>
        <div className="tile rise tone-amber" style={{ '--i': 3 }}>
          <span className="tile-n">
            <CountUp value={totals.late} />
          </span>
          <span className="tile-l">Late arrivals</span>
        </div>
        <div className="tile rise tone-red" style={{ '--i': 4 }}>
          <span className="tile-n">
            <CountUp value={totals.absent} />
          </span>
          <span className="tile-l">Days absent</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="search-big max-w-[520px]">
          <span aria-hidden>⌕</span>
          <input placeholder="Find someone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search" />
        </label>
        <div className="legend">
          {LEGEND.map((k) => (
            <span key={k}>
              <i className={`k-${k}`} />
              {KINDS[k].label}
            </span>
          ))}
        </div>
      </div>

      {!employees ? (
        <div className="att-list">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="skeleton h-[80px]" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="page-card">
          <Empty title={sheets.length ? 'Nobody here' : 'No staff yet'} hint="Staff and their hours show up here." />
        </div>
      ) : (
        <div className="att-list">
          <div className="ts-row head" aria-hidden>
            <span>Person</span>
            <span>Present</span>
            <span>Late</span>
            <span>Absent</span>
            <span>Leave</span>
            <span>Hours</span>
            <span>Every day</span>
          </div>
          {shown.map(({ emp, sum, kinds }, idx) => (
            <Link
              key={emp._id}
              to={`/hr/timesheets/${emp._id}?month=${month.year}-${month.month}`}
              className="ts-row rise"
              style={{ '--i': Math.min(idx, 12) }}
            >
              <div className="att-who">
                <Avatar name={emp.displayName} src={emp.photoUrl} size={44} />
                <div className="min-w-0">
                  <b>{emp.displayName}</b>
                  <span>#{emp.employeeNumber}</span>
                </div>
              </div>
              <div>
                <span className="ts-cell-l">Present</span>
                {n(sum.present)}
              </div>
              <div>
                <span className="ts-cell-l">Late</span>
                {n(sum.late)}
              </div>
              <div>
                <span className="ts-cell-l">Absent</span>
                {n(sum.absent)}
              </div>
              <div>
                <span className="ts-cell-l">Leave</span>
                {n(sum.leave)}
              </div>
              <div>
                <span className="ts-cell-l">Hours</span>
                {n(Math.round(sum.minutes / 60), 'h')}
              </div>
              <div className="strip" aria-label="Each day of the month">
                {kinds.map(({ ymd, kind }, d) => (
                  <i
                    key={ymd}
                    className={`k-${ymd === today && kind === 'today' ? 'today' : kind}`}
                    style={{ '--d': d }}
                    title={`${fmtDay(ymd)} · ${KINDS[kind]?.label || 'Not yet'}`}
                  />
                ))}
              </div>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
