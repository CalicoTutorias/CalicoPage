'use client';

import CourseArt from '@/app/components/CourseArt/CourseArt';
import { DifficultyIcon } from '@/components/ui/difficulty-icon';
import { PageHeader } from '@/components/ui/page-header';
import { courseDetail } from '@/shared/courses/course-detail';

/** The open course, at the top of its calendar and only there: back, name, career and code, difficulty and what it is about. */
export default function CourseAvailabilitySummary({ course, onBack }) {
  return (
    <PageHeader back={{ onClick: onBack }} title={course.name}>
      <div className="flex items-center gap-3 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
        <CourseArt name={course.name} code={course.code} className="size-12 shrink-0 rounded-[var(--radius-md)]" />
        <div className="min-w-0">
          <p>
            {courseDetail(course)}
            {' '}
            <DifficultyIcon level={course.complexity} className="ml-1 align-middle" />
          </p>
          {course.description && <p className="line-clamp-3 max-w-[var(--form-wide)]">{course.description}</p>}
        </div>
      </div>
    </PageHeader>
  );
}
