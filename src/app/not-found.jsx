"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/ui/page-header";
import { useI18n } from "@/lib/i18n";
import routes from "@/routes";
import CalicoCat from "@/app/components/BrandMotion/CalicoCat";

export default function NotFound() {
  const { t } = useI18n();
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-[var(--space-3)] p-[var(--space-4)] text-center">
      <CalicoCat scene="notFound" />
      <PageTitle>{t("notFound.title")}</PageTitle>
      <p className="text-[length:var(--type-body)] text-[var(--calico-body-muted)]">{t("notFound.text")}</p>
      <Button asChild variant="primary">
        <Link href={routes.LANDING}>{t("notFound.home")}</Link>
      </Button>
    </main>
  );
}
