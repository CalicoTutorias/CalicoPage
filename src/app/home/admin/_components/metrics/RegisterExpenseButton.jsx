'use client';

/**
 * "Registrar gasto" from Métricas: opens the same form as Dinero →
 * Movimientos (one place for the money, one set of rules: category, date,
 * account and proof), already on "Gasto". The expense lands in the ledger and
 * Métricas subtracts it on the day it was paid.
 */

import { useState } from 'react';
import Link from 'next/link';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { AdminFinanceService } from '@/app/services/core/AdminFinanceService';
import { useI18n } from '@/lib/i18n';
import routes from '@/routes';
import EntryFormModal from '../../finanzas/_components/EntryFormModal';
import { MUTED } from '../../eventos/_components/ui';

export default function RegisterExpenseButton({ onSaved }) {
  const { t } = useI18n();
  // idle | loading | open | unconfigured | error
  const [state, setState] = useState({ status: 'idle', config: null });

  const open = async () => {
    setState({ status: 'loading', config: null });
    const res = await AdminFinanceService.getSettings();
    if (!res.success) {
      setState({ status: 'error', config: null });
      return;
    }
    if (!res.settings?.configured) {
      setState({ status: 'unconfigured', config: null });
      return;
    }
    setState({
      status: 'open',
      config: { settings: res.settings, accounts: res.accounts, categories: res.categories, cutoffLocked: res.cutoffLocked },
    });
  };
  const close = () => setState({ status: 'idle', config: null });

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 flex-wrap">
        <Button type="button" variant="secondary" size="sm" onClick={open} disabled={state.status === 'loading'}>
          <Plus aria-hidden="true" />
          {t('admin.metrics.costs.register')}
        </Button>
        <Link
          href={`${routes.ADMIN_FINANCE}?tab=entries`}
          className="text-xs text-[var(--calico-orange-text)] underline-offset-2 hover:underline"
        >
          {t('admin.metrics.costs.seeAll')}
        </Link>
      </div>
      {state.status === 'unconfigured' && (
        <p className={`text-xs ${MUTED}`}>
          {t('admin.metrics.costs.notConfigured')}{' '}
          <Link href={`${routes.ADMIN_FINANCE}?tab=settings`} className="underline">{t('admin.metrics.costs.configure')}</Link>
        </p>
      )}
      {state.status === 'error' && (
        <p role="alert" className="text-xs text-[var(--calico-danger-strong)]">{t('admin.finance.errors.load')}</p>
      )}
      {state.config && (
        <EntryFormModal
          open={state.status === 'open'}
          config={state.config}
          initialKind="EXPENSE"
          onClose={close}
          onSaved={() => { close(); onSaved?.(); }}
        />
      )}
    </div>
  );
}
