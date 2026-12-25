/**
 * POST /api/auth/change-password
 * Allows an authenticated user to change their password.
 * Requires a session + the current password for re-authentication.
 * Closes the user's other sessions; this one continues with a new token.
 */

import { NextResponse } from 'next/server';
import { z } from 'zod';
import bcrypt from 'bcrypt';
import { signToken, tokenMaxAgeSeconds } from '@/lib/auth/jwt';
import { authenticateRequest, buildAuthCookieHeader } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import * as userRepository from '@/lib/repositories/user.repository';
import { setPassword } from '@/lib/services/user.service';
import { sendPasswordChangeConfirmation } from '@/lib/services/email.service';
import { isValidPassword, PASSWORD_MIN_LENGTH } from '@/shared/utils/validation';

const PASSWORD_POLICY_MSG =
  `Password must be at least ${PASSWORD_MIN_LENGTH} characters, with one uppercase letter, one special character and no spaces`;

const schema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z
    .string()
    .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
    .max(128)
    .refine(isValidPassword, PASSWORD_POLICY_MSG),
});

export async function POST(request) {
  try {
    // 1. Authenticate via JWT
    const auth = await authenticateRequest(request);
    if (auth instanceof NextResponse) return auth;

    // Per user: an open session must not be a way to guess the password.
    const limited = rateLimit(`change-pwd:${auth.sub}`, { max: 5, windowMs: 15 * 60_000 });
    if (limited) return limited;

    // 2. Validate body
    const body = await request.json();
    const parsed = schema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0].message },
        { status: 400 },
      );
    }

    const { currentPassword, newPassword } = parsed.data;
    const userId = auth.sub;

    // 3. Re-authenticate: verify current password
    const user = await userRepository.findByIdWithPassword(userId);
    if (!user) {
      return NextResponse.json(
        { success: false, error: 'User not found' },
        { status: 404 },
      );
    }

    // Accounts created with Google: a first password is set from "forgot password".
    if (!user.passwordHash) {
      return NextResponse.json(
        { success: false, error: 'PASSWORD_NOT_SET' },
        { status: 409 },
      );
    }

    const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!isValid) {
      return NextResponse.json(
        { success: false, error: 'CURRENT_PASSWORD_INCORRECT' },
        { status: 401 },
      );
    }

    // 4. Save the new password and revoke every token issued before it
    const updatedUser = await setPassword(userId, newPassword);

    // 5. Send confirmation email (fire-and-forget)
    sendPasswordChangeConfirmation(user.email, user.name || user.email).catch((err) => {
      console.error('[ChangePassword] Failed to send confirmation email:', err);
    });

    const response = NextResponse.json({ success: true });
    // An admin-panel session (it carries an audience) is never turned into a
    // public-site one: there the person signs in again.
    if (!auth.aud) {
      response.headers.set('Set-Cookie', buildAuthCookieHeader(signToken(updatedUser), tokenMaxAgeSeconds()));
    }
    return response;
  } catch (error) {
    console.error('Error in POST /api/auth/change-password:', error);
    return NextResponse.json(
      { success: false, error: 'Password change failed' },
      { status: 500 },
    );
  }
}
