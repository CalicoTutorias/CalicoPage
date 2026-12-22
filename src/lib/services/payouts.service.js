/**
 * Payouts Service
 * Business logic for the manual tutor-payout flow:
 *   - Listing what we owe (per tutor, per payment).
 *   - Marking payouts as completed once the manual transfer is done.
 *   - All mutations write to admin_audit_log.
 */

import * as repo from '../repositories/payouts.repository';
import * as auditService from './admin-audit.service';
import { eventTutorBalances, invalidateAllMetrics } from './admin-metrics.service';
import { resolveTransfer } from './finance-transfer.service';
import { listPendingPenalties, settlePenalties } from './no-show-penalty.service';
import * as s3 from '../s3';
import { isFinanceProofKey } from '@/shared/finance/finance-proof';
import { tutorOwedFor, aggregateFinancialsFromTotals, paymentBreakdown } from '@/shared/payments/fees';
import { packageWompiFee } from '@/shared/payments/prepaid-package';
import { paymentTypeOf } from '../payments/payment-type';

const { ADMIN_ACTIONS } = auditService;
const PAYOUT_PROOF_URL_EXPIRY = 5 * 60; // seconds, like the ledger's proofs

class DomainError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

// ─── Listing ────────────────────────────────────────────────────────────

/**
 * Aggregated weekly digest. For each tutor with pending payouts:
 *   - sum of what we owe: the tutor's share stored on each payment
 *     (`tutorOwedFor()`, fixed on the payment when it was created from the
 *     payout BASE), never of the charged amount, so a coupon Calico absorbed never
 *     shrinks the tutor's transfer
 *   - count of payments / sessions
 *   - their llave (or null if missing — UI flags this)
 *   - the list of payment IDs to mark as paid
 *
 * Sorted by amount owed DESC so the largest-pending tutors appear first.
 */
export async function listPendingPayoutsByTutor() {
  // A tutor who did not show up pays 30 % on their next session: charged here,
  // before anyone sees (and transfers) the amount.
  await settlePenalties();
  const [groups, awaiting, pendingPenalties] = await Promise.all([
    repo.aggregatePendingByTutor(),
    repo.findManualAwaitingProof(),
    listPendingPenalties(),
  ]);

  const enriched = groups.map((g) => {
    const tutorBase = g.totalTutorBase ?? g.totalGross;
    const owed = g.totalTutorOwed;
    return {
      tutor: g.tutor,
      llave: g.tutor.tutorProfile?.llave ?? null,
      totalGross:     Number(g.totalGross.toFixed(2)),
      totalListGross: Number((g.totalListGross ?? g.totalGross).toFixed(2)),
      totalDiscount:  Number((g.totalDiscount ?? 0).toFixed(2)),
      totalTutorBase: Number(tutorBase.toFixed(2)),
      tutorOwed:      Number(owed.toFixed(2)),
      paymentsCount:  g.paymentsCount,
      typeCounts:     g.typeCounts,
      sessions:       g.sessions,
      paymentIds:     g.paymentIds,
    };
  });

  enriched.sort((a, b) => b.tutorOwed - a.tutorOwed);

  // Headline numbers across all pending payouts — useful for the page banner.
  // The Wompi fee is linear in (gross, count), so the group totals give the
  // exact figures without fabricating per-payment amounts. Only real Wompi
  // charges pay it: manual sessions and courtesy bookings never reached the
  // gateway, the same rule as the Dashboard.
  const sumBy = (pick) => groups.reduce((s, g) => s + pick(g), 0);
  const paymentsCount = sumBy((g) => g.paymentsCount);
  const totals = aggregateFinancialsFromTotals({
    gross:      sumBy((g) => g.totalGross),
    count:      paymentsCount,
    tutorBase:  sumBy((g) => g.totalTutorBase ?? g.totalGross),
    tutorOwed:  sumBy((g) => g.totalTutorOwed),
    listGross:  sumBy((g) => g.totalListGross ?? g.totalGross),
    wompiGross: sumBy((g) => g.wompiGross),
    wompiCount: sumBy((g) => g.wompiCount),
  });

  return {
    groups: enriched,
    awaitingProof: awaiting.map(toAwaitingProofRow),
    pendingPenalties,
    totals: {
      gross:          totals.gross,
      listGross:      totals.listGross,
      discount:       totals.discountTotal,
      discountCalico: totals.discountCalico,
      discountShared: totals.discountShared,
      tutorOwed:      totals.tutorPayout,
      calicoNet:      totals.calicoNet,
      wompiFee:       totals.wompiFeeTotal,
      tutorsCount:    enriched.length,
      paymentsCount,
    },
  };
}

/**
 * A manual session the student paid outside Calico without a proof uploaded
 * yet. `tutorOwed` is what the tutor will be owed once the proof is in; it is
 * not part of the totals until then.
 */
function toAwaitingProofRow(p) {
  return {
    paymentId: p.id,
    sessionId: p.session.id,
    startTimestamp: p.session.startTimestamp,
    course: p.session.course,
    tutor: p.tutor,
    gross: Number(p.amount),
    tutorOwed: Number(tutorOwedFor(p).toFixed(2)),
  };
}

/**
 * One page of payments, one row each: what the tutor is owed, how the student
 * paid and whether the tutor was already paid. See repo.findPayments for filters.
 */
