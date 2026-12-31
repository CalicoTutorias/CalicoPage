// app/auth/register/page.jsx
"use client";

import React, { Suspense, useCallback, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useI18n } from '../../../lib/i18n';
import routes from '../../../routes';
import AuthBrandPanel from '../../components/AuthBrandPanel/AuthBrandPanel';
import { CONTROL, Field, PasswordField, PasswordRules, TextField } from '../../components/Auth/AuthFields';
import { Button } from '@/components/ui/button';
import { Notice } from '@/components/ui/notice';
import { AuthService } from '../../services/utils/AuthService';
import UniversityOptions from '@/app/components/UniversityOptions/UniversityOptions';
import TermsModal from '../../components/TermsModal/TermsModal';
import { useTermsOfUse } from '../../components/LegalPage/useTermsOfUse';
import { usePrivacyPolicy } from '../../components/LegalPage/usePrivacyPolicy';
import { ShieldCheck } from 'lucide-react';
import {
  PHONE_COUNTRY_CODES,
  DEFAULT_PHONE_COUNTRY_CODE,
  joinPhone,
} from '@/shared/utils/phone';
import {
  sanitizePhoneDigits,
  isValidPhoneLocal,
  isValidEmail,
  normalizeEmail,
  stripWhitespace,
  isValidPassword,
  hasLinkLikeText,
  isValidName,
  sanitizeName,
  PHONE_MAX_DIGITS,
  NAME_MAX_LENGTH,
} from '@/shared/utils/validation';
import { sanitizeReturnTo, withReturnTo } from '@/shared/utils/returnTo';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/ui/page-header';

const FORM_STORAGE_KEY = 'register_form_data';

// Server-side validation errors carry `field` (see /api/auth/register) so the
// user learns exactly what to fix instead of a generic "could not register".
const SERVER_FIELD_ERROR_KEYS = {
  password: 'auth.register.errors.weakPassword',
  email: 'auth.register.errors.invalidEmail',
  phoneNumber: 'auth.register.errors.invalidPhone',
  terms: 'auth.register.errors.termsNotAccepted',
  name: 'auth.register.errors.invalidName',
};

function getRegisterErrorKey(err) {
  const code = err?.code || '';
  const message = err?.message || '';

  if (err?.status === 429 || code === 'RATE_LIMITED') return 'auth.register.errors.tooManyAttempts';
  if (code === 'EMAIL_EXISTS' || message.includes('EMAIL_EXISTS')) return 'auth.register.errors.emailAlreadyExists';
  if (err?.field && SERVER_FIELD_ERROR_KEYS[err.field]) return SERVER_FIELD_ERROR_KEYS[err.field];
  if (/password/i.test(message)) return 'auth.register.errors.weakPassword';
  if (/email/i.test(message)) return 'auth.register.errors.invalidEmail';
  if (/phone/i.test(message)) return 'auth.register.errors.invalidPhone';
  return 'auth.register.errors.registrationFailed';
}

