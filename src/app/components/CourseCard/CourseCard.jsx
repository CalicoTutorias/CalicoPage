'use client';

import React from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../../lib/i18n';
import { courseDetail } from '@/shared/courses/course-detail';
import CourseArt from '../CourseArt/CourseArt';
import CourseLevelDot from '../CourseLevelDot/CourseLevelDot';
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
                <CourseArt
                    name={displayName}
                    code={normalizedCourse.code || normalizedCourse.codigo}
                    className="course-card-art"
                />
                <div className="course-card-heading">
                    <h3 className="course-card-name">{displayName}</h3>
                    <CourseLevelDot level={normalizedCourse.complexity} className="course-card-level" />
                </div>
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
