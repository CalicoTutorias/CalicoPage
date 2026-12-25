"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useI18n } from "../../../lib/i18n";
import routes from "../../../routes";
import styles from "./Landing.module.css";

const VISIBLE_SUBJECTS = 9;

/** Courses by career, the careers with more courses first; within one, the courses with more tutors first. */
function groupByCareer(courses) {
  const groups = new Map();
  for (const course of courses) {
    const { career } = course;
    if (!career?.id) continue;
    if (!groups.has(career.id)) groups.set(career.id, { id: career.id, name: career.name, courses: [] });
    groups.get(career.id).courses.push(course);
  }
  const byTutors = (a, b) =>
    (b.approvedTutorCount ?? 0) - (a.approvedTutorCount ?? 0) || a.name.localeCompare(b.name, "es");
  return [...groups.values()]
    .map((group) => ({ ...group, courses: group.courses.toSorted(byTutors) }))
    .sort((a, b) => b.courses.length - a.courses.length || a.name.localeCompare(b.name, "es"));
}

/**
 * The course catalogue on the landing: pick a career, see a few of its
 * courses, open the rest on demand. Each course links to its booking page.
 */
export default function SubjectsExplorer({ courses }) {
  const { t } = useI18n();
  const careers = useMemo(() => groupByCareer(courses), [courses]);
  const [careerId, setCareerId] = useState(null);
  const [showAll, setShowAll] = useState(false);

  const active = careers.find((career) => career.id === careerId) ?? careers[0];
  if (!active) return null;

  const visible = showAll ? active.courses : active.courses.slice(0, VISIBLE_SUBJECTS);

  const selectCareer = (id) => {
    setCareerId(id);
    setShowAll(false);
  };

  return (
    <div className={styles.explorer}>
      <div className={styles.careerList} role="group" aria-label={t("landing.subjects.careers")}>
        {careers.map((career) => (
          <Button
            key={career.id}
            type="button"
            size="sm"
            variant={career.id === active.id ? "cta" : "outline"}
            aria-pressed={career.id === active.id}
            onClick={() => selectCareer(career.id)}
          >
            {career.name}
          </Button>
        ))}
      </div>

      <div className={styles.subjectTiles}>
        {visible.map((course) => (
          <Link
            key={course.id}
            className={styles.subjectTile}
            href={`${routes.SEARCH_TUTORS}?search=${encodeURIComponent(course.name)}`}
          >
            {course.name}
          </Link>
        ))}
      </div>

      {active.courses.length > VISIBLE_SUBJECTS && (
        <Button type="button" variant="outline" size="lg" className="self-center" onClick={() => setShowAll((v) => !v)}>
          {showAll
            ? t("landing.subjects.showLess")
            : t("landing.subjects.showAll", { count: active.courses.length })}
        </Button>
      )}
    </div>
  );
}
