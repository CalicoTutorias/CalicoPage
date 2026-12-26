"use client";

import { useEffect, useState } from 'react';
import { AvailabilityService } from '../../../services/core/AvailabilityService';
import { courseDetail } from '@/shared/courses/course-detail';

const getJson = (url) => fetch(url).then((r) => r.json()).catch(() => null);

/** The tutor's side: their courses. Coming with a course, only that one. */
async function fromTutor(tutorId, courseId) {
  const data = await getJson(`/api/tutors/${encodeURIComponent(tutorId)}`);
  const tutor = data?.tutor;
  if (!tutor?.acceptsPackages) return [];
  return (tutor.subjects ?? [])
    .filter((s) => Number(s.price) > 0 && (!courseId || s.courseId === courseId))
    .map((s) => ({ tutorId, tutorName: tutor.name, courseId: s.courseId, courseName: s.courseName, courseDetail: courseDetail({ code: s.courseCode, career: { name: s.courseCareer } }), price: Number(s.price) }));
}

/** The course's side: every tutor of the course who accepts packages. */
async function fromCourse(courseId) {
  const [detail, availability] = await Promise.all([
    getJson(`/api/courses/${encodeURIComponent(courseId)}`),
    AvailabilityService.getCourseAvailability(courseId),
  ]);
  const course = detail?.course;
  if (!course || !availability.success) return [];
  return availability.tutors
    .filter((tutor) => tutor.acceptsPackages && tutor.pricePerHour > 0)
    .map((tutor) => ({ tutorId: tutor.id, tutorName: tutor.name, courseId, courseName: course.name, courseDetail: courseDetail(course), price: tutor.pricePerHour }));
}

/**
 * What can be bought from this link, one option per tutor and course.
 * @returns {{ status: 'loading'|'ready', options: Array<{ tutorId, tutorName, courseId, courseName, courseDetail, price }> }}
 */
export function usePackageOptions({ tutorId, courseId }) {
  const [state, setState] = useState({ status: 'loading', options: [] });
  useEffect(() => {
    let active = true;
    const load = tutorId ? fromTutor(tutorId, courseId) : courseId ? fromCourse(courseId) : Promise.resolve([]);
    load.then((options) => { if (active) setState({ status: 'ready', options }); });
    return () => { active = false; };
  }, [tutorId, courseId]);
  return state;
}
