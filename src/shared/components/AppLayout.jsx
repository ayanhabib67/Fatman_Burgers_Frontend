import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { TILL_URL, mainNavFor, moreNavFor } from '@/modules/registry';
import { useHrAuth } from '@/shared/hr/HrAuthContext';
import { Avatar } from '@/shared/components/ui';

const ROLE_LABEL = { admin: 'HR admin', employee: 'Staff', pos: 'Till' };

function MoreMenu({ items, pathname }) {
  const btn = useRef(null);
  const [pos, setPos] = useState(null);
  const active = items.some((i) => !i.external && pathname.startsWith(i.path));

  useEffect(() => {
    if (!pos) return undefined;
    const close = (e) => {
      if (e.type === 'keydown' && e.key !== 'Escape') return;
      if (e.type === 'pointerdown' && (e.target.closest('.hr-menu') || btn.current?.contains(e.target))) return;
      setPos(null);
    };
    const shut = () => setPos(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    window.addEventListener('resize', shut);
    window.addEventListener('scroll', shut, true);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
      window.removeEventListener('resize', shut);
      window.removeEventListener('scroll', shut, true);
    };
  }, [pos]);

  const toggle = () => {
    if (pos) return setPos(null);
    const r = btn.current.getBoundingClientRect();
    return setPos({ top: r.bottom + 10, left: Math.max(10, Math.min(r.left, window.innerWidth - 260)) });
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={active ? 'on' : ''}
        aria-expanded={Boolean(pos)}
        onClick={toggle}
      >
        More <span className="caret">▼</span>
      </button>
      {pos ? (
        <div className="hr-menu" style={{ top: pos.top, left: pos.left }} role="menu">
          {items.map((i) =>
            i.external ? (
              <a key={i.key} href={i.path} role="menuitem">
                {i.label} <span aria-hidden>↗</span>
              </a>
            ) : (
              <NavLink
                key={i.key}
                to={i.path}
                role="menuitem"
                className={({ isActive }) => (isActive ? 'on' : '')}
                onClick={() => setPos(null)}
              >
                {i.label}
              </NavLink>
            )
          )}
        </div>
      ) : null}
    </>
  );
}

export default function AppLayout() {
  const { user, logout } = useHrAuth();
  const { pathname } = useLocation();
  const role = user?.hrRole || 'employee';
  const navRef = useRef(null);

  // On phones the tabs scroll sideways: keep the open one in view.
  useEffect(() => {
    navRef.current?.querySelector('.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [pathname]);

  return (
    <div className="hr-shell">
      <header className="hr-top">
        <div className="hr-top-in">
          <Link to="/hr" className="hr-brand" aria-label="FatMan HR home">
            <img src="/img/logo.png" alt="" />
            <span className="hr-wordmark">
              FATMAN HR
              <small>PEOPLE · TIME</small>
            </span>
          </Link>

          <nav className="hr-nav" aria-label="HR sections" ref={navRef}>
            {mainNavFor(role).map((item) => (
              <NavLink
                key={item.key}
                to={item.path}
                end={item.end}
                className={({ isActive }) => (isActive ? 'on' : '')}
              >
                {item.label}
              </NavLink>
            ))}
            <MoreMenu items={moreNavFor(role)} pathname={pathname} />
          </nav>

          <div className="hr-me">
            <div className="hr-me-chip">
              <Avatar name={user?.displayName} src={user?.photoUrl} size={36} />
              <div>
                <b>{user?.displayName || 'Signed in'}</b>
                <span>{ROLE_LABEL[role] || role}</span>
              </div>
            </div>
            <button
              type="button"
              className="hr-out"
              onClick={() => {
                logout();
                window.location.replace(TILL_URL);
              }}
              title="Sign out"
              aria-label="Sign out"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
                <path d="M12 3v8" />
                <path d="M6.3 7.5a8 8 0 1 0 11.4 0" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <main className="hr-main">
        <Outlet />
      </main>
    </div>
  );
}
