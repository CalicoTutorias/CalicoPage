/** The chat of a session in the admin detail: the alerts and reviewing them. */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ChatSection from '@/app/home/admin/tutorias/_components/ChatSection';
import { I18nProvider } from '@/lib/i18n';
import { AdminService } from '@/app/services/core/AdminService';

const en = require('@/lib/i18n/locales/en.json').admin.sessions.detail.chat;

jest.unmock('@/lib/i18n');
jest.mock('@/app/services/core/AdminService', () => ({ AdminService: { getSessionChat: jest.fn(), reviewSessionChat: jest.fn() } }));

const row = (over) => ({
  id: 'm1', body: 'Hola', senderName: 'Carlos', fromTutor: true, flags: [], createdAt: '2026-12-25T15:00:00.000Z', reviewedAt: null, reviewedBy: null, ...over,
});
const chat = (...messages) => ({ success: true, deletesAt: '2027-01-24T15:00:00.000Z', messages });

const show = (ui) => render(<I18nProvider initialLocale="en">{ui}</I18nProvider>);

beforeEach(() => jest.clearAllMocks());

it('says when nobody has written', async () => {
  AdminService.getSessionChat.mockResolvedValue(chat());
  show(<ChatSection sessionId="s1" />);
  expect(await screen.findByText(en.empty)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: en.review })).not.toBeInTheDocument();
});

it('says why a message was flagged and reviews up to the last one seen', async () => {
  const flagged = row({ id: 'm2', body: 'mi wpp', flags: ['whatsapp'], createdAt: '2026-12-25T15:01:00.000Z' });
  AdminService.getSessionChat.mockResolvedValue(chat(row(), flagged));
  AdminService.reviewSessionChat.mockResolvedValue(chat(row(), { ...flagged, reviewedAt: '2026-12-25T16:00:00.000Z', reviewedBy: { id: 'a', name: 'Pipe' } }));
  const onReviewed = jest.fn();
  show(<ChatSection sessionId="s1" onReviewed={onReviewed} />);

  expect(await screen.findByText(en.flags.whatsapp)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: en.review }));
  await waitFor(() => expect(onReviewed).toHaveBeenCalledWith('s1'));
  expect(AdminService.reviewSessionChat).toHaveBeenCalledWith('s1', flagged.createdAt);
  expect(screen.getByText('Reviewed by Pipe')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: en.review })).not.toBeInTheDocument();
});

it('keeps the session on the list when an alert arrived meanwhile', async () => {
  const flagged = row({ flags: ['phone'] });
  AdminService.getSessionChat.mockResolvedValue(chat(flagged));
  AdminService.reviewSessionChat.mockResolvedValue(chat({ ...flagged, reviewedAt: '2026-12-25T16:00:00.000Z' }, row({ id: 'm3', flags: ['link'] })));
  const onReviewed = jest.fn();
  show(<ChatSection sessionId="s1" onReviewed={onReviewed} />);
  fireEvent.click(await screen.findByRole('button', { name: en.review }));
  expect(await screen.findByText(en.flags.link)).toBeInTheDocument();
  expect(onReviewed).not.toHaveBeenCalled();
});
