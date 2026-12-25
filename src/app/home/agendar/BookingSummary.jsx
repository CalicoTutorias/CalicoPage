"use client";

import React from 'react';
import { BookOpen, User, Calendar } from 'lucide-react';
import { useI18n } from '../../../lib/i18n';
import { formatPackageHours } from '../../components/PackageOffer/packageFormat';

/**
 * Read-only summary card. Lives in the left column on desktop (sticky) and
 * stacks above the form on mobile. All data comes from URL search params via
 * the parent page — this component is purely presentational.
 *
 * `pricing` (optional) is the server-validated coupon preview
 * ({ originalAmount, discountAmount, amount, couponCode }); when present the
 * total shows the list price struck through and the discount line.
 *
 * Group booking: `session.price` is the base price, `session.groupSurcharge`
 * what the extra people add and `session.totalPrice` their sum (the coupon's
 * `originalAmount` already includes the surcharge).
 *
 * `packageMinutes`: taken from a prepaid package, so there is no price to show.
 */
export default function BookingSummary({ session, pricing = null, packageMinutes = null }) {
    const { t, locale, formatCurrency } = useI18n();
    const hasDiscount = Boolean(pricing && pricing.discountAmount > 0);
    const total = hasDiscount ? pricing.amount : (session.totalPrice || null);
    const hasGroup = session.groupSurcharge > 0 && Boolean(session.price);
    const localeStr = locale === 'en' ? 'en-US' : 'es-ES';

    const start = new Date(session.scheduledDateTime);
    const end = new Date(session.endDateTime);
    const formattedDate = start.toLocaleDateString(localeStr, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
    });
    const timeRange = `${start.toLocaleTimeString(localeStr, { hour: '2-digit', minute: '2-digit' })} - ${end.toLocaleTimeString(localeStr, { hour: '2-digit', minute: '2-digit' })}`;

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-5">
            <div>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
                    {t('availability.confirmationModal.course')}
                </h3>
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 bg-orange-50 rounded-lg flex items-center justify-center flex-shrink-0">
                        <BookOpen className="w-5 h-5 text-[var(--calico-orange-text)]" />
                    </div>
                    <p className="font-semibold text-gray-900 text-sm leading-snug pt-1.5 break-words min-w-0">
                        {session.course || '—'}
                    </p>
                </div>
            </div>

            <div>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
                    {t('availability.confirmationModal.tutor')}
                </h3>
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center flex-shrink-0">
                        <User className="w-5 h-5 text-gray-400" />
                    </div>
                    <p className="font-medium text-gray-900 text-sm break-words min-w-0">
                        {session.tutorName || session.tutorEmail || '—'}
                    </p>
                </div>
            </div>

            <div>
                <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">
                    {t('availability.confirmationModal.sessionDetails')}
                </h3>
                <div className="flex items-start gap-3">
                    <div className="w-10 h-10 bg-orange-50 rounded-lg flex items-center justify-center flex-shrink-0">
                        <Calendar className="w-5 h-5 text-[var(--calico-orange-text)]" />
                    </div>
                    <div className="min-w-0">
                        <p className="font-semibold text-gray-900 text-sm">{timeRange}</p>
                        {/* Only the first letter: "capitalize" would give "22 De Diciembre". */}
                        <p className="text-xs text-[var(--calico-orange-text)] first-letter:uppercase mt-0.5">{formattedDate}</p>
                    </div>
                </div>
            </div>

            <div className="pt-4 border-t border-gray-100 space-y-1.5">
                {hasGroup && (
                    <>
                        <div className="flex justify-between items-baseline text-sm">
                            <span className="text-gray-500">{t('booking.group.basePrice')}</span>
                            <span className="text-gray-700">{formatCurrency(session.price)}</span>
                        </div>
                        <div className="flex justify-between items-baseline text-sm">
                            <span className="text-gray-500">
                                {t('booking.group.extraPeople', { count: session.groupSize - 1 })}
                            </span>
                            <span className="text-gray-700">+{formatCurrency(session.groupSurcharge)}</span>
                        </div>
                    </>
                )}
                {hasDiscount && (
                    <>
                        <div className="flex justify-between items-baseline text-sm">
                            <span className="text-gray-500">{t('booking.coupon.before')}</span>
                            <span className="text-gray-400 line-through">
                                {formatCurrency(pricing.originalAmount)}
                            </span>
                        </div>
                        <div className="flex justify-between items-baseline text-sm">
                            <span className="text-gray-500">
                                {t('booking.coupon.summaryCoupon', { code: pricing.couponCode })}
                            </span>
                            <span className="text-emerald-600 font-semibold">
                                −{formatCurrency(pricing.discountAmount)}
                            </span>
                        </div>
                    </>
                )}
                <div className="flex justify-between items-baseline">
                    <span className="text-sm text-gray-500">
                        {t('availability.confirmationModal.total')}
                    </span>
                    {packageMinutes ? (
                        <span className="text-base font-bold text-gray-900">
                            {t('packages.booking.summary', { hours: formatPackageHours(packageMinutes, locale) })}
                        </span>
                    ) : total ? (
                        <span className="text-xl font-bold text-gray-900">
                            {formatCurrency(total)}
                        </span>
                    ) : (
                        <span className="text-base font-medium text-gray-400">
                            {t('booking.coupon.calculating')}
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}
