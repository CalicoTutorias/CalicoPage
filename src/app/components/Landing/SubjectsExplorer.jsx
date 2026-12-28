"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { BackButton } from "@/components/ui/back-button";
import { Button } from "@/components/ui/button";
import { CourseCard } from "@/components/ui/course-card";
import CourseArt from "../CourseArt/CourseArt";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import styles from "./Landing.module.css";

const VISIBLE_CAREERS = 6;
const VISIBLE_COURSES = 8;

const tutorsOf = (course) => course.availableTutorCount ?? 0;

/** Courses by career, the careers with more courses first; within one, the courses with more tutors first. */
function groupByCareer(courses) {
  const groups = new Map();
  for (const course of courses) {
    const { career } = course;
    if (!career?.id) continue;
    if (!groups.has(career.id)) groups.set(career.id, { ...career, courses: [] });
    groups.get(career.id).courses.push(course);
  }
  const byTutors = (a, b) => tutorsOf(b) - tutorsOf(a) || a.name.localeCompare(b.name, "es");
  return [...groups.values()]
    .map((group) => ({ ...group, courses: group.courses.toSorted(byTutors) }))
    .sort((a, b) => b.courses.length - a.courses.length || a.name.localeCompare(b.name, "es"));
}

/**
 * The course catalogue on the landing: one strip per career; choosing one puts
 * its courses in the same place. Each course opens its booking page.
 */
export default function SubjectsExplorer({ courses }) {
  const { t } = useI18n();
  const careers = useMemo(() => groupByCareer(courses), [courses]);
  const [careerId, setCareerId] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const titleRef = useRef(null);
  const stripsRef = useRef(null);
  const leftRef = useRef(null);

  // What was pressed is gone after the change: the focus goes on from the new content.
  useEffect(() => {
    if (careerId) {
      titleRef.current?.focus();
    } else if (leftRef.current) {
      stripsRef.current?.querySelector(`[data-career="${leftRef.current}"]`)?.focus();
      leftRef.current = null;
    }
  }, [careerId]);

  if (careers.length === 0) return null;

  const count = (total) => t(`landing.subjects.${total === 1 ? "countOne" : "countOther"}`, { count: total });
  const active = careers.find((career) => career.id === careerId);

  if (active) {
    const goBack = () => {
      leftRef.current = active.id;
      setCareerId(null);
    };
    return (
      <div className={styles.explorer}>
        <BackButton onClick={goBack} label={t("landing.subjects.back")} />
        <h3 ref={titleRef} tabIndex={-1} className={styles.careerTitle}>{active.name}</h3>
        <ul className={styles.courseGrid}>
          {active.courses.slice(0, VISIBLE_COURSES).map((course) => (
            <li key={course.id}>
              <CourseCard
                className="h-full"
                // Of one career already chosen: its name would be on every card.
                course={{ name: course.name, code: course.code, complexity: course.complexity }}
                tutorCount={tutorsOf(course) || undefined}
                href={`${routes.SEARCH_TUTORS}?courseId=${encodeURIComponent(course.id)}`}
              />
            </li>
          ))}
        </ul>
        {active.courses.length > VISIBLE_COURSES && (
          <Button asChild variant="secondary" className="self-center">
            <Link href={`${routes.SEARCH_TUTORS}?career=${encodeURIComponent(active.code)}`}>
              {t("landing.subjects.showAll", { count: active.courses.length })}
            </Link>
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className={styles.explorer}>
      <ul ref={stripsRef} className={styles.careerGrid} aria-label={t("landing.subjects.careers")}>
        {(showAll ? careers : careers.slice(0, VISIBLE_CAREERS)).map((career) => (
          <li key={career.id}>
            {/* The whole strip is the control: not one of the looks of <Button>. */}
            {/* eslint-disable-next-line no-restricted-syntax -- a whole card that opens the career */}
            <button type="button" className={styles.career} data-career={career.id} onClick={() => setCareerId(career.id)}>
              <CourseArt name={career.name} code={career.code} className={styles.careerArt} />
              <span className={styles.careerText}>
                <span className={styles.careerName}>{career.name}</span>
                <span className={styles.careerCount}>{count(career.courses.length)}</span>
              </span>
              <ChevronRight className={styles.careerArrow} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {careers.length > VISIBLE_CAREERS && (
        <Button type="button" variant="secondary" className="self-center" aria-expanded={showAll} onClick={() => setShowAll((all) => !all)}>
          {showAll ? t("landing.subjects.showFewerCareers") : t("landing.subjects.showAllCareers", { count: careers.length })}
        </Button>
      )}
    </div>
  );
}
