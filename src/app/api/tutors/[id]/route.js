/**
 * GET /api/tutors/[id]
 * Retrieves tutor profile information.
 *
 * Public callers receive a safe projection (no email, no financial data).
 * The authenticated tutor themselves (or an admin) receives the full profile
 * including totalEarning and nextPayment.
 */

import { NextResponse } from 'next/server';
import { isAdmin } from '@/lib/auth/guards';
import { tryAuthenticateRequest } from '@/lib/auth/middleware';
import prisma from '@/lib/prisma';
import { courseLabel } from '@/lib/repositories/course-label';
import { isTestCourse } from '@/lib/repositories/metrics-exclusions';
import * as reviewService from '@/lib/services/review.service';
import { acceptsPackages } from '@/shared/payments/package-math';
import { tutorPricePerHour } from '@/shared/payments/tutor-price';
import { maxGroupSizeOf } from '@/shared/sessions/group-session';

export async function GET(request, { params }) {
  try {
    const resolvedParams = await params;
    const { id } = resolvedParams;

    const tutorUserId = typeof id === 'string' ? id.trim() : String(id);
    if (!tutorUserId) {
      return Response.json({ error: 'Tutor ID is required' }, { status: 400 });
    }

    const tutorProfile = await prisma.tutorProfile.findUnique({
      where: { userId: tutorUserId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            profilePictureUrl: true,
            isTutorApproved: true,
            verifiedUniversity: true,
          },
        },
        tutorCourses: {
          where: { status: 'Approved' },
          include: {
            course: {
              select: {
                id: true,
                name: true,
                code: true,
                basePrice: true,
                complexity: true,
                career: { select: { name: true } },
              },
            },
          },
        },
      },
    });

    if (!tutorProfile) {
      return Response.json({ error: 'Tutor not found' }, { status: 404 });
    }

    // People this tutor accepts per session (1 = individual only): the booking
    // form offers up to it; create-intent enforces it before charging.
    const schedule = await prisma.schedule.findUnique({
      where: { userId: tutorUserId },
      select: { maxGroupSize: true, acceptsPackages: true },
    });

    // Determine whether the caller can see sensitive financial/contact data
    const auth = await tryAuthenticateRequest(request);
    const callerId = auth ? String(auth.sub ?? '') : null;
    const isOwner = callerId && callerId === tutorUserId;
    // Role read from the DB: a token issued before a demotion still says ADMIN.
    const showSensitive = isOwner || await isAdmin(callerId);

    // Test courses are only for the admins (and the tutor who teaches them).
    const tutorCourses = tutorProfile.tutorCourses.filter((tc) => showSensitive || !isTestCourse(tc.course));
    const courseIds = tutorCourses.map((tc) => tc.course.id);
    const ratingByCourse = await reviewService.getRatingByCourseMap(tutorUserId, courseIds);

    let overallRating = parseFloat(tutorProfile.review) || 0;
    let overallCount = tutorProfile.numReview || 0;
    if (overallCount === 0) {
      const fallback = await reviewService.getReviewStats(tutorUserId);
      overallRating = fallback.average;
      overallCount = fallback.count;
    }

    const subjects = await Promise.all(tutorCourses.map(async (tc) => {
      const agg = ratingByCourse.get(tc.course.id) ?? { average: 0, count: 0 };
      return {
        courseId: tc.course.id,
        courseName: tc.course.name,
        // For titles and chips, where career and code do not fit.
        courseLabel: await courseLabel(tc.course),
        courseCode: tc.course.code,
        courseCareer: tc.course.career?.name ?? null,
        complexity: tc.course.complexity,
        // What this tutor charges per hour, same rule as the charge.
        price: tutorPricePerHour({ basePrice: tc.course.basePrice, tutorPrice: tc.pricePerHour }),
        experience: tc.experience || null,
        // Their video for Calico (plan F9.5): only for them and the admins.
        ...(showSensitive && { workSampleUrl: tc.workSampleUrl || null }),
        rating: Number(agg.average.toFixed(2)),
        reviewCount: agg.count,
      };
    }));

    const publicTutor = {
      id: tutorProfile.userId,
      name: tutorProfile.user.name,
      bio: tutorProfile.bio,
      profilePictureUrl: tutorProfile.user.profilePictureUrl,
      isTutorApproved: tutorProfile.user.isTutorApproved,
      // Badge only: the university code, never the university email.
      verifiedUniversity: tutorProfile.user.verifiedUniversity ?? null,
      rating: overallRating,
      numReview: overallCount,
      experience: tutorProfile.experienceYears,
      credits: tutorProfile.credits,
      courses: courseIds,
      subjects,
      numSessions: tutorProfile.numSessions || 0,
      maxGroupSize: maxGroupSizeOf(schedule),
      acceptsPackages: acceptsPackages(schedule),
    };

    if (showSensitive) {
      publicTutor.email = tutorProfile.user.email;
      publicTutor.totalEarning = tutorProfile.totalEarning
        ? parseFloat(tutorProfile.totalEarning)
        : 0;
      publicTutor.nextPayment = tutorProfile.nextPayment
        ? parseFloat(tutorProfile.nextPayment)
        : 0;
    }

    return NextResponse.json({ success: true, tutor: publicTutor });
  } catch (error) {
    console.error('[GET /api/tutors/:id] Error:', error.message);
    return Response.json(
      { error: 'Internal server error' },
      { status: 500 },
    );
  }
}
