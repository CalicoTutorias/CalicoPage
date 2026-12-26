'use client';

import React from 'react';
import { BookOpen, SearchX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../../lib/i18n';
import { courseDetail } from '@/shared/courses/course-detail';
import CourseLevelBadge from '../CourseLevelBadge/CourseLevelBadge';
import NotifyMeButton from '../NotifyMeButton/NotifyMeButton';
import './CourseCard.css';

export default function CourseCard({ course, tutorCount, onFindTutor }) {
    const { t } = useI18n();
    const normalizedCourse = typeof course === 'string'
        ? { nombre: course, codigo: course, name: course }
        : course || {};

    const displayName = normalizedCourse?.nombre || normalizedCourse?.name || normalizedCourse?.codigo || 'Materia';
    const courseId = normalizedCourse?.id || null;
    const availableTutorCount = Number(
        tutorCount ??
        normalizedCourse?.availableTutorCount ??
        normalizedCourse?._count?.tutorCourses ??
        0
    ) || 0;
    const hasTutors = availableTutorCount > 0;
    const unavailableLabel = t('courseCard.noTutorsAvailable');

    return (
        <div
            className={`course-card${hasTutors ? '' : ' course-card--unavailable'}`}
            onClick={onFindTutor}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onFindTutor();
                }
            }}
        >
            <div className="course-card-body">
                <div className="course-card-icon" aria-hidden>
                    {hasTutors ? <BookOpen size={22} /> : <SearchX size={22} />}
                </div>
                <h3 className="course-card-name">{displayName}</h3>
                <CourseLevelBadge level={normalizedCourse.complexity} className="mb-2" />
                <p className="course-card-desc">
                    {normalizedCourse?.description || courseDetail(normalizedCourse) || t('courseCard.defaultDescription', { course: displayName.toLowerCase() })}
                </p>
                {!hasTutors ? (
                    <p className="course-card-unavailable-note">{unavailableLabel}</p>
                ) : null}
            </div>
            <Button
                type="button"
                variant={hasTutors ? 'cta' : 'outline'}
                size="lg"
                className="w-full"
                onClick={(e) => { e.stopPropagation(); onFindTutor(); }}
            >
                {t('courseCard.findTutor')}
            </Button>
            {!hasTutors ? (
                <NotifyMeButton
                    courseId={courseId}
                    source="course_card"
                    className="course-card-notify-btn"
                />
            ) : null}
        </div>
    );
}
