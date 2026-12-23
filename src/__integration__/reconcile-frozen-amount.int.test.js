/**
 * Spec §10.3 case 8 (task 0): a price change between the intent and the
 * approval, by Calico or by the tutor, does not change the expected charge — it
 * is the amount frozen in the PaymentIntent, not the current price.
 */
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import { expectedAmountCents } from '@/lib/payments/checkout';
import { resetEventData, createCourse, createUser, storedIntent } from './helpers/factory';

beforeEach(resetEventData);
afterAll(() => prisma.$disconnect());

describe('reconciliation against the frozen amount (real Postgres)', () => {
  it('a price change after checkout keeps the expected amount at the price paid', async () => {
    const course = await createCourse({ basePrice: 40000 });
    const tutor = await createUser({ isTutorApproved: true });
    await prisma.tutorCourse.create({ data: { tutorId: tutor.id, courseId: course.id, status: 'Approved' } });
    const startTimestamp = new Date('2026-11-02T15:00:00.000Z').toISOString();
    const endTimestamp = new Date('2026-11-02T16:00:00.000Z').toISOString();
    const slot = { tutorId: tutor.id, courseId: course.id, startTimestamp, endTimestamp };
    const frozenRef = `INT-${randomUUID()}`;
    const legacyRef = `INT-${randomUUID()}`;
    await prisma.paymentIntent.create({
      data: { reference: frozenRef, metadata: { ...slot, originalAmount: '40000', discountAmount: '0' } },
    });
    await prisma.paymentIntent.create({ data: { reference: legacyRef, metadata: slot } }); // pre-snapshot intent

    await prisma.course.update({ where: { id: course.id }, data: { basePrice: 45000 } });

    const stored = await storedIntent(frozenRef);
    expect(await expectedAmountCents({ stored, metadata: stored.metadata })).toBe(4_000_000);

    // Control: without the snapshot the price is re-read, so the new one is live in the DB.
    const legacy = await storedIntent(legacyRef);
    expect(await expectedAmountCents({ stored: legacy, metadata: legacy.metadata })).toBe(4_500_000);

    // Same when it is the tutor who changes their own price.
    await prisma.tutorCourse.update({
      where: { tutorId_courseId: { tutorId: tutor.id, courseId: course.id } },
      data: { pricePerHour: 50000 },
    });
    expect(await expectedAmountCents({ stored, metadata: stored.metadata })).toBe(4_000_000);
    expect(await expectedAmountCents({ stored: legacy, metadata: legacy.metadata })).toBe(5_000_000);
  });
});
