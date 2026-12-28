"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"

import { cn } from "@/lib/utils"
import { useI18n } from "@/lib/i18n"

const LOOK =
  "group relative inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-[var(--radius-xs)] py-1 text-[length:var(--type-label)] font-semibold text-[var(--calico-ink)] underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-[var(--role-text)] focus-visible:ring-offset-2 after:absolute after:-inset-x-2 after:-inset-y-1.5"

/**
 * Returns to the previous view: always the same arrow and the word "Volver", at
 * the top left of the content. `href` when the destination is known, `onClick`
 * otherwise. `label` tells screen readers where it goes; it should start with
 * the visible word ("Volver a mis materias").
 */
export function BackButton({ href, onClick, label, className }) {
  const { t } = useI18n()
  const content = (
    <>
      <ArrowLeft
        aria-hidden="true"
        className="size-4 transition-transform group-hover:-translate-x-0.5 motion-reduce:transition-none"
      />
      {t("common.goBack")}
    </>
  )
  const shared = { className: cn(LOOK, className), "aria-label": label }
  return href ? (
    <Link href={href} onClick={onClick} {...shared}>{content}</Link>
  ) : (
    <button type="button" onClick={onClick} {...shared}>{content}</button>
  )
}
