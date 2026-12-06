import { useEffect } from 'react';
import { LiveProvider, useAuth } from './state';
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
  ['/dashboard', 'Overview', Dashboard],
  ['/directories', 'Monitored directories', Directories],
  ['/directories/:dirId/baselines', 'Baseline history', DirectoryBaselines],
  ['/baselines', 'Baselines', Approvals],
  ['/scans', 'Scan results', Scans],
  ['/scans/:scanId', 'Scan detail', ScanDetail],
  ['/incidents', 'Incidents', Incidents],
  ['/incidents/:incidentId', 'Incident detail', IncidentDetail],
  ['/attestation', 'Attestation lookup', Attestation],
  ['/ledger', 'Ledger explorer', Ledger],
  ['/users', 'User management', Users, ['ADMIN']]
];

export default function App() {
  const { user, ready } = useAuth();
  const { path, query } = useRoute();

  useEffect(() => {
    if (!ready) return;
    if (!user && path !== '/login') navigate('/login');
    if (user && (path === '/login' || path === '/')) navigate('/dashboard');
  }, [user, ready, path]);

  if (!ready) return <Spinner label="Restoring your session…" />;
  if (!user) return <Login />;

  for (const [pattern, crumb, Page, roles] of ROUTES) {
    const params = match(pattern, path);
    if (!params) continue;
    if (roles && !roles.includes(user.role)) break;
    return (
      <LiveProvider>
        <Shell crumb={crumb}><Page params={params} query={query} /></Shell>
      </LiveProvider>
    );
  }
  return (
    <LiveProvider>
      <Shell crumb="Not found">
        <div className="py-20 text-center"><h1 className="text-2xl font-bold">Page not available</h1><p className="text-on-surface-muted mt-2">This page does not exist or your role cannot open it.</p><a className="text-primary underline mt-4 inline-block" href="#/dashboard">Back to overview</a></div>
      </Shell>
    </LiveProvider>
  );
}
