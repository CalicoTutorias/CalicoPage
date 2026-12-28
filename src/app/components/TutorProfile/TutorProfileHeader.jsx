"use client";

import React, { useState } from 'react';
import { Star } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import ProfilePictureViewer from '../ProfilePictureViewer/ProfilePictureViewer';
import { Button } from '@/components/ui/button';
import { PageTitle } from '@/components/ui/page-header';

/** A longer description starts folded: the courses and the calendar come next. */
const LONG_BIO = 280;

function getInitials(name) {
    if (!name) return 'T';
    const parts = String(name).trim().split(' ').filter((p) => p.length > 0);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.substring(0, 2).toUpperCase();
}

/** What helps to decide, first: photo, name, rating, sessions given and their description. */
export default function TutorProfileHeader({ tutor }) {
    const { t, locale } = useI18n();
    const [openBio, setOpenBio] = useState(false);
    const rating = Number(tutor?.rating ?? 0) || 0;
    const numReview = Number(tutor?.numReview ?? 0) || 0;
    const numSessions = Number(tutor?.numSessions ?? 0) || 0;
    // The tutor's own description, written from their profile. The old
    // tutor-application answer (experienceDescription) is not public: it read
    // like "I want to be a tutor because…" (plan F8.4).
    const bio = tutor?.bio?.trim();
    const foldBio = bio?.length > LONG_BIO && !openBio;

    return (
        <header className="rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)] sm:p-[var(--space-4)]">
            <div className="flex items-center gap-[var(--space-3)]">
                {tutor?.profilePictureUrl ? (
                    <ProfilePictureViewer src={tutor.profilePictureUrl} alt={tutor.name} className="shrink-0 rounded-full">
                        <img
                            src={tutor.profilePictureUrl}
                            alt={tutor.name}
                            className="size-20 rounded-full object-cover sm:size-24"
                        />
                    </ProfilePictureViewer>
                ) : (
                    <div className="flex size-20 shrink-0 items-center justify-center rounded-full bg-[var(--role-soft)] text-[length:var(--type-h2)] font-bold text-[var(--role-text)] sm:size-24" aria-hidden="true">
                        {getInitials(tutor?.name)}
                    </div>
                )}
                <div className="min-w-0">
                    <PageTitle>{tutor?.name || t('tutorProfile.tutorFallback')}</PageTitle>
                    <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)]">
                        {numReview > 0 ? (
                            <span>
                                <Star className="mr-1 inline size-4 fill-[var(--calico-orange)] align-[-0.125em] text-[var(--calico-orange)]" aria-hidden="true" />
                                <span className="sr-only">{t('tutorProfile.header.ratingLabel')} </span>
                                <strong className="font-semibold text-[var(--calico-ink)]">
                                    {rating.toLocaleString(locale === 'en' ? 'en-US' : 'es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                                </strong>
                                {' '}
                                {t(`tutorProfile.header.reviews_${numReview === 1 ? 'one' : 'other'}`, { count: numReview })}
                            </span>
                        ) : (
                            <span>{t('ui.tutor.new')}</span>
                        )}
                        {numSessions > 0 && (
                            <span>{t(`tutorProfile.header.sessions_${numSessions === 1 ? 'one' : 'other'}`, { count: numSessions })}</span>
                        )}
                    </div>
                </div>
            </div>

            {bio && (
                <section className="mt-[var(--space-3)]" aria-label={t('tutorProfile.header.about')}>
                    <p className={`whitespace-pre-line text-[length:var(--type-body-sm)] text-[var(--calico-ink)] [overflow-wrap:anywhere] ${foldBio ? 'line-clamp-5' : ''}`}>
                        {bio}
                    </p>
                    {foldBio && (
                        <Button type="button" variant="link" className="mt-1" onClick={() => setOpenBio(true)}>
                            {t('tutorProfile.header.moreAbout')}
                        </Button>
                    )}
                </section>
            )}
        </header>
    );
}
