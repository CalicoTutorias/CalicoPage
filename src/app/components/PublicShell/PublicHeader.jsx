"use client";

import Image from "next/image";
import Link from "next/link";
import Logo from "../../../../public/CalicoLogo.png";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import routes from "@/routes";
import { useAuth } from "../../context/SecureAuthContext";
import LocaleSwitcher from "../LocaleSwitcher";

/** Top of the public pages that are not the front page: logo, language and access. */
export default function PublicHeader() {
  const { t } = useI18n();
  const { user, loading } = useAuth();

  return (
    <header className="border-b border-[var(--calico-slate-200)] bg-[var(--card)]">
      <div className="mx-auto flex min-h-16 max-w-[var(--app-shell-max-width)] items-center gap-[var(--space-1)] px-[var(--space-3)] py-[var(--space-1)]">
        <Link href={routes.LANDING} className="mr-auto shrink-0">
          <Image src={Logo} alt="Calico" className="-ml-2 h-10 w-auto sm:-ml-3 sm:h-12" priority />
        </Link>
        <LocaleSwitcher />
        {!loading && (user.isLoggedIn ? (
          <Button asChild size="sm">
            <Link href={routes.HOME}>{t("auth.emailVerified.goHome")}</Link>
          </Button>
        ) : (
          <>
            <Button asChild size="sm" className="max-sm:hidden">
              <Link href={routes.REGISTER}>{t("auth.login.signUp")}</Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <Link href={routes.LOGIN}>{t("auth.login.loginButton")}</Link>
            </Button>
          </>
        ))}
      </div>
    </header>
  );
}
