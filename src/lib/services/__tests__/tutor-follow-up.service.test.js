/**
 * Seguimiento de tutores (plan F9.1): the service turns the repository counts
 * into the report — period, rule, order and the incidents of each tutor.
 */

jest.mock('@/lib/repositories/tutor-follow-up.repository', () => ({
  countTutorIncidents: jest.fn(),
  listTutorIncidents: jest.fn(),
}));

const repo = require('@/lib/repositories/tutor-follow-up.repository');
const { getTutorFollowUp } = require('@/lib/services/tutor-follow-up.service');

const NOW = new Date('2026-12-22T15:00:00Z');

const row = (over) => ({
  id: 't', name: 'Tutor', email: 't@uniandes.edu.co', isActive: true, held: 0, rejected: 0, cancelled: 0, ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  repo.countTutorIncidents.mockResolvedValue([]);
  repo.listTutorIncidents.mockResolvedValue([]);
});

it('reads the current semester by default, in Bogotá time', async () => {
  const report = await getTutorFollowUp({ now: NOW });

  const range = {
    from: new Date('2026-07-01T05:00:00Z'),
    to: new Date('2027-01-01T05:00:00Z'),
    label: '2026-2',
  };
  expect(repo.countTutorIncidents).toHaveBeenCalledWith(range);
  expect(repo.listTutorIncidents).toHaveBeenCalledWith(range);
  expect(report.period).toEqual({ key: 'current', ...range });
  expect(report.thresholds).toEqual({ rejected: 5, cancelledOrNoShow: 3 });
});

it('reads the previous semester and all time', async () => {
  await getTutorFollowUp({ period: 'previous', now: NOW });
  expect(repo.countTutorIncidents).toHaveBeenLastCalledWith(expect.objectContaining({ label: '2026-1' }));

  await getTutorFollowUp({ period: 'all', now: NOW });
  expect(repo.countTutorIncidents).toHaveBeenLastCalledWith({ from: null, to: null, label: null });
});

it('refuses an unknown period before reading anything', async () => {
  await expect(getTutorFollowUp({ period: 'week', now: NOW })).rejects.toMatchObject({ code: 'INVALID_PERIOD' });
  expect(repo.countTutorIncidents).not.toHaveBeenCalled();
});

it('flags the tutors who reached the rule and lists them first', async () => {
  repo.countTutorIncidents.mockResolvedValue([
    row({ id: 'clean', name: 'Ana', held: 9 }),
    row({ id: 'one', name: 'Beto', cancelled: 1, held: 4 }),
    row({ id: 'cancels', name: 'Caro', cancelled: 3 }),
    row({ id: 'rejects', name: 'Dani', rejected: 5, isActive: false }),
  ]);

  const { tutors } = await getTutorFollowUp({ now: NOW });

  expect(tutors.map((t) => t.id)).toEqual(['rejects', 'cancels', 'one', 'clean']);
  expect(tutors[0]).toMatchObject({ rejected: 5, reasons: ['rejected'], suspended: true, noShows: 0 });
  expect(tutors[1]).toMatchObject({ cancelled: 3, reasons: ['cancelledOrNoShow'], suspended: false });
  expect(tutors[2].reasons).toEqual([]);
  expect(tutors[3]).toMatchObject({ held: 9, reasons: [], incidents: [] });
});

it('adds confirmed no-shows to the cancellations for the rule', async () => {
  repo.countTutorIncidents.mockResolvedValue([row({ id: 'mixed', cancelled: 1, noShows: 2 }), row({ id: 'few', noShows: 2 })]);

  const { tutors } = await getTutorFollowUp({ now: NOW });

  expect(tutors[0]).toMatchObject({ id: 'mixed', noShows: 2, reasons: ['cancelledOrNoShow'] });
  expect(tutors[1]).toMatchObject({ id: 'few', noShows: 2, reasons: [] });
});

it('orders tutors with the same incidents by name', async () => {
  repo.countTutorIncidents.mockResolvedValue([
    row({ id: 'z', name: 'Zoe', cancelled: 1 }),
    row({ id: 'a', name: 'álvaro', cancelled: 1 }),
  ]);

  const { tutors } = await getTutorFollowUp({ now: NOW });

  expect(tutors.map((t) => t.id)).toEqual(['a', 'z']);
});

it('attaches each incident to its tutor', async () => {
  repo.countTutorIncidents.mockResolvedValue([row({ id: 'caro', cancelled: 2, rejected: 1 })]);
  repo.listTutorIncidents.mockResolvedValue([
    {
      id: 's2', tutorId: 'caro', kind: 'cancelled', at: new Date('2026-11-02T15:00:00Z'),
      startTimestamp: new Date('2026-11-03T15:00:00Z'), courseCode: 'MATE1214', courseName: 'Cálculo Integral',
      reason: 'Me enfermé', viaCalico: true,
    },
    {
      id: 's1', tutorId: 'caro', kind: 'rejected', at: new Date('2026-10-01T15:00:00Z'),
      startTimestamp: new Date('2026-10-02T15:00:00Z'), courseCode: 'MATE1214', courseName: 'Cálculo Integral',
      reason: null, viaCalico: false,
    },
    {
      id: 'x', tutorId: 'someone-else', kind: 'cancelled', at: NOW, startTimestamp: NOW,
      courseCode: 'X', courseName: 'X', reason: null, viaCalico: false,
    },
  ]);

  const { tutors } = await getTutorFollowUp({ now: NOW });

  expect(tutors[0].incidents).toEqual([
    {
      id: 's2', kind: 'cancelled', at: new Date('2026-11-02T15:00:00Z'), startTimestamp: new Date('2026-11-03T15:00:00Z'),
      course: { code: 'MATE1214', name: 'Cálculo Integral' }, reason: 'Me enfermé', viaCalico: true,
    },
    {
      id: 's1', kind: 'rejected', at: new Date('2026-10-01T15:00:00Z'), startTimestamp: new Date('2026-10-02T15:00:00Z'),
      course: { code: 'MATE1214', name: 'Cálculo Integral' }, reason: null, viaCalico: false,
    },
  ]);
});
