"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CreditCard, TicketPercent, X } from 'lucide-react';
import { PaymentService, PENDING_CONFIRM_POLLING } from '../../services/core/PaymentService';
import { CouponService } from '../../services/core/CouponService';
import { PackageService } from '../../services/core/PackageService';
import { useFileUpload } from '../../hooks/useFileUpload';
import { useI18n } from '../../../lib/i18n';
import FileUploader from '../../components/FileUploader/FileUploader';
import { loadWompiScript, openWompiCheckout, createWompiWidget } from '../../services/utils/wompiCheckout';
import { SUPPORT_CONFIG, buildWhatsAppLink } from '../../components/SupportFAB/supportConfig';
import { Button } from '@/components/ui/button';
import { WELCOME_COUPON_CODE } from '@/shared/payments/coupon-math';
import { FaWhatsapp } from 'react-icons/fa';
import routes from '../../../routes';
import GroupBookingSection from './GroupBookingSection';
import PackageHoursBox from './PackageHoursBox';
import { packageErrorKey } from '../../components/PackageOffer/packageFormat';
import { minutesBetween } from '@/shared/sessions/session-duration';
import { cleanInviteEmails } from '@/shared/sessions/group-session';

/** Slot refusals create-intent answers (409) before any charge — mirrors BOOKING_REFUSAL_CODES on the server. */
const SLOT_REFUSAL_CODES = new Set([
    'SESSION_CONFLICT', 'OUTSIDE_AVAILABILITY', 'MAX_SESSIONS_REACHED',
    'INVALID_TIMES', 'INVALID_DURATION', 'TUTOR_NOT_APPROVED', 'COURSE_NOT_OFFERED',
]);

const TOPICS_MAX_LENGTH = 2000;
const COUPON_MAX_LENGTH = 24;

/** Server rejection codes → i18n keys shown under the coupon field. */
const COUPON_REASON_KEYS = {
    COUPON_INVALID: 'booking.coupon.reasons.COUPON_INVALID',
    COUPON_NOT_STARTED: 'booking.coupon.reasons.COUPON_NOT_STARTED',
    COUPON_EXPIRED: 'booking.coupon.reasons.COUPON_EXPIRED',
    COUPON_EXHAUSTED: 'booking.coupon.reasons.COUPON_EXHAUSTED',
    COUPON_USER_LIMIT: 'booking.coupon.reasons.COUPON_USER_LIMIT',
    COUPON_FIRST_SESSION_ONLY: 'booking.coupon.reasons.COUPON_FIRST_SESSION_ONLY',
    COUPON_NOT_APPLICABLE: 'booking.coupon.reasons.COUPON_NOT_APPLICABLE',
    RATE_LIMITED: 'booking.coupon.reasons.RATE_LIMITED',
};
const COUPON_IDLE = { status: 'idle', reason: null, applied: null };

/** Refusals of a group booking (create-intent, before any charge) → i18n keys. */
const GROUP_ERROR_KEYS = {
    GROUP_SIZE_NOT_ALLOWED: 'booking.group.errors.GROUP_SIZE_NOT_ALLOWED',
    GROUP_SIZE_INVALID: 'booking.group.errors.GROUP_SIZE_NOT_ALLOWED',
    INVITE_INVALID_EMAIL: 'booking.group.errors.INVITE_INVALID_EMAIL',
    INVITE_DUPLICATE: 'booking.group.errors.INVITE_DUPLICATE',
    INVITE_SELF: 'booking.group.errors.INVITE_SELF',
    INVITE_TOO_MANY: 'booking.group.errors.INVITE_TOO_MANY',
};

/**
 * Right column on desktop, bottom stack on mobile. Owns all transactional
 * state: topics text, file uploads, Wompi widget invocation, server-side
 * payment confirmation.
 *
 * Validation rules:
 *   - "Pagar" is disabled until topics is non-empty (required field).
 *   - Files upload as soon as they're added (see the auto-upload effect
 *     below); "Pagar" stays disabled/busy while any upload is in flight and
 *     blocked outright if one errored, so a failed upload is always resolved
 *     (removed or retried) before payment — never silently dropped.
 *   - When topics is filled but no files attached, clicking "Pagar" first
 *     opens a soft confirmation asking if they want to attach material.
 *
 * Group booking: `groupSize` (people, counting the student) lives in the page
 * because the summary card prices it too; the guests' emails live here. The
 * server computes the surcharge and validates both again before charging.
 *
 * `hoursPackage`: the student's prepaid package that can take this session.
 * While `usesPackage`, the CTA books on its hours: no Wompi, coupon or group.
 */
