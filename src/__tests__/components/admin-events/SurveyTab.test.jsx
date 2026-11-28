/**
 * SurveyTab (admin event detail) — a one-session event loads its only survey
 * with the marketing tables; a multi-day repaso picks the survey of each day
 * with the day buttons and has no marketing tables (those surveys skip them).
 */

import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SurveyTab from '@/app/home/admin/eventos/_components/SurveyTab';
import { AdminEventService } from '@/app/services/core/AdminEventService';
import en from '@/lib/i18n/locales/en.json';

jest.mock('@/app/services/core/AdminEventService', () => {
  const AdminEventService = { survey: jest.fn(), deleteReview: jest.fn() };
  return { __esModule: true, AdminEventService, default: AdminEventService };
});

const s = en.admin.events.survey;
const results = (o = {}) => ({
  sessionIndex: 0,
  sessionCount: 1,
  confirmedCount: 4,
  responseCount: 2,
  responseRate: 0.5,
  attendedCount: 2,
  attendanceRate: 1,
  eventAverage: 4.5,
  tutors: [{ tutorId: 't1', name: 'Ana', average: 4.5, count: 2 }],
  reviews: [{ id: 'rv1', tutorName: 'Ana', studentName: 'Sofía', rating: 5, comment: 'Genial' }],
  heardFrom: [{ value: 'friend', count: 2 }],
  heardFromOther: [],
  recommend: [{ value: 'yes', count: 2 }],
  ...o,
});
const day = (startsAt, endsAt) => ({ startsAt, endsAt, durationHours: null });
const SESSIONS = [
  day('2026-11-28T20:00:00.000Z', '2026-11-28T23:00:00.000Z'),
  day('2026-11-29T14:00:00.000Z', '2026-11-29T17:00:00.000Z'),
];

beforeEach(() => {
  jest.clearAllMocks();
  AdminEventService.survey.mockResolvedValue({ success: true, results: results() });
});

describe('SurveyTab', () => {
  it('one-session event: the only survey, with the marketing tables and no day buttons', async () => {
    render(<SurveyTab eventId="ev-1" />);
    expect(await screen.findByText('Genial')).toBeInTheDocument();
    expect(AdminEventService.survey).toHaveBeenCalledWith('ev-1', 0);
    expect(screen.getByText(s.heardFromTitle)).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: s.sessionPicker })).toBeNull();
  });

  it('multi-day repaso: day 1 first, switching day loads its survey; no marketing tables', async () => {
    render(<SurveyTab eventId="ev-1" sessions={SESSIONS} />);
    expect(await screen.findByText('Genial')).toBeInTheDocument();
    expect(AdminEventService.survey).toHaveBeenCalledWith('ev-1', 0);
    expect(screen.queryByText(s.heardFromTitle)).toBeNull();
    expect(screen.getByText(s.sessionNote)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Day 1' })).toHaveAttribute('aria-pressed', 'true');

    AdminEventService.survey.mockResolvedValue({
      success: true,
      results: results({ sessionIndex: 1, reviews: [{ id: 'rv9', tutorName: 'Ana', studentName: 'Mateo', rating: 4, comment: 'Día 2 top' }] }),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Day 2' }));

    expect(await screen.findByText('Día 2 top')).toBeInTheDocument();
    await waitFor(() => expect(AdminEventService.survey).toHaveBeenLastCalledWith('ev-1', 1));
    expect(screen.getByRole('button', { name: 'Day 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Genial')).toBeNull();
  });
});
