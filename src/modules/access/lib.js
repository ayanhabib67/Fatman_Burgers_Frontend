/* Small helpers for the Department permissions page. The permissions themselves come from the server
   (access/catalogue.js), so a new one shows up here on its own. */

export const pageKey = (d, p) => `${d.key}.${p.key}`;
export const actionKeys = (d, p) => p.actions.map((a) => `${d.key}.${p.key}.${a.key}`);
export const allKeys = (d) => d.pages.flatMap((p) => [pageKey(d, p), ...actionKeys(d, p)]);
export const pagesOn = (d, on) => d.pages.filter((p) => on.has(pageKey(d, p)));
export const actionsOn = (d, p, on) => p.actions.filter((a) => on.has(`${d.key}.${p.key}.${a.key}`));

/** The same set with these keys switched on or off. */
export const withKeys = (on, keys, value) => {
  const next = new Set(on);
  for (const k of keys) {
    if (value) next.add(k);
    else next.delete(k);
  }
  return next;
};

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** ayan@fatman.com, or ayan.khan@fatman.com when the first is taken. */
export const suggestEmail = (name, taken) => {
  const parts = String(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(Boolean);
  if (!parts.length) return '';
  const tries = [parts[0], parts.slice(0, 2).join('.'), `${parts[0]}${Date.now() % 1000}`];
  return `${tries.find((t) => !taken.has(`${t}@fatman.com`))}@fatman.com`;
};

const WORDS = ['Smash', 'Pickle', 'Cheddar', 'Patty', 'Onion', 'Fries', 'Mustard', 'Sesame', 'Grill', 'Shake', 'Tomato', 'Crispy'];

/** Easy to read out, hard to guess: Smash-Pickle-4821 */
export const makePassword = () => {
  const [a, b, n] = crypto.getRandomValues(new Uint32Array(3));
  const second = WORDS.filter((w) => w !== WORDS[a % WORDS.length]);
  return `${WORDS[a % WORDS.length]}-${second[b % second.length]}-${1000 + (n % 9000)}`;
};

export const lastSeen = (iso) => {
  if (!iso) return 'Has not signed in yet';
  const d = new Date(iso);
  const day = (x) => x.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' });
  const time = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
  if (day(d) === day(new Date())) return `Signed in today, ${time}`;
  return `Last sign-in ${d.toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short' })}, ${time}`;
};
