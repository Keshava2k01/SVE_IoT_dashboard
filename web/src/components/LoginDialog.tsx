import { useState } from 'react';
import { useAuth } from '../lib/auth';
import { ErrorText, Modal } from './ui';

export function LoginDialog() {
  const { loginOpen, setLoginOpen, login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <Modal open={loginOpen} onClose={() => setLoginOpen(false)} title="Sign in">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await login(username, password);
            setPassword('');
          } catch (err: any) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
        className="space-y-3"
      >
        <div>
          <label className="label" htmlFor="u">Username</label>
          <input id="u" className="input" autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
        </div>
        <div>
          <label className="label" htmlFor="p">Password</label>
          <input id="p" type="password" className="input" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        <ErrorText error={error} />
        <button className="btn-primary w-full" disabled={busy || !username || !password}>
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </Modal>
  );
}
