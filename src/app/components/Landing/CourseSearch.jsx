"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import styles from "./Landing.module.css";

/** Goes to the course search with what was written; empty, to the whole catalogue. */
export default function CourseSearch() {
  const { t } = useI18n();
  const router = useRouter();
  const id = useId();
  const [text, setText] = useState("");

  const search = (event) => {
    event.preventDefault();
    const term = text.trim();
    router.push(term ? `${routes.SEARCH_TUTORS}?search=${encodeURIComponent(term)}` : routes.SEARCH_TUTORS);
  };

  return (
    <form role="search" className={styles.search} onSubmit={search}>
      <label htmlFor={id} className="sr-only">{t("landing.closing.searchLabel")}</label>
      <div className={styles.searchField}>
        <Search className={styles.searchIcon} aria-hidden="true" />
        <Input
          id={id}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t("landing.closing.searchPlaceholder")}
          className="h-[var(--control-h-lg)] bg-[var(--card)] pl-10 text-[length:var(--type-body)]"
        />
      </div>
      <Button type="submit" size="lg">{t("landing.closing.cta")}</Button>
    </form>
  );
}
