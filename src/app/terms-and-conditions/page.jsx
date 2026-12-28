"use client";

import Link from "next/link";
import { useI18n } from "../../lib/i18n";
import routes from "../../routes";
import styles from "../privacy-policy/privacy-policy.module.css";
import { BackButton } from '@/components/ui/back-button';
import { PageTitle } from '@/components/ui/page-header';

function Paragraph({ children }) {
  if (children == null || typeof children !== "string" || !children.trim()) return null;
  return <p className={styles.text}>{children}</p>;
}

function ListItems({ items }) {
  if (!Array.isArray(items) || items.length === 0) return null;
  return (
    <ul className={styles.list}>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/** Sections 1–13 of `termsOfUse`; 14 is the contact one. The packages one is linked from the purchase. */
const SECTIONS = Array.from({ length: 13 }, (_, i) => `s${i + 1}`);
const SECTION_IDS = { s7: routes.TERMS_PACKAGES_ANCHOR };

export default function TermsAndConditionsPage() {
  const { t } = useI18n();
  // Not every section has every part, and `t` answers a missing key with the key.
  const part = (path) => {
    const value = t(path);
    return value === path ? null : value;
  };

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <BackButton href={routes.LANDING} label={t("termsOfUse.nav.back")} />
      </header>

      <main className={styles.main}>
        <PageTitle className="mb-2 text-center">{t("termsOfUse.title")}</PageTitle>
        <p className={styles.lastUpdated}>{t("termsOfUse.lastUpdated")}</p>

        <Paragraph>{t("termsOfUse.intro")}</Paragraph>

        {SECTIONS.map((key) => (
          <section key={key} id={SECTION_IDS[key]} className={`${styles.section} scroll-mt-24`}>
            <h2 className={styles.sectionTitle}>{t(`termsOfUse.${key}.title`)}</h2>
            <Paragraph>{part(`termsOfUse.${key}.body`)}</Paragraph>
            <ListItems items={part(`termsOfUse.${key}.items`)} />
            <Paragraph>{part(`termsOfUse.${key}.after`)}</Paragraph>
          </section>
        ))}

        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>{t("termsOfUse.s14.title")}</h2>
          <Paragraph>{t("termsOfUse.s14.body")}</Paragraph>
          <ul className={styles.list}>
            <li>
              <strong>{t("termsOfUse.s14.emailLabel")}</strong>{" "}
              <a href={`mailto:${t("termsOfUse.s14.email")}`} className={styles.link}>
                {t("termsOfUse.s14.email")}
              </a>
            </li>
          </ul>
        </section>
      </main>

      <footer className={styles.footer}>
        <p>{t("termsOfUse.footerCopyright")}</p>
        <p className={styles.footerLinks}>
          <Link href={routes.PRIVACY_POLICY} className={styles.link}>
            {t("landing.footer.links.privacyPolicy")}
          </Link>
        </p>
      </footer>
    </div>
  );
}
