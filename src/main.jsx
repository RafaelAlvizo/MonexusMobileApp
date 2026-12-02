import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Bell,
  BellRing,
  CalendarDays,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  Inbox as InboxIcon,
  LayoutGrid,
  LogIn,
  LogOut,
  MessageCircle,
  Smartphone,
  WifiOff,
} from 'lucide-react';
import './style.css';
import {
  configured,
  liveWorkspace,
  login,
  pushEnabled,
  preparePush,
  syncPush,
  testPush,
  setPush,
  signout,
  watchLogin,
  watchMember,
} from './firebase.mjs';
import { phoneCategories } from '../functions/policy.mjs';
import { installedPhone } from './phone-alerts.mjs';
import { previewWorkspace } from './preview.mjs';
import {
  Brand,
  Empty,
  ErrorBox,
  Header,
  Loading,
  Person,
  Sheet,
  go,
  useRoute,
  useStream,
} from './ui.jsx';
import Inbox, { SignalArt } from './Inbox.jsx';
import { Chats, Thread } from './Chats.jsx';
import Calendar from './Calendar.jsx';
import { Eod, Files, Library, Notes } from './Library.jsx';

const tabs = [
  ['inbox', InboxIcon, 'Inbox'],
  ['chats', MessageCircle, 'Chats'],
  ['calendar', CalendarDays, 'Calendar'],
  ['library', LayoutGrid, 'Workspace'],
];
const allowed = new Set([...tabs.map((t) => t[0]), 'meetings', 'notes', 'docs', 'drive', 'eod']);

