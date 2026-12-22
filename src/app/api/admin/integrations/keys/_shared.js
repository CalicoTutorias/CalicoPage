import { NextResponse } from 'next/server';
import { z } from 'zod';

export const keyIdSchema = z.string().uuid();

export const invalidKeyId = () =>
  NextResponse.json({ success: false, error: 'INVALID_KEY_ID' }, { status: 400 });

export function keyErrorResponse(err, tag) {
  if (err.code === 'KEY_NOT_FOUND') {
    return NextResponse.json({ success: false, error: 'KEY_NOT_FOUND' }, { status: 404 });
  }
  console.error(`[${tag}]`, err.message);
  return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
}
