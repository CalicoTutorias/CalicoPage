/**
 * Course By ID API Routes
 * GET /api/courses/[id] - Get course by ID (public, read-only)
 * A test course is a 404 for everybody but the admins.
 *
 * Editing a course goes through PATCH /api/admin/courses (Zod + audit log).
 */

import { NextResponse } from 'next/server';
import { isCourseHiddenFrom } from '@/lib/auth/test-course-access';
import { publicCacheHeaders } from '@/lib/http/cache-headers';
import { isTestCourse } from '@/lib/repositories/metrics-exclusions';
import * as academicService from '../../../../lib/services/academic.service';

const COURSE_CACHE_SECONDS = 60;

/**
 * GET /api/courses/[id]
 */
export async function GET(request, { params }) {
  const { id } = await params;
  try {
    const course = await academicService.getCourseById(id);
    
    if (!course || await isCourseHiddenFrom(course, request)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Course not found',
        },
        { status: 404 }
      );
    }
    
    return NextResponse.json(
      { success: true, course },
      { headers: isTestCourse(course) ? { 'Cache-Control': 'private, no-store' } : publicCacheHeaders(COURSE_CACHE_SECONDS) },
    );
  } catch (error) {
    console.error(`Error getting course ${id}:`, error);
    return NextResponse.json(
      {
        success: false,
        error: 'Internal server error',
      },
      { status: 500 }
    );
  }
}
