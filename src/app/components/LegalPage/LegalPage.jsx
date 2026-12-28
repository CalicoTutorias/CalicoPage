"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import routes from "@/routes";
import PublicFooter from "../PublicShell/PublicFooter";
import PublicHeader from "../PublicShell/PublicHeader";

/** Below the bar of the index, which stays at the top on phones. */
const READING_LINE = 120;

/** The section being read: the last one whose title went past the reading line. */
function useCurrentSection(ids) {
  const [current, setCurrent] = useState(ids[0]);
  const chosen = useRef(null);
  const key = ids.join(" ");

  useEffect(() => {
    const update = () => {
      // The jump of the index itself: the last sections are too short to reach the line.
      if (chosen.current) {
        setCurrent(chosen.current);
        chosen.current = null;
        return;
      }
      const all = key.split(" ");
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const passed = all.filter((id) => document.getElementById(id)?.getBoundingClientRect().top <= READING_LINE);
      setCurrent(atEnd && window.scrollY > 0 ? all.at(-1) : passed.at(-1) ?? all[0]);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [key]);

  const choose = (id) => {
    chosen.current = id;
    setCurrent(id);
  };
  return [current, choose];
}

/**
 * Back to where the person was. Straight from a link in another tab (buying a
 * package opens it that way) there is nothing behind, so the tab closes and
 * what they were filling in is still in the first one.
 */
function useGoBack() {
  const router = useRouter();
  return (event) => {
    const sameSiteLink = document.referrer.startsWith(`${window.location.origin}/`);
    // Older browsers lack `navigation`: there only a full page load tells where they came from.
    const cameFromSite = window.navigation ? window.navigation.canGoBack : sameSiteLink && window.history.length > 1;
    if (cameFromSite) {
      event.preventDefault();
      router.back();
    } else if (sameSiteLink && window.history.length === 1) {
      // If the browser refuses to close it, the link still goes to the front page.
      window.close();
    }
  };
}

function Index({ sections, current, onChoose, label }) {
  return (
    <nav aria-label={label}>
      <ol className="flex flex-col">
        {sections.map(({ id, title }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={id === current ? "location" : undefined}
              onClick={(event) => {
                // Replaces the address instead of adding to it, so "Volver" leaves the page.
                event.preventDefault();
                onChoose(id);
                window.location.replace(`#${id}`);
              }}
              className={cn(
                "block border-l-2 py-1.5 pl-[var(--space-2)] pr-1 text-[length:var(--type-label)] leading-[var(--leading-snug)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-text)]",
                id === current
                  ? "border-[var(--role-line)] font-semibold text-[var(--role-text)]"
                  : "border-[var(--calico-slate-200)] text-[var(--calico-body-muted)] hover:text-[var(--calico-ink)]",
              )}
            >
              {title}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Terms and privacy: header of the site, index, text and footer.
 *
 * - `name`: group of the texts, with `title`, `lastUpdated`, `nav` and `footerCopyright`.
 * - `sections`: `{ id, title, body }` in order. The index is made from them.
 * - `intro`: what goes before the first section.
 */
export default function LegalPage({ name, intro, sections }) {
  const { t } = useI18n();
  const goBack = useGoBack();
  const [open, setOpen] = useState(false);
  const [current, choose] = useCurrentSection(sections.map(({ id }) => id));
  const label = t(`${name}.nav.index`);
  const index = { sections, current, label };

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--app-body-bg)]">
      <PublicHeader />

      <main className="mx-auto w-full max-w-[var(--app-shell-max-width)] flex-1 px-[var(--space-3)] py-[var(--space-4)]">
        <PageHeader
          title={t(`${name}.title`)}
          subtitle={t(`${name}.lastUpdated`)}
          back={{ href: routes.LANDING, onClick: goBack }}
        />

        <details
          open={open}
          onToggle={(event) => setOpen(event.currentTarget.open)}
          onKeyDown={(event) => { if (event.key === "Escape") setOpen(false); }}
          className="group sticky top-[var(--space-1)] z-[var(--z-sticky)] mb-[var(--space-4)] rounded-[var(--radius-lg)] border border-[var(--calico-slate-300)] bg-[var(--card)] shadow-[var(--elev-1)] lg:hidden"
        >
          <summary className="flex min-h-[var(--control-h-lg)] cursor-pointer list-none items-center gap-2 rounded-[var(--radius-lg)] px-[var(--space-3)] text-[length:var(--type-label)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--role-text)] [&::-webkit-details-marker]:hidden">
            <span className="font-semibold">{label}</span>
            <span className="min-w-0 flex-1 truncate text-[var(--calico-body-muted)]">
              {sections.find(({ id }) => id === current)?.title}
            </span>
            <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
          </summary>
          {/* Over the text, so closing it does not move what the person chose. */}
          <div className="absolute inset-x-0 top-full mt-1 max-h-[60dvh] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-[var(--space-2)] shadow-[var(--elev-3)]">
            <Index {...index} onChoose={(id) => { setOpen(false); choose(id); }} />
          </div>
        </details>

        <div className="lg:grid lg:grid-cols-[17rem_minmax(0,var(--form-wide))] lg:gap-[var(--space-6)]">
          <aside className="sticky top-[var(--space-4)] hidden max-h-[calc(100dvh-2*var(--space-4))] self-start overflow-y-auto lg:block">
            <Index {...index} onChoose={choose} />
          </aside>
          <article className="flex min-w-0 max-w-[var(--form-wide)] flex-col gap-[var(--space-5)] text-[length:var(--type-body)] leading-relaxed text-[var(--calico-ink)] [overflow-wrap:anywhere]">
            {intro}
            {sections.map(({ id, title, body }) => (
              <section key={id} id={id} className="flex scroll-mt-20 flex-col gap-[var(--space-2)] lg:scroll-mt-[var(--space-4)]">
                <h2 className="text-[length:var(--type-h3)] font-bold leading-[var(--leading-snug)]">{title}</h2>
                {body}
              </section>
            ))}
          </article>
        </div>
      </main>

      <PublicFooter copyright={t(`${name}.footerCopyright`)} />
    </div>
  );
}
