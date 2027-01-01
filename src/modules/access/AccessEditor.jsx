import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { hrClient } from '@/shared/api/hrClient';
import { toast } from '@/shared/components/Toast';
import { Avatar } from '@/shared/components/ui';
import AccessPreview from './AccessPreview';
import { Box, DeptIcon, Switch } from './parts';
import { actionKeys, actionsOn, allKeys, makePassword, pageKey, pagesOn, plural, suggestEmail, withKeys } from './lib';

function Department({ d, on, setOn, open, onOpen, children }) {
  const pages = pagesOn(d, on);
  const share = pages.length / d.pages.length;
  return (
    <section className={`ax-dept ax-${d.key}${pages.length ? ' lit' : ''}`}>
      <header>
        <button type="button" className="ax-dept-h" aria-expanded={open} onClick={onOpen}>
          <span className="ax-ico">
            <DeptIcon k={d.key} />
          </span>
          <span className="min-w-0">
            <b>{d.name}</b>
            <small>{pages.length ? `${pages.length} of ${plural(d.pages.length, 'page')} on` : d.hint}</small>
          </span>
          <i className="ax-caret" aria-hidden>
            ▾
          </i>
        </button>
        <Switch
          on={pages.length > 0}
          label={`${d.name}: everything on or off`}
          onClick={() => {
            setOn(withKeys(on, allKeys(d), !pages.length));
            if (!pages.length && !open) onOpen();
          }}
        />
        <span className="ax-line" style={{ '--share': share }} />
      </header>
      {open ? (
        <div className="ax-pages">
          {children}
          {d.pages.map((p) => {
            const key = pageKey(d, p);
            const lit = on.has(key);
            const acts = actionKeys(d, p);
            const n = actionsOn(d, p, on).length;
            return (
              <div key={p.key} className={`ax-page${lit ? ' on' : ''}`}>
                <div className="ax-page-h">
                  <div>
                    <b>{p.name}</b>
                    <small>{p.hint || (p.actions.length ? '' : 'Can look at it')}</small>
                  </div>
                  {lit && acts.length ? (
                    <button type="button" className="ax-all" onClick={() => setOn(withKeys(on, acts, n < acts.length))}>
                      {n < acts.length ? 'All' : 'None'}
                    </button>
                  ) : null}
                  <Switch on={lit} label={p.name} onClick={() => setOn(withKeys(on, [key, ...acts], !lit))} />
                </div>
                {lit && acts.length ? (
                  <div className="ax-acts">
                    {p.actions.map((a, i) => {
                      const yes = on.has(acts[i]);
                      return (
                        <button key={a.key} type="button" aria-pressed={yes} className={yes ? 'on' : ''} title={a.hint} onClick={() => setOn(withKeys(on, [acts[i]], !yes))}>
                          {a.name}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

/** Who gets the sign-in: anyone on the staff list who has none yet. */
function PickPerson({ staff, onPick }) {
  const [q, setQ] = useState('');
  const shown = staff.filter((s) => `${s.name} ${s.number} ${s.designation}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="ax-pick">
      <label className="search-big">
        <span aria-hidden>⌕</span>
        <input placeholder="Search the staff list…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the staff list" autoFocus />
      </label>
      <div className="ax-pick-list">
        {shown.map((s) => (
          <button key={s.id} type="button" onClick={() => onPick(s)}>
            <Avatar name={s.name} src={s.photoUrl} size={46} />
            <span className="min-w-0">
              <b>{s.name}</b>
              <small>
                #{s.number}
                {s.designation ? ` · ${s.designation}` : ''}
              </small>
            </span>
          </button>
        ))}
        {!shown.length ? <p>{staff.length ? 'Nobody by that name.' : 'Everyone on the staff list already has access.'}</p> : null}
      </div>
      <p className="ax-pick-foot">
        Not on the list?{' '}
        <Link to="/hr/directory/new" className="font-bold underline underline-offset-4">
          Add them to Staff first
        </Link>
      </p>
    </div>
  );
}

const tidy = (s) => String(s || '').trim().replace(/\s+/g, ' ');

export default function AccessEditor({ data, person, onClose, onSaved }) {
  const isNew = !person;
  const [who, setWho] = useState(person || null);
  const [name, setName] = useState(person?.name || '');
  const [email, setEmail] = useState(person?.email || '');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState(person?.role || '');
  const [on, setOn] = useState(() => new Set(person?.perms || []));
  const [waiterId, setWaiterId] = useState(person?.waiterId || '');
  const [open, setOpen] = useState(() => data.departments.find((d) => person?.perms?.some((k) => k.startsWith(`${d.key}.`)))?.key || '');
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const newName = tidy(name);
  const shownName = isNew ? who?.name : newName || who.name;
  const before = useMemo(() => JSON.stringify([tidy(person?.name), person?.email || '', person?.role || '', [...(person?.perms || [])].sort(), person?.waiterId || '']), [person]);
  const dirty = isNew ? Boolean(who) : before !== JSON.stringify([newName, email, role, [...on].sort(), waiterId]);

  const close = useCallback(() => (dirty ? setLeaving(true) : onClose()), [dirty, onClose]);
  useEffect(() => {
    const key = (e) => e.key === 'Escape' && close();
    window.addEventListener('keydown', key);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', key);
      document.body.style.overflow = '';
    };
  }, [close]);

  const pick = (s) => {
    const taken = new Set([...data.people, ...data.admins, ...data.staff].filter((x) => x.id !== s.id).map((x) => x.email));
    setWho(s);
    setEmail(s.email || suggestEmail(s.name, taken));
    setPassword(makePassword());
  };

  const startWith = (r) => {
    setRole(r.key);
    setOn(new Set(r.perms));
    setOpen(r.perms[0]?.split('.')[0] || '');
  };

  const pages = data.departments.reduce((n, d) => n + pagesOn(d, on).length, 0);
  const actions = on.size - pages;
  const waiter = data.departments.find((d) => d.key === 'waiter');
  const sameName = data.waiters.find((w) => w.name.toLowerCase() === shownName?.toLowerCase());

  const save = async () => {
    setBusy(true);
    try {
      const body = { email: email.trim(), role: role || 'Custom', perms: [...on], waiterId };
      if (isNew) await hrClient.post('/access', { ...body, employeeId: who.id, password });
      else await hrClient.patch(`/access/${who.id}`, newName === tidy(person.name) ? body : { ...body, name: newName });
      toast(isNew ? `${who.name} can sign in now` : `${shownName} saved. It works from now on.`);
      onSaved(isNew ? { name: who.name, email: email.trim(), password } : null);
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };

  return createPortal(
    <div className="ax-veil" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className={`ax-drawer${who ? '' : ' narrow'}`} role="dialog" aria-modal="true" aria-label={isNew ? 'Give access' : `Edit ${who.name}`}>
        <header className="ax-drawer-h">
          {who ? <Avatar name={who.name} src={who.photoUrl} size={54} /> : null}
          <div className="min-w-0">
            <h3>{who ? shownName : 'Give access'}</h3>
            <p>{who ? (isNew ? 'New sign-in' : who.email) : 'Who is it for?'}</p>
          </div>
          {isNew && who ? (
            <button type="button" className="ax-text" onClick={() => setWho(null)}>
              Someone else
            </button>
          ) : null}
          <button type="button" className="icon-btn" onClick={close} aria-label="Close">
            ✕
          </button>
        </header>

        {!who ? (
          <PickPerson staff={data.staff} onPick={pick} />
        ) : (
          <>
            <div className="ax-cols">
              <div className="ax-form">
                <div className="ax-login">
                  {isNew ? null : (
                    <label>
                      <span className="field-label">Name</span>
                      <input className="field-input" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
                    </label>
                  )}
                  <label>
                    <span className="field-label">Email to sign in with</span>
                    <input className="field-input" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
                  </label>
                  {isNew ? (
                    <label>
                      <span className="field-label">Password</span>
                      <span className="ax-pw">
                        <input className="field-input" type="text" autoComplete="off" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} />
                        <button type="button" onClick={() => setPassword(makePassword())} title="Make another one" aria-label="Make another password">
                          ↻
                        </button>
                      </span>
                    </label>
                  ) : null}
                </div>

                <p className="section-h">Start with a role</p>
                <div className="ax-roles">
                  {data.roles.map((r) => (
                    <button key={r.key} type="button" className={role === r.key ? 'on' : ''} onClick={() => startWith(r)}>
                      <b>{r.key}</b>
                      <small>{r.hint}</small>
                    </button>
                  ))}
                  <label className={role && !data.roles.some((r) => r.key === role) ? 'on' : ''}>
                    <small>Or your own name for it</small>
                    <input value={data.roles.some((r) => r.key === role) ? '' : role} maxLength={30} placeholder="e.g. Head cashier" onChange={(e) => setRole(e.target.value)} />
                  </label>
                </div>

                <p className="section-h">Then switch things on or off</p>
                <div className="ax-depts">
                  {data.departments.map((d) => (
                    <Department key={d.key} d={d} on={on} setOn={setOn} open={open === d.key} onOpen={() => setOpen(open === d.key ? '' : d.key)}>
                      {d === waiter && pagesOn(d, on).length ? (
                        <label className="ax-wname">
                          <span>Name on their orders</span>
                          <select className="sel" value={waiterId} onChange={(e) => setWaiterId(e.target.value)}>
                            {sameName ? null : <option value="">{shownName} (new waiter)</option>}
                            {sameName ? <option value="">{sameName.name}</option> : null}
                            {data.waiters
                              .filter((w) => w.id !== sameName?.id || waiterId === w.id)
                              .map((w) => (
                                <option key={w.id} value={w.id}>
                                  {w.name}
                                </option>
                              ))}
                          </select>
                        </label>
                      ) : null}
                    </Department>
                  ))}
                </div>
              </div>
              <AccessPreview departments={data.departments} on={on} name={shownName} />
            </div>
            <footer className="ax-foot">
              <p>
                <b>{role || 'No role picked'}</b>
                {pages ? ` · ${plural(pages, 'page')}, ${plural(actions, 'action')}` : ' · nothing on yet'}
              </p>
              <button type="button" className="btn-ghost" onClick={close}>
                Cancel
              </button>
              <button type="button" className="btn-gold" disabled={busy || !pages || !email.trim() || (!isNew && !newName) || (isNew && password.length < 6) || !dirty} onClick={save}>
                {busy ? 'Saving…' : isNew ? 'Give access' : 'Save'}
              </button>
            </footer>
          </>
        )}
      </div>
      {leaving ? (
        <Box title="Leave without saving?" onClose={() => setLeaving(false)}>
          <p>What you changed for {who?.name} is not saved yet.</p>
          <div className="ax-box-b">
            <button type="button" className="btn-ghost" onClick={onClose}>
              Leave
            </button>
            <button type="button" className="btn-gold" onClick={() => setLeaving(false)}>
              Keep editing
            </button>
          </div>
        </Box>
      ) : null}
    </div>,
    document.body
  );
}
