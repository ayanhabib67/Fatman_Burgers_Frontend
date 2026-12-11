import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useHrAuth } from '@/shared/hr/HrAuthContext';
import { toast } from '@/shared/components/Toast';
import { TILL_URL, isPosOnly } from '@/modules/registry';

export default function HrLoginPage() {
  const { user, login, loading } = useHrAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!loading && user) {
    if (isPosOnly(user.hrRole)) {
      window.location.replace(TILL_URL);
      return null;
    }
    return <Navigate to="/hr" replace />;
  }

  const onSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const u = await login(email.trim(), password);
      toast(`Welcome, ${u?.displayName?.split(' ')[0] || 'back'}`);
      if (isPosOnly(u?.hrRole)) window.location.replace(TILL_URL);
    } catch (err) {
      toast(err.message || 'Sign in failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <aside className="login-side">
        <img className="login-logo" src="/img/logo.png" alt="FatMan Burgers" />
        <h1>
          FATMAN HR
          <small>PEOPLE · ATTENDANCE · TIME</small>
        </h1>
      </aside>

      <main className="login-form">
        <form onSubmit={onSubmit}>
          <div>
            <p className="hero-kicker" style={{ color: 'var(--mustard-deep)' }}>
              Welcome back
            </p>
            <h2>Sign in</h2>
          </div>

          <label>
            <span className="field-label">Email</span>
            <input
              type="email"
              className="field-input"
              autoComplete="username"
              placeholder="you@fatman.local"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
          </label>

          <label>
            <span className="field-label">Password</span>
            <span className="pw-wrap block">
              <input
                type={showPw ? 'text' : 'password'}
                className="field-input"
                autoComplete="current-password"
                placeholder="Your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button type="button" onClick={() => setShowPw((v) => !v)}>
                {showPw ? 'Hide' : 'Show'}
              </button>
            </span>
          </label>

          <button type="submit" disabled={busy} className="btn-primary btn-big">
            {busy ? 'Signing in…' : 'Sign in  →'}
          </button>

          <p className="text-center text-sm text-[var(--color-muted)]">
            Forgot your password? Ask the HR admin to set a new one.
          </p>

          <a href={TILL_URL} className="btn-ghost">
            Open the POS till instead
          </a>
        </form>
      </main>
    </div>
  );
}
