"use client";

import { useEffect, useRef, useState } from 'react';
import { PackageService } from '../../../services/core/PackageService';
import { PaymentService, PENDING_CONFIRM_POLLING } from '../../../services/core/PaymentService';
import { createWompiWidget, loadWompiScript, openWompiCheckout, waitForWompi } from '../../../services/utils/wompiCheckout';
import { packageErrorKey } from '../../../components/PackageOffer/packageFormat';
import routes from '../../../../routes';

/**
 * Paying a package: checkout on the server → Wompi widget → confirm-payment,
 * which creates the package. Phases:
 *   idle · working (preparing) · paying (widget open) · confirming ·
 *   stuck (paid or in process at the bank, package not confirmed yet) · done
 *
 * Once Wompi answers APPROVED or PENDING it never goes back to `idle`: unlocking
 * the button then is how someone pays twice.
 */
export function usePackagePurchase() {
  const [state, setState] = useState({ phase: 'idle' });
  const mounted = useRef(true);
  const update = (next) => { if (mounted.current) setState(next); };

  useEffect(() => {
    mounted.current = true;
    loadWompiScript();
    return () => { mounted.current = false; };
  }, []);

  const confirm = async (transaction, reference) => {
    const pending = transaction.status === 'PENDING';
    // At the bank it can take minutes: say so now instead of after polling.
    update(pending ? { phase: 'stuck', reference, pending } : { phase: 'confirming' });
    try {
      const result = await PaymentService.confirmWompiPayment(
        { reference, transactionId: transaction.id },
        ...(pending ? [PENDING_CONFIRM_POLLING] : []),
      );
      if (!result?.package) throw new Error('confirm-payment answered without a package');
      update({ phase: 'done', package: result.package });
    } catch (err) {
      console.error('[usePackagePurchase] Payment not confirmed yet:', err);
      update({ phase: 'stuck', reference, pending: pending || err?.code === 'PAYMENT_PENDING' });
    }
  };

  const onResult = (result, reference) => {
    const transaction = result?.transaction;
    if (!transaction) return update({ phase: 'idle', errorKey: 'packages.buy.closedPayment' });
    if (['APPROVED', 'PENDING'].includes(transaction.status)) return confirm(transaction, reference);
    return update({ phase: 'idle', errorKey: `packages.buy.${transaction.status === 'DECLINED' ? 'declined' : 'paymentError'}` });
  };

  /** `amount` is the total on screen: if the server charges another one, stop and say it. */
  const pay = async ({ tutorId, courseId, hours, amount }) => {
    update({ phase: 'working' });
    const res = await PackageService.startPurchase({ tutorId, courseId, hours });
    if (!res.success) return update({ phase: 'idle', errorKey: packageErrorKey(res.code) });
    if (res.checkout.purchase.amount !== amount) return update({ phase: 'idle', errorKey: packageErrorKey('PRICE_CHANGED') });
    try {
      if (!(await waitForWompi())) throw new Error('Wompi widget.js did not load');
      const widget = createWompiWidget({ ...res.checkout, returnTo: routes.TUTOR_DETAIL(tutorId, { courseId }) });
      update({ phase: 'paying' });
      return openWompiCheckout(widget, (result) => onResult(result, res.checkout.reference));
    } catch (err) {
      console.error('[usePackagePurchase] Could not open Wompi:', err);
      return update({ phase: 'idle', errorKey: 'packages.buy.paymentError' });
    }
  };

  return { ...state, pay };
}
