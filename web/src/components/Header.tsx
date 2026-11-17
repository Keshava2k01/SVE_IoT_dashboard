import { useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { LogIn, LogOut, Moon, Settings, Sun, Tv } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { useTheme } from '../lib/theme';
import { useConnected } from '../lib/socket';

export function Header({ kiosk, children }: { kiosk?: boolean; children?: React.ReactNode }) {
  const { user, logout, can, setLoginOpen } = useAuth();
  const { theme, toggle } = useTheme();
  const connected = useConnected();
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-page/85 backdrop-blur">
      <div className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-accent text-sm font-bold tracking-tight text-white">SVE</span>
          <span className="leading-tight">
            <span className="block text-[15px] font-semibold">Press Production</span>
            <span className="block text-xs text-muted">Sree Vaari Enterprises</span>
          </span>
        </Link>

        {!kiosk && (
          <nav className="ml-2 hidden items-center gap-1 sm:flex">
            <NavLink to="/" end className={({ isActive }) => `btn-ghost ${isActive ? 'bg-ink/5 text-ink' : ''}`}>Dashboard</NavLink>
            {can('admin') && (
              <NavLink to="/settings" className={({ isActive }) => `btn-ghost ${isActive ? 'bg-ink/5 text-ink' : ''}`}>Settings</NavLink>
            )}
          </nav>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          {children}
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${connected ? 'bg-good/10 text-good' : 'bg-bad/10 text-bad'}`}
            title={connected ? 'Receiving live data' : 'Connection to server lost, retrying'}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-good pulse-dot' : 'bg-bad'}`} />
            {connected ? 'Live' : 'Reconnecting'}
          </span>
          <span className="hidden text-sm text-ink2 num md:inline">
            {now.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' })} ·{' '}
            {now.toLocaleTimeString('en-IN', { hour12: false })}
          </span>
          {!kiosk && (
            <>
              <button className="btn-ghost h-9 w-9 px-0" onClick={toggle} aria-label="Toggle light/dark theme" title="Light / dark">
                {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
              </button>
              <a className="btn-ghost h-9 w-9 px-0" href="?kiosk=1" title="TV mode (no controls)" aria-label="TV mode">
                <Tv size={17} />
              </a>
              {can('admin') && (
                <Link to="/settings" className="btn-ghost h-9 w-9 px-0 sm:hidden" aria-label="Settings">
                  <Settings size={17} />
                </Link>
              )}
              {user ? (
                <button className="btn-outline" onClick={logout} title={`Signed in as ${user.username} (${user.role})`}>
                  <span className="max-w-[8rem] truncate">{user.username}</span>
                  <LogOut size={15} />
                </button>
              ) : (
                <button className="btn-outline" onClick={() => setLoginOpen(true)}>
                  <LogIn size={15} /> Sign in
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </header>
  );
}