export default function BookingForm({
    session,
    onSuccess,
    onCouponChange,
    onPriceChanged,
    groupSize = 1,
    maxGroupSize = 1,
    onGroupSizeChange,
    hoursPackage = null,
    usesPackage = false,
    onTogglePackage,
}) {
    const { t, formatCurrency } = useI18n();
    const [topicsToReview, setTopicsToReview] = useState('');
    const [error, setError] = useState('');
    const [isPaymentInitiated, setIsPaymentInitiated] = useState(false);
    const [paymentApprovedMsg, setPaymentApprovedMsg] = useState('');
    // Wompi approved the charge but the server could not register the session
    // (Wompi API down, slot refused, server error…). Whatever the cause, the
    // student is told the same thing: "we received your payment, write to us
    // on WhatsApp with this reference" — never the technical error. The form
    // stays locked: unlocking here is how a student ends up paying twice.
    // { reference, transactionId, pending } — `pending`: the bank has not
    // settled the charge yet (PSE / Nequi), shown as "in progress".
    const [unregisteredPayment, setUnregisteredPayment] = useState(null);
    const [showNoFilesConfirm, setShowNoFilesConfirm] = useState(false);
    // Coupon: the client only ever sends the CODE. The preview (pricing) comes
    // from the server and is re-validated + signed again at create-intent.
    const [couponInput, setCouponInput] = useState('');
    const [coupon, setCoupon] = useState(COUPON_IDLE);
    // First-session coupon, only when the server says this student can use it.
    const [welcomeCoupon, setWelcomeCoupon] = useState(null);
    // Guests of a group booking, one input per extra seat (may stay empty:
    // they can be invited later from the session).
    const [inviteEmails, setInviteEmails] = useState([]);

    const fileUpload = useFileUpload({ subject: session?.course });

    // Load Wompi widget script once on mount.
    useEffect(() => {
        loadWompiScript();
    }, []);

    const { tutorId, courseId, scheduledDateTime, endDateTime } = session;
    useEffect(() => {
        let cancelled = false;
        CouponService.validateForBooking({
            code: WELCOME_COUPON_CODE, tutorId, courseId, startTimestamp: scheduledDateTime, endTimestamp: endDateTime,
        })
            .then((res) => { if (!cancelled) setWelcomeCoupon(res?.valid ? res.coupon : null); })
            .catch(() => {}); // Only an offer: the code can still be typed.
        return () => { cancelled = true; };
    }, [tutorId, courseId, scheduledDateTime, endDateTime]);

    const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

    const trimmedTopics = topicsToReview.trim();
    const hasFiles = fileUpload.files.length > 0;
    const hasFileErrors = fileUpload.files.some((f) => f.status === 'error');
    // Includes 'pending' (not just 'uploading') so the CTA stays blocked during
    // the brief window between a file landing in the queue and the auto-upload
    // effect below picking it up — otherwise payment could start with a file
    // that never actually got sent to S3.
    const hasUnsettledFiles = fileUpload.files.some(
        (f) => f.status === 'pending' || f.status === 'uploading',
    );
    const emailOk = isValidEmail(session.studentEmail);
    const inviteCheck = useMemo(
        () => cleanInviteEmails(inviteEmails.slice(0, Math.max(0, groupSize - 1)), {
            maxGuests: groupSize - 1,
            exclude: [session.studentEmail],
        }),
        [inviteEmails, groupSize, session.studentEmail],
    );
    const inviteErrorText = inviteCheck.error ? t(GROUP_ERROR_KEYS[inviteCheck.error]) : '';
    const isFormValid = trimmedTopics.length > 0 && emailOk && !inviteCheck.error;
    const isCTABusy = isPaymentInitiated || hasUnsettledFiles;
    const isCTADisabled = isCTABusy || !isFormValid || hasFileErrors;

    // A 100 % coupon leaves nothing to pay: the CTA books directly (no widget).
    const isFreeBooking = coupon.status === 'applied' && Number(coupon.applied?.pricing?.amount) === 0;

    const ctaLabel = useMemo(() => {
        if (unregisteredPayment) return t(unregisteredPayment.pending ? 'booking.payment.pendingCta' : 'booking.payment.lockedCta');
        if (isPaymentInitiated) return 'Procesando…';
        if (hasUnsettledFiles) return 'Subiendo archivos…';
        if (usesPackage) return t('packages.booking.cta');
        if (isFreeBooking) return t('booking.payment.freeCta');
        return 'Pagar con Wompi';
    }, [isPaymentInitiated, hasUnsettledFiles, unregisteredPayment, usesPackage, isFreeBooking, t]);

    const supportWhatsAppHref = unregisteredPayment
        ? buildWhatsAppLink(
            SUPPORT_CONFIG.contact.whatsappNumber,
            t('booking.payment.whatsappPrefill', { reference: unregisteredPayment.reference }),
        )
        : '';

    const couponReasonText = coupon.reason
        ? t(COUPON_REASON_KEYS[coupon.reason] || 'booking.coupon.reasons.GENERIC')
        : '';

    // `size`: the group the preview is priced for (the coupon discounts the
    // base price; the surcharge of the extra people is added untouched).
    const applyCoupon = async (codeOverride, size = groupSize) => {
        const code = (typeof codeOverride === 'string' ? codeOverride : couponInput).trim();
        if (!code || coupon.status === 'checking') return;
        setCoupon({ status: 'checking', reason: null, applied: null });
        const res = await CouponService.validateForBooking({
            code,
            tutorId: session.tutorId,
            courseId: session.courseId,
            startTimestamp: session.scheduledDateTime,
            endTimestamp: session.endDateTime,
            groupSize: size,
        });
        if (res.ok && res.valid) {
            const applied = { code: res.coupon.code, pricing: res.pricing };
            setCoupon({ status: 'applied', reason: null, applied });
            onCouponChange?.(applied);
        } else {
            setCoupon({ status: 'error', reason: res.reason || 'GENERIC', applied: null });
            onCouponChange?.(null);
        }
    };

    const removeCoupon = () => {
        setCouponInput('');
        setCoupon(COUPON_IDLE);
        onCouponChange?.(null);
    };

    // The coupon preview was priced for a group size: when the size changes,
    // ask the server again so "Antes · Ahora" never shows a stale total.
    const changeGroupSize = (size) => {
        onGroupSizeChange?.(size);
        if (coupon.status === 'applied') applyCoupon(coupon.applied.code, size);
    };

    // Upload files to S3 as soon as they're added to the queue, instead of
    // deferring it to the "Pagar" click. This way upload errors surface (and
    // can be retried or removed) before the user ever reaches payment.
    useEffect(() => {
        if (fileUpload.files.some((f) => f.status === 'pending')) {
            fileUpload.uploadFiles();
        }
    }, [fileUpload.files, fileUpload.uploadFiles]);

    /** Click handler on the main CTA: enforces validation, then either opens
     *  the no-files dialog or proceeds straight to payment. */
    const handleCTAClick = () => {
        if (!trimmedTopics) {
            setError('Cuéntanos qué temas quieres repasar antes de continuar.');
            document.getElementById('topics-field')?.focus();
            return;
        }
        if (!emailOk) {
            setError('No tenemos un email válido en tu cuenta. Actualízalo desde tu perfil.');
            return;
        }
        if (inviteCheck.error) {
            setError(inviteErrorText);
            return;
        }
        setError('');
        if (!hasFiles) {
            setShowNoFilesConfirm(true);
            return;
        }
        proceedToPayment();
    };

    const focusUploader = () => {
        setShowNoFilesConfirm(false);
        const node = document.getElementById('file-uploader-section');
        if (node) {
            node.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    };

    const proceedToPayment = async () => {
        setShowNoFilesConfirm(false);
        setError('');
        setIsPaymentInitiated(true);

        try {
            if (!session?.tutorId || !session?.studentId) {
                setError('Faltan datos de la sesión. Recarga la página e intenta nuevamente.');
                setIsPaymentInitiated(false);
                return;
            }
            if (!session.courseId) {
                setError('No se pudo determinar el curso. Vuelve a buscar e intenta de nuevo.');
                setIsPaymentInitiated(false);
                return;
            }

            const startTime = new Date(session.scheduledDateTime);
            const endTime = new Date(session.endDateTime);
            const durationMinutes = Math.round((endTime - startTime) / (1000 * 60));
            if (!Number.isFinite(durationMinutes) || durationMinutes <= 0) {
                setError('La duración de la sesión no es válida.');
                setIsPaymentInitiated(false);
                return;
            }

            if (usesPackage) {
                const res = await PackageService.bookSession(hoursPackage.id, {
                    startTimestamp: startTime.toISOString(),
                    endTimestamp: endTime.toISOString(),
                    topicsToReview: trimmedTopics,
                    attachments: fileUpload.uploadedFiles,
                });
                if (res.success) {
                    onSuccess({ transaction: null, reference: null, session: res.session });
                    return; // booked: the form stays locked
                }
                setError(SLOT_REFUSAL_CODES.has(res.code)
                    ? t(res.code === 'SESSION_CONFLICT' ? 'booking.slotGone.message' : 'booking.slotGone.unbookable')
                    : t(packageErrorKey(res.code)));
                setIsPaymentInitiated(false);
                return;
            }

            const amountInCents = (session.price || 25000) * 100;
            // Files are uploaded as soon as they're added (see the effect above),
            // and the CTA is disabled while any upload is in flight or errored —
            // so by the time we get here, fileUpload.uploadedFiles already holds
            // the final, settled list. No stale-closure risk: nothing is still
            // uploading at click time.
            const successAttachments = fileUpload.uploadedFiles;

            const paymentInitData = {
                tutorId: session.tutorId,
                studentId: session.studentId,
                courseId: session.courseId,
                amount: amountInCents,
                durationMinutes,
                startTimestamp: startTime.toISOString(),
                endTimestamp: endTime.toISOString(),
                topicsToReview: trimmedTopics,
                attachments: successAttachments,
                // Only the code travels; the server recomputes the discount,
                // reserves the use and signs the final amount.
                couponCode: coupon.applied?.code,
                // Group booking: the server prices the extra seats and invites
                // these guests once the payment is confirmed.
                groupSize,
                inviteEmails: inviteCheck.emails,
            };

            const response = await PaymentService.createWompiPayment(paymentInitData);
            const wompiData = response.data || response;

            // 100 % coupon: the server already booked the session, nothing to
            // charge — no widget. The form stays locked like after a payment.
            if (wompiData.free) {
                setPaymentApprovedMsg(t('booking.payment.freeBooked'));
                onSuccess({ transaction: null, reference: wompiData.reference, session: wompiData.session });
                return;
            }

            const reference = wompiData.reference;
            const publicKey = wompiData.public_key || wompiData.publicKey;
            const signatureIntegrity = wompiData.signature;
            // The amount the widget charges MUST be the server's authoritative
            // amount — the integrity signature was computed for it. Using the
            // locally-estimated amount would make Wompi reject the transaction
            // (signature mismatch). The server prices the booking from the
            // tutor's price × duration and ignores any client-sent amount.
            const serverAmountInCents = wompiData.amountInCents;

            if (!reference || !publicKey || !signatureIntegrity || !serverAmountInCents) {
                throw new Error('El servidor no retornó los datos de pago correctamente.');
            }

            // The tutor changed their price since this page loaded: never open
            // the payment for an amount the student has not seen.
            const shownTotal = coupon.applied?.pricing?.amount ?? session.totalPrice;
            if (shownTotal && serverAmountInCents !== shownTotal * 100) {
                setError(t('booking.payment.priceChanged'));
                setIsPaymentInitiated(false);
                onPriceChanged?.();
                if (coupon.applied) applyCoupon(coupon.applied.code);
                return;
            }

            const fullName = (session.studentName || 'Estudiante').toString().trim();
            let phoneNumber = (session.studentPhone || '3000000000').toString().trim().replace(/\D/g, '');
            if (!phoneNumber) phoneNumber = '3000000000';
            const legalId = String(session.studentId || '123456789').trim();

            const checkout = createWompiWidget({
                amountInCents: serverAmountInCents,
                reference,
                publicKey,
                signature: signatureIntegrity,
                customer: { email: session.studentEmail, fullName, phoneNumber, legalId },
                returnTo: routes.HISTORY,
            });

            openWompiCheckout(checkout, (result) => {
                if (!result) {
                    // The widget was closed without a transaction result (Wompi's
                    // WidgetCheckout has no onClose callback — see openWompiCheckout).
                    // Unlock the form so the user can edit and retry.
                    setError('Cerraste la ventana de pago antes de terminar. Puedes intentarlo de nuevo cuando quieras.');
                    setIsPaymentInitiated(false);
                    return;
                }
                const transaction = result.transaction;
                if (transaction.status === 'APPROVED') {
                    setPaymentApprovedMsg('Pago exitoso');
                    confirmPaymentAndCreateSession(transaction, reference, wompiData);
                } else if (transaction.status === 'DECLINED') {
                    setError('Pago rechazado (fondos insuficientes u otro motivo).');
                    setIsPaymentInitiated(false);
                } else if (transaction.status === 'PENDING') {
                    // PSE / Nequi / transfer: the bank may still take the money.
                    // This used to say "error, try again" and unlock the form —
                    // the 2026-10-22 charge was approved minutes later and never
                    // booked. Show "in progress", keep the form locked and poll.
                    setUnregisteredPayment({ reference, transactionId: transaction.id, pending: true });
                    confirmPaymentAndCreateSession(transaction, reference, wompiData, PENDING_CONFIRM_POLLING);
                } else {
                    // ERROR or any other/unexpected status.
                    setError('Error procesando el pago, intenta nuevamente.');
                    setIsPaymentInitiated(false);
                }
            });
        } catch (err) {
            console.error('[BookingForm] Error iniciando pago:', err);
            if (typeof err?.code === 'string' && err.code.startsWith('COUPON_')) {
                // The coupon stopped being valid between the preview and the
                // hold (e.g. someone took the last slot). Drop it and explain.
                setError(t(COUPON_REASON_KEYS[err.code] || 'booking.coupon.reasons.GENERIC'));
                removeCoupon();
            } else if (GROUP_ERROR_KEYS[err?.code]) {
                // Refused before charging: more people than the tutor accepts
                // (they may have lowered it meanwhile) or a guest email problem.
                setError(t(GROUP_ERROR_KEYS[err.code]));
            } else if (SLOT_REFUSAL_CODES.has(err?.code)) {
                // create-intent refused the slot BEFORE charging (or a free
                // 100 % coupon booking was refused): nothing was paid.
                setError(t(err.code === 'SESSION_CONFLICT' ? 'booking.slotGone.message' : 'booking.slotGone.unbookable'));
            } else if (err?.code === 'ATTACHMENT_INVALID') {
                setError(t('booking.payment.attachmentInvalid'));
            } else if (isFreeBooking) {
                setError(t('booking.payment.freeError'));
            } else {
                setError('Error al iniciar el pago con Wompi. Intenta nuevamente.');
            }
            setIsPaymentInitiated(false);
        }
    };

    const confirmPaymentAndCreateSession = async (transaction, reference, wompiData, pendingPolling = null) => {
        const paymentReference = wompiData.reference || reference;
        try {
            // The server re-fetches the transaction from Wompi; it retries a
            // few times by itself when Wompi is unreachable (503, retryable).
            const result = await PaymentService.confirmWompiPayment(
                { reference: paymentReference, transactionId: transaction.id },
                ...(pendingPolling ? [pendingPolling] : []),
            );
            onSuccess({
                transaction,
                reference: paymentReference,
                session: result?.session || result,
            });
        } catch (err) {
            // The charge was approved (or is pending at the bank); only the
            // registration did not complete (provider down → already retried,
            // slot refused, server error, bank still settling…). The technical
            // reason goes to the console and to Sentry on the server; the
            // student only gets "we received your payment / it is in progress,
            // write to us", and the form stays locked so they cannot pay twice.
            console.error('[BookingForm] Error confirmando pago:', err);
            setPaymentApprovedMsg('');
            setError('');
            setUnregisteredPayment({
                reference: paymentReference,
                transactionId: transaction.id,
                pending: Boolean(pendingPolling) || err?.code === 'PAYMENT_PENDING',
            });
        }
    };

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-6">
            {/* Email para Google Meet — read only (comes from auth context) */}
            <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-1">Email para Google Meet</h3>
                <p className="text-xs text-gray-500 mb-2">El link de la sesión llegará a este correo</p>
                <input
                    type="email"
                    value={session.studentEmail}
                    readOnly
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-200 rounded-lg text-gray-700 cursor-not-allowed text-sm"
                />
            </div>

            {/* Topics — required */}
            <div>
                <label htmlFor="topics-field" className="block text-sm font-semibold text-gray-900 mb-1">
                    ¿Qué temas quieres repasar? <span className="text-red-500">*</span>
                </label>
                <p className="text-xs text-gray-500 mb-2">
                    Cuéntale al tutor en qué necesitas ayuda. Mientras más específico, mejor podrá prepararse.
                </p>
                <textarea
                    id="topics-field"
                    value={topicsToReview}
                    onChange={(e) => {
                        if (e.target.value.length <= TOPICS_MAX_LENGTH) {
                            setTopicsToReview(e.target.value);
                            if (e.target.value.trim() && error) setError('');
                        }
                    }}
                    placeholder="Ej: Necesito ayuda con las integrales definidas del capítulo 5 y el taller adjunto sobre series de Taylor..."
                    rows={5}
                    disabled={isPaymentInitiated}
                    className="w-full px-4 py-3 bg-white border border-gray-200 rounded-lg text-gray-900 placeholder:text-gray-400 text-sm resize-y focus:outline-none focus:ring-2 focus:ring-[#FF8C00]/30 focus:border-[color:var(--calico-orange)] disabled:opacity-50 disabled:cursor-not-allowed"
                />
                <p
                    className={`text-xs mt-1 text-right ${
                        topicsToReview.length > TOPICS_MAX_LENGTH * 0.9 ? 'text-[var(--calico-orange-text)]' : 'text-gray-400'
                    }`}
                >
                    {topicsToReview.length}/{TOPICS_MAX_LENGTH}
                </p>
            </div>

            {/* Group — only when the tutor accepts more than one person */}
            {maxGroupSize > 1 && !usesPackage && (
                <GroupBookingSection
                    maxGroupSize={maxGroupSize}
                    surchargePerHour={session.groupSurchargePerHour ?? null}
                    groupSize={groupSize}
                    onGroupSizeChange={changeGroupSize}
                    emails={inviteEmails}
                    onEmailsChange={setInviteEmails}
                    emailError={inviteErrorText}
                    disabled={isPaymentInitiated}
                />
            )}

            {/* Files — optional but encouraged */}
            <div id="file-uploader-section">
                <h3 className="text-sm font-semibold text-gray-900 mb-1">
                    Material de apoyo <span className="text-xs font-normal text-gray-400">(opcional)</span>
                </h3>
                <p className="text-xs text-gray-500 mb-2">
                    Sube talleres, tareas o material que quieras revisar en la tutoría.
                </p>
                <FileUploader
                    fileUpload={fileUpload}
                    maxFiles={5}
                    disabled={isPaymentInitiated}
                    onRetry={fileUpload.retryFile}
                />
            </div>

            {hoursPackage && (
                <PackageHoursBox
                    pkg={hoursPackage}
                    minutes={minutesBetween(session.scheduledDateTime, session.endDateTime)}
                    inUse={usesPackage}
                    onToggle={() => {
                        if (!usesPackage) removeCoupon();
                        onTogglePackage();
                    }}
                    disabled={isPaymentInitiated}
                />
            )}

            {/* Wompi info card */}
            {!usesPackage && (
            <div className="bg-blue-50 border-2 border-blue-200 rounded-lg p-4 space-y-3">
                <h3 className="text-sm font-semibold text-blue-900 flex items-center gap-2">
                    <CreditCard className="w-5 h-5" />
                    Pago Seguro con Wompi
                </h3>

                {/* Coupon */}
                <div>
                    {welcomeCoupon && coupon.status !== 'applied' && (
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-blue-200 rounded-lg px-3 py-2 mb-3">
                            <p className="text-sm text-blue-900 flex items-start gap-1.5 flex-1 min-w-[12rem]">
                                <TicketPercent className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                                <span>
                                    {t('booking.coupon.welcome', {
                                        discount: welcomeCoupon.discountType === 'PERCENT'
                                            ? `${welcomeCoupon.discountValue} %`
                                            : formatCurrency(welcomeCoupon.discountValue),
                                    })}
                                </span>
                            </p>
                            <Button
                                type="button"
                                size="sm"
                                onClick={() => applyCoupon(welcomeCoupon.code)}
                                disabled={isPaymentInitiated || coupon.status === 'checking'}
                            >
                                {t('booking.coupon.welcomeApply')}
                            </Button>
                        </div>
                    )}
                    <label htmlFor="coupon-field" className="block text-xs font-semibold text-blue-900 mb-1">
                        {t('booking.coupon.label')}
                    </label>
                    {coupon.status === 'applied' ? (
                        <div className="flex items-center justify-between gap-2 bg-white border border-blue-200 rounded-lg px-3 py-2">
                            <span className="text-sm font-semibold text-blue-900 flex items-center gap-1.5 font-mono min-w-0">
                                <TicketPercent className="w-4 h-4 shrink-0" />
                                <span className="truncate">{coupon.applied.code}</span>
                            </span>
                            <button
                                type="button"
                                onClick={removeCoupon}
                                disabled={isPaymentInitiated}
                                className="text-xs text-blue-700 hover:underline inline-flex items-center gap-1 disabled:opacity-50 shrink-0"
                            >
                                <X className="w-3.5 h-3.5" />
                                {t('booking.coupon.remove')}
                            </button>
                        </div>
                    ) : (
                        <div className="flex gap-2">
                            <input
                                id="coupon-field"
                                type="text"
                                value={couponInput}
                                maxLength={COUPON_MAX_LENGTH}
                                onChange={(e) => {
                                    setCouponInput(e.target.value.toUpperCase());
                                    if (coupon.status === 'error') setCoupon(COUPON_IDLE);
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                        e.preventDefault();
                                        applyCoupon();
                                    }
                                }}
                                placeholder={t('booking.coupon.placeholder')}
                                disabled={isPaymentInitiated || coupon.status === 'checking'}
                                autoComplete="off"
                                spellCheck={false}
                                className="flex-1 min-w-0 px-3 py-2 bg-white border border-blue-200 rounded-lg text-sm font-mono uppercase tracking-wide focus:outline-none focus:ring-2 focus:ring-[#FF8C00]/30 focus:border-[color:var(--calico-orange)] disabled:opacity-50"
                            />
                            <button
                                type="button"
                                onClick={applyCoupon}
                                disabled={!couponInput.trim() || isPaymentInitiated || coupon.status === 'checking'}
                                className="shrink-0 px-3 py-2 text-sm font-semibold rounded-lg bg-white border border-blue-300 text-blue-800 hover:bg-blue-100 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                {coupon.status === 'checking' ? t('booking.coupon.applying') : t('booking.coupon.apply')}
                            </button>
                        </div>
                    )}
                    {coupon.status === 'error' && (
                        <p className="text-xs text-red-600 mt-1">{couponReasonText}</p>
                    )}
                    {coupon.status === 'applied' && coupon.applied.pricing?.capped && (
                        <p className="text-xs text-blue-700 mt-1">{t('booking.coupon.capped')}</p>
                    )}
                </div>

                {/* Total (server-computed when a coupon is applied) */}
                {coupon.status === 'applied' ? (
                    <div className="text-sm text-blue-800 space-y-0.5">
                        <p className="flex justify-between">
                            <span>{t('booking.coupon.before')}</span>
                            <span className="line-through text-blue-600">
                                {formatCurrency(coupon.applied.pricing.originalAmount)}
                            </span>
                        </p>
                        <p className="flex justify-between">
                            <span>{t('booking.coupon.saves')}</span>
                            <span className="text-emerald-700 font-semibold">
                                −{formatCurrency(coupon.applied.pricing.discountAmount)}
                            </span>
                        </p>
                        <p className="flex justify-between text-base">
                            <span className="font-semibold">{t('booking.coupon.now')}</span>
                            <strong>{formatCurrency(coupon.applied.pricing.amount)}</strong>
                        </p>
                    </div>
                ) : (
                    <div className="text-sm text-blue-800 space-y-0.5">
                        {session.groupSurcharge > 0 && session.price && (
                            <>
                                <p className="flex justify-between">
                                    <span>{t('booking.group.basePrice')}</span>
                                    <span>{formatCurrency(session.price)}</span>
                                </p>
                                <p className="flex justify-between">
                                    <span>{t('booking.group.extraPeople', { count: groupSize - 1 })}</span>
                                    <span>+{formatCurrency(session.groupSurcharge)}</span>
                                </p>
                            </>
                        )}
                        <p>
                            Total:{' '}
                            <strong>
                                {session.totalPrice ? formatCurrency(session.totalPrice) : t('booking.coupon.calculating')}
                            </strong>
                        </p>
                    </div>
                )}
                <p className="text-xs text-blue-700">
                    Aceptamos tarjetas, PSE, Nequi y Bancolombia. El cobro se procesa al confirmar la sesión.
                </p>
            </div>
            )}

            {/* Status messages */}
            {paymentApprovedMsg && (
                <div className="bg-green-50 border border-green-200 rounded-lg p-3">
                    <p className="text-sm text-green-700 font-medium">{paymentApprovedMsg}</p>
                </div>
            )}
            {unregisteredPayment && (
                <div
                    role="status"
                    data-testid="unregistered-payment"
                    className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-3"
                >
                    <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                        <div className="space-y-1">
                            <p className="text-sm text-amber-800 font-medium">
                                {t(unregisteredPayment.pending ? 'booking.payment.pendingTitle' : 'booking.payment.unregisteredTitle')}
                            </p>
                            <p className="text-sm text-amber-800">
                                {t(unregisteredPayment.pending ? 'booking.payment.pendingBody' : 'booking.payment.unregisteredBody')}
                            </p>
                            <p className="text-xs text-amber-700 break-all">
                                {t('booking.payment.reference', { reference: unregisteredPayment.reference })}
                            </p>
                        </div>
                    </div>
                    {supportWhatsAppHref && (
                        <Button asChild variant="success" className="w-full">
                            <a href={supportWhatsAppHref} target="_blank" rel="noopener noreferrer">
                                <FaWhatsapp aria-hidden />
                                {t('booking.payment.whatsappCta', { number: SUPPORT_CONFIG.contact.whatsappLabel })}
                            </a>
                        </Button>
                    )}
                </div>
            )}
            {error && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
                    <p className="text-sm text-red-600">{error}</p>
                </div>
            )}
            {!trimmedTopics && !error && (
                <p className="text-xs text-gray-500 italic text-center">
                    Completa el campo &quot;¿Qué temas quieres repasar?&quot; para poder continuar.
                </p>
            )}
            {trimmedTopics && hasFileErrors && !error && (
                <p className="text-xs text-red-500 italic text-center">
                    Elimina o reintenta el archivo que falló antes de continuar con el pago.
                </p>
            )}

            {/* Primary CTA */}
            <button
                type="button"
                onClick={handleCTAClick}
                disabled={isCTADisabled}
                className="w-full py-3 bg-[#FF8C00] text-white font-semibold rounded-lg hover:bg-[#e07d00] transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex justify-center items-center gap-2"
            >
                {isCTABusy && (
                    <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                    </svg>
                )}
                {ctaLabel}
            </button>

            {/* Soft confirmation when no files attached */}
            {showNoFilesConfirm && (
                <div
                    className="fixed inset-0 z-[60] flex items-center justify-center p-4"
                    style={{
                        backgroundColor: 'rgba(17, 24, 39, 0.45)',
                        backdropFilter: 'blur(4px)',
                        WebkitBackdropFilter: 'blur(4px)',
                    }}
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setShowNoFilesConfirm(false);
                    }}
                >
                    <div role="dialog" aria-modal="true" aria-labelledby="no-files-title" className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6">
                        <h3 id="no-files-title" className="text-lg font-bold text-gray-900 mb-2">¿Continuar sin material?</h3>
                        <p className="text-sm text-gray-600 mb-1">
                            No has adjuntado ningún archivo de apoyo.
                        </p>
                        <p className="text-sm text-gray-600 mb-5">
                            Subir tareas, talleres o material previo ayuda a tu tutor a preparar la sesión y aprovecharla mejor. Es opcional, pero suele mejorar mucho la experiencia.
                        </p>
                        <div className="flex flex-col-reverse sm:flex-row gap-3">
                            <button
                                type="button"
                                onClick={proceedToPayment}
                                className="flex-1 py-2.5 bg-white text-gray-700 border border-gray-200 rounded-lg font-semibold hover:bg-gray-50 transition-colors text-sm"
                            >
                                Continuar sin material
                            </button>
                            <button
                                type="button"
                                onClick={focusUploader}
                                className="flex-1 py-2.5 bg-[#FF8C00] text-white rounded-lg font-semibold hover:bg-[#e07d00] transition-colors text-sm"
                            >
                                Subir material
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}
