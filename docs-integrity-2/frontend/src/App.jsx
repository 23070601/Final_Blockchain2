import { useEffect } from 'react';
import { LiveProvider, useAuth } from './state';
import { useI18n } from './i18n';
import { match, navigate, useRoute } from './router';
import { Shell } from './layout';
import { Spinner } from './ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Directories from './pages/Directories';
import DirectoryBaselines from './pages/DirectoryBaselines';
import Approvals from './pages/Approvals';
import Scans from './pages/Scans';
import ScanDetail from './pages/ScanDetail';
import Incidents from './pages/Incidents';
import IncidentDetail from './pages/IncidentDetail';
import Attestation from './pages/Attestation';
import Ledger from './pages/Ledger';
import Users from './pages/Users';

const ROUTES = [
  ['/dashboard', 'nav.dashboard', Dashboard],
  ['/directories', 'nav.directories', Directories],
  ['/directories/:dirId/baselines', 'crumb.baselineHistory', DirectoryBaselines],
  ['/baselines', 'nav.baselines', Approvals],
  ['/scans', 'nav.scans', Scans],
  ['/scans/:scanId', 'crumb.scanDetail', ScanDetail],
  ['/incidents', 'nav.incidents', Incidents],
  ['/incidents/:incidentId', 'crumb.incidentDetail', IncidentDetail],
  ['/attestation', 'nav.attestation', Attestation],
  ['/ledger', 'nav.ledger', Ledger],
  ['/users', 'nav.users', Users, ['ADMIN']]
];

export default function App() {
  const { user, ready } = useAuth();
  const { t } = useI18n();
  const { path, query } = useRoute();

  useEffect(() => {
    if (!ready) return;
    if (!user && path !== '/login') navigate('/login');
    if (user && (path === '/login' || path === '/')) navigate('/dashboard');
  }, [user, ready, path]);

  if (!ready) return <Spinner label={t('common.restoringSession')} />;
  if (!user) return <Login />;

  for (const [pattern, crumbKey, Page, roles] of ROUTES) {
    const params = match(pattern, path);
    if (!params) continue;
    if (roles && !roles.includes(user.role)) break;
    return (
      <LiveProvider>
        <Shell crumb={t(crumbKey)}><Page params={params} query={query} /></Shell>
      </LiveProvider>
    );
  }
  return (
    <LiveProvider>
      <Shell crumb={t('common.notFoundCrumb')}>
        <div className="py-20 text-center"><h1 className="text-2xl font-bold">{t('common.notFoundTitle')}</h1><p className="text-on-surface-muted mt-2">{t('common.notFoundDesc')}</p><a className="text-primary underline mt-4 inline-block" href="#/dashboard">{t('common.backOverview')}</a></div>
      </Shell>
    </LiveProvider>
  );
}
