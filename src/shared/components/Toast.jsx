import { useEffect, useState } from 'react';

let pushToast = () => {};

export function toast(message, tone = 'ok') {
  pushToast({ message, tone, id: `${Date.now()}-${Math.random()}` });
}

export function ToastHost() {
  const [items, setItems] = useState([]);

  useEffect(() => {
    pushToast = (item) => {
      setItems((prev) => [...prev.slice(-2), item]);
      setTimeout(() => {
        setItems((prev) => prev.filter((x) => x.id !== item.id));
      }, item.tone === 'error' ? 4200 : 2800);
    };
  }, []);

  if (!items.length) return null;

  return (
    <div className="toast-host" role="status" aria-live="polite">
      {items.map((item) => (
        <div key={item.id} className={`toast${item.tone === 'error' ? ' error' : ''}`}>
          {item.message}
        </div>
      ))}
    </div>
  );
}
