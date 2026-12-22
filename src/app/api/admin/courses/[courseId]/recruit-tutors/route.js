/**
 * POST /api/admin/courses/[courseId]/recruit-tutors
 * No body required.
 *
 * Aviso "pide esta materia" (plan F9.2): a los tutores aprobados y activos de
 * la carrera de la materia que todavía no la tienen, correo por Brevo +
 * notificación de campana. Solo si hay estudiantes esperando («Avísame») y
 * ningún tutor visible. Respeta un margen por tutor y materia
 * (`COURSE_RECRUIT_COOLDOWN_DAYS`) y un tope de un aviso por tutor al día; los
 * saltados vuelven en `skipped` (RECENTLY_INVITED | DAILY_LIMIT).
 *
 * Auth: admin user (JWT + role lookup in DB).
 * Response 200: { success, course, waiting, sent: [...], failed: [...], skipped: [...] }
 * Response 404: COURSE_NOT_FOUND
 * Response 409: NO_WAITING_STUDENTS | COURSE_HAS_TUTOR
 * Response 503: falta el id de la plantilla de Brevo (TEMPLATE_IDS.TUTOR_COURSE_RECRUIT, hoy 23).
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireAdminUser } from '@/lib/auth/guards';
import * as courseRecruitService from '@/lib/services/course-recruit.service';

const STATUS_BY_CODE = {
  COURSE_NOT_FOUND: 404,
  NO_WAITING_STUDENTS: 409,
  COURSE_HAS_TUTOR: 409,
};

export async function POST(request, { params }) {
  const auth = await requireAdminUser(request);
  if (auth instanceof NextResponse) return auth;

  const { courseId } = await params;
  if (!courseId) {
    return NextResponse.json({ success: false, error: 'INVALID_COURSE_ID' }, { status: 400 });
  }

  try {
    const result = await courseRecruitService.sendCourseRecruitInvites({
      courseId,
      adminId: auth.sub,
      request,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    if (err.code === 'EMAIL_TEMPLATE_NOT_CONFIGURED') {
      return NextResponse.json({ success: false, error: err.message }, { status: 503 });
    }
    if (STATUS_BY_CODE[err.code]) {
      return NextResponse.json({ success: false, error: err.code }, { status: STATUS_BY_CODE[err.code] });
    }
    console.error('[POST /api/admin/courses/[courseId]/recruit-tutors]', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 },
    );
  }
}
