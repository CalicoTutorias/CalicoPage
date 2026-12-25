/** The chat card: what it shows, what it sends, the warning and when it asks for news. */

import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import SessionChatPanel from '@/app/components/SessionChat/SessionChatPanel';
import { SessionChatService } from '@/app/services/core/SessionChatService';

const es = require('@/lib/i18n/locales/es.json').sessionChat;

jest.mock('@/app/services/core/SessionChatService', () => ({
  SessionChatService: { getForSession: jest.fn(), send: jest.fn(), leave: jest.fn() },
}));
jest.mock('@/lib/i18n', () => {
  const dict = require('@/lib/i18n/locales/es.json');
  return { useI18n: () => ({ t: (key) => key.split('.').reduce((o, k) => o?.[k], dict) ?? key, formatDateTime: () => 'hora' }) };
});

const session = {
  id: 's1', status: 'Accepted', startTimestamp: new Date().toISOString(), endTimestamp: new Date(Date.now() + 3_600_000).toISOString(),
};
const message = (id, body, mine = false) => ({ id, body, mine, senderName: 'Carlos', createdAt: new Date().toISOString() });
const load = (messages = [], open = true) => SessionChatService.getForSession.mockResolvedValue({ success: true, open, messages });
const type = (text) => fireEvent.change(screen.getByLabelText(es.inputLabel), { target: { value: text } });

function setVisibility(state) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  jest.clearAllMocks();
  SessionChatService.send.mockImplementation(async (_id, body) => ({ success: true, message: message(`new-${body}`, body, true) }));
});
afterEach(() => { delete document.visibilityState; jest.useRealTimers(); });

it('renders nothing while the chat is closed', async () => {
  load([], false);
  const { container } = render(<SessionChatPanel session={session} />);
  await waitFor(() => expect(SessionChatService.getForSession).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it('shows the conversation and says that Calico can read it', async () => {
  load([message('1', 'Espérame 5 minutos')]);
  render(<SessionChatPanel session={session} />);
  expect(await screen.findByText('Espérame 5 minutos', { selector: 'li span' })).toBeInTheDocument();
  expect(screen.getByText(es.notice, { exact: false })).toBeInTheDocument();
});

it('sends a quick message with one tap and keeps the draft', async () => {
  load();
  render(<SessionChatPanel session={session} isTutor />);
  await screen.findByLabelText(es.inputLabel);
  type('a medias');
  fireEvent.click(screen.getByRole('button', { name: es.quick.wait5 }));
  await waitFor(() => expect(SessionChatService.send).toHaveBeenCalledWith('s1', es.quick.wait5));
  expect(await screen.findByText(es.quick.wait5, { selector: 'li span' })).toBeInTheDocument();
  expect(screen.getByLabelText(es.inputLabel)).toHaveValue('a medias');
});

it('Enter sends, Shift+Enter does not', async () => {
  load();
  render(<SessionChatPanel session={session} />);
  const input = await screen.findByLabelText(es.inputLabel);
  type('Hola');
  fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
  expect(SessionChatService.send).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(SessionChatService.send).toHaveBeenCalledWith('s1', 'Hola'));
  await waitFor(() => expect(input).toHaveValue(''));
});

it('warns before sharing a contact; the sender can edit it or send it anyway', async () => {
  load();
  render(<SessionChatPanel session={session} />);
  const input = await screen.findByLabelText(es.inputLabel);
  type('mi wpp es 300 123 4567');
  fireEvent.click(screen.getByRole('button', { name: es.send }));
  expect(screen.getByRole('alert')).toHaveTextContent(es.warning.title);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(SessionChatService.send).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: es.warning.edit }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: es.send }));
  fireEvent.click(screen.getByRole('button', { name: es.warning.sendAnyway }));
  await waitFor(() => expect(SessionChatService.send).toHaveBeenCalledWith('s1', 'mi wpp es 300 123 4567'));
});

it('a message that fails stays in the box with the reason', async () => {
  load();
  SessionChatService.send.mockResolvedValue({ success: false, code: 'CHAT_CLOSED' });
  render(<SessionChatPanel session={session} />);
  const input = await screen.findByLabelText(es.inputLabel);
  type('Hola');
  fireEvent.click(screen.getByRole('button', { name: es.send }));
  expect(await screen.findByRole('alert')).toHaveTextContent(es.errors.CHAT_CLOSED);
  expect(input).toHaveValue('Hola');
});

it('asks every 4 seconds, stops when the tab is hidden and tells the server', async () => {
  jest.useFakeTimers();
  load();
  render(<SessionChatPanel session={session} />);
  await act(async () => {});
  expect(SessionChatService.getForSession).toHaveBeenCalledTimes(1);
  await act(async () => { await jest.advanceTimersByTimeAsync(4_000); });
  expect(SessionChatService.getForSession).toHaveBeenCalledTimes(2);

  act(() => setVisibility('hidden'));
  expect(SessionChatService.leave).toHaveBeenCalledWith('s1');
  await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
  expect(SessionChatService.getForSession).toHaveBeenCalledTimes(2);

  await act(async () => setVisibility('visible'));
  expect(SessionChatService.getForSession).toHaveBeenCalledTimes(3);
});
