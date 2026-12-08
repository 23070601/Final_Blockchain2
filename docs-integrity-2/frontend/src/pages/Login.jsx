import { useState } from 'react';
import { Button, Field, Icon, Input } from '../ui';
import { useAuth } from '../state';
import { useI18n, LangSwitch } from '../i18n';

export default function Login() {
  const { login } = useAuth();
  const { t, errText } = useI18n();
  const [username, setU] = useState('');
  const [password, setP] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try { await login(username.trim(), password); } catch (err) { setError(err); } finally { setBusy(false); }
  }

  const features = [['fingerprint', t('login.feat1')], ['group', t('login.feat2')], ['notifications_active', t('login.feat3')]];
  return (
    <div className="h-full flex">
      <section className="hidden lg:flex w-[55%] bg-sidebar text-on-sidebar flex-col justify-between p-14 relative overflow-hidden">
        <div className="flex items-center gap-3"><div className="w-10 h-10 rounded-md bg-accent flex items-center justify-center"><Icon name="verified_user" fill className="text-on-accent" /></div><span className="text-xl font-semibold">DocGuard Chain</span></div>
        <div className="relative z-10 max-w-xl">
          <h1 className="text-[40px] leading-[48px] font-bold tracking-tight">{t('login.heroTitle')}</h1>
          <p className="mt-4 text-on-sidebar-muted text-base">{t('login.heroDesc')}</p>
          <ul className="mt-10 space-y-5">{features.map(([ic, label]) => <li key={ic} className="flex items-center gap-4"><div className="w-10 h-10 rounded-md bg-primary flex items-center justify-center"><Icon name={ic} className="text-accent" /></div><span className="text-[15px]">{label}</span></li>)}</ul>
        </div>
        <svg aria-hidden="true" className="absolute right-[-40px] bottom-[-30px] opacity-20" width="520" height="320" viewBox="0 0 520 320" fill="none" stroke="#93ACD8" strokeWidth="2">
          {[0, 1, 2, 3].map((i) => <rect key={i} x={20 + i * 125} y={110 + (i % 2) * 30} width="100" height="100" rx="12" />)}
          {[0, 1, 2].map((i) => <path key={i} d={`M${120 + i * 125} ${160 + (i % 2) * 30} H${145 + i * 125}`} />)}
        </svg>
        <div className="text-xs text-on-sidebar-muted">{t('login.heroFooter')}</div>
      </section>
      <section className="flex-1 flex items-center justify-center bg-surface p-8 relative">
        <div className="absolute top-5 right-6"><LangSwitch /></div>
        <form onSubmit={submit} className="w-full max-w-[400px]" noValidate>
          <h2 className="text-[28px] font-bold tracking-tight">{t('login.title')}</h2>
          <p className="text-on-surface-muted mt-1 mb-8">{t('login.subtitle')}</p>
          {error && <div role="alert" className="mb-5 flex items-start gap-2 rounded-md border border-state-deleted/40 bg-state-deleted-bg text-state-deleted-text px-3 py-2.5 text-sm"><Icon name="error" fill className="!text-[18px] mt-0.5" />{errText(error)}</div>}
          <div className="space-y-5">
            <Field label={t('login.username')}><Input autoFocus autoComplete="username" value={username} onChange={(e) => setU(e.target.value)} placeholder={t('login.usernamePlaceholder')} /></Field>
            <Field label={t('login.password')}>
              <div className="relative">
                <Input type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setP(e.target.value)} className="pr-11" />
                <button type="button" aria-label={show ? t('login.hidePw') : t('login.showPw')} onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-muted"><Icon name={show ? 'visibility_off' : 'visibility'} /></button>
              </div>
            </Field>
          </div>
          <Button variant="primary" type="submit" loading={busy} disabled={!username || !password} className="w-full mt-7">{t('login.title')}</Button>
          <p className="text-xs text-on-surface-muted mt-8 text-center">{t('login.footer')}</p>
        </form>
      </section>
    </div>
  );
}
