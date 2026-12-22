/**
 * GET /api/tutor/onboarding — which first steps the tutor has done (courses,
 * calendar, availability, photo, description, payout key). Feeds the checklist
 * on the tutor home. See tutor-onboarding.service.
 *
 * Auth: requireTutor. The tutor is always the one in the JWT.
 * Response 200: { success, onboarding: { steps: [{ id, done }], calendarNeedsReconnect } }
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireTutor } from '@/lib/auth/guards';
import { getTutorOnboarding } from '@/lib/services/tutor-onboarding.service';

export async function GET(request) {
  const auth = await requireTutor(request);
  if (auth instanceof NextResponse) return auth;

  try {
    const onboarding = await getTutorOnboarding(auth.sub);
    if (!onboarding) {
      return NextResponse.json({ success: false, error: 'Tutor not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, onboarding });
  } catch (err) {
    console.error('[GET /api/tutor/onboarding]', err.message);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
