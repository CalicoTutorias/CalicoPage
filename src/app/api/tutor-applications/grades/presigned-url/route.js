/**
 * POST /api/tutor-applications/grades/presigned-url
 *
 * Presigned S3 PUT for the grades of a tutor application. The browser PUTs
 * with the returned `contentType` and `x-amz-tagging: status=unconfirmed`,
 * then sends `s3Key` as `gradesS3Key` with the application.
 *
 * Auth: authenticateRequest; the file goes to the caller's own folder. 10/hour.
 * Body: { mimeType: string, fileSize: number }
 */

export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequest } from '@/lib/auth/middleware';
import { rateLimit } from '@/lib/auth/rateLimit';
import { generateGradesUploadUrl } from '@/lib/services/tutor-grades.service';

const bodySchema = z.object({
  mimeType: z.string().max(100),
  fileSize: z.number().int().positive(),
});

export async function POST(request) {
  const auth = await authenticateRequest(request);
  if (auth instanceof NextResponse) return auth;
  const limited = rateLimit(`tutor-grades:${auth.sub}`, { max: 10, windowMs: 60 * 60_000 });
  if (limited) return limited;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ success: false, error: 'INVALID_BODY' }, { status: 400 });
  try {
    return NextResponse.json({ success: true, ...(await generateGradesUploadUrl(auth.sub, parsed.data)) });
  } catch (err) {
    if (err.code?.startsWith('GRADES_')) {
      return NextResponse.json({ success: false, error: err.code, code: err.code }, { status: 422 });
    }
    console.error('[POST /api/tutor-applications/grades/presigned-url]', err?.message);
    return NextResponse.json({ success: false, error: 'INTERNAL_ERROR' }, { status: 500 });
  }
}
