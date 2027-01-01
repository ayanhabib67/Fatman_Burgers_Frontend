import { useCallback, useEffect, useRef, useState } from 'react';
import { hrClient } from '@/shared/api/hrClient';
import { toast } from '@/shared/components/Toast';
import { Avatar, Empty } from '@/shared/components/ui';
import './activity.css';

/* Who changed what, in the tills and in HR (1 Jan 2027). Only the super admin opens it; the words come
   from the server (activity.service.js). */
const AREAS = [
  ['', 'Everything'],
  ['orders', 'Orders'],
  ['money', 'Money'],
  ['stock', 'Stock & menu'],
  ['staff', 'Staff & HR'],
  ['access', 'Permissions & PINs'],
  ['signin', 'Sign-ins'],
];
const REFRESH_MS = 20000;
const TZ = 'Asia/Karachi';
const dayOf = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });
const dayName = (iso) => {
  const today = dayOf(Date.now());
  if (iso === today) return 'Today';
  if (iso === dayOf(Date.now() - 86400000)) return 'Yesterday';
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: iso.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' });
};
const clock = (d) => new Date(d).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });

function Row({ item, photo }) {
  return (
    <li className={`ac-row${item.bad ? ' bad' : ''}`}>
      <Avatar name={item.who.name} src={photo} size={44} />
      <div className="ac-what">
        <p className="ac-who">
          <b>{item.who.name}</b>
          {item.side ? <span>{item.side}</span> : null}
        </p>
        <p className="ac-text">{item.text}</p>
        {item.details.length ? (
          <dl className="ac-details">
            {item.details.map((d) => (
              <div key={d.k}>
                <dt>{d.k}</dt>
                <dd>
                  {d.from ? (
                    <>
                      <s>{d.from}</s> <span aria-label="changed to">→</span>{' '}
                    </>
                  ) : null}
                  {d.to || 'empty'}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
      <time dateTime={item.at}>{clock(item.at)}</time>
    </li>
  );
}

export default function ActivityPage() {
  const [who, setWho] = useState('people');
  const [area, setArea] = useState('');
  const [removed, setRemoved] = useState(false);
  const [day, setDay] = useState('');
  const [people, setPeople] = useState([]);
  const [items, setItems] = useState(null);
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const asked = useRef(0); // only the newest question's answer is shown
  const older = useRef(false); // older pages are open: a refresh would close them

  const ask = useCallback(
    async (cursor) => {
      const q = new URLSearchParams({ who, area, day, removed: String(removed), cursor });
      return (await hrClient.get(`/activity?${q}`)).data;
    },
    [who, area, day, removed]
  );

  useEffect(() => {
    const load = async () => {
      const mine = ++asked.current;
      try {
        const data = await ask('');
        if (mine !== asked.current) return;
        setPeople(data.people);
        setItems(data.items);
        setNext(data.next);
        setErr('');
      } catch (e) {
        if (mine === asked.current) setErr(e.message);
      }
    };
    older.current = false;
    setItems(null);
    load();
    const t = setInterval(() => {
      if (!document.hidden && !older.current) load();
    }, REFRESH_MS);
    return () => {
      asked.current += 1;
      clearInterval(t);
    };
  }, [ask]);

  const more = async () => {
    older.current = true;
    const mine = ++asked.current;
    setBusy(true);
    try {
      const data = await ask(next);
      if (mine !== asked.current) return;
      setItems((list) => [...list, ...data.items]);
      setNext(data.next);
    } catch (e) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const photos = new Map(people.map((p) => [p.id, p.photoUrl]));
  const days = [];
  for (const item of items || []) {
    const iso = dayOf(item.at);
    if (days.at(-1)?.iso !== iso) days.push({ iso, items: [] });
    days.at(-1).items.push(item);
  }
  const filtered = who !== 'people' || area || removed || day;

  return (
    <section className="stack">
      <div className="page-head animate-fade-in">
        <div>
          <h2>Activity</h2>
          <p>Who changed what on the Counter, in POS Admin and in HR. Only you can see this.</p>
        </div>
        <div className="page-head-actions">
          <label className="ac-day">
            <span>Day</span>
            <input type="date" className="field-input" value={day} max={dayOf(Date.now())} onChange={(e) => setDay(e.target.value)} />
          </label>
        </div>
      </div>

      <div className="ac-filters">
        <div className="chips" role="group" aria-label="Who">
          <button type="button" className={who === 'people' ? 'on' : ''} aria-pressed={who === 'people'} onClick={() => setWho('people')}>
            Everyone
          </button>
          {people
            .filter((p) => !p.gone)
            .map((p) => (
              <button key={p.id} type="button" className={`ac-person${who === p.id ? ' on' : ''}`} aria-pressed={who === p.id} onClick={() => setWho(p.id)}>
                <Avatar name={p.name} src={p.photoUrl} size={28} />
                {p.name}
              </button>
            ))}
          <button type="button" className={who === 'pin' ? 'on' : ''} aria-pressed={who === 'pin'} onClick={() => setWho('pin')}>
            Shared PINs
          </button>
        </div>
        <div className="chips ac-areas" role="group" aria-label="What">
          {AREAS.map(([key, label]) => (
            <button key={key} type="button" className={area === key ? 'on' : ''} aria-pressed={area === key} onClick={() => setArea(key)}>
              {label}
            </button>
          ))}
          <button type="button" className={`ac-removed${removed ? ' on' : ''}`} aria-pressed={removed} onClick={() => setRemoved(!removed)}>
            Only removed or voided
          </button>
        </div>
      </div>

      {err ? <p className="ac-err" role="alert">{err}{items ? ' This list may be out of date.' : ''}</p> : null}
      {!items && !err ? <div className="skeleton h-[420px]" /> : null}
      {items && !items.length ? (
        <div className="page-card">
          <Empty title="Nothing here" hint={filtered ? 'Nothing matches. Try another person, day or kind.' : 'What people change shows up here within seconds.'} />
        </div>
      ) : null}

      {days.map((d) => (
        <div key={d.iso} className="grid gap-3">
          <h3 className="ac-date">{dayName(d.iso)}</h3>
          <ul className="page-card ac-list">
            {d.items.map((item) => (
              <Row key={item.id} item={item} photo={photos.get(item.who.id)} />
            ))}
          </ul>
        </div>
      ))}

      {items && next ? (
        <button type="button" className="btn-ghost ac-more" disabled={busy} onClick={more}>
          {busy ? 'Loading…' : 'Show older'}
        </button>
      ) : null}
    </section>
  );
}
