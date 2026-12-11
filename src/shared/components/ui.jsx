import { useEffect, useRef, useState } from 'react';

export function initials(name = '') {
  return (
    String(name)
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') || '?'
  );
}

export function Avatar({ name, src, size = 44, dim = false }) {
  return (
    <span className={`avatar${dim ? ' dim' : ''}`} style={{ '--s': `${size}px` }} aria-hidden>
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}

/** Counts up to `value` once it changes, like the till's totals. */
export function CountUp({ value = 0, duration = 700, decimals = 0 }) {
  const target = Number(value) || 0;
  const [shown, setShown] = useState(target);
  const from = useRef(0);

  useEffect(() => {
    const start = performance.now();
    const begin = from.current;
    let raf = 0;
    const step = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(begin + (target - begin) * eased);
      if (t < 1) raf = requestAnimationFrame(step);
      else from.current = target;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);

  return <>{shown.toFixed(decimals)}</>;
}

export function Empty({ title, hint, children }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {hint ? <p>{hint}</p> : null}
      {children}
    </div>
  );
}

/** "13:05" → { t: "1:05", ap: "PM" } */
export function splitTime(hm) {
  if (!hm) return null;
  const [hRaw, mRaw] = String(hm).split(':');
  let h = Number(hRaw);
  const m = Number(mRaw);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return { t: String(hm), ap: '' };
  const ap = h >= 12 ? 'PM' : 'AM';
  h %= 12;
  if (h === 0) h = 12;
  return { t: `${h}:${String(m).padStart(2, '0')}`, ap };
}

export function fmtTime(hm) {
  const s = splitTime(hm);
  return s ? `${s.t} ${s.ap}`.trim() : '—';
}

/** Big time like the till: "9:05" with a small "AM". */
export function BigTime({ hm, className = 'att-time' }) {
  const s = splitTime(hm);
  if (!s) return <span className={`${className} muted`}>—</span>;
  return (
    <span className={className}>
      {s.t}
      <small>{s.ap}</small>
    </span>
  );
}

export function fmtHours(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0));
  if (!m) return '0h';
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r}m`;
  return r ? `${h}h ${r}m` : `${h}h`;
}
