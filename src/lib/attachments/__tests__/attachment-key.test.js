/** @jest-environment node */

import { buildAttachmentKey, isAttachmentKey, isOwnAttachmentKey } from '../attachment-key';
import { ownsBookingAttachments, sanitizeBookingAttachments } from '@/lib/http/booking-input';

const BATCH = '11111111-1111-4111-8111-111111111111';
const keyOf = (userId) => buildAttachmentKey({
  userId, subjectSlug: 'algebra-lineal', yearMonth: '2026-12', batchId: BATCH, fileName: 'Taller_1-a1b2c3.pdf',
});

it('test_should_recognise_the_uploader_of_a_key', () => {
  expect(isOwnAttachmentKey(keyOf('ana'), 'ana')).toBe(true);
  expect(isOwnAttachmentKey(keyOf('ana'), 'luis')).toBe(false);
  expect(isOwnAttachmentKey(keyOf('ana'), undefined)).toBe(false);
});

it.each([
  'event-materials/x/guia.pdf',
  `session-attachments/ana/../../event-materials/${BATCH}/guia.pdf`,
  `session-attachments/algebra-lineal/2026-12/${BATCH}/viejo.pdf`,
  'session-attachments/ana/',
  null,
])('test_should_refuse_%j', (key) => {
  expect(isOwnAttachmentKey(key, 'ana')).toBe(false);
});

it('test_should_still_accept_the_old_layout_for_bookings_already_paid', () => {
  expect(isAttachmentKey(`session-attachments/algebra-lineal/2026-12/${BATCH}/viejo.pdf`)).toBe(true);
  expect(isAttachmentKey('event-materials/x/guia.pdf')).toBe(false);
});

it('test_should_refuse_a_booking_with_one_file_from_someone_else', () => {
  const files = (...keys) => sanitizeBookingAttachments(keys.map((s3Key) => ({ s3Key, fileName: 'a.pdf', mimeType: 'application/pdf' })));
  expect(ownsBookingAttachments(files(keyOf('ana')), 'ana')).toBe(true);
  expect(ownsBookingAttachments(files(keyOf('ana'), keyOf('luis')), 'ana')).toBe(false);
  expect(ownsBookingAttachments([], 'ana')).toBe(true);
});
