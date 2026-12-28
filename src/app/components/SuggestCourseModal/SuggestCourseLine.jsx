"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import SuggestCourseModal from "./SuggestCourseModal";

/** "Can't find the course you want?" and the link that opens the window to suggest it. */
export default function SuggestCourseLine() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <p className="flex flex-wrap items-center gap-x-1.5 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
        {t("courseSuggestion.hint")}
        <Button type="button" variant="link" className="text-[length:var(--type-caption)]" onClick={() => setOpen(true)}>
          {t("courseSuggestion.open")}
        </Button>
      </p>
      {open && <SuggestCourseModal onClose={() => setOpen(false)} />}
    </>
  );
}
