"use client";

import Image from "next/image";
import Link from "next/link";
import Logo from "../../../../public/CalicoLogo.png";
import { useI18n } from "@/lib/i18n";
import routes from "@/routes";

const LINKS = [
  { href: routes.TERMS_AND_CONDITIONS, key: "landing.footer.links.termsAndConditions" },
  { href: routes.PRIVACY_POLICY, key: "landing.footer.links.privacyPolicy" },
  { href: routes.EVENTS, key: "landing.footer.links.events" },
  { href: routes.SEARCH_TUTORS, key: "landing.footer.links.findTutors" },
];

/** Bottom of the public pages that are not the front page, with the look of its footer. */
export default function PublicFooter({ copyright }) {
  const { t } = useI18n();

  return (
    <footer className="bg-[var(--calico-ink)] px-[var(--space-3)] py-[var(--space-5)] text-[length:var(--type-label)] text-white/75">
      <div className="mx-auto flex max-w-[var(--app-shell-max-width)] flex-col gap-[var(--space-4)]">
        <div className="flex flex-col gap-[var(--space-3)] md:flex-row md:items-center md:justify-between">
          <Image src={Logo} alt="Calico" className="-ml-2 h-10 w-auto self-start brightness-0 invert" />
          <ul className="flex flex-col gap-x-[var(--space-4)] gap-y-[var(--space-1)] sm:flex-row sm:flex-wrap">
            {LINKS.map(({ href, key }) => (
              <li key={key}>
                <Link href={href} className="inline-block rounded-[var(--radius-xs)] py-1 outline-none hover:text-white hover:underline focus-visible:ring-2 focus-visible:ring-white">
                  {t(key)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-1 border-t border-white/15 pt-[var(--space-3)] text-[length:var(--type-caption)]">
          <p>{t("landing.footer.independence")}</p>
          <p>{copyright}</p>
        </div>
      </div>
    </footer>
  );
}
