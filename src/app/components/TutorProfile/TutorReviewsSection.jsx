"use client";

import React, { useEffect, useState } from 'react';
import ReviewCard from './ReviewCard';
import { useI18n } from '../../../lib/i18n';
import { Button } from '@/components/ui/button';
import { FilterSelect, FilterTabs } from '@/components/ui/filters';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';

const PAGE_SIZE = 6;

/** Above this many options the filter is a menu instead of tabs. */
const MAX_TABS = 5;
const ALL = 'all';

/**
 * Reviews list with a filter (all / per subject) and pagination.
 *
 * `variant="own"` is the tutor reading their own reviews (Statistics): same list,
 * but the copy speaks to them. `id` and `className` let the page anchor and style
 * the section.
 */
export default function TutorReviewsSection({
    tutorId,
    subjects,
    totalReviews,
    variant = 'public',
    id,
    className = 'rounded-2xl bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)] sm:p-[var(--space-4)]',
}) {
    const { t } = useI18n();
    const [activeCourseId, setActiveCourseId] = useState(null); // null = all
    const [reviews, setReviews] = useState([]);
    const [pagination, setPagination] = useState(null);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    useEffect(() => {
        if (!tutorId) return;
        let cancelled = false;

        const params = new URLSearchParams();
        if (activeCourseId) params.set('courseId', activeCourseId);
        params.set('page', String(page));
        params.set('pageSize', String(PAGE_SIZE));

        setLoading(true);
        setError(null);
        fetch(`/api/tutors/${encodeURIComponent(tutorId)}/reviews?${params.toString()}`)
            .then((res) => res.json())
            .then((data) => {
                if (cancelled) return;
                if (data?.success) {
                    setReviews(data.reviews || []);
                    setPagination(data.pagination || null);
                } else {
                    setError(data?.error || t('tutorProfile.reviews.loadError'));
                }
            })
            .catch((err) => {
                if (cancelled) return;
                console.error('[TutorReviewsSection] fetch error:', err);
                setError(t('tutorProfile.reviews.loadError'));
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [tutorId, activeCourseId, page, t]);

    const filterSubjects = subjects?.filter((s) => s.reviewCount > 0) ?? [];

    const Filter = filterSubjects.length < MAX_TABS ? FilterTabs : FilterSelect;

    const own = variant === 'own';
    const copyBase = own ? 'tutorStats.reviews' : 'tutorProfile.reviews';
    // The tutor's own page has no other source for the count that is this fresh.
    const total = own ? (pagination?.total ?? totalReviews ?? 0) : totalReviews;

    return (
        <section id={id} className={className}>
            <header className="flex items-center justify-between gap-3 mb-4 flex-wrap">
                <div>
                    <h2 className="text-[length:var(--type-body-lg)] font-bold text-[var(--calico-ink)]">{t('tutorProfile.reviews.title')}</h2>
                    <p className="text-[length:var(--type-label)] text-[var(--calico-body-muted)]">
                        {total > 0
                            ? t(`${copyBase}.${total === 1 ? 'count_one' : 'count_other'}`, { count: total })
                            : t(`${copyBase}.countNone`)}
                    </p>
                </div>
            </header>

            {/* Only if there is something to choose between. */}
            {filterSubjects.length > 1 && (
                <Filter
                    label={t('tutorProfile.reviews.filterLabel')}
                    value={activeCourseId ?? ALL}
                    onChange={(value) => {
                        setActiveCourseId(value === ALL ? null : value);
                        setPage(1);
                    }}
                    options={[
                        { value: ALL, label: t('tutorProfile.reviews.all') },
                        ...filterSubjects.map((s) => ({ value: s.courseId, label: s.courseLabel || s.courseName })),
                    ]}
                    className="mb-[var(--space-3)]"
                />
            )}

            {/* List */}
            {loading ? (
                <YarnLoader className="py-[var(--space-4)]" />
            ) : error ? (
                <p className="text-[length:var(--type-label)] text-[var(--calico-danger-strong)] text-center py-6">{error}</p>
            ) : reviews.length === 0 ? (
                <p className="text-[length:var(--type-label)] text-[var(--calico-body-muted)] text-center py-6">
                    {activeCourseId
                        ? t('tutorProfile.reviews.emptyForCourse')
                        : t(`${copyBase}.emptyAll`)}
                </p>
            ) : (
                <div className="space-y-3">
                    {reviews.map((review) => (
                        <ReviewCard key={review.id} review={review} />
                    ))}
                </div>
            )}

            {/* Pagination */}
            {pagination && pagination.totalPages > 1 && (
                <nav className="flex items-center justify-between gap-3 mt-5 pt-4 border-t border-[var(--calico-slate-200)]">
                    <Button
                      variant="text" size="sm"
                      type="button"
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      disabled={page <= 1 || loading}
                    >
                        {t('tutorProfile.reviews.prev')}
                    </Button>
                    <span className="text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">
                        {t('tutorProfile.reviews.pageOf', { page: pagination.page, total: pagination.totalPages })}
                    </span>
                    <Button
                      variant="text" size="sm"
                      type="button"
                      onClick={() => setPage((p) => p + 1)}
                      disabled={!pagination.hasMore || loading}
                    >
                        {t('tutorProfile.reviews.next')}
                    </Button>
                </nav>
            )}
        </section>
    );
}