const Register = () => {
  const router = useRouter();
  const { t } = useI18n();
  const searchParams = useSearchParams();
  // Sanitized before ANY use: it is an open-redirect vector.
  const returnTo = sanitizeReturnTo(searchParams.get('returnTo'));

  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [phoneCountryCode, setPhoneCountryCode] = useState(DEFAULT_PHONE_COUNTRY_CODE);
  const [selectedCareerId, setSelectedCareerId] = useState("");
  const [university, setUniversity] = useState("");
  const [careers, setCareers] = useState([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeModal, setActiveModal] = useState(null);

  useEffect(() => {
    fetch('/api/majors')
      .then((r) => r.json())
      .then((data) => { if (data.success) setCareers(data.majors); })
      .catch(() => {});

    // Cargar datos guardados del localStorage
    const savedFormData = localStorage.getItem(FORM_STORAGE_KEY);
    if (savedFormData) {
      try {
        const { name: savedName, phoneNumber: savedPhone, phoneCountryCode: savedCC, selectedCareerId: savedCareer, university: savedUniversity, email: savedEmail, termsAccepted: savedTerms } = JSON.parse(savedFormData);
        if (savedName) setName(savedName);
        if (savedPhone) setPhoneNumber(savedPhone);
        if (savedCC) setPhoneCountryCode(savedCC);
        if (savedCareer) setSelectedCareerId(savedCareer);
        if (savedUniversity) setUniversity(savedUniversity);
        if (savedEmail) setEmail(savedEmail);
        setTermsAccepted(savedTerms || false);
      } catch (e) {
        console.error('Error loading form data:', e);
      }
    }
  }, []);

  // Guardar datos del formulario en localStorage cuando cambian. Las contraseñas
  // nunca se guardan: localStorage es texto plano. Esto además sobrescribe lo que
  // versiones anteriores hayan dejado ahí.
  useEffect(() => {
    const formData = {
      name,
      phoneNumber,
      phoneCountryCode,
      selectedCareerId,
      university,
      email,
      termsAccepted,
    };
    localStorage.setItem(FORM_STORAGE_KEY, JSON.stringify(formData));
  }, [name, phoneNumber, phoneCountryCode, selectedCareerId, university, email, termsAccepted]);

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');

    if (!name || !email || !password || !confirmPassword || !selectedCareerId) {
      setError(t('auth.register.errors.allFieldsRequired'));
      return;
    }

    if (!isValidName(name)) {
      setError(t(`auth.register.errors.${hasLinkLikeText(name) ? 'invalidName' : 'nameRequired'}`));
      return;
    }

    if (!termsAccepted) {
      setError(t('auth.register.errors.termsNotAccepted'));
      return;
    }

    if (!isValidEmail(email)) {
      setError(t('auth.register.errors.invalidEmail'));
      return;
    }

    // Phone is optional, but if the user typed one it must be a valid
    // 7–15 digit local number.
    if (phoneNumber && !isValidPhoneLocal(phoneNumber)) {
      setError(t('auth.register.errors.invalidPhone'));
      return;
    }

    if (password !== confirmPassword) {
      setError(t('auth.register.errors.passwordsDontMatch'));
      return;
    }

    // Full policy: min PASSWORD_MIN_LENGTH, uppercase, special char, no whitespace.
    if (!isValidPassword(password)) {
      setError(t('auth.register.errors.weakPassword'));
      return;
    }

    setLoading(true);
    try {
      const fullPhone = joinPhone(phoneCountryCode, phoneNumber);

      const result = await AuthService.register({
        name: sanitizeName(name),
        email: normalizeEmail(email),
        password,
        phone: fullPhone,
        careerId: selectedCareerId,
        university,
        terms: termsAccepted,
        returnTo,
      });

      if (result.success) {
        localStorage.removeItem(FORM_STORAGE_KEY);
        // Do NOT call refreshUserData() here — the user is not authenticated
        // until they verify their email. Redirect straight to the verify page.
        router.push(withReturnTo(`${routes.VERIFY_EMAIL}?email=${encodeURIComponent(email)}`, returnTo));
      } else {
        throw new Error('Registration failed');
      }
    } catch (err) {
      console.error('Registration error:', err);

      setError(t(getRegisterErrorKey(err)));
    } finally {
      setLoading(false);
    }
  };

  const documents = { terms: useTermsOfUse(), privacy: usePrivacyPolicy() };
  const handleCloseModal = useCallback(() => setActiveModal(null), []);

  return (
    <main className="flex min-h-dvh flex-col bg-[var(--card)] lg:flex-row">
      <AuthBrandPanel />

      <section className="flex flex-1 flex-col items-center justify-center px-[var(--space-3)] py-[var(--space-5)]">
        <div className="flex w-full max-w-[var(--form-wide)] flex-col gap-[var(--space-3)]">
          <PageHeader title={t('auth.register.title')} subtitle={t('auth.register.subtitle')} className="mb-0" />

          <form onSubmit={handleRegister} className="flex flex-col gap-[var(--space-3)]">
            <div className="grid gap-[var(--space-3)] md:grid-cols-2">
              <div className="flex min-w-0 flex-col gap-[var(--space-3)]">
                <TextField
                  label={t('auth.register.name')}
                  type="text"
                  autoComplete="name"
                  placeholder={t('auth.register.namePlaceholder')}
                  value={name}
                  maxLength={NAME_MAX_LENGTH}
                  onChange={(e) => setName(e.target.value)}
                />
                <Field label={t('auth.register.phone')} help={t('auth.register.phoneHelp')}>
                  {(control) => (
                    <div className="flex gap-2">
                      <select
                        className={cn(CONTROL, "w-24 shrink-0 px-2")}
                        value={phoneCountryCode}
                        onChange={(e) => setPhoneCountryCode(e.target.value)}
                        aria-label={t('auth.register.countryCode')}
                      >
                        {PHONE_COUNTRY_CODES.map((c) => (
                          <option key={c.code} value={c.code} title={c.label}>{c.code}</option>
                        ))}
                      </select>
                      <input
                        {...control}
                        type="tel"
                        inputMode="numeric"
                        placeholder={t('auth.register.phonePlaceholder')}
                        value={phoneNumber}
                        maxLength={PHONE_MAX_DIGITS}
                        onChange={(e) => setPhoneNumber(sanitizePhoneDigits(e.target.value).slice(0, PHONE_MAX_DIGITS))}
                      />
                    </div>
                  )}
                </Field>
                <Field label={t('auth.register.major')}>
                  {(control) => (
                    <select {...control} value={selectedCareerId} onChange={(e) => setSelectedCareerId(e.target.value)}>
                      <option value="">{t('auth.register.majorPlaceholder')}</option>
                      {careers.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label={t('university.choice.label')} help={t('university.choice.help')}>
                  {(control) => (
                    <select {...control} value={university} onChange={(e) => setUniversity(e.target.value)}>
                      <UniversityOptions />
                    </select>
                  )}
                </Field>
              </div>

              <div className="flex min-w-0 flex-col gap-[var(--space-3)]">
                <TextField
                  label={t('auth.register.email')}
                  type="email"
                  autoComplete="email"
                  placeholder={t('auth.register.emailPlaceholder')}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <PasswordField
                  label={t('auth.register.password')}
                  autoComplete="new-password"
                  placeholder={t('auth.register.passwordPlaceholder')}
                  value={password}
                  onChange={(e) => setPassword(stripWhitespace(e.target.value))}
                />
                <PasswordRules password={password} />
                <PasswordField
                  label={t('auth.register.confirmPassword')}
                  autoComplete="new-password"
                  placeholder={t('auth.register.confirmPasswordPlaceholder')}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(stripWhitespace(e.target.value))}
                />
              </div>
            </div>

            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                id="termsCheckbox"
                checked={termsAccepted}
                onChange={(e) => setTermsAccepted(e.target.checked)}
                className="mt-0.5 size-5 shrink-0 cursor-pointer accent-[var(--role-text)]"
              />
              <label htmlFor="termsCheckbox" className="cursor-pointer text-[length:var(--type-label)] text-[var(--calico-ink)]">
                {t('auth.register.termsCheckbox')}
                <Button variant="link" className="inline-flex align-baseline underline" type="button" onClick={() => setActiveModal('terms')}>
                  {t('auth.register.termsAndConditions')}
                </Button>
                {t('auth.register.termsAnd')}
                <Button variant="link" className="inline-flex align-baseline underline" type="button" onClick={() => setActiveModal('privacy')}>
                  {t('auth.register.dataProcessing')}
                </Button>
              </label>
            </div>

            {error && <Notice kind="error">{error}</Notice>}

            <Button type="submit" variant="primary" size="lg" loading={loading}>
              {loading ? t('auth.login.loading') : t('auth.register.registerButton')}
            </Button>

            <p className="flex items-center justify-center gap-1.5 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
              <ShieldCheck className="size-4 shrink-0 text-[var(--calico-green-success-text)]" aria-hidden="true" />
              {t('auth.register.securityNote')}
            </p>
          </form>

          <p className="text-center text-[length:var(--type-label)] text-[var(--calico-body-muted)]">
            {t('auth.register.alreadyHaveAccount')}{' '}
            <Button asChild variant="link" className="align-baseline underline">
              <Link href={withReturnTo(routes.LOGIN, returnTo)}>{t('auth.register.signIn')}</Link>
            </Button>
          </p>
        </div>

        <TermsModal document={documents[activeModal]} onClose={handleCloseModal} />
      </section>
    </main>
  );
};

// useSearchParams needs a Suspense boundary for the static prerender.
export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-[var(--card)]" />}>
      <Register />
    </Suspense>
  );
}
