"use client";

import Image from 'next/image';
import Link from 'next/link';
import { BackButton } from '@/components/ui/back-button';
import routes from '@/routes';
import LocaleSwitcher from '../../components/LocaleSwitcher';
import Logo from '../../../../public/CalicoLogo.png';

/**
 * Top bar of the invitation page: back, logo and language. It has no login
 * button on purpose (unlike PublicHeader): the ones in the page body bring the
 * guest back to the invitation.
 */
export default function InvitationHeader({ backHref, backLabel }) {
  return (
    <header className="sticky top-0 z-[var(--z-sticky)] border-b border-[var(--calico-slate-200)] bg-[var(--card)]">
      <div className="mx-auto flex max-w-[var(--app-shell-max-width)] items-center gap-[var(--space-2)] px-[var(--space-3)] py-[var(--space-2)]">
        <BackButton href={backHref} label={backLabel} />
        <Link href={routes.LANDING} className="mx-auto inline-flex items-center" aria-label="Calico">
          <Image src={Logo} alt="Calico" width={104} height={34} className="h-auto max-w-full" priority />
        </Link>
        <LocaleSwitcher />
      </div>
    </header>
  );
}