function AuthScreen({ preview, issue, verifying, retry, cancel }) {
  const [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email, password);
    } catch (err) {
      const known = {
        'auth/invalid-credential': 'Check your email and password.',
        'auth/too-many-requests': 'Too many attempts. Try again later.',
        'auth/network-request-failed': 'Reconnect to the internet and try again.',
      };
      setError(known[err.code] || err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app auth">
      <div className="topbar">
        <Brand />
        <span className="edition">
          <Smartphone size={14} /> Mobile
        </span>
      </div>
      <main className="auth-main">
        <div className="auth-art">
          <div className="grid-texture" />
          <span className="art-label">
            <span className="pulse-dot" /> Workspace inbox
          </span>
          <div className="art-icon chat-symbol">
            <MessageCircle />
          </div>
          <SignalArt />
          <div className="art-icon phone-symbol">
            <BellRing />
          </div>
        </div>
        <div className="auth-content">
          <h1>Workspace sign-in</h1>
          <p>Use your Monexus Desktop account to open your inbox and chats.</p>
          <ErrorBox error={error || issue} retry={retry} />
          {verifying ? (
            <Loading />
          ) : cancel ? (
            <button className="secondary" onClick={cancel}>
              Use another account
            </button>
          ) : (
            <form onSubmit={submit}>
              <label className="field">
                Email address
                <input
                  autoComplete="username"
                  inputMode="email"
                  type="email"
                  required
                  value={email}
                  placeholder="you@company.com"
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label className="field">
                Password
                <span className="password">
                  <input
                    type={visible ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    placeholder="Enter your password"
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    onClick={() => setVisible(!visible)}
                  >
                    {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
              </label>
              <button className="primary" disabled={busy}>
                {busy ? 'Signing in…' : 'Sign in'}
                <LogIn size={17} />
              </button>
            </form>
          )}
          {!verifying && !cancel && (
            <button className="preview-link" onClick={preview}>
              Explore the app preview <ChevronRight size={15} />
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

function Mobile({ api, logout, notify }) {
  const route = useRoute(),
    section = allowed.has(route[0]) ? route[0] : 'inbox',
    id = route[1];
  const activeTab = ['notes', 'docs', 'drive', 'eod'].includes(section)
    ? 'library'
    : section === 'meetings'
      ? 'calendar'
      : section;
  const [settings, setSettings] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(null);
  const [enabled, setEnabled] = useState(() => !api.demo && pushEnabled(api.me.id)),
    [installed, setInstalled] = useState(false);
  const [net, setNet] = useState(navigator.onLine),
    [now, setNow] = useState(Date.now()),
    [revision, reload] = useState(0),
    [extra, setExtra] = useState(null);
  const [prepared, setPrepared] = useState(null),
    [attempt, retryPush] = useState(0);
  const [testStatus, setTestStatus] = useState('');
  useEffect(() => {
    let active = true;
    if (!api.demo && pushEnabled(api.me.id))
      syncPush(api.me.id)
        .then(() => {
          if (active) setEnabled(pushEnabled(api.me.id));
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [api.demo, api.me.id]);
  useEffect(() => {
    if (!settings || api.demo || !installed || enabled) return;
    let current = true;
    setPrepared(null);
    setError(null);
    preparePush()
      .then((value) => {
        if (current) setPrepared(value);
      })
      .catch((e) => {
        if (current) setError(e);
      });
    return () => {
      current = false;
    };
  }, [settings, installed, api.demo, enabled, attempt]);
  useEffect(() => {
    const wake = () => {
      setNet(navigator.onLine);
      setNow(Date.now());
      if (!document.hidden && navigator.onLine) reload((n) => n + 1);
    };
    const timer = setInterval(() => setNow(Date.now()), 15000);
    window.addEventListener('online', wake);
    window.addEventListener('offline', wake);
    document.addEventListener('visibilitychange', wake);
    const standalone = () => setInstalled(installedPhone());
    standalone();
    window.addEventListener('appinstalled', standalone);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', wake);
      window.removeEventListener('offline', wake);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('appinstalled', standalone);
    };
  }, []);
  const categories = useStream(api.alertCategories, [api]);
  const rooms = useStream(api.meetings, [api]),
    roster = useStream(api.members, [api]),
    activityRows = useStream(api.activity, [api]);
  const activity = useMemo(
    () => Object.fromEntries(activityRows.items.map((row) => [row.id, row])),
    [activityRows.items],
  );
  const [catalog, setCatalog] = useState({ items: [], loading: true });
  useEffect(() => {
    let alive = true;
    api
      .command('channel.list')
      .then((items) => {
        if (alive) {
          setCatalog({ items, loading: false });
          setExtra(null);
        }
      })
      .catch((error) => {
        if (alive) setCatalog({ items: [], error, loading: false });
      });
    return () => {
      alive = false;
    };
  }, [api, revision, section === 'chats', id, activityRows.items.map((a) => a.id).join(',')]);
  const channelState = { ...catalog, retry: () => reload((n) => n + 1) };
  const channels = useMemo(() => {
    const list =
      extra && !channelState.items.some((c) => c.id === extra.id)
        ? [...channelState.items, extra]
        : channelState.items;
    return list.map((c) => {
      const peer =
        c.kind === 'direct' && Object.keys(c.users || {}).find((uid) => uid !== api.me.id);
      return { ...c, display: (peer && roster.items.find((p) => p.id === peer)?.name) || c.name };
    });
  }, [channelState.items, roster.items, extra, api]);
  const channel = section === 'chats' && id && channels.find((c) => c.id === id);
  const thread = section === 'chats' && Boolean(id);
  const ring = rooms.items.find(
    (r) =>
      categories.items.calls !== false &&
      !categories.loading && !categories.error &&
      r.instant &&
      !r.ended &&
      r.host !== api.me.id &&
      now >= r.start - 15000 &&
      now < Math.min(r.start + 60000, r.end ?? Infinity),
  );
  const openSettings = () => {
    setError(null);
    setTestStatus('');
    setSettings(true);
  };
  async function changePush() {
    setBusy(true);
    setError(null);
    try {
      await setPush(api.me.id, !enabled, prepared);
      setTestStatus('');
      setEnabled(!enabled);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  async function endSession() {
    setBusy(true);
    setError(null);
    try {
      await logout();
      go('inbox');
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={'app ' + (thread ? 'thread-app' : '')}>
      <div className="topbar">
        <button className="brand-btn" aria-label="Monexus inbox" onClick={() => go('inbox')}>
          <Brand />
        </button>
        <div className="top-actions">
          {api.demo && <span className="preview-label">Preview</span>}
          <button className="account" aria-label="Account and phone alerts" onClick={openSettings}>
            <Person name={api.me.name} />
          </button>
        </div>
      </div>
      {!net && (
        <div className="offline">
          <WifiOff size={15} /> Offline · Reconnect for workspace updates
        </div>
      )}
      {ring && !(section === 'meetings' && id === ring.id) && (
        <button className="call-strip" onClick={() => go('meetings/' + ring.id)}>
          <BellRing size={17} /> Incoming call · {ring.title}
          <ChevronRight size={16} />
        </button>
      )}
      <main className={thread ? 'thread-main' : ''}>
        {section === 'inbox' && (
          <Inbox
            api={api}
            rooms={rooms.items}
            now={now}
            openSettings={openSettings}
            routeId={id}
            notify={notify}
          />
        )}
        {section === 'chats' &&
          (thread ? (
            channel ? (
              <Thread
                key={channel.id}
                api={api}
                channel={channel}
                people={roster.items}
                notify={notify}
              />
            ) : channelState.loading ? (
              <Loading />
            ) : (
              <>
                <Header title="Conversation" back={() => go('chats')} />
                {channelState.error ? (
                  <ErrorBox error={channelState.error} retry={channelState.retry} />
                ) : (
                  <Empty
                    title="Conversation unavailable"
                    text="Your access to this conversation may have changed."
                  />
                )}
              </>
            )
          ) : (
            <Chats
              api={api}
              channels={channels}
              channelState={channelState}
              people={roster.items}
              activity={activity}
              refresh={setExtra}
              notify={notify}
            />
          ))}
        {section === 'chats' && (
          <>
            <ErrorBox error={roster.error} retry={roster.retry} />
            <ErrorBox error={activityRows.error} retry={activityRows.retry} />
          </>
        )}
        {['calendar', 'meetings'].includes(section) && (
          <Calendar
            key={id || 'schedule'}
            roomId={id}
            section={section}
            rooms={rooms.items}
            roomState={rooms}
            people={roster.items}
            now={now}
          />
        )}
        {section === 'library' && <Library />}
        {section === 'notes' && <Notes api={api} notify={notify} />}
        {['docs', 'drive'].includes(section) && (
          <Files key={section} api={api} area={section} notify={notify} />
        )}
        {section === 'eod' && <Eod key={id || 'eod'} api={api} initial={id} />}
      </main>
      {!thread && (
        <nav className="tabbar" aria-label="Main navigation">
          {tabs.map(([key, Icon, label]) => (
            <button
              key={key}
              aria-current={activeTab === key ? 'page' : undefined}
              className={activeTab === key ? 'current' : ''}
              onClick={() => go(key)}
            >
              <span>
                <Icon size={21} strokeWidth={activeTab === key ? 2.25 : 1.8} />
              </span>
              {label}
            </button>
          ))}
        </nav>
      )}
      {settings && (
        <Sheet
          title={api.demo ? 'App preview' : 'Account'}
          close={() => {
            if (!busy) setSettings(false);
          }}
        >
          <div className="account-info">
            <Person name={api.me.name} />
            <div>
              <strong>{api.me.name}</strong>
              <small>
                {api.demo
                  ? 'Sample workspace · Changes last for this preview'
                  : 'Monexus workspace member'}
              </small>
            </div>
          </div>
          <div className="settings-block">
            <h3>
              <Bell size={18} /> Phone alerts
            </h3>
            <p>
              Choose which alerts to receive on phones linked to your account.
            </p>
            <ErrorBox error={categories.error} retry={categories.retry} />
            {categories.loading ? <Loading /> : !categories.error &&
              Object.entries(phoneCategories).map(([key, label]) => (
                <label className="alert-category" key={key}>
                  {label}
                  <input type="checkbox" checked={categories.items[key] !== false}
                    disabled={busy}
                    onChange={async (event) => {
                      setBusy(true);
                      setError(null);
                      try {
                        await api.setAlertCategory(key, event.target.checked);
                      } catch (e) {
                        setError(e);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </label>
              ))}
            {!api.demo && installed && (
              <>
                <button
                  className="secondary"
                  disabled={busy || (!enabled && !prepared)}
                  onClick={changePush}
                >
                  {enabled && <Check size={16} />}{' '}
                  {enabled
                    ? 'Turn off phone alerts'
                    : !prepared && !error
                      ? 'Preparing phone alerts…'
                      : 'Enable phone alerts'}
                </button>
                {enabled && (
                  <button
                    className="text-btn"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true);
                      setTestStatus('');
                      setError(null);
                      try {
                        await testPush(api.me.id);
                        setTestStatus('Test sent. Check this phone’s notifications.');
                      } catch (e) {
                        setError(e);
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Send a test alert
                  </button>
                )}
                {!enabled && error && !prepared && (
                  <button className="text-btn" onClick={() => retryPush((n) => n + 1)}>
                    Retry setup
                  </button>
                )}
                {testStatus && <p role="status">{testStatus}</p>}
              </>
            )}
            {!api.demo && !installed && (
              <p>Open Monexus from your phone’s Home Screen to enable alerts.</p>
            )}
          </div>
          <div className="settings-block">
            <h3>
              <Smartphone size={18} />{' '}
              {installed ? 'Installed on this phone' : 'Install on your phone'}
            </h3>
            {!installed && (
              <p>
                On iPhone, use Safari’s Share menu and choose Add to Home Screen. On Android, choose
                Install app or Add to Home screen in your browser menu.
              </p>
            )}
          </div>
          <ErrorBox error={error} />
          <button className="sheet-action" disabled={busy} onClick={endSession}>
            {api.demo ? <LogIn /> : <LogOut />}
            {api.demo ? 'Sign in to your workspace' : 'Sign out'}
          </button>
        </Sheet>
      )}
    </div>
  );
}

function App() {
  const [user, setUser] = useState(undefined),
    [me, setMe] = useState(null),
    [issue, fail] = useState(''),
    [waiting, setWaiting] = useState(false);
  const [preview, setPreview] = useState(null),
    [rev, refresh] = useState(0),
    [toast, setToast] = useState('');
  const timer = useRef(null);
  const notify = useCallback((message) => {
    setToast(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(''), 5500);
  }, []);
  useEffect(
    () =>
      watchLogin((u) => {
        setMe(null);
        setUser(u);
        setWaiting(Boolean(u));
        if (u) setPreview(null);
      }),
    [],
  );
  useEffect(() => {
    if (!user) return;
    if (!user.emailVerified) {
      fail('Verify your Monexus email before signing in.');
      setWaiting(false);
      return;
    }
    let active = true;
    setWaiting(true);
    fail('');
    const off = watchMember(
      user.uid,
      (value) => {
        if (!active) return;
        setWaiting(false);
        if (value?.active) {
          setMe(value);
          fail('');
        } else {
          setMe(null);
          fail('This account needs approval from a workspace administrator.');
        }
      },
      (e) => {
        if (active) {
          setMe(null);
          setWaiting(false);
          fail(e.message);
        }
      },
    );
    return () => {
      active = false;
      off();
    };
  }, [user, rev]);
  const api = useMemo(
    () => (user && me?.id === user.uid ? liveWorkspace(me) : preview),
    [me, user, preview],
  );
  async function logout() {
    if (user) {
      await setPush(user.uid, false);
      await signout();
    }
    setPreview(null);
    setMe(null);
    setWaiting(false);
    fail('');
  }
  return (
    <>
      {api ? (
        <Mobile key={api.me.id} api={api} notify={notify} logout={logout} />
      ) : (
        <AuthScreen
          preview={() => {
            go('inbox');
            setPreview(previewWorkspace());
          }}
          verifying={user === undefined || waiting}
          issue={
            issue ||
            (!configured
              ? 'Workspace connection is unconfigured. Explore the sample inbox below.'
              : '')
          }
          retry={user && issue && user.emailVerified ? () => refresh((n) => n + 1) : undefined}
          cancel={user ? logout : undefined}
        />
      )}
      {toast && (
        <div className="toast" role="status" onClick={() => setToast('')}>
          {toast}
        </div>
      )}
    </>
  );
}
if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('./sw.js').catch(() => {});
createRoot(document.getElementById('root')).render(<App />);
