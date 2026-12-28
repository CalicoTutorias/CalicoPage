"use client";

import { useI18n } from "../../lib/i18n";
import routes from "../../routes";
import LegalPage from "../components/LegalPage/LegalPage";
import { ListItems, Paragraph, TextLink } from "../components/LegalPage/LegalText";

const NS = "termsOfUse";

/** Sections 1–13; 14 is the contact one. The packages one is linked from the purchase. */
const SECTIONS = Array.from({ length: 13 }, (_, i) => `s${i + 1}`);
const SECTION_IDS = { s7: routes.TERMS_PACKAGES_ANCHOR };

export default function TermsAndConditionsPage() {
  const { t } = useI18n();
  // Not every section has every part, and `t` answers a missing key with the key.
  const part = (path) => {
    const value = t(path);
    return value === path ? null : value;
  };

  const sections = SECTIONS.map((key) => ({
    id: SECTION_IDS[key] ?? key,
    title: t(`${NS}.${key}.title`),
    body: (
      <>
        <Paragraph>{part(`${NS}.${key}.body`)}</Paragraph>
        <ListItems items={part(`${NS}.${key}.items`)} />
        <Paragraph>{part(`${NS}.${key}.after`)}</Paragraph>
      </>
    ),
  }));
  sections.push({
    id: "s14",
    title: t(`${NS}.s14.title`),
    body: (
      <>
        <Paragraph>{t(`${NS}.s14.body`)}</Paragraph>
        <p>
          <strong>{t(`${NS}.s14.emailLabel`)}</strong>{" "}
          <TextLink href={`mailto:${t(`${NS}.s14.email`)}`}>{t(`${NS}.s14.email`)}</TextLink>
        </p>
      </>
    ),
  });

  return <LegalPage name={NS} intro={<Paragraph>{t(`${NS}.intro`)}</Paragraph>} sections={sections} />;
}
