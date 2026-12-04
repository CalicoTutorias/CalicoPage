/**
 * POST /api/admin/auth/google
 *
 * Sign in to the admin panel with a Google ID token. Same rule as the password
 * login: only an existing account with `role = 'ADMIN'` gets a session. No
 * account is created or linked here.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { signInWithGoogle } from '@/lib/services/admin-auth.service';
import { limitAdminSignIn, signInResponse } from '../_shared';

const googleSchema = z.object({
  idToken: z.string().min(1),
});

export async function POST(request) {
  const limited = limitAdminSignIn(request);
  if (limited) return limited;

  try {
    const parsed = googleSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'INVALID_INPUT' }, { status: 400 });
    }

    return signInResponse(await signInWithGoogle(parsed.data.idToken));
  } catch (error) {
    console.error('Error in POST /api/admin/auth/google:', error);
    return NextResponse.json({ success: false, error: 'LOGIN_FAILED' }, { status: 500 });
  }
}
