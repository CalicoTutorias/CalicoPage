"use client";

import Image from 'next/image';
import Link from 'next/link';
import CalicoLogo from '../../../../public/CalicoLogo.png';
import CalicoCat from '../BrandMotion/CalicoCat';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-header';
import { useI18n } from '@/lib/i18n';

/** What shows while an access page reads its URL. */
export function AuthCardFallback() {
  return <div className="min-h-dvh bg-[var(--app-body-bg)]" />;
}

/**
 * The one card of the access pages with a single step (verify the email,
 * recover the password, confirm the university). `scene` is the cat's (no
 * cat without it), `text` goes under the title and `loginHref` adds, at the
 * end, the link back to the login page.
 */
export default function AuthCard({ scene, title, text, loginHref, children }) {
  const { t } = useI18n();
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--app-body-bg)] p-[var(--space-3)]">
      <section className="w-full max-w-[var(--form-narrow)] rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-4)] shadow-[var(--elev-2)] sm:p-[var(--space-5)]">
        <div className="flex flex-col items-center gap-[var(--space-2)] text-center">
          <Image src={CalicoLogo} alt="Calico" className="h-auto w-32" priority />
          {scene && <CalicoCat scene={scene} />}
          <PageTitle>{title}</PageTitle>
          {text && <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">{text}</p>}
        </div>
        <div className="mt-[var(--space-4)] flex flex-col gap-[var(--space-3)]">
          {children}
          {loginHref && (
            <Button asChild variant="link" className="self-center underline">
              <Link href={loginHref}>{t('auth.verifyEmail.backToLogin')}</Link>
            </Button>
          )}
        </div>
      </section>
    </main>
  );
}
