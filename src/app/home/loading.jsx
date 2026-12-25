"use client";

import { useI18n } from "@/lib/i18n";
import YarnLoader from "@/app/components/BrandMotion/YarnLoader";

export default function HomeLoading() {
  const { t } = useI18n();
  return (
    <div className="min-h-screen flex items-center justify-center">
      <YarnLoader label={t("common.loading")} />
    </div>
  );
}
