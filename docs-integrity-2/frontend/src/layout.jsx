import { useState } from 'react';
import { Icon, Button } from './ui';
import { useAuth, useLive } from './state';
import { useI18n, LangSwitch } from './i18n';
import { href, useRoute } from './router';

const NAV = [
  { to: '/dashboard', labelKey: 'nav.dashboard', icon: 'dashboard' },
  { to: '/directories', labelKey: 'nav.directories', icon: 'folder_managed' },
  { to: '/baselines', labelKey: 'nav.baselines', icon: 'fact_check' },
  { to: '/scans', labelKey: 'nav.scans', icon: 'radar' },
  { to: '/incidents', labelKey: 'nav.incidents', icon: 'report' },
  { to: '/attestation', labelKey: 'nav.attestation', icon: 'verified' },
  { to: '/ledger', labelKey: 'nav.ledger', icon: 'deployed_code' },
  { to: '/users', labelKey: 'nav.users', icon: 'manage_accounts', roles: ['ADMIN'] }
];

export function Shell({ crumb, children }) {
  const { user, logout } = useAuth();
  const live = useLive();
  const { t, ago, roleLabel, orgLabel, tagLabel } = useI18n();
  const { path } = useRoute();
  const [bell, setBell] = useState(false);
  const [menu, setMenu] = useState(false);
  const items = NAV.filter((n) => !n.roles || n.roles.includes(user.role));
  const active = (to) => path === to || path.startsWith(to + '/') || (to === '/directories' && path.startsWith('/directories')) || (to === '/baselines' && path.startsWith('/baselines'));

  const alertInfo = (a) => {
    const d = a.data || {};
    switch (a.name) {
      case 'incident.opened': return [t('alert.incidentOpened', { severity: d.severity ? tagLabel(d.severity) : '', dirId: d.dirId }), 'gpp_maybe', 'text-state-deleted'];
      case 'incident.updated': return [t('alert.incidentUpdated', { status: d.status ? tagLabel(d.status).toLowerCase() : '' }), 'report', 'text-status-warning'];
      case 'baseline.proposed': return [t('alert.baselineProposed', { version: d.version, dirId: d.dirId }), 'hourglass_top', 'text-status-warning'];
      case 'baseline.approved': return [t('alert.baselineApproved', { version: d.version, dirId: d.dirId }), 'verified', 'text-status-approved'];
      case 'baseline.rejected': return [t('alert.baselineRejected', { version: d.version, dirId: d.dirId }), 'cancel', 'text-state-deleted'];
      case 'scan.completed': return [t('alert.scanCompleted', { dirId: d.dirId, verdict: d.verdict ? tagLabel(d.verdict) : '' }), 'radar', 'text-state-deleted'];
      default: return [a.name, 'info', ''];
    }
  };

  return (
    <div className="flex h-full">
      <aside className="w-[240px] shrink-0 bg-sidebar text-on-sidebar flex flex-col justify-between border-r border-primary-hover">
        <div>
          <div className="h-16 px-4 flex items-center gap-2 border-b border-primary-hover">
            <div className="w-8 h-8 rounded bg-accent flex items-center justify-center"><Icon name="verified_user" fill className="text-on-accent" /></div>
            <div className="flex flex-col leading-tight"><span className="font-semibold text-[15px]">DocGuard Chain</span><span className="text-[11px] text-on-sidebar-muted">Hyperledger Fabric</span></div>
          </div>
          <nav aria-label={t('shell.mainNav')} className="p-2 flex flex-col gap-1">
            {items.map((n) => (
              <a key={n.to} href={href(n.to)} aria-current={active(n.to) ? 'page' : undefined}
                className={`flex items-center gap-2 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${active(n.to) ? 'bg-sidebar-active text-on-sidebar' : 'text-on-sidebar-muted hover:bg-sidebar-active/60 hover:text-on-sidebar'}`}>
                <Icon name={n.icon} className={active(n.to) ? 'text-accent' : ''} />{t(n.labelKey)}
              </a>
            ))}
          </nav>
        </div>
        <div className="p-4 text-[11px] text-on-sidebar-muted border-t border-primary-hover">{t('shell.channel')} <span className="font-mono">docschannel</span><br />{t('shell.policy')}</div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-surface border-b border-border px-6 flex items-center justify-between gap-4 shrink-0">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm">
            <span className="text-on-surface-muted">DocGuard Chain</span><Icon name="chevron_right" className="!text-[16px] text-on-surface-muted" /><span className="font-medium">{crumb}</span>
          </nav>
          <div className="flex items-center gap-3">
            <LangSwitch />
            <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[13px] font-medium ${live.connected ? 'bg-status-approved-bg border-status-approved/25 text-status-approved-text' : 'bg-status-warning-bg border-status-warning/30 text-status-warning-text'}`} role="status">
              <span className={`inline-block w-2 h-2 rounded-full ${live.connected ? 'bg-status-approved' : 'bg-status-warning'}`} />{live.connected ? t('shell.live') : t('shell.reconnecting')}
            </div>
            <div className="relative">
              <button aria-label={t('shell.unreadAlerts', { n: live.unread })} onClick={() => { setBell(!bell); live.markRead(); setMenu(false); }}
                className="relative inline-flex items-center justify-center w-10 h-10 border border-border rounded-md hover:bg-surface-subtle"><Icon name="notifications" />
                {live.unread > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 rounded-full bg-status-critical text-white text-[11px] font-semibold flex items-center justify-center">{live.unread}</span>}
              </button>
              {bell && (
                <div className="absolute right-0 mt-2 w-[360px] bg-surface border border-border rounded-lg shadow-xl z-40">
                  <div className="px-4 py-3 border-b border-border font-semibold">{t('shell.realtimeAlerts')}</div>
                  <ul className="max-h-80 overflow-auto">
                    {live.alerts.length === 0 && <li className="px-4 py-8 text-center text-on-surface-muted">{t('shell.noAlerts')}</li>}
                    {live.alerts.map((a) => { const [text, ic, col] = alertInfo(a); return (
                      <li key={a.id} className="px-4 py-3 border-b border-border last:border-0 flex gap-3"><Icon name={ic} fill className={col} /><div><div className="text-sm">{text}</div><div className="text-xs text-on-surface-muted">{ago(a.at)}</div></div></li>); })}
                  </ul>
                </div>
              )}
            </div>
            <div className="relative">
              <button onClick={() => { setMenu(!menu); setBell(false); }} className="flex items-center gap-3 pl-3 border-l border-border" aria-label={t('shell.accountMenu')}>
                <div className="w-9 h-9 rounded-full bg-primary text-white flex items-center justify-center font-semibold">{(user.fullName || user.username)[0].toUpperCase()}</div>
                <div className="text-left leading-tight"><div className="text-sm font-medium">{user.fullName}</div><div className="text-xs text-on-surface-muted">{roleLabel(user.role)} · {orgLabel(user.role)}</div></div>
                <Icon name="expand_more" className="text-on-surface-muted" />
              </button>
              {menu && (
                <div className="absolute right-0 mt-2 w-56 bg-surface border border-border rounded-lg shadow-xl z-40 p-2">
                  <div className="px-3 py-2 text-xs text-on-surface-muted">{t('shell.signedInAs')} <span className="font-mono">{user.username}</span></div>
                  <Button variant="ghost" icon="logout" className="w-full !justify-start" onClick={logout}>{t('shell.signOut')}</Button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-6"><div className="max-w-[1320px] mx-auto">{children}</div></main>
      </div>
    </div>
  );
}
