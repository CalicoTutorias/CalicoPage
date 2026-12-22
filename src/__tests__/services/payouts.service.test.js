/**
 * @jest-environment node
 *
 * Unit tests for `src/lib/services/payouts.service.js` — the manual tutor
 * payout flow.
 *
 * The repository, audit service and metrics-cache invalidation are mocked; the
 * fee math (fees.js) is REAL so the amounts owed are validated end-to-end.
 * Coverage focuses on: the per-tutor aggregation + sorting, the per-payment
 * breakdown, input validation, and the side effects every mutation must have
 * (cache invalidation + an audit-log entry).
 */

jest.mock('@/lib/repositories/payouts.repository', () => ({
  aggregatePendingByTutor: jest.fn(),
  findManualAwaitingProof: jest.fn(),
  findPayments: jest.fn(),
  findPayoutProofKey: jest.fn(),
  markPayoutAsPaid: jest.fn(),
  markPayoutsAsPaid: jest.fn(),
}));
jest.mock('@/lib/services/admin-audit.service', () => ({
  ADMIN_ACTIONS: {},
  logAction: jest.fn(),
}));
jest.mock('@/lib/services/admin-metrics.service', () => ({
  invalidateAllMetrics: jest.fn(),
}));
jest.mock('@/lib/services/finance-transfer.service', () => ({
  resolveTransfer: jest.fn(),
}));
jest.mock('@/lib/s3', () => ({ generateDownloadUrl: jest.fn() }));
jest.mock('@/lib/services/no-show-penalty.service', () => ({
  settlePenalties: jest.fn(),
  listPendingPenalties: jest.fn(),
}));

const repo = require('@/lib/repositories/payouts.repository');
const auditService = require('@/lib/services/admin-audit.service');
const { invalidateAllMetrics } = require('@/lib/services/admin-metrics.service');
const { resolveTransfer } = require('@/lib/services/finance-transfer.service');
const penalties = require('@/lib/services/no-show-penalty.service');
const service = require('@/lib/services/payouts.service');

const TRANSFER = { accountId: 'acc-bank', paidAt: new Date('2026-11-14T15:00:00Z'), proofS3Key: 'finance-proofs/2026-11/abc.png' };

beforeEach(() => {
  jest.clearAllMocks();
  repo.findManualAwaitingProof.mockResolvedValue([]);
  penalties.settlePenalties.mockResolvedValue({ applied: 0 });
  penalties.listPendingPenalties.mockResolvedValue([]);
  resolveTransfer.mockResolvedValue(TRANSFER);
});

// ─── No-show penalties (plan F7-A) ───────────────────────────────────────

it('charges pending penalties before reading what tutors are owed, and lists the ones still waiting', async () => {
  const waiting = { id: 'ns1', tutor: { id: 'tA', name: 'Ana' } };
  penalties.listPendingPenalties.mockResolvedValue([waiting]);
  repo.aggregatePendingByTutor.mockResolvedValue([]);

  const { pendingPenalties } = await service.listPendingPayoutsByTutor();

  expect(pendingPenalties).toEqual([waiting]);
  expect(penalties.settlePenalties.mock.invocationCallOrder[0])
    .toBeLessThan(repo.aggregatePendingByTutor.mock.invocationCallOrder[0]);
});

// ─── listPendingPayoutsByTutor ───────────────────────────────────────────

describe('listPendingPayoutsByTutor: manual sessions without a proof', () => {
  const awaiting = {
    id: 'pm1',
    amount: '35000',
    tutorPayoutBase: '35000',
    tutorPayoutAmount: '29750', // stored at 85 % (2026)
    tutor: { id: 'tC', name: 'Felipe', email: 'f@calico.co' },
    session: { id: 's1', startTimestamp: new Date('2026-11-11T16:00:00Z'), course: { id: 'c1', code: 'ISIS1221', name: 'IP' } },
  };

  beforeEach(() => {
    repo.aggregatePendingByTutor.mockResolvedValue([]);
    repo.findManualAwaitingProof.mockResolvedValue([awaiting]);
  });

  it('lists them with what the tutor will be owed once the proof is in', async () => {
    const { awaitingProof } = await service.listPendingPayoutsByTutor();

    expect(awaitingProof).toEqual([{
      paymentId: 'pm1',
      sessionId: 's1',
      startTimestamp: awaiting.session.startTimestamp,
      course: awaiting.session.course,
      tutor: awaiting.tutor,
      gross: 35000,
      tutorOwed: 29750, // 85 % of 35000
    }]);
  });

  it('keeps them out of what is owed', async () => {
    const { groups, totals } = await service.listPendingPayoutsByTutor();

    expect(groups).toEqual([]);
    expect(totals.tutorOwed).toBe(0);
    expect(totals.paymentsCount).toBe(0);
  });
});

