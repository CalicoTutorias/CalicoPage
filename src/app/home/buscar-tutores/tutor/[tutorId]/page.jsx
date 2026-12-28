"use client";

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Layers } from 'lucide-react';
import { BackButton } from '@/components/ui/back-button';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-header';
import AvailabilityCalendar from '../../../../components/AvailabilityCalendar/AvailabilityCalendar';
import routes from '../../../../../routes';
import { useI18n } from '../../../../../lib/i18n';
import TutorProfileHeader from '../../../../components/TutorProfile/TutorProfileHeader';
import TutorSubjectsSection from './TutorSubjectsSection';
import TutorReviewsSection from '../../../../components/TutorProfile/TutorReviewsSection';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';
import { PACKAGE_TIER_RANGES } from '@/shared/payments/package-math';

const MAX_PACKAGE_DISCOUNT = Math.max(...PACKAGE_TIER_RANGES.map((tier) => tier.discountPercent));
const PANEL = 'rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)] sm:p-[var(--space-4)]';

function PageSpinner() {
    return (
        <div className="page-container py-12 flex items-center justify-center min-h-[60vh]">
            <YarnLoader />
        </div>
    );
}

function TutorDetailContent() {
    const { t } = useI18n();
    const params = useParams();
    const searchParams = useSearchParams();
    const tutorId = params?.tutorId
        ? decodeURIComponent(params.tutorId)
        : null;

    // Optional preselection from the URL — when the user clicked through from
    // the search-by-materia view, we deep-link them to the right subject so
    // the calendar appears immediately.
    const initialCourseId = searchParams.get('courseId');

    // Back to that course's calendar, which remembers the day and length chosen.
    const backHref = initialCourseId
        ? `${routes.SEARCH_TUTORS}?${new URLSearchParams({ courseId: initialCourseId })}`
        : routes.SEARCH_TUTORS;

    // What loaded, and for which tutor: `tutor` is null if it could not be loaded.
    const [loaded, setLoaded] = useState(null);
    const [pickedId, setPickedId] = useState(null);

    const calendarAnchorRef = useRef(null);

    useEffect(() => {
        if (!tutorId) return undefined;
        let cancelled = false;
        fetch(`/api/tutors/${encodeURIComponent(tutorId)}`)
            .then((res) => res.json())
            .then((data) => (data?.success && data.tutor) || null)
            .catch((err) => {
                console.error('[TutorDetail] fetch error:', err);
                return null;
            })
            .then((tutor) => {
                if (!cancelled) setLoaded({ tutorId, tutor });
            });
        return () => {
            cancelled = true;
        };
    }, [tutorId]);

    const loading = Boolean(tutorId) && loaded?.tutorId !== tutorId;
    const tutor = loading ? null : loaded?.tutor;

    // The one they picked; before that, the one of the link or, if the tutor
    // teaches only one, that one.
    const subjects = tutor?.subjects ?? [];
    const subjectOf = (id) => subjects.find((subject) => subject.courseId === id);
    const selectedSubject = subjectOf(pickedId) ?? subjectOf(initialCourseId) ?? (subjects.length === 1 ? subjects[0] : null);

    const handleSelectSubject = (subject) => {
        setPickedId(subject.courseId);
        // Defer to next tick so the calendar has mounted before we scroll.
        requestAnimationFrame(() => {
            calendarAnchorRef.current?.scrollIntoView({
                behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
                block: 'start',
            });
        });
    };

    const back = (
        <BackButton
            href={backHref}
            label={t(initialCourseId ? 'tutorProfile.breadcrumbCourse' : 'tutorProfile.error.back')}
            className="mb-4"
        />
    );

    if (loading) return <PageSpinner />;

    if (!tutor) {
        return (
            <main className="page-container">
                {back}
                <div className={`${PANEL} mx-auto max-w-[var(--form-narrow)] text-center`}>
                    <PageTitle className="mb-2">{t('tutorProfile.error.title')}</PageTitle>
                    <p className="mb-[var(--space-3)] text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
                        {t('tutorProfile.error.body')}
                    </p>
                    <Button asChild>
                        <Link href={backHref}>{t('tutorProfile.error.back')}</Link>
                    </Button>
                </div>
            </main>
        );
    }

    const courseName = selectedSubject && (selectedSubject.courseLabel || selectedSubject.courseName);

    return (
        <main className="page-container min-h-[calc(100vh-5rem)]">
            {back}

            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-[var(--space-3)] lg:grid-cols-[minmax(0,21rem)_minmax(0,1fr)] lg:gap-[var(--space-4)]">
                <div className="flex min-w-0 flex-col gap-[var(--space-3)]">
                    <TutorProfileHeader tutor={tutor} />
                    <TutorSubjectsSection
                        subjects={tutor.subjects}
                        selectedCourseId={selectedSubject?.courseId || null}
                        onSelectSubject={handleSelectSubject}
                    />
                </div>

                <div className="flex min-w-0 flex-col gap-[var(--space-3)]">
                    {/* Picking a course scrolls here, to the title of its calendar. */}
                    {tutor.subjects?.length > 0 && (
                        <section ref={calendarAnchorRef} aria-labelledby="tutor-calendar-title" className={`${PANEL} scroll-mt-24`}>
                            <h2 id="tutor-calendar-title" className="text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">
                                {courseName ? t('tutorProfile.availability.title', { course: courseName }) : t('tutorProfile.availability.titleNoCourse')}
                            </h2>
                            {selectedSubject ? (
                                <div className="mt-[var(--space-3)]">
                                    <AvailabilityCalendar
                                        tutorId={tutorId}
                                        tutorName={tutor.name}
                                        course={courseName}
                                        courseId={selectedSubject.courseId}
                                        pricePerHour={selectedSubject.price}
                                    />
                                </div>
                            ) : (
                                <p className="text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
                                    {t('tutorProfile.availability.selectSubjectHint')}
                                </p>
                            )}
                            {selectedSubject && tutor.acceptsPackages && (
                                <p className="mt-[var(--space-3)] flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[var(--calico-slate-200)] pt-[var(--space-2)] text-[length:var(--type-body-sm)] text-[var(--calico-ink)]">
                                    <Layers className="size-4 shrink-0 text-[var(--role-text)]" aria-hidden="true" />
                                    {t('tutorProfile.packages.line', { percent: MAX_PACKAGE_DISCOUNT })}
                                    <Button asChild variant="link">
                                        <Link href={routes.PACKAGE_BUY({ tutorId, courseId: selectedSubject.courseId })}>
                                            {t('tutorProfile.packages.link')}
                                        </Link>
                                    </Button>
                                </p>
                            )}
                        </section>
                    )}

                    <TutorReviewsSection tutorId={tutorId} subjects={tutor.subjects} totalReviews={tutor.numReview} />
                </div>
            </div>
        </main>
    );
}

export default function TutorDetailPage() {
    return (
        <Suspense fallback={<PageSpinner />}>
            <TutorDetailContent />
        </Suspense>
    );
}
