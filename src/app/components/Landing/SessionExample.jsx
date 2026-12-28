"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock, GraduationCap, Star, Wallet } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { courseDetail } from "@/shared/courses/course-detail";
import { tutorPricePerHour } from "@/shared/payments/tutor-price";
import { LandingService } from "../../services/core/LandingService";
import CourseArt from "../CourseArt/CourseArt";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import styles from "./Landing.module.css";

function Fact({ Icon, label, children }) {
  return (
    <div className={styles.exampleFact}>
      <dt>
        <Icon className={styles.exampleIcon} aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * One hour that can be booked now, from the real availability. When there is
 * none, or it does not load, the course of `courses` with more tutors shows how
 * a session looks: labelled as an example, without a tutor or an hour.
 */
export default function SessionExample({ courses }) {
  const { t, locale, formatCurrency, formatDate } = useI18n();
  // undefined: still loading, so the sample never flashes before the real one.
  const [example, setExample] = useState(undefined);

  useEffect(() => {
    let active = true;
    LandingService.getExample().then((data) => { if (active) setExample(data ?? null); });
    return () => { active = false; };
  }, []);

  if (example === undefined) return null;

  const sample = example
    ? null
    : courses.reduce((best, course) =>
        (course.approvedTutorCount ?? 0) > (best?.approvedTutorCount ?? -1) ? course : best, null);
  const course = example?.course ?? sample;
  if (!course) return null;

  const { tutor } = example ?? {};
  const number = (value) => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
  const recommended = sample && tutorPricePerHour({ basePrice: sample.basePrice });
  const detail = courseDetail(course);

  return (
    <>
      <div className={styles.exampleIntro}>
        <h2 className={styles.toggleHeading}>{t(`landing.example.${example ? "title" : "sampleTitle"}`)}</h2>
        <p className={styles.toggleSubtitle}>{t(`landing.example.${example ? "text" : "sampleText"}`)}</p>
      </div>
      <article className={styles.example}>
        <p className={styles.exampleTag} data-sample={example ? undefined : ""}>
          {t(`landing.example.${example ? "available" : "sample"}`)}
        </p>
        <div className={styles.exampleCourse}>
          <CourseArt name={course.name} code={course.code} className={styles.exampleArt} />
          <div className="min-w-0">
            <h3 className={styles.exampleName}>{course.name}</h3>
            {detail && <p className={styles.exampleDetail}>{detail}</p>}
          </div>
        </div>
        <dl className={styles.exampleFacts}>
          {tutor ? (
            <div className={styles.exampleFact}>
              <dt>
                <span className="sr-only">{t("landing.example.tutor")}</span>
                <Avatar className="size-10">
                  {tutor.photoUrl && <AvatarImage src={tutor.photoUrl} alt="" className="object-cover" />}
                  <AvatarFallback className="bg-[var(--role-soft)] font-bold text-[var(--role-text)]" aria-hidden="true">
                    {tutor.firstName[0]}
                  </AvatarFallback>
                </Avatar>
              </dt>
              <dd className={styles.exampleTutor}>
                <strong>{tutor.firstName}</strong>
                {tutor.reviewCount > 0 ? (
                  <span className={styles.exampleRating}>
                    <Star className={styles.exampleStar} aria-hidden="true" />
                    <span className="sr-only">{t("landing.example.rating")}</span>
                    {number(tutor.rating)} {t("landing.example.reviews", { count: tutor.reviewCount })}
                  </span>
                ) : (
                  <span className={styles.exampleDetail}>{t("landing.example.newTutor")}</span>
                )}
              </dd>
            </div>
          ) : (
            <Fact Icon={GraduationCap} label={t("landing.example.tutor")}>{t("landing.example.sampleTutor")}</Fact>
          )}
          <Fact Icon={CalendarClock} label={t("landing.example.time")}>
            {example
              ? <>
                  {formatDate(example.startTimestamp, {
                    weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "America/Bogota",
                  })}{" "}
                  <span className="whitespace-nowrap">
                    · {t("landing.example.duration", { hours: number(example.durationMinutes / 60) })}
                  </span>
                </>
              : t("landing.example.sampleTime")}
          </Fact>
          {(example || recommended) && (
            <Fact Icon={Wallet} label={t("landing.example.price")}>
              {example
                ? <strong>{formatCurrency(example.price)}</strong>
                : t("landing.example.samplePrice", { price: formatCurrency(recommended) })}
            </Fact>
          )}
        </dl>
        <Button asChild className="w-full">
          <Link href={example ? `${routes.SEARCH_TUTORS}?courseId=${encodeURIComponent(course.id)}` : routes.SEARCH_TUTORS}>
            {t(`landing.example.${example ? "book" : "browse"}`)}
          </Link>
        </Button>
      </article>
    </>
  );
}
