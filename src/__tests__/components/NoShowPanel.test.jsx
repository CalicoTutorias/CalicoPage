/**
 * "¿No llegó?" card of the session detail (plan F7-A): the waiting time, the
 * report and its confirmation, and what each side reads once it is reported or
 * decided. What can be done comes from the server; the card never decides.
 */

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from '@/lib/i18n';
import NoShowPanel from '@/app/components/NoShow/NoShowPanel';
import { SessionNoShowService } from '@/app/services/core/SessionNoShowService';

const LOCALES = {
  es: require('@/lib/i18n/locales/es.json').noShow,
  en: require('@/lib/i18n/locales/en.json').noShow,
};
const es = LOCALES.es;

// setupTests replaces it with an English double without formatDateTime.
jest.unmock('@/lib/i18n');
jest.mock('@/app/services/core/SessionNoShowService', () => ({
  SessionNoShowService: { getForSession: jest.fn(), report: jest.fn() },
}));

const HOUR = 60 * 60_000;
const session = (startsIn = -HOUR) => ({
  id: 'abcdef12-0000',
  startTimestamp: new Date(Date.now() + startsIn).toISOString(),
});
const answer = (over) => ({ success: true, role: 'tutor', report: null, canReport: false, opensAt: null, ...over });

async function show(data, { locale = 'es', ...props } = {}) {
  SessionNoShowService.getForSession.mockResolvedValue(data);
  window.localStorage.setItem('locale', locale);
  const view = render(
    <I18nProvider initialLocale={locale}><NoShowPanel session={session()} {...props} /></I18nProvider>,
  );
  await act(async () => {});
  return view;
}

beforeEach(() => jest.clearAllMocks());
afterEach(() => jest.useRealTimers());

