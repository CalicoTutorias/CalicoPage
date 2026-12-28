// app/(auth)/login/Login.jsx
'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '../../context/SecureAuthContext';
import { useI18n } from '../../../lib/i18n';
import routes from '../../../routes';
import { isProfileComplete } from '@/shared/utils/profile';
import { sanitizeReturnTo, withReturnTo } from '@/shared/utils/returnTo';
import { consumePendingBooking } from '../../services/utils/pendingBooking';
import GoogleSignInButton from '../../components/GoogleSignInButton/GoogleSignInButton';
import AuthBrandPanel from '../../components/AuthBrandPanel/AuthBrandPanel';
import { AuthDivider, PasswordField, TextField } from '../../components/Auth/AuthFields';
import { googleErrorKey, loginErrorKey } from '../../components/Auth/authErrors';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { PageHeader } from '@/components/ui/page-header';

export default function LoginPage() {
  // Suspense boundary required by useSearchParams under static rendering.
  return (
    <Suspense fallback={null}>
      <Login />
    </Suspense>
  );
}

function Login() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, login, loading: authLoading } = useAuth();
  const { t } = useI18n();
  const [form, setForm] = useState({ email: '', password: '' });
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Sent here by the auth context after a 401 on an expired session cookie.
  const sessionExpired = searchParams.get('reason') === 'expired';

  // Sanitized before ANY use — a raw ?returnTo= is an open-redirect vector.
  const returnTo = sanitizeReturnTo(searchParams.get('returnTo'));

  // Distinguishes "logged in on this page just now" from "arrived already
  // logged in": we only consume a stored pending booking on a fresh auth,
  // so an old entry can never hijack an unrelated visit to /auth/login.
  // Ref-based (not a callback) because Google sign-in commits the new user
  // state before its onSuccess fires — a callback would race the redirect.
  const sawLoggedOut = useRef(false);

  useEffect(() => {
    setMounted(true);
    if (authLoading) return;
    if (!user.isLoggedIn) {
      sawLoggedOut.current = true;
      return;
    }
    // Single redirect decision for BOTH email and Google sign-in (which both
    // funnel through loadMe → user.isLoggedIn). Priority: explicit ?returnTo=
    // → pending booking saved before the auth detour (fresh logins only) →
    // home. Users missing phone/career — in practice Google sign-ups — pass
    // through the one-screen completar-perfil flow, which forwards the target.
    const stored = sawLoggedOut.current ? consumePendingBooking() : null;
    const target = returnTo || stored;
    if (isProfileComplete(user)) {
      router.replace(target || routes.HOME);
    } else {
      router.replace(withReturnTo(routes.COMPLETE_PROFILE, target));
    }
  }, [router, user, authLoading, returnTo]);

  if (!mounted) return null;

  const handleChange = e => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async e => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const result = await login({ email: form.email, password: form.password });
      if (result?.success) {
        // No navigation here: the user.isLoggedIn effect above is the single
        // redirect authority (it resolves returnTo / pending booking).
      } else if (result?.error === 'EMAIL_NOT_VERIFIED') {
        router.push(withReturnTo(`${routes.VERIFY_EMAIL}?email=${encodeURIComponent(result.email || form.email)}`, returnTo));
      } else {
        setError(t(loginErrorKey(result)));
      }
    } catch (error) {
      setError(t(loginErrorKey(error)));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="flex min-h-dvh flex-col bg-[var(--card)] lg:flex-row">
      <AuthBrandPanel />

      <section className="flex flex-1 flex-col items-center justify-center px-[var(--space-3)] py-[var(--space-5)]">
        <div className="flex w-full max-w-[var(--form-narrow)] flex-col gap-[var(--space-3)]">
          <PageHeader title={t('auth.login.title')} subtitle={t('auth.login.subtitle')} className="mb-0" />

          <form onSubmit={handleSubmit} className="flex flex-col gap-[var(--space-3)]">
            <TextField
              label={t('auth.login.email')}
              name="email"
              type="email"
              autoComplete="email"
              placeholder={t('auth.login.emailPlaceholder')}
              value={form.email}
              onChange={handleChange}
              required
            />
            <PasswordField
              label={t('auth.login.password')}
              name="password"
              autoComplete="current-password"
              placeholder={t('auth.login.passwordPlaceholder')}
              value={form.password}
              onChange={handleChange}
              required
            />
            <Button asChild variant="link" className="self-end underline">
              <Link href={routes.FORGOT_PASSWORD}>{t('auth.login.forgotPassword')}</Link>
            </Button>

            {error && <Notice kind="error">{error}</Notice>}
            {!error && sessionExpired && (
              <div role="status"><Notice kind="warning">{t('auth.login.sessionExpired')}</Notice></div>
            )}

            <Button type="submit" variant="primary" size="lg" loading={loading}>
              {loading ? t('auth.login.loading') : t('auth.login.loginButton')}
            </Button>
          </form>

          <AuthDivider />

          <GoogleSignInButton
            onSuccess={() => { /* redirect handled by useEffect when user.isLoggedIn becomes true */ }}
            onError={(message) => setError(t(googleErrorKey(message)))}
            disabled={loading}
          />

          <p className="text-center text-[length:var(--type-label)] text-[var(--calico-body-muted)]">
            {t('auth.login.noAccount')}{' '}
            <Button asChild variant="link" className="align-baseline underline">
              <Link href={withReturnTo(routes.REGISTER, returnTo)}>{t('auth.login.signUp')}</Link>
            </Button>
          </p>
        </div>
      </section>
    </main>
  );
}
