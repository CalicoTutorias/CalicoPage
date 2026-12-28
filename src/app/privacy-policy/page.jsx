"use client";

import { useI18n } from "../../lib/i18n";
import LegalPage from "../components/LegalPage/LegalPage";
import { ListItems, Paragraph, Subtitle, TextLink } from "../components/LegalPage/LegalText";

const NS = "privacyPolicy";

export default function PrivacyPolicy() {
  const { t } = useI18n();
  const p = (key) => t(`${NS}.${key}`);

  const sections = [
    {
      id: "s1",
      title: p("s1.title"),
      body: (
        <>
          <Paragraph>{p("s1.body")}</Paragraph>
        </>
      ),
    },
    {
      id: "s2",
      title: p("s2.title"),
      body: (
        <>
          <Paragraph>{p("s2.intro")}</Paragraph>
          <Subtitle>{p("s2.sub1Title")}</Subtitle>
          <ListItems items={p("s2.sub1Items")} />
          <Subtitle>{p("s2.sub2Title")}</Subtitle>
          <ListItems items={p("s2.sub2Items")} />
        </>
      ),
    },
    {
      id: "s3",
      title: p("s3.title"),
      body: (
        <>
          <Paragraph>{p("s3.intro")}</Paragraph>
          <ListItems items={p("s3.items")} />
        </>
      ),
    },
    {
      id: "s4",
      title: p("s4.title"),
      body: (
        <>
          <Paragraph>{p("s4.intro")}</Paragraph>
          <ListItems items={p("s4.items")} />
          <p>
            <strong>{p("s4.noSell")}</strong>
          </p>
        </>
      ),
    },
    {
      id: "s5",
      title: p("s5.title"),
      body: (
        <>
          <Paragraph>{p("s5.intro")}</Paragraph>
          <ListItems items={p("s5.items")} />
          <Paragraph>{p("s5.after")}</Paragraph>
        </>
      ),
    },
    {
      id: "s6",
      title: p("s6.title"),
      body: (
        <>
          <Paragraph>{p("s6.intro")}</Paragraph>
          <ListItems items={p("s6.items")} />
          <Paragraph>{p("s6.after")}</Paragraph>
        </>
      ),
    },
    {
      id: "s7",
      title: p("s7.title"),
      body: (
        <>
          <Paragraph>{p("s7.body")}</Paragraph>
        </>
      ),
    },
    {
      id: "s8",
      title: p("s8.title"),
      body: (
        <>
          <Paragraph>{p("s8.body")}</Paragraph>
        </>
      ),
    },
    {
      id: "s9",
      title: p("s9.title"),
      body: (
        <>
          <Paragraph>{p("s9.intro")}</Paragraph>
          <Subtitle>{p("s9.sub1Title")}</Subtitle>
          <Paragraph>{p("s9.sub1Intro")}</Paragraph>
          <ListItems items={p("s9.sub1Items")} />
          <Subtitle>{p("s9.sub2Title")}</Subtitle>
          <Paragraph>{p("s9.sub2Intro")}</Paragraph>
          <ListItems items={p("s9.sub2Items")} />
          <Paragraph>{p("s9.sub2After")}</Paragraph>
          <Subtitle>{p("s9.sub3Title")}</Subtitle>
          <Paragraph>{p("s9.sub3Body")}</Paragraph>
          <Subtitle>{p("s9.sub4Title")}</Subtitle>
          <Paragraph>{p("s9.sub4Body")}</Paragraph>
          <Subtitle>{p("s9.sub5Title")}</Subtitle>
          <p>
            {p("s9.sub5Intro")}{" "}
            <TextLink href={p("s9.sub5PolicyUrl")}>{p("s9.sub5PolicyLabel")}</TextLink>
            {p("s9.sub5After")}
          </p>
          <ListItems items={p("s9.sub5Items")} />
          <Subtitle>{p("s9.sub6Title")}</Subtitle>
          <p>
            {p("s9.sub6Body")}{" "}
            <TextLink href={p("s9.sub6LinkUrl")}>{p("s9.sub6LinkLabel")}</TextLink>
            {p("s9.sub6After")}
          </p>
        </>
      ),
    },
    {
      id: "s10",
      title: p("s10.title"),
      body: (
        <>
          <Paragraph>{p("s10.intro")}</Paragraph>
          <ListItems items={p("s10.items")} />
          <Paragraph>{p("s10.after")}</Paragraph>
        </>
      ),
    },
    {
      id: "s11",
      title: p("s11.title"),
      body: (
        <>
          <Paragraph>{p("s11.body")}</Paragraph>
        </>
      ),
    },
    {
      id: "s12",
      title: p("s12.title"),
      body: (
        <>
          <Paragraph>{p("s12.body")}</Paragraph>
        </>
      ),
    },
    {
      id: "s13",
      title: p("s13.title"),
      body: (
        <>
          <Paragraph>{p("s13.body")}</Paragraph>
        </>
      ),
    },
    {
      id: "s14",
      title: p("s14.title"),
      body: (
        <>
          <Paragraph>{p("s14.intro")}</Paragraph>
          <ul>
            <li>
              <strong>{p("s14.emailLabel")}</strong>{" "}
              <TextLink href={`mailto:${p("s14.email")}`}>{p("s14.email")}</TextLink>
            </li>
            <li>
              <strong>{p("s14.websiteLabel")}</strong>{" "}
              <TextLink href={p("s14.websiteUrl")}>{p("s14.websiteUrl")}</TextLink>
            </li>
          </ul>
          <Paragraph>{p("s14.after")}</Paragraph>
        </>
      ),
    },
    {
      id: "s15",
      title: p("s15.title"),
      body: (
        <>
          <Paragraph>{p("s15.body")}</Paragraph>
        </>
      ),
    },
  ];

  return <LegalPage name={NS} sections={sections} />;
}
