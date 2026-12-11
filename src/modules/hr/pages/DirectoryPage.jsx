import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { hrClient } from '@/shared/api/hrClient';
import { useHrAuth } from '@/shared/hr/HrAuthContext';
import { toast } from '@/shared/components/Toast';
import { Avatar, CountUp, Empty, fmtTime } from '@/shared/components/ui';

const PAGE = 200;

const STATUS_CHIPS = [
  ['active', 'Active'],
  ['inactive', 'Inactive'],
  ['all', 'Everyone'],
];

function PersonMenu({ row, open, onOpen, onAction }) {
  const navigate = useNavigate();
  return (
    <div className="person-menu" onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label={`Options for ${row.displayName}`} onClick={() => onOpen(open ? null : row._id)}>
        ⋯
      </button>
      {open ? (
        <div className="pop" role="menu">
          <button type="button" onClick={() => navigate(`/hr/directory/${row._id}`)}>
            ✎ Edit
          </button>
          <button type="button" onClick={() => navigate(`/hr/timesheets/${row._id}`)}>
            ◷ Timesheet
          </button>
          <button
            type="button"
            onClick={() => onAction(row, row.status === 'active' ? 'deactivate' : 'activate')}
          >
            ◐ {row.status === 'active' ? 'Set inactive' : 'Set active'}
          </button>
          <button type="button" className="danger" onClick={() => onAction(row, 'remove')}>
            ✕ Remove
          </button>
        </div>
      ) : null}
    </div>
  );
}

export default function DirectoryPage() {
  const { user } = useHrAuth();
  const navigate = useNavigate();
  const manage = user?.hrRole === 'admin';
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [status, setStatus] = useState('active');
  const [departmentId, setDepartmentId] = useState('');
  const [departments, setDepartments] = useState([]);
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [menuFor, setMenuFor] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    hrClient
      .get('/departments?activeOnly=true')
      .then((res) => setDepartments(res.data || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!menuFor) return undefined;
    const close = (e) => {
      if (!e.target.closest('.person-menu')) setMenuFor(null);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menuFor]);

  const queryString = useMemo(() => {
    const params = new URLSearchParams({ page: String(page), limit: String(PAGE), status });
    if (debouncedQ) params.set('q', debouncedQ);
    if (departmentId) params.set('departmentId', departmentId);
    return params.toString();
  }, [page, status, debouncedQ, departmentId]);

  const load = useCallback(async () => {
    try {
      const res = await hrClient.get(`/employees?${queryString}`);
      setData(res.data);
    } catch (err) {
      toast(err.message, 'error');
      setData({ items: [], total: 0, page: 1, pages: 1 });
    }
  }, [queryString]);

  useEffect(() => {
    load();
  }, [load]);

  const onAction = async (row, action) => {
    setMenuFor(null);
    if (
      action === 'remove' &&
      !window.confirm(`Remove ${row.displayName}? They will disappear from attendance and timesheets.`)
    ) {
      return;
    }
    try {
      await hrClient.post(`/employees/${row._id}/${action}`);
      toast(
        action === 'remove'
          ? `${row.displayName} removed`
          : `${row.displayName} is now ${action === 'activate' ? 'active' : 'inactive'}`
      );
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const exportCsv = async () => {
    try {
      const text = await hrClient.download(`/employees/export.csv?${queryString}`);
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'fatman-staff.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const items = data?.items || [];
  const filtered = Boolean(debouncedQ || departmentId);

  return (
    <section className="stack">
      <div className="page-head animate-fade-in">
        <div>
          <h2>Staff</h2>
          <p>
            <b className="num text-[22px] text-[var(--ink)]">
              <CountUp value={data?.total ?? 0} />
            </b>{' '}
            {status === 'inactive' ? 'inactive' : status === 'all' ? 'people in total' : 'people working'}
            {filtered ? ' match your search' : ''}
          </p>
        </div>
        <div className="page-head-actions">
          <button type="button" onClick={exportCsv} className="btn-ghost">
            ⇩ Export
          </button>
          {manage ? (
            <Link to="/hr/directory/new" className="btn-primary">
              + Add staff
            </Link>
          ) : null}
        </div>
      </div>

      <div className="grid gap-3 animate-fade-in">
        <label className="search-big">
          <span aria-hidden>⌕</span>
          <input
            placeholder="Search by name, ID or email…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Search staff"
          />
          {q ? (
            <button type="button" className="icon-btn" onClick={() => setQ('')} aria-label="Clear search">
              ✕
            </button>
          ) : null}
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="chips" role="tablist" aria-label="Status">
            {STATUS_CHIPS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={status === key ? 'on' : ''}
                onClick={() => {
                  setStatus(key);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {departments.length > 1 ? (
            <select
              className="sel"
              value={departmentId}
              onChange={(e) => {
                setDepartmentId(e.target.value);
                setPage(1);
              }}
              aria-label="Department"
            >
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </div>

      {!data ? (
        <div className="people">
          {[0, 1, 2, 3, 4, 5].map((k) => (
            <div key={k} className="skeleton h-[168px]" />
          ))}
        </div>
      ) : items.length === 0 && (filtered || status !== 'active') ? (
        <div className="page-card">
          <Empty title="Nobody here" hint="Try another name, or clear the search." />
        </div>
      ) : (
        <div className="people">
          {manage && status !== 'inactive' && !filtered && page === 1 ? (
            <Link to="/hr/directory/new" className="add-card rise">
              <span>+</span>
              Add staff
            </Link>
          ) : null}
          {items.map((row, idx) => (
            <article
              key={row._id}
              className={`person rise${row.status !== 'active' ? ' off' : ''}`}
              style={{ '--i': Math.min(idx + 1, 14), zIndex: menuFor === row._id ? 5 : undefined }}
              onClick={() => (manage ? navigate(`/hr/directory/${row._id}`) : null)}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && manage) navigate(`/hr/directory/${row._id}`);
              }}
            >
              {manage ? (
                <PersonMenu row={row} open={menuFor === row._id} onOpen={setMenuFor} onAction={onAction} />
              ) : null}
              <div className="person-top pr-8">
                <Avatar name={row.displayName} src={row.photoUrl} size={58} dim={row.status !== 'active'} />
                <div className="min-w-0">
                  <p className="person-name">{row.displayName}</p>
                  <p className="person-sub">
                    <span className="person-id">#{row.employeeNumber}</span>
                    {row.designation ? ` · ${row.designation}` : ''}
                  </p>
                </div>
              </div>
              <div className="person-facts">
                <span className="fact clock">
                  ◷ {fmtTime(row.dutyStart || '09:00')} – {fmtTime(row.dutyEnd || '17:00')}
                </span>
                {row.department?.name ? <span className="fact">{row.department.name}</span> : null}
                {row.status !== 'active' ? <span className="pill p-grey">Inactive</span> : null}
                {row.onProbation ? <span className="pill p-amber">Probation</span> : null}
              </div>
            </article>
          ))}
        </div>
      )}

      {data && data.pages > 1 ? (
        <div className="pager">
          <button type="button" disabled={page <= 1} className="btn-ghost" onClick={() => setPage((p) => p - 1)}>
            ← Back
          </button>
          <span>
            Page {data.page} of {data.pages}
          </span>
          <button
            type="button"
            disabled={page >= data.pages}
            className="btn-ghost"
            onClick={() => setPage((p) => p + 1)}
          >
            Next →
          </button>
        </div>
      ) : null}
    </section>
  );
}
