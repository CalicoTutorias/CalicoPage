"use client";

import React, { useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '../../../lib/i18n';
import { PackageService } from '../../services/core/PackageService';
import { packageErrorKey } from '../../components/PackageOffer/packageFormat';

const METHODS = ['llave', 'nequi'];

/**
 * Give an untouched package back (all of it at first, 95 % later) or, with `onlyMethod`, say where to
 * send the refund of a package Calico closed.
 */
export default function PackageRefundForm({ pkg, onlyMethod, onCancel, onDone }) {
  const { t, formatCurrency } = useI18n();
  const uid = useId();
  const [method, setMethod] = useState(METHODS[0]);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    setError(null);
    const res = await PackageService.requestRefund(pkg.id, { refundMethod: method, refundMethodDetails: details.trim() });
    setSending(false);
    if (res.success) onDone();
    else setError(t(packageErrorKey(res.code)));
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 rounded-xl bg-[var(--calico-info-soft)] p-4 text-sm">
      <p className="text-[var(--calico-ink)]">
        {onlyMethod
          ? t('packages.mine.refundAsk', { amount: formatCurrency(pkg.refund.amount) })
          : t(pkg.refundable === pkg.amount ? 'packages.refund.bodyFull' : 'packages.refund.body', { amount: formatCurrency(pkg.refundable), paid: formatCurrency(pkg.amount) })}
      </p>
      <fieldset className="flex flex-wrap gap-x-5 gap-y-2" disabled={sending}>
        <legend className="mb-1 font-semibold text-[var(--calico-ink)]">{t('packages.refund.method')}</legend>
        {METHODS.map((m) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name={`${uid}-method`} value={m} checked={method === m} onChange={() => setMethod(m)} />
            {t(`packages.refund.${m}`)}
          </label>
        ))}
      </fieldset>
      <div>
        <label htmlFor={`${uid}-details`} className="mb-1 block font-semibold text-[var(--calico-ink)]">
          {t(`packages.refund.${method}Detail`)}
        </label>
        <Input
          id={`${uid}-details`}
          className="bg-white"
          value={details}
          maxLength={200}
          disabled={sending}
          onChange={(e) => setDetails(e.target.value)}
        />
      </div>
      {error && <p role="alert" className="text-[var(--calico-danger)]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant={onlyMethod ? 'primary' : 'danger'} disabled={sending || !details.trim()}>
          {t(sending ? 'packages.refund.sending' : 'packages.refund.confirm')}
        </Button>
        {!onlyMethod && (
          <Button type="button" variant="secondary" onClick={onCancel} disabled={sending}>{t('packages.refund.keep')}</Button>
        )}
      </div>
    </form>
  );
}