describe('listPendingPayoutsByTutor', () => {
  beforeEach(() => {
    repo.aggregatePendingByTutor.mockResolvedValue([
      {
        tutor: { id: 'tA', name: 'Ana', tutorProfile: { llave: 'ana@nequi' } },
        totalGross: 200000,
        totalTutorOwed: 170000,
        wompiGross: 200000,
        wompiCount: 2,
        typeCounts: { wompi: 2, manual: 0, courtesy: 0 },
        paymentsCount: 2,
        paymentIds: ['p1', 'p2'],
      },
      {
        tutor: { id: 'tB', name: 'Beto', tutorProfile: null },
        totalGross: 50000,
        totalTutorOwed: 42500,
        wompiGross: 50000,
        wompiCount: 1,
        typeCounts: { wompi: 1, manual: 0, courtesy: 0 },
        paymentsCount: 1,
        paymentIds: ['p3'],
      },
    ]);
  });

  it('owes each tutor what the repository summed from the payments', async () => {
    const { groups } = await service.listPendingPayoutsByTutor();

    const ana = groups.find((g) => g.tutor.id === 'tA');
    const beto = groups.find((g) => g.tutor.id === 'tB');
    expect(ana.tutorOwed).toBeCloseTo(170000, 2);  // 85% of 200000
    expect(beto.tutorOwed).toBeCloseTo(42500, 2);   // 85% of 50000
  });

  it('test_should_use_the_stored_share_instead_of_recomputing_it_from_the_base', async () => {
    repo.aggregatePendingByTutor.mockResolvedValue([
      {
        tutor: { id: 'tA', name: 'Ana', tutorProfile: null },
        totalGross: 100000,
        totalTutorBase: 100000,
        totalTutorOwed: 80000, // a payment written under another rate keeps its amount
        wompiGross: 0,
        wompiCount: 0,
        typeCounts: { wompi: 0, manual: 1, courtesy: 0 },
        paymentsCount: 1,
        paymentIds: ['p1'],
      },
    ]);

    const { groups, totals } = await service.listPendingPayoutsByTutor();

    expect(groups[0].tutorOwed).toBe(80000);
    expect(totals.tutorOwed).toBe(80000);
    expect(totals.calicoNet).toBe(20000);
  });

  it('sorts tutors by amount owed, descending', async () => {
    const { groups } = await service.listPendingPayoutsByTutor();
    expect(groups.map((g) => g.tutor.id)).toEqual(['tA', 'tB']);
  });

  it('exposes the llave, or null when the tutor profile lacks one', async () => {
    const { groups } = await service.listPendingPayoutsByTutor();
    expect(groups.find((g) => g.tutor.id === 'tA').llave).toBe('ana@nequi');
    expect(groups.find((g) => g.tutor.id === 'tB').llave).toBeNull();
  });

  it('aggregates headline totals across all pending payouts', async () => {
    const { totals } = await service.listPendingPayoutsByTutor();

    expect(totals.gross).toBe(250000);
    expect(totals.tutorOwed).toBeCloseTo(212500, 2);  // 170000 + 42500
    expect(totals.calicoNet).toBeCloseTo(27117.25, 2);
    expect(totals.wompiFee).toBeCloseTo(10382.75, 2);
    expect(totals.tutorsCount).toBe(2);
    expect(totals.paymentsCount).toBe(3);
  });

  it('test_should_charge_the_wompi_fee_only_on_real_wompi_charges', async () => {
    repo.aggregatePendingByTutor.mockResolvedValue([
      {
        tutor: { id: 'tA', name: 'Ana', tutorProfile: null },
        totalGross: 200000,
        totalTutorOwed: 170000,
        wompiGross: 100000,
        wompiCount: 1,
        typeCounts: { wompi: 1, manual: 1, courtesy: 0 },
        paymentsCount: 2,
        paymentIds: ['p1', 'p2'],
      },
    ]);

    const { totals, groups } = await service.listPendingPayoutsByTutor();

    expect(totals.wompiFee).toBeCloseTo(3986.5, 2); // the 100 000 Wompi charge alone
    expect(totals.calicoNet).toBeCloseTo(26013.5, 2); // 15 % of 200 000 − that fee
    expect(groups[0].typeCounts).toEqual({ wompi: 1, manual: 1, courtesy: 0 });
  });

  it('test_should_pass_along_the_tutoring_dates_of_each_tutor', async () => {
    const sessions = [{ paymentId: 'p1', startTimestamp: new Date('2026-10-20'), course: { code: 'ISIS1225', name: 'EDA' } }];
    repo.aggregatePendingByTutor.mockResolvedValue([
      {
        tutor: { id: 'tA', name: 'Ana', tutorProfile: null },
        totalGross: 50000,
        totalTutorOwed: 42500,
        wompiGross: 50000,
        wompiCount: 1,
        typeCounts: { wompi: 1, manual: 0, courtesy: 0 },
        sessions,
        paymentsCount: 1,
        paymentIds: ['p1'],
      },
    ]);

    const { groups } = await service.listPendingPayoutsByTutor();

    expect(groups[0].sessions).toEqual(sessions);
  });

  it('test_should_keep_calicos_whole_commission_on_manual_payments_only', async () => {
    repo.aggregatePendingByTutor.mockResolvedValue([
      {
        tutor: { id: 'tA', name: 'Ana', tutorProfile: null },
        totalGross: 75000,
        totalTutorOwed: 63750,
        wompiGross: 0,
        wompiCount: 0,
        typeCounts: { wompi: 0, manual: 1, courtesy: 0 },
        paymentsCount: 1,
        paymentIds: ['p1'],
      },
    ]);

    const { totals } = await service.listPendingPayoutsByTutor();

    expect(totals.wompiFee).toBe(0);
    expect(totals.calicoNet).toBe(11250);
  });
});

