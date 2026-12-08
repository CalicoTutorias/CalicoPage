/**
 * Métricas — amounts start covered and the eye shows them; outside the page
 * (no provider) the same components always show them. The money card walks
 * from the operating net down to the real profit, with the expenses by
 * category that Dinero recorded.
 */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import {
  MONEY_MASK, MoneyPrivacyProvider, MoneyPrivacyToggle, useMoney,
} from '@/app/home/admin/_components/metrics/MoneyPrivacy';
import NetComposition from '@/app/home/admin/_components/metrics/NetComposition';

jest.mock('@/lib/i18n', () => {
  const en = require('@/lib/i18n/locales/en.json');
  const get = (path) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), en) ?? path;
  const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), get(key));
  return { useI18n: () => ({ t, locale: 'en', formatCurrency: (n) => `$${n}` }) };
});

jest.mock('@/app/services/core/AdminFinanceService', () => ({ AdminFinanceService: { getSettings: jest.fn() } }));

function Amount({ value }) {
  const { money } = useMoney();
  return <span data-testid="amount">{money(value)}</span>;
}

describe('money privacy', () => {
  it('covers amounts until the eye is pressed, and covers them again', () => {
    render(
      <MoneyPrivacyProvider>
        <MoneyPrivacyToggle />
        <Amount value={120000} />
      </MoneyPrivacyProvider>,
    );
    expect(screen.getByTestId('amount')).toHaveTextContent(MONEY_MASK);
    expect(screen.queryByText('$120000')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show figures' }));
    expect(screen.getByTestId('amount')).toHaveTextContent('$120000');

    fireEvent.click(screen.getByRole('button', { name: 'Hide figures' }));
    expect(screen.getByTestId('amount')).toHaveTextContent(MONEY_MASK);
  });

  it('shows amounts outside the metrics page', () => {
    render(<Amount value={5000} />);
    expect(screen.getByTestId('amount')).toHaveTextContent('$5000');
  });
});

describe('NetComposition with ledger costs', () => {
  const summary = {
    gross: 200000,
    calicoNet: 30000,
    realNet: -100400,
    sessions: { discount: 0, tutorPayout: 160000, wompiFee: 10000 },
    events: { tutorPayout: 0, wompiFee: 0 },
    costs: {
      expenses: 130000,
      gmf: 400,
      otherIncome: 0,
      adjustments: 0,
      total: 130400,
      byCategory: [{ name: 'Infraestructura', amount: 100000 }, { name: 'Impuestos', amount: 30000 }],
    },
  };

  it('goes from the operating net to the real profit, by category', () => {
    render(
      <MoneyPrivacyProvider initiallyHidden={false}>
        <NetComposition items={[]} summary={summary} />
      </MoneyPrivacyProvider>,
    );
    expect(screen.getByText('Net from sessions and repasos')).toBeInTheDocument();
    expect(screen.getByText('− $130000')).toBeInTheDocument();
    expect(screen.getByText('Infraestructura')).toBeInTheDocument();
    expect(screen.getByText('$100000')).toBeInTheDocument();
    expect(screen.getByText('Impuestos')).toBeInTheDocument();
    expect(screen.getByText('− $400')).toBeInTheDocument();
    expect(screen.getByText('Real profit')).toBeInTheDocument();
    expect(screen.getByText('$-100400')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Record expense/ })).toBeInTheDocument();
  });

  it('covers every amount while hidden', () => {
    render(
      <MoneyPrivacyProvider>
        <NetComposition items={[]} summary={summary} />
      </MoneyPrivacyProvider>,
    );
    expect(screen.queryByText('$100000')).not.toBeInTheDocument();
    expect(screen.getAllByText(new RegExp(MONEY_MASK.replace(/[$]/g, '\\$'))).length).toBeGreaterThan(5);
  });
});
