"use client";

import React from 'react';
import { Star } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { EVENT_TIME_ZONE } from '@/shared/utils/event-format';

/**
 * Single review card. Always shows the course tag — even when the surrounding
 * list is filtered to one course, since visual consistency is more valuable
 * than removing one chip per row.
 *
 * Student name display: first name + last initial (e.g. "María L.") strikes
 * a balance between credibility and privacy. Falls back to "Estudiante" if
 * no name is available.
 *
 * Date: month and year only. It tells how recent the opinion is without making a
 * one-on-one session's student easy to pick out, and without an old exact date
 * making a tutor look inactive.
 */
function getDisplayName(student, fallback) {
    const raw = student?.name?.trim();
    if (!raw) return fallback;
    const parts = raw.split(' ').filter(Boolean);
    if (parts.length === 1) return parts[0];
    return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function getInitials(name) {
    if (!name) return 'E';
    const parts = String(name).trim().split(' ').filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.substring(0, 2).toUpperCase();
}

export default function ReviewCard({ review }) {
    const { t, formatDate } = useI18n();
    const displayName = getDisplayName(review.student, t('tutorProfile.reviewCard.studentFallback'));
    // An event review is tagged with the event title, even when the event has a course.
    const courseName = review.event?.title || review.course?.name || review.session?.course?.name;
    const submitted = review.submittedAt
        ? formatDate(review.submittedAt, { month: 'long', year: 'numeric', timeZone: EVENT_TIME_ZONE })
        : null;

    return (
        <article className="rounded-[var(--radius-lg)] border border-[var(--calico-slate-200)] bg-[var(--card)] p-4 sm:p-5 space-y-2.5">
            {/* Header: avatar + name on the left, stars on the right */}
            <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                    {review.student?.profilePictureUrl ? (
                        <img
                            src={review.student.profilePictureUrl}
                            alt={displayName}
                            className="w-9 h-9 rounded-full object-cover flex-shrink-0"
                        />
                    ) : (
                        <div className="w-9 h-9 rounded-full bg-[var(--role-soft)] text-[var(--role-text)] flex items-center justify-center text-[length:var(--type-xs)] font-semibold flex-shrink-0">
                            {getInitials(review.student?.name)}
                        </div>
                    )}
                    <div className="min-w-0">
                        <p className="text-[length:var(--type-label)] font-semibold text-[var(--calico-ink)] truncate">
                            {displayName}
                        </p>
                        {submitted && (
                            <time dateTime={review.submittedAt} className="block text-[length:var(--type-xs)] text-[var(--calico-body-muted)]">
                                {submitted}
                            </time>
                        )}
                    </div>
                </div>

                <div className="flex items-center gap-0.5 flex-shrink-0">
                    {Array.from({ length: 5 }, (_, i) => (
                        <Star
                            key={i}
                            className={
                                i < (review.rating || 0)
                                    ? 'text-[var(--calico-orange)]'
                                    : 'text-[var(--calico-slate-300)]'
                            }
                            fill={i < (review.rating || 0) ? 'currentColor' : 'none'}
                            size={14}
                        />
                    ))}
                </div>
            </div>

            {/* Comment */}
            {review.comment && (
                <p className="text-[length:var(--type-label)] text-[var(--calico-ink)] leading-relaxed whitespace-pre-line">
                    {review.comment}
                </p>
            )}

            {/* Subject tag */}
            {courseName && (
                <div>
                    <span className="inline-flex items-center text-[length:var(--type-xs)] font-medium text-[var(--role-text)] bg-[var(--role-soft)] px-2 py-0.5 rounded-full">
                        {courseName}
                    </span>
                </div>
            )}
        </article>
    );
}