// ─── listPayoutPayments ──────────────────────────────────────────────────

describe('listPayoutPayments', () => {
  const row = (overrides = {}) => ({
    id: 'p1',
    amount: 100000,
    tutorPayoutAmount: 85000, // stored at 85 % when it was created (2026)
    wompiId: 'tx-1',
    createdAt: new Date('2026-05-01'),
    tutorPayoutStatus: 'pending',
    tutorPayoutAt: null,
    tutorPayoutNote: null,
    tutor: { id: 'tA', tutorProfile: { llave: 'ana@nequi' } },
    session: { id: 's1', source: 'Platform' },
    ...overrides,
  });

  it('returns a per-payment breakdown (gross / owed / net / fee)', async () => {
    repo.findPayments.mockResolvedValue({ items: [row()], total: 1 });

    const { items: [item], total } = await service.listPayoutPayments({});

    expect(total).toBe(1);
    expect(item.gross).toBe(100000);
    expect(item.tutorOwed).toBeCloseTo(85000, 2);
    expect(item.calicoNet).toBeCloseTo(11013.5, 2);
    expect(item.wompiFee).toBeCloseTo(3986.5, 2);
    expect(item.llave).toBe('ana@nequi');
    expect(item.paymentType).toBe('wompi');
  });

  it('carries the trace of a transfer already made: account, who recorded it and whether it has a proof', async () => {
    repo.findPayments.mockResolvedValue({
      items: [row({
        tutorPayoutStatus: 'paid',
        tutorPayoutAt: new Date('2026-11-20T15:00:00Z'),
        tutorPayoutNote: 'Semana 47',
        tutorPayoutBy: 'Felipe',
        tutorPayoutAccount: { id: 'acc-1', name: 'Bancolombia' },
        hasPayoutProof: true,
      })],
      total: 1,
    });

    const { items: [item] } = await service.listPayoutPayments({ payout: 'paid' });

    expect(item).toMatchObject({
      tutorPayoutNote: 'Semana 47', tutorPayoutBy: 'Felipe', tutorPayoutAccount: 'Bancolombia', hasPayoutProof: true,
    });
    // The S3 key of the proof never leaves the server in the listing.
    expect(JSON.stringify(item)).not.toContain('finance-proofs');
  });

  it('test_should_not_charge_a_wompi_fee_on_a_manual_payment', async () => {
    repo.findPayments.mockResolvedValue({
      items: [row({ wompiId: null, session: { id: 's1', source: 'ManualAdmin' } })],
      total: 1,
    });

    const { items: [item] } = await service.listPayoutPayments({});

    expect(item.paymentType).toBe('manual');
    expect(item.wompiFee).toBe(0);
    expect(item.calicoNet).toBe(15000);
    expect(item.tutorOwed).toBe(85000);
  });

  it('test_should_label_a_courtesy_booking_and_still_owe_the_tutor', async () => {
    repo.findPayments.mockResolvedValue({
      items: [row({ amount: 0, originalAmount: 50000, discountAmount: 50000, tutorPayoutBase: 50000, tutorPayoutAmount: 42500, wompiId: null })],
      total: 1,
    });

    const { items: [item] } = await service.listPayoutPayments({});

    expect(item.paymentType).toBe('courtesy');
    expect(item.wompiFee).toBe(0);
    expect(item.tutorOwed).toBe(42500);
  });

  it('test_should_say_whether_the_tutor_was_paid', async () => {
    const paidAt = new Date('2026-06-01');
    repo.findPayments.mockResolvedValue({
      items: [row({ tutorPayoutStatus: 'paid', tutorPayoutAt: paidAt, tutorPayoutNote: 'Nequi 123' })],
      total: 1,
    });

    const { items: [item] } = await service.listPayoutPayments({});

    expect(item).toEqual(expect.objectContaining({
      tutorPayoutStatus: 'paid',
      tutorPayoutAt: paidAt,
      tutorPayoutNote: 'Nequi 123',
    }));
  });

  it('forwards listing options to the repository', async () => {
    repo.findPayments.mockResolvedValue({ items: [], total: 0 });
    await service.listPayoutPayments({ payout: 'paid', type: 'manual', limit: 20, offset: 40 });
    expect(repo.findPayments).toHaveBeenCalledWith({ payout: 'paid', type: 'manual', limit: 20, offset: 40 });
  });
});

