'use client';

import React, { Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { MapPin, Star, AlertCircle } from 'lucide-react';
import AvailabilityCalendar from '../../components/AvailabilityCalendar/AvailabilityCalendar';
import { PageHeader } from "@/components/ui/page-header";
import { Button } from '@/components/ui/button';
import routes from '@/routes';
import './IndividualAvailability.css';
import { useI18n } from '../../../lib/i18n';
import YarnLoader from '@/app/components/BrandMotion/YarnLoader';

function IndividualAvailabilityContent() {
    const searchParams = useSearchParams();
    const { t } = useI18n();
    
    const tutorId = searchParams.get('tutorId');
    const tutorName = searchParams.get('tutorName');
    const course = searchParams.get('course');
    const courseId = searchParams.get('courseId');
    const location = searchParams.get('location');
    const rating = searchParams.get('rating');

    if (!tutorId || !tutorName) {
        return (
            <div className="individual-availability-container page-container">
                <div className="availability-error-panel">
                    <AlertCircle className="availability-error-panel__icon" />
                    <h3>{t('availability.individual.errorTitle')}</h3>
                    <p>{t('availability.individual.errorText')}</p>
                    <div className="availability-error-panel__actions">
                        <Button asChild>
                            <Link href={routes.SEARCH_TUTORS}>{t('availability.individual.back')}</Link>
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="individual-availability-container page-container">
            <PageHeader
                back={{ href: routes.TUTOR_DETAIL(tutorId, { courseId }) }}
                title={<Link href={routes.TUTOR_DETAIL(tutorId, { courseId })} className="underline-offset-4 hover:underline">{tutorName}</Link>}
                subtitle={course || undefined}
            >
                {(location || rating) && (
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[length:var(--type-body-sm)] text-[var(--calico-body-muted)] [&_svg]:size-4 [&_svg]:text-[var(--role-text)]">
                        {location && <span className="inline-flex items-center gap-2"><MapPin aria-hidden />{location}</span>}
                        {rating && <span className="inline-flex items-center gap-2"><Star aria-hidden />{rating}</span>}
                    </div>
                )}
            </PageHeader>

            <div className="rounded-[var(--radius-xl)] bg-[var(--card)] p-[var(--space-3)] shadow-[var(--elev-1)] sm:p-[var(--space-4)]">
                <AvailabilityCalendar
                    tutorId={tutorId}
                    tutorName={tutorName}
                    course={course}
                    courseId={courseId}
                />
            </div>
        </div>
    );
}

function LoadingFallback() {
    const { t } = useI18n();
    return (
        <div className="individual-availability-container page-container">
            <div className="availability-loading-panel">
                <YarnLoader label={t('availability.individual.loading')} />
            </div>
        </div>
    );
}

export default function IndividualAvailabilityPage() {
    return (
        <Suspense fallback={<LoadingFallback />}>
            <IndividualAvailabilityContent />
        </Suspense>
    );
}
