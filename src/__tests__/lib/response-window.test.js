/** The clock of a session waiting for its tutor: limit, student hours and how a night limit is told. Bogotá is UTC−5. */
import { confirmationWindow, durationText, isStudentHour, shownLimit } from '@/lib/sessions/response-window';

const bogota = (text) => new Date(`${text}:00-05:00`);

it('gives the tutor two hours, never past the start', () => {
  const now = bogota('2027-02-10T09:00');
  expect(confirmationWindow(bogota('2027-02-11T09:00'), now)).toEqual({
    confirmationRequestedAt: now, tutorResponseDeadline: bogota('2027-02-10T11:00'),
  });
  expect(confirmationWindow(bogota('2027-02-10T10:00'), now).tutorResponseDeadline).toEqual(bogota('2027-02-10T10:00'));
});

it.each([['09:59', false], ['10:00', true], ['21:59', true], ['22:00', false], ['00:00', false], ['03:00', false]])('%s: a student can be written to: %s', (time, expected) => {
  expect(isStudentHour(bogota(`2027-02-10T${time}`))).toBe(expected);
});

it.each([
  ['2027-02-10T15:00', '2027-02-10T15:00'],
  ['2027-02-10T22:00', '2027-02-10T22:00'],
  ['2027-02-10T23:30', '2027-02-10T22:00'],
  ['2027-03-01T03:00', '2027-02-28T22:00'],
])('a limit at %s is told as %s', (limit, shown) => {
  expect(shownLimit(bogota(limit))).toEqual(bogota(shown));
});

it.each([[120, '2 horas'], [60, '1 hora'], [90, '1 hora y 30 minutos'], [45, '45 minutos'], [1, '1 minuto']])('%s minutes: %s', (minutes, text) => {
  expect(durationText(minutes * 60_000)).toBe(text);
});

describe('configuration', () => {
  const ENV = process.env;
  afterEach(() => { process.env = ENV; });
  const load = (extra) => {
    process.env = { ...ENV, ...extra };
    let config;
    jest.isolateModules(() => { config = require('@/shared/config/tutor-response'); });
    return config;
  };

  it('reads the environment', () => {
    expect(load({ TUTOR_RESPONSE_WINDOW_MINUTES: '90', STUDENT_NOTIFY_START_HOUR: '8', STUDENT_NOTIFY_END_HOUR: '20', STUDENT_NOTIFY_TIMEZONE: 'America/Lima' }))
      .toMatchObject({ TUTOR_RESPONSE_WINDOW_MINUTES: 90, STUDENT_NOTIFY_START_HOUR: 8, STUDENT_NOTIFY_END_HOUR: 20, STUDENT_NOTIFY_TIMEZONE: 'America/Lima' });
  });

  it('hours or a time zone that make no sense leave the defaults', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(load({ STUDENT_NOTIFY_START_HOUR: '22', STUDENT_NOTIFY_END_HOUR: '10', STUDENT_NOTIFY_TIMEZONE: 'Bogota' }))
      .toMatchObject({ STUDENT_NOTIFY_START_HOUR: 10, STUDENT_NOTIFY_END_HOUR: 22, STUDENT_NOTIFY_TIMEZONE: 'America/Bogota' });
    console.warn.mockRestore();
  });
});
