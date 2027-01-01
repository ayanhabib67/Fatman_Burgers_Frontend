import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { hrClient } from '@/shared/api/hrClient';
import { useHrAuth } from '@/shared/hr/HrAuthContext';
import { toast } from '@/shared/components/Toast';
import { MonthReport } from '@/modules/hr/components/AttendanceReport';
import { Avatar, CountUp, Empty, fmtTime } from '@/shared/components/ui';
import { fmtDay, todayYmd } from '@/modules/hr/lib/attendance';

function karachiNow() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return { hm: `${get('hour')}:${get('minute')}`, s: get('second'), ap: get('dayPeriod').toUpperCase() };
}

function greeting() {
  const h = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: 'numeric', hour12: false }).format(
      new Date()
    )
  );
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

const CHIP_ORDER = { Inside: 0, 'On leave': 1, Out: 2, 'Off day': 3 };

function Tile({ to, tone, value, label, suffix, i }) {
  const Box = to ? Link : 'div';
  return (
    <Box to={to || undefined} className={`tile rise tone-${tone}`} style={{ '--i': i }}>
      <span className="tile-n">
        <CountUp value={value} />
        {suffix ? <small>{suffix}</small> : null}
      </span>
      <span className="tile-l">{label}</span>
    </Box>
  );
}

