/**
 * GET /api/courses/[id]/availability — Disponibilidad conjunta de una materia
 * (pública; plan F8.6).
 *
 * Horas en que algún tutor visible puede dictar la materia y, en cada una,
 * quiénes y con qué duraciones; los tutores van con su puntuación y su precio
 * por hora en ESA materia, su puntuación en todas y su descripción. Mismas reglas que el cobro: ver course-availability.service.js.
 * Con sesión iniciada se excluye al propio usuario (un tutor navegando como
 * estudiante no puede agendarse a sí mismo). Una materia de prueba solo le
 * muestra horas a un administrador.
 *
 * Respuesta: { success, tutors: [{ id, name, profilePictureUrl, rating, reviewCount,
 *                overallRating, overallReviewCount, bio, pricePerHour, acceptsPackages, sameUniversity }],
 *              slots: [{ startTimestamp, options: [{ tutorId, durations }] }] }
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { tryAuthenticateRequest } from '@/lib/auth/middleware';
import { isCourseHiddenFrom } from '@/lib/auth/test-course-access';
import * as academicService from '@/lib/services/academic.service';
import * as courseAvailabilityService from '@/lib/services/course-availability.service';

const MAX_ID_LENGTH = 100;

export async function GET(request, { params }) {
  const { id } = await params;
  if (!id || id.length > MAX_ID_LENGTH) {
    return NextResponse.json({ success: false, error: 'Invalid course id' }, { status: 400 });
  }

  try {
    const auth = await tryAuthenticateRequest(request);
    const hidden = await isCourseHiddenFrom(await academicService.getCourseCode(id), request);
    const { tutors, slots } = hidden
      ? { tutors: [], slots: [] }
      : await courseAvailabilityService.getCourseAvailability(id, { viewerId: auth?.sub ?? null });
    return NextResponse.json(
      { success: true, tutors, slots },
      // Depends on who asks and changes with every booking.
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (error) {
    console.error(`Error getting availability for course ${id}:`, error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