export async function listPayoutPayments(opts) {
  await settlePenalties();
  const { items, total } = await repo.findPayments(opts);
  return {
    total,
    items: items.map((p) => {
      const b = paymentBreakdown({ ...p, viaWompi: Boolean(p.wompiId), wompiFee: packageWompiFee(p) });
      return {
        id:                p.id,
        gross:             b.amount,
        originalAmount:    b.originalAmount,
        discountAmount:    b.discountAmount,
        tutorPayoutBase:   b.tutorPayoutBase,
        discountAbsorber:  b.discountAbsorber,
        tutorOwed:         b.tutorOwed,
        calicoNet:         b.calicoNet,
        wompiFee:          b.wompiFee,
        // What a no-show penalty took off the tutor here (null without one).
        penaltyAmount:     p.noShowPenalty ? Number(p.noShowPenalty.penaltyAmount) : null,
        createdAt:         p.createdAt,
        paymentType:       paymentTypeOf(p),
        tutorPayoutStatus: p.tutorPayoutStatus,
        tutorPayoutAt:     p.tutorPayoutAt,
        tutorPayoutNote:   p.tutorPayoutNote,
        // Who recorded the transfer, from which account and whether its
        // proof can be opened (GET /api/admin/payouts/:id/proof).
        tutorPayoutBy:      p.tutorPayoutBy ?? null,
        tutorPayoutAccount: p.tutorPayoutAccount?.name ?? null,
        hasPayoutProof:     Boolean(p.hasPayoutProof),
        tutor:             p.tutor,
        llave:             p.tutor.tutorProfile?.llave ?? null,
        session:           p.session,
      };
    }),
  };
}

/** Short-lived URL of the proof of a payment's transfer to the tutor. */
export async function getPayoutProofUrl(paymentId) {
  const key = await repo.findPayoutProofKey(paymentId);
  // Same rule as the ledger's proofs (finance-ledger.service getProofUrl,
  // not imported: that service already imports this one).
  if (!key || !isFinanceProofKey(key)) throw new DomainError('Este pago no tiene comprobante', 'NOT_FOUND');
  return s3.generateDownloadUrl(key, PAYOUT_PROOF_URL_EXPIRY);
}

// ─── Mutations ──────────────────────────────────────────────────────────

/**
 * Mark a single payment as paid out. Idempotent (re-marking a paid one is
 * a no-op except for the audit entry).
 *
 * @throws DomainError NOT_FOUND | INVALID_INPUT (the student has not paid it, or
 *   an open no-show report froze it)
 */
export async function markPayoutAsPaid({ paymentId, adminId, note, accountId, paidAt, proofS3Key, request }) {
  if (!paymentId) throw new DomainError('Missing payment id', 'INVALID_INPUT');

  // Account, date and proof of the transfer (the ledger needs them).
  const transfer = await resolveTransfer({ accountId, paidAt, proofS3Key });
  const updated = await repo.markPayoutAsPaid(paymentId, { adminId, note, ...transfer });
  if (!updated) throw new DomainError('Payment not found', 'NOT_FOUND');
  if (updated.tutorPayoutStatus !== 'paid') {
    throw new DomainError(
      updated.status === 'paid'
        ? 'Esta tutoría tiene un reporte de inasistencia sin decidir.'
        : 'El estudiante todavía no ha pagado esta tutoría.',
      'INVALID_INPUT',
    );
  }

  invalidateAllMetrics();

  await auditService.logAction({
    adminId,
    action: 'TUTOR_PAYOUT_MARKED',
    targetType: 'Payment',
    targetId: paymentId,
    payload: {
      tutorId: updated.tutorId,
      note: note ?? null,
      accountId: transfer.accountId,
      paidAt: transfer.paidAt,
      gross: Number(updated.amount),
      // What was actually transferred (the share stored on the payment), so
      // the audit row is reproducible even if the fee model changes later.
      tutorOwed: Number(tutorOwedFor(updated).toFixed(2)),
    },
    request,
  });

  return updated;
}

/**
 * Bulk-mark a tutor's whole weekly batch in one go. Validates that every id
 * exists and is still pending; partial bulk failures roll back the whole
 * thing inside a transaction.
 */
export async function bulkMarkPayoutsAsPaid({ paymentIds, adminId, note, accountId, paidAt, proofS3Key, request }) {
  if (!Array.isArray(paymentIds) || paymentIds.length === 0) {
    throw new DomainError('Selecciona al menos un pago.', 'INVALID_INPUT');
  }

  // One transfer for the whole batch: one account, one date, one proof.
  const transfer = await resolveTransfer({ accountId, paidAt, proofS3Key });
  const result = await repo.markPayoutsAsPaid(paymentIds, { adminId, note, ...transfer });

  invalidateAllMetrics();

  await auditService.logAction({
    adminId,
    action: 'TUTOR_PAYOUT_BULK',
    targetType: 'Payment',
    targetId: null,
    payload: {
      paymentIds, count: result.count, note: note ?? null, accountId: transfer.accountId, paidAt: transfer.paidAt,
    },
    request,
  });

  return result;
}

/**
 * Repasos whose tutors still have money to receive (held, met the minimum,
 * paid under the current rule), oldest first, with each tutor's llave and
 * what is left to transfer. Repasos held under the old rule were already
 * paid and never show up here.
 */
export async function listEventPayouts() {
  const { items, totalOwed } = await eventTutorBalances();
  return {
    totalOwed,
    events: items.map((e) => ({
      id: e.id,
      title: e.title,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      course: e.course,
      confirmed: e.confirmed,
      collected: e.collected,
      netCollected: e.netCollected,
      tutorPayout: e.tutorPayout,
      tutorPaid: e.tutorPaid,
      tutorRemaining: e.tutorRemaining,
      tutors: e.tutors,
    })),
  };
}