export default function HrHomePage() {
  const { user, can } = useHrAuth();
  const isAdmin = can('hr.home'); // everyone's day; without it, only their own
  const Person = can('hr.attendance') ? Link : 'div';
  const Leave = can('hr.leave') ? Link : 'div';
  const [dash, setDash] = useState(null);
  const [presence, setPresence] = useState(null);
  const [lateToday, setLateToday] = useState(0);
  const [clock, setClock] = useState(karachiNow);
  const today = todayYmd();

  useEffect(() => {
    hrClient
      .get('/dashboard')
      .then((res) => setDash(res.data))
      .catch((err) => toast(err.message, 'error'));
    if (isAdmin) {
      hrClient
        .get('/presence')
        .then((res) => setPresence(res.data))
        .catch(() => setPresence({ cards: [] }));
      hrClient
        .get(`/attendance?workDate=${today}&limit=500`)
        .then((res) => setLateToday((res.data || []).filter((d) => d.lateMinutes > 0).length))
        .catch(() => {});
    }
  }, [isAdmin, today]);

  useEffect(() => {
    const id = setInterval(() => setClock(karachiNow()), 1000);
    return () => clearInterval(id);
  }, []);

  const kpis = dash?.kpis || {};
  const pendingLeave = (kpis.pendingHod || 0) + (kpis.pendingHr || 0);
  const firstName = (dash?.header?.welcome || user?.displayName || '').split(' ')[0];

  const people = useMemo(
    () =>
      [...(presence?.cards || [])].sort(
        (a, b) => (CHIP_ORDER[a.chip] ?? 9) - (CHIP_ORDER[b.chip] ?? 9) || a.displayName.localeCompare(b.displayName)
      ),
    [presence]
  );

  return (
    <section className="stack">
      <div className="hero rise">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="hero-kicker">{fmtDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            <h1 className="hero-title">
              {greeting()},<br />
              {firstName || 'there'}
            </h1>
            <p className="hero-sub">
              {isAdmin
                ? `${kpis.inside ?? 0} of ${kpis.activeEmployees ?? 0} staff are in right now.`
                : `You have ${dash?.leaveBalance?.remaining ?? '–'} leave days left.`}
            </p>
          </div>
          <div className="hero-clock" aria-label="Time now">
            {clock.hm}
            <small>
              :{clock.s} {clock.ap}
            </small>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-2.5">
          {isAdmin ? (
            <>
              {can('hr.staff.add') ? (
                <Link to="/hr/directory/new" className="btn-on-banner">
                  + Add staff
                </Link>
              ) : null}
              {can('hr.attendance') ? (
                <Link to="/hr/attendance" className="btn-on-banner gold">
                  Today’s attendance
                </Link>
              ) : null}
            </>
          ) : (
            <>
              <Link to="/hr/leave" className="btn-on-banner">
                Apply for leave
              </Link>
              <Link to="/hr/timesheets/me" className="btn-on-banner outline">
                My timesheet
              </Link>
            </>
          )}
        </div>
      </div>

      {isAdmin ? (
        <div className="tiles">
          <Tile i={1} to={can('hr.staff') && '/hr/directory'} tone="ink" value={kpis.activeEmployees ?? 0} label="Staff" />
          <Tile i={2} to={can('hr.attendance') && '/hr/attendance'} tone="green" value={kpis.inside ?? 0} label="In right now" />
          <Tile i={3} to={can('hr.attendance') && '/hr/attendance'} tone="amber" value={lateToday} label="Late today" />
          <Tile i={4} to={can('hr.leave') && '/hr/leave'} tone="blue" value={pendingLeave} label="Leave to approve" />
        </div>
      ) : (
        <div className="tiles">
          <Tile
            i={1}
            to="/hr/leave"
            tone="blue"
            value={dash?.leaveBalance?.remaining ?? 0}
            suffix={`/ ${dash?.leaveBalance?.entitlement ?? 0}`}
            label="Leave left"
          />
          <Tile i={2} to="/hr/timesheets/me" tone="green" value={dash?.monthSummary?.present ?? 0} label="Days present" />
          <Tile i={3} to="/hr/timesheets/me" tone="amber" value={dash?.monthSummary?.late ?? 0} label="Late" />
          <Tile i={4} to="/hr/timesheets/me" tone="red" value={dash?.monthSummary?.absent ?? 0} label="Absent" />
        </div>
      )}

      {can('hr.attendance') ? <MonthReport /> : null}

      {isAdmin ? (
        <div className="grid gap-[22px] lg:grid-cols-[1.6fr_1fr]">
          <div className="page-card rise" style={{ '--i': 5 }}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="section-h m-0 flex items-center gap-2">
                <span className="live-dot" /> Right now
              </h3>
              {can('hr.board') ? (
                <Link to="/hr/staff" className="text-sm font-bold underline-offset-4 hover:underline">
                  Live board →
                </Link>
              ) : null}
            </div>
            {!presence ? (
              <div className="grid gap-2">
                {[0, 1, 2].map((k) => (
                  <div key={k} className="skeleton h-14" />
                ))}
              </div>
            ) : people.length === 0 ? (
              <Empty title="No staff yet" hint="Add your first person to start tracking time.">
                {can('hr.staff.add') ? (
                  <Link to="/hr/directory/new" className="btn-primary mt-2">
                    + Add staff
                  </Link>
                ) : null}
              </Empty>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {people.map((p) => (
                  <Person
                    key={p._id}
                    to={`/hr/timesheets/${p._id}`}
                    className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition hover:bg-[var(--mustard-mist)]"
                  >
                    <Avatar name={p.displayName} src={p.photoUrl} size={42} dim={p.chip !== 'Inside'} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-extrabold">{p.displayName}</p>
                      <p className="text-[13px] text-[var(--color-muted)]">
                        {p.chip === 'Inside' && p.day?.timeIn ? `In since ${fmtTime(p.day.timeIn)}` : p.chip}
                      </p>
                    </div>
                    {p.chip === 'Inside' ? <span className="live-dot" /> : null}
                  </Person>
                ))}
              </div>
            )}
          </div>

          <div className="page-card rise" style={{ '--i': 6 }}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="section-h m-0">Leave to approve</h3>
              {can('hr.leave') ? (
                <Link to="/hr/leave" className="text-sm font-bold underline-offset-4 hover:underline">
                  Open →
                </Link>
              ) : null}
            </div>
            {(dash?.pendingApprovals || []).length === 0 ? (
              <Empty title="All clear" hint="Nothing is waiting for you." />
            ) : (
              <div className="grid gap-2">
                {dash.pendingApprovals.slice(0, 6).map((row) => (
                  <Leave
                    key={row._id}
                    to="/hr/leave"
                    className="flex items-center gap-3 rounded-2xl px-3 py-2.5 transition hover:bg-[var(--mustard-mist)]"
                  >
                    <Avatar name={row.employee?.displayName} size={38} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-extrabold">{row.employee?.displayName || '—'}</p>
                      <p className="text-[13px] capitalize text-[var(--color-muted)]">
                        {row.leaveType} · {row.fromDate ? fmtDay(row.fromDate, { day: 'numeric', month: 'short' }) : ''}
                        {row.toDate && row.toDate !== row.fromDate
                          ? ` – ${fmtDay(row.toDate, { day: 'numeric', month: 'short' })}`
                          : ''}
                      </p>
                    </div>
                    <span className="pill p-gold">{row.days || 1}d</span>
                  </Leave>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="page-card rise" style={{ '--i': 5 }}>
          <div className="mb-4 flex items-center justify-between">
            <h3 className="section-h m-0">My leave requests</h3>
            <Link to="/hr/leave" className="text-sm font-bold hover:underline">
              Open →
            </Link>
          </div>
          {(dash?.myRequests || []).length === 0 ? (
            <Empty title="No requests" hint="Your leave requests will show here." />
          ) : (
            <div className="grid gap-2">
              {dash.myRequests.slice(0, 6).map((row) => (
                <div key={row._id} className="flex items-center justify-between gap-3 rounded-2xl bg-[#f8f4e8] px-4 py-3">
                  <span className="font-bold capitalize">
                    {row.leaveType} · {row.fromDate ? fmtDay(row.fromDate, { day: 'numeric', month: 'short' }) : ''}
                  </span>
                  <span className="pill p-grey">{String(row.status || '').replace(/_/g, ' ')}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
