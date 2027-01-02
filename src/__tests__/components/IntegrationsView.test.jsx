/**
 * Admin → Auditoría → Integraciones: the new key is shown once, and revoking
 * asks for confirmation.
 */
import React from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

jest.mock('@/app/services/core/IntegrationKeyService', () => ({
  IntegrationKeyService: { listKeys: jest.fn(), createKey: jest.fn(), revokeKey: jest.fn(), listRequests: jest.fn() },
}));

const { IntegrationKeyService: service } = require('@/app/services/core/IntegrationKeyService');
const IntegrationsView = require('@/app/home/admin/audit/_components/IntegrationsView').default;
const T = require('@/lib/i18n/locales/en.json').admin.integrations;

const KEY = {
  id: 'k-1', name: 'Central', hint: 'ab12', scopes: ['sessions:read'], createdAt: '2026-12-22T00:00:00Z',
  lastUsedAt: null, revokedAt: null, createdBy: { id: 'u-1', name: 'Admin' },
};

beforeEach(() => {
  jest.clearAllMocks();
  service.listKeys.mockResolvedValue({ success: true, keys: [KEY] });
});

it('creates a key with the chosen scopes and shows it until dismissed', async () => {
  const user = userEvent.setup();
  service.createKey.mockResolvedValue({ success: true, key: KEY, secret: 'cik_secret' });
  render(<IntegrationsView />);

  await user.type(screen.getByLabelText(T.name), 'Central');
  await user.click(screen.getByLabelText(T.scopes.metrics));
  await user.click(screen.getByRole('button', { name: T.create }));

  expect(service.createKey).toHaveBeenCalledWith({ name: 'Central', scopes: ['sessions:read', 'events:read', 'courses:read', 'applications:read'] });
  expect(await screen.findByDisplayValue('cik_secret')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: T.done }));
  expect(screen.queryByDisplayValue('cik_secret')).not.toBeInTheDocument();
});

it('revokes only after confirming', async () => {
  const user = userEvent.setup();
  service.revokeKey.mockResolvedValue({ success: true });
  render(<IntegrationsView />);

  await user.click(await screen.findByRole('button', { name: T.revoke }));
  expect(service.revokeKey).not.toHaveBeenCalled();
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: T.revoke }));
  expect(service.revokeKey).toHaveBeenCalledWith('k-1');
});
