import { useCallback, useEffect, useState } from 'react';
import { hrClient, setHrToken } from '@/shared/api/hrClient';
import { toast } from '@/shared/components/Toast';
import { Avatar, CountUp, Empty } from '@/shared/components/ui';
import AccessEditor from './AccessEditor';
import { Box, DeptIcon, Switch } from './parts';
import { lastSeen, makePassword, pagesOn, plural } from './lib';
import './access.css';

const copy = async (text) => {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('Could not copy. Please write it down.', 'error');
  }
};

function Faces({ people }) {
  return (
    <span className="ax-faces">
      {people.slice(0, 4).map((p) => (
        <Avatar key={p.id} name={p.name} src={p.photoUrl} size={30} />
      ))}
      {people.length > 4 ? <i>+{people.length - 4}</i> : null}
    </span>
  );
}

function PersonCard({ p, departments, i, onEdit, onPassword, onSwitch }) {
  const on = new Set(p.perms);
  return (
    <article className={`ax-person rise${p.on && p.working ? '' : ' off'}`} style={{ '--i': i }}>
      <div className="ax-person-top">
        <Avatar name={p.name} src={p.photoUrl} size={56} dim={!p.on} />
        <div className="min-w-0 flex-1">
          <h4>{p.name}</h4>
          <p>{p.email}</p>
        </div>
        <span className="ax-role">{p.role || 'Custom'}</span>
      </div>
      <div className="ax-keys">
        {departments.map((d) => {
          const n = pagesOn(d, on).length;
          return (
            <span key={d.key} className={`ax-key ax-${d.key}${n ? ' lit' : ''}`} title={n ? pagesOn(d, on).map((x) => x.name).join(', ') : `No ${d.name}`}>
              <DeptIcon k={d.key} size={18} />
              <b>{d.name}</b>
              {n ? <small>{n === d.pages.length ? 'all' : `${n}/${d.pages.length}`}</small> : null}
            </span>
          );
        })}
      </div>
      <div className="ax-person-b">
        <small>{p.working ? lastSeen(p.lastSignIn) : 'Not active in HR, so cannot sign in'}</small>
        <button type="button" onClick={onPassword}>
          Password
        </button>
        <button type="button" onClick={onEdit} className="strong">
          Edit
        </button>
        <Switch on={p.on} label={`${p.name} can sign in`} onClick={onSwitch} />
      </div>
    </article>
  );
}

function PasswordBox({ title, hint, own = false, onSave, onClose }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState(own ? '' : makePassword);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSave({ current, password });
    } catch (err) {
      toast(err.message, 'error');
      setBusy(false);
    }
  };
  return (
    <Box title={title} onClose={onClose}>
      <form onSubmit={submit} className="grid gap-4">
        <p>{hint}</p>
        {own ? (
          <label>
            <span className="field-label">Password now</span>
            <input className="field-input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
          </label>
        ) : null}
        <label>
          <span className="field-label">New password</span>
          <span className="ax-pw">
            <input className="field-input" type={own ? 'password' : 'text'} autoComplete="new-password" spellCheck={false} value={password} onChange={(e) => setPassword(e.target.value)} />
            {own ? null : (
              <button type="button" onClick={() => setPassword(makePassword())} title="Make another one" aria-label="Make another password">
                ↻
              </button>
            )}
          </span>
          <span className="field-hint">At least 6 characters.</span>
        </label>
        <div className="ax-box-b">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-gold" disabled={busy || password.length < 6 || (own && !current)}>
            {busy ? 'Saving…' : 'Change password'}
          </button>
        </div>
      </form>
    </Box>
  );
}

function SignInCard({ details, onClose }) {
  const text = `FatMan sign-in\nEmail: ${details.email}\nPassword: ${details.password}`;
  return (
    <Box title={`Give this to ${details.name.split(' ')[0]}`} onClose={onClose}>
      <p>The password is shown only now. Copy it, or write it down.</p>
      <dl className="ax-slip">
        <dt>Email</dt>
        <dd>{details.email}</dd>
        <dt>Password</dt>
        <dd>{details.password}</dd>
      </dl>
      <div className="ax-box-b">
        <button type="button" className="btn-ghost" onClick={() => copy(text)}>
          Copy
        </button>
        <button type="button" className="btn-gold" onClick={onClose}>
          Done
        </button>
      </div>
    </Box>
  );
}