describe('when it shows', () => {
  it.each([
    ['nothing to report', answer()],
    ['the server answered an error', { success: false, code: 'FORBIDDEN' }],
  ])('stays hidden with %s', async (_label, data) => {
    const { container } = await show(data, { isTutor: true });
    expect(container).toBeEmptyDOMElement();
  });

  it('stays hidden before the session starts', async () => {
    const { container } = await show(
      answer({ opensAt: new Date(Date.now() + HOUR).toISOString() }), { session: session(HOUR / 2) },
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('says from what time it can be reported, in Bogotá time', async () => {
    jest.useFakeTimers({ now: new Date('2027-02-01T20:05:00.000Z') });
    await show(answer({ opensAt: '2027-02-01T20:15:00.000Z' }), { session: session(-5 * 60_000) });
    expect(screen.getByText(/podrás avisarnos aquí desde las 3:15/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers the button by itself when the 15 minutes are over', async () => {
    jest.useFakeTimers({ now: new Date('2027-02-01T20:05:00.000Z') });
    await show(answer({ opensAt: '2027-02-01T20:15:00.000Z' }), { isTutor: true, session: session(-5 * 60_000) });
    SessionNoShowService.getForSession.mockResolvedValue(answer({ canReport: true }));
    await act(async () => { jest.advanceTimersByTime(10 * 60_000 + 2000); });
    expect(screen.getByRole('button', { name: es.open.tutor })).toBeInTheDocument();
  });
});

describe('reporting', () => {
  it.each([['tutor', true], ['student', false]])('confirms first, then sends the note (%s)', async (side, isTutor) => {
    const onChanged = jest.fn();
    await show(answer({ role: isTutor ? 'tutor' : 'organizer', canReport: true }), { isTutor, onChanged });
    SessionNoShowService.report.mockResolvedValue({ success: true });

    fireEvent.click(screen.getByRole('button', { name: es.open[side] }));
    expect(screen.getByText(es.confirm[side])).toBeInTheDocument();
    expect(SessionNoShowService.report).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(es.noteLabel), { target: { value: '  Esperé en el Meet  ' } });
    SessionNoShowService.getForSession.mockResolvedValue(
      answer({ report: { status: 'Reported', mine: true, absentParty: isTutor ? 'Student' : 'Tutor' } }),
    );
    fireEvent.click(screen.getByRole('button', { name: es.send }));

    expect(await screen.findByText(es.reported.mine)).toBeInTheDocument();
    expect(SessionNoShowService.report).toHaveBeenCalledWith('abcdef12-0000', 'Esperé en el Meet');
    expect(onChanged).toHaveBeenCalledTimes(1);
    // Whoever reported has nothing to defend.
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('can go back without sending anything', async () => {
    await show(answer({ canReport: true }), { isTutor: true });
    fireEvent.click(screen.getByRole('button', { name: es.open.tutor }));
    fireEvent.click(screen.getByRole('button', { name: es.cancel }));
    expect(screen.getByRole('button', { name: es.open.tutor })).toBeInTheDocument();
    expect(SessionNoShowService.report).not.toHaveBeenCalled();
  });

  it.each([['SESSION_REVIEWED', 'SESSION_REVIEWED'], ['SOMETHING_NEW', 'GENERIC']])(
    'explains the error %s, even when it can no longer be reported', async (code, key) => {
      const onChanged = jest.fn();
      await show(answer({ canReport: true }), { isTutor: true, onChanged });
      SessionNoShowService.report.mockResolvedValue({ success: false, code });
      SessionNoShowService.getForSession.mockResolvedValue(answer());
      fireEvent.click(screen.getByRole('button', { name: es.open.tutor }));
      fireEvent.click(screen.getByRole('button', { name: es.send }));
      expect(await screen.findByRole('alert')).toHaveTextContent(es.errors[key]);
      await waitFor(() => expect(screen.queryByRole('button')).not.toBeInTheDocument());
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(onChanged).not.toHaveBeenCalled();
    },
  );
});

describe('once reported or decided', () => {
  const reportOf = (over) => answer({ report: { status: 'Confirmed', mine: false, ...over } });

  it('tells whoever is reported as missing how to answer', async () => {
    await show(reportOf({ status: 'Reported', absentParty: 'Tutor' }), { isTutor: true });
    expect(screen.getByText(es.reported.me)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: es.contact.cta });
    expect(decodeURIComponent(link.getAttribute('href').replace(/\+/g, ' '))).toContain('abcdef12');
  });

  it('tells the other students of a group only that it is under review', async () => {
    await show(reportOf({ status: 'Reported', absentParty: 'Tutor' }), { isTutor: false });
    expect(screen.getByText(es.reported.other)).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  const decisions = ['Refund', 'Reschedule', 'Split'].flatMap((resolution) => (
    ['tutor', 'student'].flatMap((side) => ['es', 'en'].map((locale) => [resolution, side, locale]))
  ));
  it.each(decisions)('%s, read by the %s in %s', async (resolution, side, locale) => {
    const absentParty = resolution === 'Split' ? 'Student' : 'Tutor';
    await show(reportOf({ resolution, absentParty }), { isTutor: side === 'tutor', locale });
    expect(screen.getByRole('status')).toHaveTextContent(LOCALES[locale].decided[resolution][side]);
    expect(screen.getByRole('link', { name: LOCALES[locale].contact.cta })).toBeInTheDocument();
  });

  it('says a dismissed report counts as given', async () => {
    await show(reportOf({ status: 'Dismissed', absentParty: 'Student' }), { isTutor: true });
    expect(screen.getByText(es.decided.dismissed)).toBeInTheDocument();
  });
});

it.each([['Split', 'Student'], ['Refund', 'Tutor']])('booked on a prepaid package, a decided %s talks about hours, not money', async (resolution, absentParty) => {
  const report = { status: 'Confirmed', resolution, absentParty, mine: false };
  await show(answer({ role: 'organizer', report, fromPackage: true }));
  expect(screen.getByRole('status')).toHaveTextContent(es.decided[resolution].package.student);
});
