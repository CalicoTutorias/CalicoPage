/**
 * /api/tutor/onboarding — first steps of the tutor, for the checklist on the
 * tutor home. See tutor-onboarding.service.
 *
 * GET  — which ones they have done (videos, rules, courses, calendar,
 *        availability, photo, description, payout key).
 * POST — checks off one the tutor marks by hand. Body: { item } with
 *        `howToUse`, `principles` or `rules`; 400 for any other.
 *
 * Auth: requireTutor. The tutor is always the one in the JWT.
 * Response 200: { success, onboarding: { steps: [{ id, done }], calendarNeedsReconnect, restartedAt } }
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { requireTutor } from '@/lib/auth/guards';
import { checkOnboardingItem, getTutorOnboarding } from '@/lib/services/tutor-onboarding.service';

const failure = (error, status) => NextResponse.json({ success: false, error }, { status });

async function answer(method, load) {
  try {
    const onboarding = await load();
    return onboarding ? NextResponse.json({ success: true, onboarding }) : failure('Tutor not found', 404);
  } catch (err) {
    if (err.code === 'INVALID_ITEM') return failure(err.code, 400);
    console.error(`[${method} /api/tutor/onboarding]`, err.message);
    return failure('Internal server error', 500);
  }
}

export async function GET(request) {
  const auth = await requireTutor(request);
  if (auth instanceof NextResponse) return auth;
  return answer('GET', () => getTutorOnboarding(auth.sub));
}

export async function POST(request) {
  const auth = await requireTutor(request);
  if (auth instanceof NextResponse) return auth;
  const body = await request.json().catch(() => null);
  return answer('POST', () => checkOnboardingItem(auth.sub, body?.item));
}
