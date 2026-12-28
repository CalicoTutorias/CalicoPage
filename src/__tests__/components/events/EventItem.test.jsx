/**
 * EventItem — an event in the lists of sessions, for the student who signed up
 * and for the tutor who gives it (what "Mis eventos" showed before).
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import EventItem from '@/app/components/Events/EventItem';
import { eventMoment, eventTab } from '@/app/components/Events/eventMoment';

const NOW = new Date('2026-10-03T15:00:00Z');
const iso = (minutes) => new Date(NOW.getTime() + minutes * 60000).toISOString();
const ev = (startMin, endMin, extra = {}) => ({
  id: 'e1', slug: 'repaso', title: 'Repaso', startsAt: iso(startMin), endsAt: iso(endMin),
  modality: 'Virtual', status: 'Published', confirmedCount: 7, tutors: [{ name: 'Ana' }], ...extra,
});
const student = (event, registration = {}) => render(
  <EventItem role="student" now={NOW} event={event} registration={{ status: 'Confirmed', meetingUrl: 'https://meet.example/x', ...registration }} />,
);
const tutor = (event) => render(<EventItem role="tutor" now={NOW} event={{ meetingUrl: 'https://meet.example/x', ...event }} />);

describe('student', () => {
  it('opens the event page and joins only from 15 minutes before the start', () => {
    const { unmount } = student(ev(16, 60));
    expect(screen.getByRole('link', { name: 'See the event Repaso' })).toHaveAttribute('href', '/eventos/repaso');
    expect(screen.queryByRole('link', { name: 'Join' })).not.toBeInTheDocument();
    unmount();

    student(ev(10, 60));
    expect(screen.getByRole('link', { name: 'Join' })).toHaveAttribute('href', 'https://meet.example/x');
  });

  it('asks for the survey once it can be answered', () => {
    student(ev(-120, -60), { surveyStatus: 'pending' });
    expect(screen.getByRole('link', { name: 'Rate' })).toHaveAttribute('href', '/eventos/repaso?encuesta=1');
  });

  it.each([
    [{ status: 'PendingApproval', meetingUrl: null }, {}, 'Pending approval', 'upcoming'],
    [{ status: 'Rejected', meetingUrl: null }, {}, 'Not approved', 'canceled'],
    [{ status: 'Canceled', meetingUrl: null }, {}, 'Registration canceled', 'canceled'],
    [{ status: 'Confirmed', meetingUrl: null }, { status: 'Canceled' }, 'Canceled', 'canceled'],
  ])('says the state of a registration %#', (registration, event, label, tab) => {
    const item = ev(600, 660, event);
    student(item, registration);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(eventTab(item, registration, NOW)).toBe(tab);
  });

  it('shows the day, and no invented hour, while the hour is not fixed', () => {
    student(ev(600, 660, { timeTbc: true, durationHours: 2 }));
    expect(screen.getByText(/Time TBC|to be confirmed/i)).toHaveTextContent('2');
    expect(screen.queryByText(/\d:\d\d/)).not.toBeInTheDocument();
  });

  it('shows the next day of a repaso of several days', () => {
    const event = ev(-1500, 1500, {
      sessions: [{ startsAt: iso(-1500), endsAt: iso(-1440) }, { startsAt: iso(1440), endsAt: iso(1500) }],
    });
    expect(eventMoment(event, NOW)).toEqual({ start: iso(1440), end: iso(1500), n: 2, total: 2 });
    student(event);
    expect(screen.getByText(/Session 2 of 2/)).toBeInTheDocument();
    expect(screen.queryByText('In progress')).not.toBeInTheDocument();
  });
});

describe('tutor', () => {
  it('has the meeting link at any time, the sign-ups and the rating of the material', () => {
    tutor(ev(6000, 6060, { materialRating: { average: 4.5, count: 12 } }));
    const link = screen.getByRole('link', { name: 'Open link' });
    expect(link).toHaveAttribute('href', 'https://meet.example/x');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText(/^7 confirmed registrations ·/)).toHaveTextContent(/4\.5.*12/);
  });

  it('says one sign-up in the singular, without a rating nobody gave', () => {
    tutor(ev(600, 660, { confirmedCount: 1, materialRating: { average: null, count: 0 } }));
    expect(screen.getByText('1 confirmed registration')).toBeInTheDocument();
  });

  it('never shows the link of a canceled event', () => {
    tutor(ev(5, 60, { status: 'Canceled' }));
    expect(screen.queryByRole('link', { name: /Join|Open link/ })).not.toBeInTheDocument();
    expect(screen.getByText('Canceled')).toBeInTheDocument();
  });

  it('shows the place of one in person', () => {
    tutor(ev(600, 660, { modality: 'InPerson', meetingUrl: null, location: 'ML-603' }));
    expect(screen.getByText('ML-603')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See details' })).toHaveAttribute('href', '/eventos/repaso');
  });
});