// ─── markPayoutAsPaid ────────────────────────────────────────────────────

describe('markPayoutAsPaid', () => {
  it('rejects a missing payment id with INVALID_INPUT', async () => {
    await expect(
      service.markPayoutAsPaid({ paymentId: null, adminId: 'admin-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(repo.markPayoutAsPaid).not.toHaveBeenCalled();
  });

  it('throws NOT_FOUND when the repository finds nothing to mark', async () => {
    repo.markPayoutAsPaid.mockResolvedValue(null);

    await expect(
      service.markPayoutAsPaid({ paymentId: 'p1', adminId: 'admin-1' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(invalidateAllMetrics).not.toHaveBeenCalled();
  });

  it('test_should_refuse_a_payment_the_student_has_not_paid', async () => {
    repo.markPayoutAsPaid.mockResolvedValue({ id: 'p1', tutorId: 'tA', amount: 100000, status: 'pending', tutorPayoutStatus: 'pending' });

    await expect(
      service.markPayoutAsPaid({ paymentId: 'p1', adminId: 'admin-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(auditService.logAction).not.toHaveBeenCalled();
    expect(invalidateAllMetrics).not.toHaveBeenCalled();
  });

  it('invalidates metrics and writes an audit entry on success', async () => {
    repo.markPayoutAsPaid.mockResolvedValue({ id: 'p1', tutorId: 'tA', amount: 100000, tutorPayoutStatus: 'paid' });

    const result = await service.markPayoutAsPaid({
      paymentId: 'p1',
      adminId: 'admin-1',
      note: 'pagado por Nequi',
    });

    expect(invalidateAllMetrics).toHaveBeenCalledTimes(1);
    expect(auditService.logAction).toHaveBeenCalledWith(
      expect.objectContaining({
        adminId: 'admin-1',
        action: 'TUTOR_PAYOUT_MARKED',
        targetType: 'Payment',
        targetId: 'p1',
        payload: expect.objectContaining({ tutorId: 'tA', note: 'pagado por Nequi', gross: 100000 }),
      }),
    );
    expect(result).toEqual({ id: 'p1', tutorId: 'tA', amount: 100000, tutorPayoutStatus: 'paid' });
  });
});

// ─── bulkMarkPayoutsAsPaid ───────────────────────────────────────────────

describe('bulkMarkPayoutsAsPaid', () => {
  it('rejects an empty or non-array list with INVALID_INPUT', async () => {
    await expect(
      service.bulkMarkPayoutsAsPaid({ paymentIds: [], adminId: 'admin-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    await expect(
      service.bulkMarkPayoutsAsPaid({ paymentIds: 'p1', adminId: 'admin-1' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });

    expect(repo.markPayoutsAsPaid).not.toHaveBeenCalled();
  });

  it('marks the batch, invalidates metrics and audits the bulk action', async () => {
    repo.markPayoutsAsPaid.mockResolvedValue({ count: 3 });

    const result = await service.bulkMarkPayoutsAsPaid({
      paymentIds: ['p1', 'p2', 'p3'],
      adminId: 'admin-1',
      note: 'lote semanal',
    });

    expect(repo.markPayoutsAsPaid).toHaveBeenCalledWith(
      ['p1', 'p2', 'p3'],
      { adminId: 'admin-1', note: 'lote semanal', ...TRANSFER },
    );
    expect(invalidateAllMetrics).toHaveBeenCalledTimes(1);
    expect(auditService.logAction).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'TUTOR_PAYOUT_BULK',
        payload: expect.objectContaining({ paymentIds: ['p1', 'p2', 'p3'], count: 3 }),
      }),
    );
    expect(result).toEqual({ count: 3 });
  });

  it('records the transfer (account, date, proof) of the whole batch', async () => {
    repo.markPayoutsAsPaid.mockResolvedValue({ count: 1 });
    await service.bulkMarkPayoutsAsPaid({
      paymentIds: ['p1'], adminId: 'admin-1', accountId: 'acc-bank', proofS3Key: TRANSFER.proofS3Key,
    });
    expect(resolveTransfer).toHaveBeenCalledWith({ accountId: 'acc-bank', paidAt: undefined, proofS3Key: TRANSFER.proofS3Key });
  });

  it('does not mark anything when the transfer is invalid (e.g. no proof)', async () => {
    resolveTransfer.mockRejectedValue(Object.assign(new Error('Sube el comprobante'), { code: 'VALIDATION_ERROR' }));
    await expect(service.bulkMarkPayoutsAsPaid({ paymentIds: ['p1'], adminId: 'admin-1' }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(repo.markPayoutsAsPaid).not.toHaveBeenCalled();
  });
});

// ─── getPayoutProofUrl ───────────────────────────────────────────────────

describe('getPayoutProofUrl', () => {
  const s3 = require('@/lib/s3');

  it('signs the proof of the transfer for a short time', async () => {
    repo.findPayoutProofKey.mockResolvedValue('finance-proofs/2026-11/0123456789abcdef01234567.png');
    s3.generateDownloadUrl.mockResolvedValue('https://signed/proof');

    expect(await service.getPayoutProofUrl('p1')).toBe('https://signed/proof');
    expect(s3.generateDownloadUrl).toHaveBeenCalledWith('finance-proofs/2026-11/0123456789abcdef01234567.png', 300);
  });

  it('answers NOT_FOUND when the payment has no proof or the key is not a finance proof', async () => {
    repo.findPayoutProofKey.mockResolvedValue(null);
    await expect(service.getPayoutProofUrl('p1')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    repo.findPayoutProofKey.mockResolvedValue('session-attachments/otro.pdf');
    await expect(service.getPayoutProofUrl('p1')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(s3.generateDownloadUrl).not.toHaveBeenCalled();
  });
});
