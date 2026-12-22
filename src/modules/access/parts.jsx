import { useEffect } from 'react';
import { createPortal } from 'react-dom';

const PATHS = {
  counter: (
    <>
      <path d="M4 11h16l1.2 8.2a1.6 1.6 0 0 1-1.6 1.8H4.4a1.6 1.6 0 0 1-1.6-1.8z" />
      <path d="M7 11V4.5h7V11M17 11V7.5h-3M7.5 15h.01M12 15h.01M16.5 15h.01" />
    </>
  ),
  waiter: (
    <>
      <path d="M3 17h18M5 17a7 7 0 0 1 14 0M12 10V7.5M10.4 7.5h3.2" />
      <path d="M4.5 20.5h15" />
    </>
  ),
  pos: <path d="M4 20V4M4 20h16M8.5 16v-4M13 16V7.5M17.5 16v-6" />,
  hr: (
    <>
      <circle cx="9" cy="8.2" r="3.4" />
      <path d="M2.8 20c.4-3.6 2.9-5.6 6.2-5.6s5.8 2 6.2 5.6M15.5 5.2a3.2 3.2 0 0 1 0 6M17.6 14.9c2 .7 3.3 2.4 3.6 5.1" />
    </>
  ),
};

export function DeptIcon({ k, size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {PATHS[k]}
    </svg>
  );
}

export function Switch({ on, onClick, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? ' on' : ''}`} onClick={onClick} disabled={disabled} />
  );
}

/** A small box over the page, for a password or a yes/no. */
export function Box({ title, onClose, children }) {
  useEffect(() => {
    const key = (e) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); // not the drawer under it as well
      onClose();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [onClose]);
  return createPortal(
    <div className="ax-veil ax-veil-top" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ax-box" role="dialog" aria-modal="true" aria-label={title}>
        <h3>{title}</h3>
        {children}
      </div>
    </div>,
    document.body
  );
}
