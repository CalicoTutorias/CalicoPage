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
import './Login.css';
import AuthBrandPanel from '../../components/AuthBrandPanel/AuthBrandPanel';
import { Button } from '@/components/ui/button';
import { Eye, EyeOff } from 'lucide-react';
import { PageTitle } from '@/components/ui/page-header';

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
  const [showPassword, setShowPassword] = useState(false);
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

  const getErrorMessage = (error) => {
    const code = error?.code || error?.error || error?.message || '';

    if (code.includes('INVALID_CREDENTIALS') || code.includes('INVALID_LOGIN_CREDENTIALS')) {
      return t('auth.login.errors.wrongPassword') || 'Correo o contraseña incorrectos';
    }
    if (code.includes('EMAIL_NOT_FOUND') || code.includes('USER_NOT_FOUND')) {
      return t('auth.login.errors.userNotFound') || 'No existe una cuenta con este correo';
    }
    if (code.includes('TOO_MANY_ATTEMPTS')) {
      return 'Demasiados intentos fallidos. Intenta de nuevo más tarde';
    }
    if (code.includes('EMAIL_NOT_VERIFIED')) {
      return 'Debes verificar tu correo electrónico antes de iniciar sesión';
    }
    if (code.includes('ACCOUNT_DISABLED')) {
      return 'Tu cuenta ha sido desactivada';
    }

    return t('auth.login.errors.generic') || 'Error al iniciar sesión. Verifica tus credenciales';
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
        setError(getErrorMessage(result));
      }
    } catch (error) {
      setError(getErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="min-h-screen flex flex-col lg:flex-row login-bg">

      {/* ── BRANDING (izquierda en desktop, arriba en móvil) ── */}
      <AuthBrandPanel />

      {/* ── FORMULARIO (derecha en desktop, abajo en móvil) ── */}
      <section className="flex-1 flex flex-col items-center justify-center px-6 pt-10 pb-8 lg:py-12 lg:w-1/2 lg:px-8">
        <div className="w-full max-w-md">
          <PageTitle className="text-center">
            {t('auth.login.title')}
          </PageTitle>
          <p className="text-[var(--calico-body-muted)] mt-1 mb-5 text-center">
            {t('auth.login.subtitle')}
          </p>

          <form onSubmit={handleSubmit} className="login-form">
            <label htmlFor="email" className="login-label">
              {t('auth.login.email')}
            </label>
            <input
              id="email"
              name="email"
              type="email"
              className="login-input"
              placeholder={t('auth.login.emailPlaceholder')}
              value={form.email}
              onChange={handleChange}
              required
            />

            <label htmlFor="password" className="login-label">
              {t('auth.login.password')}
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                className="login-input w-full pr-10"
                placeholder={t('auth.login.passwordPlaceholder')}
                value={form.password}
                onChange={handleChange}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                tabIndex={-1}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {error && <p className="login-error">{error}</p>}
            {!error && sessionExpired && (
              <p className="login-error" role="status">{t('auth.login.sessionExpired')}</p>
            )}

            <div className="flex justify-end">
              <Link href={routes.FORGOT_PASSWORD} className="text-sm text-[var(--calico-orange-text)] underline hover:text-[var(--calico-orange-text-hover)]">
                {t('auth.login.forgotPassword')}
              </Link>
            </div>

            <Button type="submit" variant="primary" size="lg" className="mt-1" disabled={loading}>
              {loading ? t('auth.login.loading') : t('auth.login.loginButton')}
            </Button>
          </form>

          <div className="login-divider">
            <span className="login-divider-text">o</span>
          </div>

          <GoogleSignInButton
            onSuccess={() => { /* redirect handled by useEffect when user.isLoggedIn becomes true */ }}
            onError={(errorMsg) => setError(errorMsg)}
            disabled={loading}
          />

          <p className="login-text text-center">
            {t('auth.login.noAccount')}
            <Link className="login-link" href={withReturnTo(routes.REGISTER, returnTo)}>
              &nbsp;{t('auth.login.signUp')}
            </Link>
          </p>
        </div>
      </section>

    </main>
  );
}
