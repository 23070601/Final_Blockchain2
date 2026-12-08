import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, getToken, setToken } from './api';
import { useI18n } from './i18n';

/* ---------------- Toasts ---------------- */
const ToastCtx = createContext(null);
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((t) => {
    const id = Math.random().toString(36).slice(2);
    setItems((l) => [...l.slice(-3), { id, type: 'info', ...t }]);
    setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), t.duration || 7000);
  }, []);
  const api2 = useMemo(() => ({ push, success: (title, message) => push({ type: 'success', title, message }), error: (title, message) => push({ type: 'error', title, message, duration: 10000 }), info: (title, message) => push({ type: 'info', title, message }) }), [push]);
  const color = { success: 'border-status-approved bg-status-approved-bg text-status-approved-text', error: 'border-state-deleted bg-state-deleted-bg text-state-deleted-text', info: 'border-primary bg-primary-container text-primary', critical: 'border-status-critical bg-status-critical text-white' };
  const icon = { success: 'check_circle', error: 'error', info: 'info', critical: 'gpp_maybe' };
  return (
    <ToastCtx.Provider value={api2}>
      {children}
      <div className="fixed top-4 right-4 z-[100] flex flex-col gap-2 w-[360px]" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} role="status" className={`slide-in flex gap-3 items-start rounded-md border-l-4 px-4 py-3 shadow-lg ${color[t.type]}`}>
            <span className="icon icon-fill mt-0.5">{icon[t.type]}</span>
            <div className="min-w-0">
              <div className="font-semibold text-sm">{t.title}</div>
              {t.message && <div className="text-sm opacity-90 break-words">{t.message}</div>}
            </div>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------- Auth ---------------- */
const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(!getToken());

  useEffect(() => {
    if (!getToken()) return;
    api.get('/auth/me').then(setUser).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);
  useEffect(() => {
    const on = () => { setToken(null); setUser(null); window.location.hash = '/login'; };
    window.addEventListener('docguard:unauthorized', on);
    return () => window.removeEventListener('docguard:unauthorized', on);
  }, []);

  const value = useMemo(() => ({
    user, ready,
    async login(username, password) {
      const r = await api.post('/auth/login', { username, password });
      setToken(r.token);
      setUser(r.user);
      return r.user;
    },
    logout() { setToken(null); setUser(null); window.location.hash = '/login'; },
    can: (...roles) => !!user && roles.includes(user.role)
  }), [user, ready]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

/* ---------------- Live (SSE) ---------------- */
const LiveCtx = createContext(null);
export const useLive = () => useContext(LiveCtx);

const ALERT_EVENTS = ['incident.opened', 'incident.updated', 'baseline.proposed', 'baseline.approved', 'baseline.rejected', 'scan.completed'];
const ALL_EVENTS = [...ALERT_EVENTS, 'directory.updated', 'job.done', 'job.failed', 'job.progress', 'resync.completed', 'heartbeat'];

export function LiveProvider({ children }) {
  const { user } = useAuth();
  const { t, tagLabel } = useI18n();
  const toast = useToast();
  const [connected, setConnected] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [unread, setUnread] = useState(0);
  const subs = useRef(new Set());
  const i18nRef = useRef({ t, tagLabel });
  i18nRef.current = { t, tagLabel };

  useEffect(() => {
    if (!user) return undefined;
    const es = new EventSource(`/api/events?token=${encodeURIComponent(getToken())}`);
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    for (const name of ALL_EVENTS) {
      es.addEventListener(name, (ev) => {
        let data = {};
        try { data = JSON.parse(ev.data); } catch { /* ignore */ }
        if (name !== 'heartbeat') subs.current.forEach((s) => s.names.includes(name) && s.cb(name, data));
        if (ALERT_EVENTS.includes(name) && !(name === 'scan.completed' && data.verdict === 'CLEAN')) {
          setAlerts((a) => [{ id: Math.random().toString(36).slice(2), name, data, at: new Date().toISOString() }, ...a].slice(0, 30));
          setUnread((n) => n + 1);
        }
        const { t: tr, tagLabel: tl } = i18nRef.current;
        if (name === 'incident.opened') toast.push({ type: 'critical', title: tr('live.incidentToastTitle', { severity: data.severity ? tl(data.severity) : '', dirId: data.dirId }), message: tr('live.incidentToastMsg', { count: data.findingCount ?? '' }), duration: 12000 });
        if (name === 'baseline.proposed' && user.role === 'AUDITOR') toast.push({ type: 'info', title: tr('live.baselineToastTitle'), message: `${data.dirId} v${data.version}` });
      });
    }
    return () => { es.close(); setConnected(false); };
  }, [user, toast]);

  const value = useMemo(() => ({
    connected, alerts, unread, markRead: () => setUnread(0),
    subscribe(names, cb) { const s = { names, cb }; subs.current.add(s); return () => subs.current.delete(s); }
  }), [connected, alerts, unread]);
  return <LiveCtx.Provider value={value}>{children}</LiveCtx.Provider>;
}

/** Load data and reload it whenever one of the given live events arrives. */
export function useData(fn, deps = [], refreshOn = []) {
  const live = useLive();
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const load = useCallback(async (silent) => {
    const my = ++seq.current;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fn();
      if (my === seq.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (my === seq.current) setState((s) => ({ data: silent ? s.data : null, error, loading: false }));
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(false); }, [load]);
  useEffect(() => {
    if (!refreshOn.length || !live) return undefined;
    let t;
    const off = live.subscribe(refreshOn, () => { clearTimeout(t); t = setTimeout(() => load(true), 400); });
    return () => { off(); clearTimeout(t); };
  }, [live, load]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: () => load(false) };
}
