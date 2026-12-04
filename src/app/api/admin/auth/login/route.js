/**
 * POST /api/admin/auth/login
 *
 * Sign in to the admin panel with email + password. Only an account with
 * `role = 'ADMIN'` gets a session; any other valid account gets
 * 403 NOT_ADMIN and no cookie.
 *
 * The session is the panel's own (cookie `calico_admin_token`), separate from
 * the public site's.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { signInWithPassword } from '@/lib/services/admin-auth.service';
import { limitAdminSignIn, signInResponse } from '../_shared';

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

export async function POST(request) {
  const limited = limitAdminSignIn(request);
  if (limited) return limited;

  try {
    const parsed = loginSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'INVALID_INPUT' }, { status: 400 });
    }

    return signInResponse(await signInWithPassword(parsed.data));
  } catch (error) {
    console.error('Error in POST /api/admin/auth/login:', error);
    return NextResponse.json({ success: false, error: 'LOGIN_FAILED' }, { status: 500 });
  }
}
