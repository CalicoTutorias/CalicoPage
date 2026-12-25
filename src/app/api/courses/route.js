/**
 * GET  /api/courses — Get all courses (public, read-only)
 *      `?tutorId=` returns only what that tutor offers today, public fields only.
 *      `?includeTest=1` adds the test courses for an admin. It is a separate URL
 *      because the public answer is cached by the CDN, the same for everybody.
 * POST /api/courses — Create course (admin only)
 */

import { NextResponse } from 'next/server';
import * as academicService from '../../../lib/services/academic.service';
import { requireAdminUser } from '@/lib/auth/guards';
import { isAdminViewer } from '@/lib/auth/test-course-access';
import { publicCacheHeaders } from '@/lib/http/cache-headers';
import { isTestCourse } from '@/lib/repositories/metrics-exclusions';

// El catálogo cambia rara vez; el conteo de tutores disponibles sí, pero un
// minuto de retraso es invisible y evita recalcular el semáforo de todos los
// tutores en cada visita anónima a la landing.
const CATALOG_CACHE_SECONDS = 60;

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const tutorId = searchParams.get('tutorId');

    const asksForTest = searchParams.get('includeTest') === '1';
    const includeTest = asksForTest && await isAdminViewer(request);

    const courses = tutorId
      ? (await academicService.getPublicTutorCourses(tutorId)).filter((tc) => includeTest || !isTestCourse(tc.course))
      : await academicService.getAllCourses(undefined, { includeTest });

    return NextResponse.json(
      {
        success: true,
        courses,
        count: courses.length,
      },
      { headers: asksForTest ? { 'Cache-Control': 'private, no-store' } : publicCacheHeaders(CATALOG_CACHE_SECONDS) },
    );
  } catch (error) {
    console.error('[GET /api/courses] Error:', error.message);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 },
    );
  }
}

export async function POST(request) {
  // Only administrators may create courses
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await request.json();

    if (!body.name || !body.code || !body.careerId) {
      return NextResponse.json(
        { success: false, error: 'Name, code and careerId are required' },
        { status: 400 },
      );
    }

    const course = await academicService.createCourse(body);

    return NextResponse.json({ success: true, course }, { status: 201 });
  } catch (error) {
    if (error.code === 'P2003') {
      return NextResponse.json({ success: false, error: 'Invalid careerId' }, { status: 422 });
    }
    console.error('[POST /api/courses] Error:', error.message);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 },
    );
  }
}
