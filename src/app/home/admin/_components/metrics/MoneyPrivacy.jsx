'use client';

/**
 * Privacy of the money on Métricas: every amount starts covered each time the
 * page is opened (not remembered), and the eye button shows them. The figure
 * is replaced, not blurred, so it is not in the page until it is shown.
 *
 * Components read amounts through `useMoney()`. Outside a provider (the same
 * tables reused elsewhere in the admin) amounts are always shown.
 */

import { createContext, useContext, useMemo, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button-admin';
import { useI18n } from '@/lib/i18n';
import { compactMoney } from './format';

export const MONEY_MASK = '$ •••••';
const AXIS_MASK = '•••';

const MoneyPrivacyContext = createContext({ hidden: false, toggle: () => {} });

export function MoneyPrivacyProvider({ children, initiallyHidden = true }) {
  const [hidden, setHidden] = useState(initiallyHidden);
  const value = useMemo(() => ({ hidden, toggle: () => setHidden((h) => !h) }), [hidden]);
  return <MoneyPrivacyContext.Provider value={value}>{children}</MoneyPrivacyContext.Provider>;
}

export function useMoneyPrivacy() {
  return useContext(MoneyPrivacyContext);
}

/**
 * `money(n)` → "$ 120.000" or the mask; `compact(n)` → "$120 mil" for chart
 * axes; `hidden` for anything else that has to hide itself.
 */
export function useMoney() {
  const { hidden } = useMoneyPrivacy();
  const { locale, formatCurrency } = useI18n();
  return useMemo(() => ({
    hidden,
    money: (n) => (hidden ? MONEY_MASK : formatCurrency(n ?? 0, 'COP')),
    compact: (n) => (hidden ? AXIS_MASK : compactMoney(n, locale)),
  }), [hidden, formatCurrency, locale]);
}

/** The eye button: icon only on phones, with its label from `sm` up. */
export function MoneyPrivacyToggle() {
  const { t } = useI18n();
  const { hidden, toggle } = useMoneyPrivacy();
  const label = t(hidden ? 'admin.metrics.privacy.show' : 'admin.metrics.privacy.hide');
  const Icon = hidden ? Eye : EyeOff;
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={toggle}
      aria-pressed={!hidden}
      aria-label={label}
      title={label}
    >
      <Icon aria-hidden="true" />
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}
