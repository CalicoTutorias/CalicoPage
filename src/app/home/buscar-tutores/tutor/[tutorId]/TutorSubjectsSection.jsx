"use client";

import React from 'react';
import { CircleCheck, Star } from 'lucide-react';
import { useI18n } from '../../../../../lib/i18n';
import CourseArt from '@/app/components/CourseArt/CourseArt';
import { DifficultyIcon } from '@/components/ui/difficulty-icon';
import { cn } from '@/lib/utils';
import { courseDetail } from '@/shared/courses/course-detail';

/**
 * The courses the tutor is approved to teach, each with what they charge per
 * hour and their rating in it. Picking one shows its calendar; the chosen one
 * is marked, so it is always clear what the calendar is for.
 */
export default function TutorSubjectsSection({ subjects, selectedCourseId, onSelectSubject }) {
    const { t, locale, formatCurrency } = useI18n();
    const localeTag = locale === 'en' ? 'en-US' : 'es-CO';

    return (
        <section
            aria-labelledby="tutor-subjects-title"
            className="rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)] sm:p-[var(--space-4)]"
        >
            <h2 id="tutor-subjects-title" className="text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">
                {t('tutorProfile.subjects.title')}
            </h2>
            <p className="text-[length:var(--type-label)] text-[var(--calico-body-muted)]">
                {t(subjects?.length ? 'tutorProfile.subjects.subtitle' : 'tutorProfile.subjects.emptyTutor')}
            </p>

            {subjects?.length > 0 && (
                <ul className="mt-[var(--space-2)] flex flex-col gap-2">
                    {subjects.map((subject) => {
                        const isSelected = subject.courseId === selectedCourseId;
                        const detail = courseDetail({ code: subject.courseCode, career: { name: subject.courseCareer } });
                        return (
                            // The name is the control and its edge covers the row: the
                            // difficulty icon is a button of its own.
                            <li
                                key={subject.courseId}
                                className={cn(
                                    'relative flex items-start gap-3 rounded-[var(--radius-lg)] border p-3 transition-colors motion-reduce:transition-none',
                                    isSelected
                                        ? 'border-[var(--role-solid)] bg-[var(--role-soft)]'
                                        : 'border-[var(--calico-slate-200)] hover:border-[var(--role-line)]',
                                )}
                            >
                                <CourseArt name={subject.courseName} code={subject.courseCode} className="size-11 shrink-0 rounded-[var(--radius-md)]" />
                                <div className="min-w-0 flex-1 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
                                    {/* eslint-disable-next-line no-restricted-syntax -- its area is the whole card of the course */}
                                    <button
                                        type="button"
                                        onClick={() => onSelectSubject(subject)}
                                        aria-pressed={isSelected}
                                        className="cursor-pointer text-left text-[length:var(--type-body-sm)] font-semibold leading-[var(--leading-snug)] text-[var(--calico-ink)] outline-none [overflow-wrap:anywhere] after:absolute after:inset-0 after:rounded-[var(--radius-lg)] focus-visible:after:ring-2 focus-visible:after:ring-[var(--role-text)]"
                                    >
                                        {subject.courseName}
                                    </button>
                                    {detail && <p>{detail}</p>}
                                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                                        {subject.price > 0 && (
                                            <strong className="font-semibold text-[var(--calico-ink)]">
                                                {t('ui.course.price', { price: formatCurrency(subject.price) })}
                                            </strong>
                                        )}
                                        <DifficultyIcon level={subject.complexity} className="z-[1]" />
                                        {subject.reviewCount > 0 ? (
                                            <span>
                                                <Star className="mr-1 inline size-3.5 fill-[var(--calico-orange)] align-[-0.125em] text-[var(--calico-orange)]" aria-hidden="true" />
                                                <span className="sr-only">{t('ui.tutor.rating')} </span>
                                                {subject.rating.toLocaleString(localeTag, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ({subject.reviewCount})
                                            </span>
                                        ) : (
                                            <span>{t('tutorProfile.subjects.noReviews')}</span>
                                        )}
                                    </div>
                                </div>
                                {isSelected && <CircleCheck className="size-5 shrink-0 text-[var(--role-text)]" aria-hidden="true" />}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
