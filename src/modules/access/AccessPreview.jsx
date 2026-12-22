import { useState } from 'react';
import { actionsOn, pagesOn } from './lib';
import { DeptIcon } from './parts';

const OPENS = {
  counter: 'the Counter',
  waiter: 'the waiter screen',
  pos: 'POS Admin',
  hr: 'HR',
};

/** One small screen: the real tabs this person gets, and what they can press on each. */
function MiniScreen({ d, on }) {
  const [open, setOpen] = useState('');
  const pages = pagesOn(d, on);
  const page = pages.find((p) => p.key === open) || pages[0];
  const acts = actionsOn(d, page, on);
  return (
    <div className={`mini ax-${d.key}`}>
      <div className="mini-top">
        <img src="/img/logo.png" alt="" />
        <b>{d.name}</b>
      </div>
      <div className="mini-tabs">
        {pages.map((p) => (
          <button key={p.key} type="button" className={p.key === page.key ? 'on' : ''} onClick={() => setOpen(p.key)}>
            {p.tab}
          </button>
        ))}
      </div>
      <div className="mini-body" key={page.key}>
        {acts.length ? (
          acts.map((a) => <span key={a.key}>{a.name}</span>)
        ) : (
          <em>{page.actions.length ? 'Can only look here' : page.hint || page.name}</em>
        )}
      </div>
    </div>
  );
}

export default function AccessPreview({ departments, on, name }) {
  const mine = departments.filter((d) => pagesOn(d, on).length);
  const none = departments.filter((d) => !pagesOn(d, on).length);
  const first = String(name || '').split(' ')[0] || 'They';
  return (
    <aside className="ax-preview" aria-live="polite">
      <p className="section-h">What {first === 'They' ? 'they' : first} will see</p>
      {!mine.length ? (
        <div className="mini-empty">
          <b>Nothing yet</b>
          <p>Pick a role, or switch a department on. The screens appear here.</p>
        </div>
      ) : (
        <>
          <p className="ax-opens">
            {mine.length === 1 ? (
              <>
                Signs in and lands on <b>{OPENS[mine[0].key]}</b>.
              </>
            ) : (
              <>
                Signs in and picks: <b>{mine.map((d) => d.name).join(', ')}</b>.
              </>
            )}
          </p>
          {mine.map((d) => (
            <MiniScreen key={d.key} d={d} on={on} />
          ))}
        </>
      )}
      {mine.length && none.length ? (
        <p className="ax-hidden">
          {none.map((d) => (
            <span key={d.key}>
              <DeptIcon k={d.key} size={15} /> {d.name}
            </span>
          ))}
          <i>stays hidden</i>
        </p>
      ) : null}
    </aside>
  );
}