export default function PermissionsPage() {
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('on');
  const [dept, setDept] = useState('');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null); // {person} or {} for someone new
  const [box, setBox] = useState(null); // {kind, person, details}

  const load = useCallback(async () => {
    try {
      setData((await hrClient.get('/access')).data);
    } catch (err) {
      toast(err.message, 'error');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (work, message) => {
    try {
      await work();
      if (message) toast(message);
      setBox(null);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const closeBox = useCallback(() => setBox(null), []);
  const closeEdit = useCallback(() => setEdit(null), []);

  if (!data) {
    return (
      <section className="stack">
        <div className="skeleton h-14 w-96 max-w-full" />
        <div className="tiles">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="skeleton h-[170px]" />
          ))}
        </div>
        <div className="skeleton h-[300px]" />
      </section>
    );
  }

  const live = data.people.filter((p) => p.on);
  const has = (p, key) => p.perms.some((k) => k.startsWith(`${key}.`));
  const list = (tab === 'on' ? live : data.people.filter((p) => !p.on)).filter(
    (p) => (!dept || has(p, dept)) && `${p.name} ${p.email} ${p.role}`.toLowerCase().includes(q.trim().toLowerCase())
  );
  const deptName = data.departments.find((d) => d.key === dept)?.name;

  return (
    <section className="stack">
      <div className="page-head animate-fade-in">
        <div>
          <h2>Department permissions</h2>
          <p>Who can sign in, and what each person sees and does.</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="btn-primary" onClick={() => setEdit({})}>
            + Give access
          </button>
        </div>
      </div>

      <div className="tiles">
        {data.departments.map((d, i) => {
          const people = live.filter((p) => has(p, d.key));
          return (
            <button key={d.key} type="button" aria-pressed={dept === d.key} className={`ax-tile ax-${d.key} rise${dept === d.key ? ' on' : ''}`} style={{ '--i': i + 1 }} onClick={() => setDept(dept === d.key ? '' : d.key)}>
              <span className="ax-tile-top">
                <span className="ax-ico">
                  <DeptIcon k={d.key} size={26} />
                </span>
                <b>
                  <CountUp value={people.length} />
                </b>
              </span>
              <strong>{d.name}</strong>
              <small>{d.hint}</small>
              <Faces people={people} />
            </button>
          );
        })}
      </div>

      <div className="ax-main">
        <div className="grid content-start gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="chips" role="tablist" aria-label="Who">
              {[
                ['on', 'Can sign in', live.length],
                ['off', 'Switched off', data.people.length - live.length],
              ].map(([key, label, n]) => (
                <button key={key} type="button" className={tab === key ? 'on' : ''} onClick={() => setTab(key)}>
                  {label} <em>{n}</em>
                </button>
              ))}
              {dept ? (
                <button type="button" onClick={() => setDept('')}>
                  {deptName} only ✕
                </button>
              ) : null}
            </div>
            {data.people.length > 5 ? (
              <label className="search-big ax-search">
                <span aria-hidden>⌕</span>
                <input placeholder="Search…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search people" />
              </label>
            ) : null}
          </div>

          {list.length ? (
            <div className="ax-people">
              {list.map((p, i) => (
                <PersonCard
                  key={p.id}
                  p={p}
                  i={Math.min(i + 3, 12)}
                  departments={data.departments}
                  onEdit={() => setEdit({ person: p })}
                  onPassword={() => setBox({ kind: 'password', person: p })}
                  onSwitch={() =>
                    p.on ? setBox({ kind: 'off', person: p }) : act(() => hrClient.post(`/access/${p.id}/on`), `${p.name} can sign in again`)
                  }
                />
              ))}
            </div>
          ) : (
            <div className="page-card">
              {data.people.length === 0 ? (
                <Empty title="Only you, so far" hint="Give someone the Counter, and they see the Counter and nothing else.">
                  <button type="button" className="btn-primary mt-2" onClick={() => setEdit({})}>
                    + Give access
                  </button>
                </Empty>
              ) : (
                <Empty title="Nobody here" hint={tab === 'off' ? 'No one is switched off.' : 'Try another name or department.'} />
              )}
            </div>
          )}
        </div>

        <div className="grid content-start gap-4">
          {data.admins.map((a) => (
            <div key={a.id} className="ax-super rise" style={{ '--i': 5 }}>
              <span className="ax-crown">Super admin</span>
              <h4>{a.email}</h4>
              <p>Opens everything and decides what others open. Nobody can change it or switch it off.</p>
              {a.me ? (
                <button type="button" className="btn-on-banner" onClick={() => setBox({ kind: 'own' })}>
                  Change my password
                </button>
              ) : null}
            </div>
          ))}

          <div className="page-card ax-pins rise" style={{ '--i': 6 }}>
            <div>
              <h4>Counter and Waiter PINs</h4>
              <Switch
                on={data.pinsOn}
                label="Counter and Waiter PINs"
                onClick={() =>
                  data.pinsOn ? setBox({ kind: 'pins' }) : act(() => hrClient.post('/access/pins', { on: true }), 'PINs work again')
                }
              />
            </div>
            <p>
              {data.pinsOn
                ? 'The shared PINs still open the till with full Counter or Waiter rights, as before. Switch them off once everyone has their own email.'
                : 'Everyone signs in with their own email. The shared PINs do not open anything.'}
            </p>
          </div>
        </div>
      </div>

      {edit ? (
        <AccessEditor
          data={data}
          person={edit.person}
          onClose={closeEdit}
          onSaved={(details) => {
            setEdit(null);
            if (details) setBox({ kind: 'details', details });
            load();
          }}
        />
      ) : null}

      {box?.kind === 'details' ? <SignInCard details={box.details} onClose={closeBox} /> : null}
      {box?.kind === 'password' ? (
        <PasswordBox
          title={`New password for ${box.person.name.split(' ')[0]}`}
          hint="They are signed out everywhere and sign in again with the new one."
          onClose={closeBox}
          onSave={async ({ password }) => {
            await hrClient.post(`/access/${box.person.id}/password`, { password });
            setBox({ kind: 'details', details: { ...box.person, password } });
            load();
          }}
        />
      ) : null}
      {box?.kind === 'own' ? (
        <PasswordBox
          own
          title="Change my password"
          hint="Every till and tablet signed in with this email has to sign in again."
          onClose={closeBox}
          onSave={async (body) => {
            const res = await hrClient.post('/access/me/password', body);
            setHrToken(res.data.token);
            toast('Password changed');
            setBox(null);
          }}
        />
      ) : null}
      {box?.kind === 'off' ? (
        <Box title={`Switch ${box.person.name.split(' ')[0]} off?`} onClose={closeBox}>
          <p>They are signed out everywhere within seconds. Their permissions are kept for when you switch them on again.</p>
          <div className="ax-box-b">
            <button type="button" className="btn-ghost" onClick={closeBox}>
              Cancel
            </button>
            <button type="button" className="btn-red" onClick={() => act(() => hrClient.post(`/access/${box.person.id}/off`), `${box.person.name} is switched off`)}>
              Switch off
            </button>
          </div>
        </Box>
      ) : null}
      {box?.kind === 'pins' ? (
        <Box title="Switch the PINs off?" onClose={closeBox}>
          <p>
            Every till and tablet opened with a PIN signs out, and after that only an email works. {plural(live.filter((p) => has(p, 'counter')).length, 'person has', 'people have')} the
            Counter now. The computer that prints kitchen slips needs one of them signed in.
          </p>
          <div className="ax-box-b">
            <button type="button" className="btn-ghost" onClick={closeBox}>
              Cancel
            </button>
            <button type="button" className="btn-red" onClick={() => act(() => hrClient.post('/access/pins', { on: false }), 'PINs are off')}>
              Switch PINs off
            </button>
          </div>
        </Box>
      ) : null}
    </section>
  );
}
