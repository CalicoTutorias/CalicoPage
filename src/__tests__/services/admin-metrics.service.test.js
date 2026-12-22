/**
 * @jest-environment node
 *
 * Unit tests for `src/lib/services/admin-metrics.service.js`.
 *
 * Focus on the parts that carry logic on top of the repository: the overview
 * KPI shaping (commission/Wompi split via the real fees.js), the per-month
 * revenue net calculation, the input clamping for every series endpoint, and
 * the in-memory cache + invalidation.
 */

jest.mock('@/lib/repositories/admin-metrics.repository', () => ({
  sessionsThisWeek: jest.fn(),
  paidPaymentsThisMonth: jest.fn(),
  activeTutorsCount: jest.fn(),
  pendingApplicationsCount: jest.fn(),
  sessionsByWeek: jest.fn(),
  revenueByMonth: jest.fn(),
  topCourses: jest.fn(),
  topTutors: jest.fn(),
  eventEarningsRows: jest.fn(),
  periodSessionRows: jest.fn(),
  periodRanking: jest.fn(),
}));

// Ledger costs (expenses, 4x1000…) of a period: none unless a test says so.
jest.mock('@/lib/repositories/finance.repository', () => ({ profitEntries: jest.fn() }));

// "Active tutors" now comes from the growth service (single source of truth
// shared with the Crecimiento page), not from the metrics repository.
jest.mock('@/lib/services/admin-growth.service', () => ({
  getActiveUsers: jest.fn(),
  invalidateGrowth: jest.fn(),
}));

const repo = require('@/lib/repositories/admin-metrics.repository');
const growthService = require('@/lib/services/admin-growth.service');
const financeRepo = require('@/lib/repositories/finance.repository');
const service = require('@/lib/services/admin-metrics.service');

beforeEach(() => {
  jest.clearAllMocks();
  service.invalidateAllMetrics(); // module-level cache — reset between tests
  repo.eventEarningsRows.mockResolvedValue([]); // no repasos unless a test says so
  financeRepo.profitEntries.mockResolvedValue([]);
});

afterEach(() => {
  jest.useRealTimers();
});

/** A repaso row as eventEarningsRows returns it: 4 h, manual, 10 confirmed (5 early-bird). */
const eventRow = (over = {}) => ({
  id: 'e1',
  slug: 'repaso-eda',
  title: 'Repaso EDA',
  startsAt: new Date('2026-10-10T16:00:00Z'),
  endsAt: new Date('2026-10-10T20:00:00Z'),
  price: 40000,
  requiresApproval: true,
  course: { code: 'ISIS1225', name: 'EDA' },
  tutors: [{ id: 't1', name: 'Ana' }],
  // Minimum per tutor 240 000. Collected 380 000 (manual: no Wompi fee) ·
  // 40 % = 152 000 < minimum → tutors 240 000 · Calico 140 000
  tutorMinPayout: 240000,
  confirmedAmounts: [...Array(5).fill(36000), ...Array(5).fill(40000)],
  wompiCharges: [],
  tutorPayouts: [],
  ...over,
});

// ─── getOverview ─────────────────────────────────────────────────────────

describe('getOverview', () => {
  it('splits the paid volume into Calico net / tutor payout / Wompi fee', async () => {
    repo.sessionsThisWeek.mockResolvedValue(7);
    repo.paidPaymentsThisMonth.mockResolvedValue([
      // One paid before 2027-1 (stored 85 %), one after (stored 80 %).
      { amount: 100000, tutorPayoutBase: 100000, tutorPayoutAmount: 85000, viaWompi: true },
      { amount: 100000, tutorPayoutBase: 100000, tutorPayoutAmount: 80000, viaWompi: true },
    ]);
    growthService.getActiveUsers.mockResolvedValue({ activeTutors: 12, activeStudents: 40, windowDays: 7 });
    repo.pendingApplicationsCount.mockResolvedValue(3);

    const out = await service.getOverview();

    expect(out.sessionsThisWeek).toBe(7);
    expect(out.grossVolumeThisMonth).toBe(200000);
    expect(out.revenueThisMonth).toBeCloseTo(27027, 2);   // Calico net (11013.5 + 16013.5)
    expect(out.tutorPayoutThisMonth).toBeCloseTo(165000, 2);
    expect(out.wompiFeeThisMonth).toBeCloseTo(7973, 2);   // gross − net − payout
    expect(out.activeTutors).toBe(12);
    expect(out.activeTutorsWindowDays).toBe(7);
    expect(out.pendingApplications).toBe(3);
  });

  it('reads active tutors from the growth service over a 7-day window', async () => {
    repo.sessionsThisWeek.mockResolvedValue(0);
    repo.paidPaymentsThisMonth.mockResolvedValue([]);
    growthService.getActiveUsers.mockResolvedValue({ activeTutors: 0, activeStudents: 0, windowDays: 7 });
    repo.pendingApplicationsCount.mockResolvedValue(0);

    await service.getOverview();
    expect(growthService.getActiveUsers).toHaveBeenCalledWith({ days: 7 });
  });

  it('surfaces a null active-tutor count (pre-migration) without crashing', async () => {
    repo.sessionsThisWeek.mockResolvedValue(0);
    repo.paidPaymentsThisMonth.mockResolvedValue([]);
    growthService.getActiveUsers.mockResolvedValue({ activeTutors: null, activeStudents: null, windowDays: 7 });
    repo.pendingApplicationsCount.mockResolvedValue(0);

    const out = await service.getOverview();
    expect(out.activeTutors).toBeNull();
  });

  it('caches the overview (repos hit once across two calls)', async () => {
    repo.sessionsThisWeek.mockResolvedValue(1);
    repo.paidPaymentsThisMonth.mockResolvedValue([]);
    growthService.getActiveUsers.mockResolvedValue({ activeTutors: 1, activeStudents: 1, windowDays: 7 });
    repo.pendingApplicationsCount.mockResolvedValue(1);

    await service.getOverview();
    await service.getOverview();

    expect(repo.sessionsThisWeek).toHaveBeenCalledTimes(1);
  });

  it('invalidateAllMetrics clears the cache', async () => {
    repo.sessionsThisWeek.mockResolvedValue(1);
    repo.paidPaymentsThisMonth.mockResolvedValue([]);
    growthService.getActiveUsers.mockResolvedValue({ activeTutors: 1, activeStudents: 1, windowDays: 7 });
    repo.pendingApplicationsCount.mockResolvedValue(1);

    await service.getOverview();
    service.invalidateAllMetrics();
    await service.getOverview();

    expect(repo.sessionsThisWeek).toHaveBeenCalledTimes(2);
  });
});

// ─── getRevenueSeries ────────────────────────────────────────────────────

describe('getRevenueSeries', () => {
  it('adds the exact Calico net and tutor payout to each month', async () => {
    repo.revenueByMonth.mockResolvedValue([
      {
        month: '2026-01', monthStart: new Date('2026-01-01T00:00:00Z'), gross: 100000, paymentsCount: 1,
        tutorOwedStored: 85000, tutorBaseUnstored: 0,
      },
    ]);

    const [row] = await service.getRevenueSeries({ months: 12 });

    expect(row.month).toBe('2026-01');     // original fields preserved
    expect(row.gross).toBe(100000);
    expect(row.calicoNet).toBeCloseTo(11013.5, 2);
    expect(row.tutorPayout).toBeCloseTo(85000, 2);
    expect(row).not.toHaveProperty('tutorOwedStored'); // SQL helpers stay internal
    expect(row).not.toHaveProperty('tutorBaseUnstored');
  });

  it('uses the tutor share stored on the payments, not a recomputed 85 %', async () => {
    repo.revenueByMonth.mockResolvedValue([
      // Stored at another rate (80 %): the month must keep it as is.
      { monthStart: new Date('2026-01-01T00:00:00Z'), gross: 100000, paymentsCount: 1, tutorOwedStored: 80000, tutorBaseUnstored: 0 },
    ]);
    const [row] = await service.getRevenueSeries({ months: 12 });
    expect(row.tutorPayout).toBeCloseTo(80000, 2);
    expect(row.calicoNet).toBeCloseTo(16013.5, 2);
  });

  it('adds payments without a stored share at the current rate', async () => {
    repo.revenueByMonth.mockResolvedValue([
      // 50000 stored + 50000 of base from rows written before the column
      // (today's 80 % of it = 40 000).
      { monthStart: new Date('2026-01-01T00:00:00Z'), gross: 100000, paymentsCount: 1, tutorOwedStored: 42500, tutorBaseUnstored: 50000 },
    ]);
    const [row] = await service.getRevenueSeries({ months: 12 });
    expect(row.tutorPayout).toBeCloseTo(82500, 2);
    expect(row.calicoNet).toBeCloseTo(13513.5, 2);
  });

  it('clamps months into the 1..36 range', async () => {
    repo.revenueByMonth.mockResolvedValue([]);

    await service.getRevenueSeries({ months: 999 });
    expect(repo.revenueByMonth).toHaveBeenCalledWith({ months: 36 });

    service.invalidateAllMetrics();
    await service.getRevenueSeries({ months: 0 });
    expect(repo.revenueByMonth).toHaveBeenLastCalledWith({ months: 1 });
  });
});

// ─── series clamping (sessions / top courses / top tutors) ───────────────

describe('input clamping for series endpoints', () => {
  it('getSessionsSeries clamps weeks to 1..52', async () => {
    repo.sessionsByWeek.mockResolvedValue([]);

    await service.getSessionsSeries({ weeks: 100 });
    expect(repo.sessionsByWeek).toHaveBeenCalledWith({ weeks: 52 });

    service.invalidateAllMetrics();
    await service.getSessionsSeries({ weeks: 0 });
    expect(repo.sessionsByWeek).toHaveBeenLastCalledWith({ weeks: 1 });
  });

  it('getTopCourses clamps days to 1..365 and limit to 1..50', async () => {
    repo.topCourses.mockResolvedValue([]);
    await service.getTopCourses({ days: 999, limit: 999 });
    expect(repo.topCourses).toHaveBeenCalledWith({ days: 365, limit: 50 });
  });

  it('getTopTutors clamps days to 1..365 and limit to 1..50', async () => {
    repo.topTutors.mockResolvedValue([]);
    await service.getTopTutors({ days: 0, limit: 0 });
    expect(repo.topTutors).toHaveBeenCalledWith({ days: 1, limit: 1 });
  });

  it('uses default windows when called with no arguments', async () => {
    repo.topTutors.mockResolvedValue([]);
    await service.getTopTutors();
    expect(repo.topTutors).toHaveBeenCalledWith({ days: 30, limit: 10 });
  });
});

// ─── Repasos (events) ────────────────────────────────────────────────────

describe('repasos in getOverview', () => {
  const mockSessionKpis = (paid = []) => {
    repo.sessionsThisWeek.mockResolvedValue(0);
    repo.paidPaymentsThisMonth.mockResolvedValue(paid);
    growthService.getActiveUsers.mockResolvedValue({ activeTutors: 0, activeStudents: 0, windowDays: 7 });
    repo.pendingApplicationsCount.mockResolvedValue(0);
  };

  it('adds the repasos of this month that already ended to the headline net and breaks it down', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00Z') });
    // Manual session of October 2026 (stored 85 %): Calico 15 % = 6 000, no fee.
    mockSessionKpis([{ amount: 40000, tutorPayoutBase: 40000, tutorPayoutAmount: 34000, viaWompi: false }]);
    repo.eventEarningsRows.mockResolvedValue([eventRow()]);

    const out = await service.getOverview();

    expect(out.sessionsNetThisMonth).toBeCloseTo(6000, 2);
    expect(out.eventsNetThisMonth).toBe(140000);
    expect(out.eventsThisMonth).toBe(1);
    expect(out.eventsCollectedThisMonth).toBe(380000);
    expect(out.eventsTutorPayoutThisMonth).toBe(240000);
    expect(out.eventsWompiFeeThisMonth).toBe(0);
    expect(out.revenueThisMonth).toBeCloseTo(146000, 2);
    expect(out.wompiFeeThisMonth).toBe(0); // the manual session carried no fee
  });

  it('does not count a repaso of this month that has not ended yet', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00Z') });
    mockSessionKpis();
    repo.eventEarningsRows.mockResolvedValue([
      eventRow({ id: 'held' }), // 10 Oct → counts
      eventRow({ id: 'later', startsAt: new Date('2026-10-25T16:00:00Z'), endsAt: new Date('2026-10-25T20:00:00Z') }),
      // Started but still running: not over yet either.
      eventRow({ id: 'running', startsAt: new Date('2026-10-20T10:00:00Z'), endsAt: new Date('2026-10-20T14:00:00Z') }),
    ]);

    const out = await service.getOverview();

    expect(out.eventsThisMonth).toBe(1);
    expect(out.eventsNetThisMonth).toBe(140000);
    expect(out.revenueThisMonth).toBe(140000);
  });

  it('asks for the repasos of the current UTC month', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-31T23:30:00Z') });
    mockSessionKpis();

    await service.getOverview();

    expect(repo.eventEarningsRows).toHaveBeenCalledWith({
      since: new Date('2026-10-01T00:00:00Z'),
      until: new Date('2026-11-01T00:00:00Z'),
    });
  });

  it('leaves out a repaso below the minimum', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00Z') });
    mockSessionKpis();
    repo.eventEarningsRows.mockResolvedValue([eventRow({ confirmedAmounts: [40000, 40000] })]);

    const out = await service.getOverview();

    expect(out.eventsThisMonth).toBe(0);
    expect(out.eventsNetThisMonth).toBe(0);
    expect(out.revenueThisMonth).toBe(0);
  });
});

describe('repasos in getRevenueSeries', () => {
  it('puts repasos next to the sessions of the same month and adds a month that only has repasos', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00Z') });
    repo.revenueByMonth.mockResolvedValue([
      {
        monthStart: new Date('2026-09-01T00:00:00Z'), gross: 100000, paymentsCount: 1, wompiGross: 0, wompiCount: 0,
        tutorOwedStored: 85000, tutorBaseUnstored: 0,
      },
    ]);
    repo.eventEarningsRows.mockResolvedValue([
      eventRow({ id: 'oct', startsAt: new Date('2026-10-10T16:00:00Z'), endsAt: new Date('2026-10-10T20:00:00Z') }),
      eventRow({ id: 'sep', startsAt: new Date('2026-09-05T16:00:00Z'), endsAt: new Date('2026-09-05T20:00:00Z') }),
      eventRow({ id: 'below', startsAt: new Date('2026-09-06T16:00:00Z'), endsAt: new Date('2026-09-06T20:00:00Z'), confirmedAmounts: [40000] }),
      // Later this month: not held yet, so no projection in the series.
      eventRow({ id: 'later', startsAt: new Date('2026-10-25T16:00:00Z'), endsAt: new Date('2026-10-25T20:00:00Z') }),
    ]);

    const series = await service.getRevenueSeries({ months: 12 });

    expect(repo.eventEarningsRows).toHaveBeenCalledWith({
      since: new Date('2025-10-20T12:00:00Z'),
      until: new Date('2026-11-01T00:00:00Z'),
    });
    expect(series).toHaveLength(2);

    const [sep, oct] = series;
    expect(new Date(sep.monthStart).toISOString()).toBe('2026-09-01T00:00:00.000Z');
    // Manual session (no Wompi charge): Calico keeps the full 15 %.
    expect(sep.calicoNet).toBeCloseTo(15000, 2);
    expect(sep.wompiFee).toBe(0);
    expect(sep.eventsCount).toBe(1); // the one below the minimum is left out
    expect(sep.eventNet).toBe(140000);
    expect(sep.totalNet).toBeCloseTo(155000, 2);

    expect(new Date(oct.monthStart).toISOString()).toBe('2026-10-01T00:00:00.000Z');
    expect(oct.gross).toBe(0);
    expect(oct.calicoNet).toBe(0);
    expect(oct.eventsCount).toBe(1); // 'later' (25 Oct) has not happened yet
    expect(oct.eventCollected).toBe(380000);
    expect(oct.eventTutorPayout).toBe(240000);
    expect(oct.totalNet).toBe(140000);
  });
});

describe('getEventEarnings', () => {
  it('shapes every repaso with its earnings, tutors and payment mode', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00Z') });
    repo.eventEarningsRows.mockResolvedValue([
      eventRow({
        id: 'next',
        startsAt: new Date('2026-11-01T16:00:00Z'),
        endsAt: new Date('2026-11-01T19:00:00Z'), // 3 h, no minimum set → 180 000 per tutor
        tutorMinPayout: null,
        tutors: [{ id: 't1', name: 'Ana' }, { id: 't2', name: 'Luis' }],
        confirmedAmounts: Array(9).fill(40000),
        tutorPayouts: [{ tutorId: 't1', amount: 50000 }, { tutorId: 't1', amount: 10000 }],
      }),
      eventRow({ id: 'past', requiresApproval: false, wompiCharges: Array(10).fill(40000) }),
      eventRow({ id: 'free', requiresApproval: false, price: 0, tutorMinPayout: null, confirmedAmounts: [0, 0] }),
      // Free, but Calico pays its two tutors 160 000 each: a loss of 320 000.
      eventRow({
        id: 'subsidized', requiresApproval: false, price: 0, tutorMinPayout: 160000,
        tutors: [{ id: 't1', name: 'Ana' }, { id: 't2', name: 'Luis' }],
        confirmedAmounts: [0, 0, 0],
        tutorPayouts: [{ tutorId: 't1', amount: 160000 }],
      }),
    ]);

    const out = await service.getEventEarnings({ months: 12 });

    expect(repo.eventEarningsRows).toHaveBeenCalledWith({ since: new Date('2025-10-20T12:00:00Z') });
    expect(out.policy).toMatchObject({ tutorFactor: 1.5, calicoMin: 30000, minStudents: 11, extraTutorShare: 0.3 });

    const [next, past, free, subsidized] = out.items;
    expect(next).toMatchObject({
      id: 'next', paymentMode: 'manual', upcoming: true, hours: 3,
      // 2 × 180 000 = 360 000 needed; 9 × 40 000 covers it exactly → Calico 0.
      confirmed: 9, meetsMinimum: true, collected: 360000,
      tutorBase: 360000, tutorExtra: 0, tutorPayout: 360000, calicoNet: 0,
      tutorPaid: 60000,
    });
    expect(next.tutors).toEqual([
      { id: 't1', name: 'Ana', llave: null, owed: 180000, paid: 60000, remaining: 120000 },
      { id: 't2', name: 'Luis', llave: null, owed: 180000, paid: 0, remaining: 180000 },
    ]);
    expect(next.perTutor).toBeUndefined();

    // Net of Wompi: 380 000 − 20 944 = 359 056; 40 % < minimum → 240 000.
    expect(past).toMatchObject({ paymentMode: 'wompi', upcoming: false, tutorPayout: 240000, wompiFees: 20944 });
    expect(past.calicoNet).toBe(380000 - 20944 - 240000);

    expect(free).toMatchObject({ paymentMode: 'free', meetsMinimum: true, subsidized: false, tutorPayout: 0, calicoNet: 0 });

    expect(subsidized).toMatchObject({
      paymentMode: 'free', meetsMinimum: true, subsidized: true, collected: 0,
      tutorPayout: 320000, calicoNet: -320000, tutorPaid: 160000, tutorRemaining: 160000,
    });
    expect(subsidized.tutors).toEqual([
      { id: 't1', name: 'Ana', llave: null, owed: 160000, paid: 160000, remaining: 0 },
      { id: 't2', name: 'Luis', llave: null, owed: 160000, paid: 0, remaining: 160000 },
    ]);

    expect(out.totals.upcoming).toEqual({ events: 1, collected: 360000, tutorPayout: 360000, wompiFees: 0, calicoNet: 0 });
    // The subsidized repaso counts as held and its loss comes off Calico's net.
    expect(out.totals.held).toMatchObject({
      events: 3, collected: 380000, tutorPayout: 240000 + 320000,
      calicoNet: 380000 - 20944 - 240000 - 320000,
    });
  });

  it('caches the result per months value', async () => {
    await service.getEventEarnings({ months: 999 });
    await service.getEventEarnings({ months: 999 });
    expect(repo.eventEarningsRows).toHaveBeenCalledTimes(1);
  });
});

describe('repasos held under the old rule (LEGACY)', () => {
  it('read their earnings with the old hourly rule and owe nothing', async () => {
    repo.eventEarningsRows.mockResolvedValue([eventRow({
      earningsRule: 'LEGACY',
      tutorMinPayout: null,
      startsAt: new Date('2026-10-01T14:00:00Z'),
      endsAt: new Date('2026-10-01T18:00:00Z'), // 4 h → base 240 000
      tutorPayouts: [],
    })]);
    const out = await service.getEventEarnings({ months: 36 });
    const [item] = out.items;
    // Old rule: 240 000 + 70 % of the 2 students beyond the 8th (2 × 40 000) = 296 000.
    expect(item).toMatchObject({ earningsRule: 'LEGACY', settled: true, tutorPayout: 296000, tutorRemaining: 0 });
    expect(item.tutors[0].remaining).toBe(0);
  });

  it('eventTutorBalances lists only repasos with money left to transfer', async () => {
    repo.eventEarningsRows.mockResolvedValue([
      eventRow({ id: 'old', earningsRule: 'LEGACY', endsAt: new Date('2026-10-01T18:00:00Z'), tutorPayouts: [] }),
      eventRow({ id: 'new', earningsRule: 'MIN_OR_SHARE', endsAt: new Date('2026-11-10T18:00:00Z'), tutorPayouts: [{ tutorId: 't1', amount: 40000 }] }),
    ]);
    const out = await service.eventTutorBalances({ now: new Date('2026-11-16T12:00:00Z') });
    expect(out.items.map((i) => i.id)).toEqual(['new']);
    expect(out.totalOwed).toBe(240000 - 40000);
  });
});

describe('getEventEarnings — repaso split over several days', () => {
  it('counts the hours of its sessions, not the days between the first and the last', async () => {
    jest.useFakeTimers({ now: new Date('2026-10-20T12:00:00Z') });
    repo.eventEarningsRows.mockResolvedValue([
      eventRow({
        // 2 h on 10 Oct + 1.5 h on 12 Oct: 3.5 h, not the ~53 h between them.
        startsAt: new Date('2026-10-10T16:00:00Z'),
        endsAt: new Date('2026-10-12T21:30:00Z'),
        sessions: [
          { startsAt: '2026-10-10T16:00:00.000Z', endsAt: '2026-10-10T18:00:00.000Z', durationHours: null },
          { startsAt: '2026-10-12T20:00:00.000Z', endsAt: '2026-10-12T21:30:00.000Z', durationHours: null },
        ],
        tutorMinPayout: null, // hourly fallback: 60 000 × 3.5 h
      }),
    ]);

    const { items: [item] } = await service.getEventEarnings({ months: 12 });

    expect(item.hours).toBe(3.5);
    expect(item.tutorBase).toBe(210000);
  });
});


// ─── Period (metrics page) ──────────────────────────────────────────────

describe('getPeriodMetrics', () => {
  const day = (s) => new Date(`${s}T00:00:00.000Z`);
  // `owed` = tutor share stored on the payments: by default the 85 % these
  // November 2026 payments were written with. `owed: null` behaves like rows
  // written before tutor_payout_amount (today's share of the base).
  const money = (gross, { wompi = true, tutorBase = gross, list = gross, discount = 0, owed = Math.round(tutorBase * 85) / 100 } = {}) => ({
    gross, listGross: list, discount, tutorBase, discountCalico: Math.max(0, tutorBase - gross),
    tutorOwedStored: owed ?? 0, tutorBaseUnstored: owed == null ? tutorBase : 0,
    paymentsCount: gross > 0 ? 1 : 0, wompiGross: wompi ? gross : 0, wompiCount: wompi && gross > 0 ? 1 : 0,
  });
  const row = (bucket, phase, kind, sessions, hours, m) => ({ bucket, phase, kind, sessions, hours, ...m });
  const NOW = new Date('2026-11-29T22:00:00Z');

  beforeEach(() => {
    repo.periodRanking.mockResolvedValue([]);
    repo.periodSessionRows.mockImplementation(async ({ from }) => {
      // Previous period (October) asked with bucket 'month'.
      if (from.toISOString().startsWith('2026-10')) {
        return [row('2026-10-01', 'held', 'individual', 2, 2, money(70000))];
      }
      return [
        row('2026-11-23', 'held', 'group', 1, 2, money(90000)),
        row('2026-11-23', 'held', 'manual', 1, 1, money(35000, { wompi: false })),
        row('2026-11-23', 'canceled', 'individual', 1, 1, money(50000)),
        row('2026-11-30', 'upcoming', 'individual', 1, 1, money(50000)),
      ];
    });
  });

  it('builds weekly buckets on Bogotá days with real and projected money kept apart', async () => {
    const res = await service.getPeriodMetrics({ from: day('2026-11-01'), to: day('2026-12-01'), bucket: 'week' }, NOW);

    // Bogotá midnight = 05:00 UTC is the instant range sent to the queries.
    expect(repo.periodSessionRows).toHaveBeenCalledWith({
      from: new Date('2026-11-01T05:00:00.000Z'), to: new Date('2026-12-01T05:00:00.000Z'), bucket: 'week',
    });
    // Every week of November, empty ones included; the first one is cut at the 1st.
    expect(res.buckets.map((b) => b.key)).toEqual(['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
    expect(res.buckets[0]).toEqual(expect.objectContaining({ from: '2026-11-01', to: '2026-11-02', held: 0 }));

    const week = res.buckets.find((b) => b.key === '2026-11-23');
    expect(week).toEqual(expect.objectContaining({ held: 2, canceled: 1, upcoming: 0, hoursHeld: 3 }));
    // Group 90 000 via Wompi: net 9 828.85; manual 35 000: 15 % = 5 250, no fee.
    expect(week.calicoNet).toBeCloseTo(15078.85, 2);
    expect(week.gross).toBe(125000); // the canceled session's money is left out

    const last = res.buckets.find((b) => b.key === '2026-11-30');
    expect(last.calicoNet).toBe(0);
    expect(last.projected.sessions).toBe(1);
    expect(last.projected.calicoNet).toBeGreaterThan(0);
  });

  it('compares with the previous whole month and splits the net by kind', async () => {
    const res = await service.getPeriodMetrics({ from: day('2026-11-01'), to: day('2026-12-01'), bucket: 'week' }, NOW);
    expect(res.previousPeriod).toEqual({ from: '2026-10-01', to: '2026-11-01' });
    expect(res.summary.previous.held).toBe(2);
    expect(res.summary.current).toEqual(expect.objectContaining({ held: 2, canceled: 1 }));
    expect(res.summary.current.cancellationRate).toBeCloseTo(1 / 3);

    const kinds = Object.fromEntries(res.composition.map((c) => [c.kind, c]));
    expect(kinds.group).toEqual(expect.objectContaining({ count: 1, gross: 90000 }));
    expect(kinds.manual.calicoNet).toBe(5250);
    expect(kinds.individual.count).toBe(0); // canceled and upcoming do not count
    expect(kinds.events.count).toBe(0);
  });

  it('subtracts the ledger costs by category from the net, on the bucket of their day', async () => {
    const at = (iso) => new Date(iso);
    financeRepo.profitEntries.mockImplementation(async ({ from }) => (from.toISOString().startsWith('2026-10')
      ? [{ type: 'EXPENSE', direction: 'OUT', amount: '20000', excludeFromProfit: false, effectiveAt: at('2026-10-05T17:00:00Z'), category: { name: 'Impuestos' } }]
      : [
        // 23:30 in Bogotá on Sunday 22 Nov = 04:30 UTC on Monday 23 Nov: week of the 16th.
        { type: 'EXPENSE', direction: 'OUT', amount: '100000', excludeFromProfit: false, effectiveAt: at('2026-11-23T04:30:00Z'), category: { name: 'Infraestructura' } },
        { type: 'EXPENSE', direction: 'OUT', amount: '30000', excludeFromProfit: false, effectiveAt: at('2026-11-24T17:00:00Z'), category: { name: 'Impuestos' } },
        // Its reversal gives the money back to the same category.
        { type: 'REVERSAL', direction: 'IN', amount: '10000', excludeFromProfit: false, effectiveAt: at('2026-11-25T17:00:00Z'), category: null, reverses: { type: 'EXPENSE', category: { name: 'Impuestos' } } },
        { type: 'GMF', direction: 'OUT', amount: '400', excludeFromProfit: false, effectiveAt: at('2026-11-24T17:00:00Z'), category: null },
        // A test-course expense never counts.
        { type: 'EXPENSE', direction: 'OUT', amount: '999999', excludeFromProfit: true, effectiveAt: at('2026-11-24T17:00:00Z'), category: null },
      ]));

    const res = await service.getPeriodMetrics({ from: day('2026-11-01'), to: day('2026-12-01'), bucket: 'week' }, NOW);
    const cur = res.summary.current;
    expect(cur.costs).toEqual({
      expenses: 120000,
      gmf: 400,
      otherIncome: 0,
      adjustments: 0,
      total: 120400,
      byCategory: [{ name: 'Infraestructura', amount: 100000 }, { name: 'Impuestos', amount: 20000 }],
    });
    expect(cur.realNet).toBeCloseTo(cur.calicoNet - 120400, 2);
    expect(res.summary.previous.costs.total).toBe(20000);

    const byKey = Object.fromEntries(res.buckets.map((b) => [b.key, b]));
    expect(byKey['2026-11-16'].costs.total).toBe(100000);
    expect(byKey['2026-11-23'].costs.total).toBe(20400);
    expect(byKey['2026-11-23'].realNet).toBeCloseTo(byKey['2026-11-23'].calicoNet - 20400, 2);
    expect(byKey['2026-11-02'].costs.total).toBe(0);
  });

  it('ranks with the Calico net of each course and keeps the tutor rating', async () => {
    repo.periodRanking.mockImplementation(async ({ by }) => (by === 'tutor'
      ? [{ id: 't1', name: 'Andrés', code: null, rating: 4.8, numReviews: 5, sessions: 1, hours: 2, ...money(90000) }]
      : []));
    const res = await service.getPeriodMetrics({ from: day('2026-11-01'), to: day('2026-12-01'), bucket: 'month' }, NOW);
    expect(res.rankings.tutors[0]).toEqual(expect.objectContaining({
      id: 't1', rating: 4.8, numReviews: 5, sessions: 1, gross: 90000, calicoNet: 9828.85,
    }));
  });

  it('ranks with the tutor share stored on the payments', async () => {
    repo.periodRanking.mockImplementation(async ({ by }) => (by === 'tutor'
      ? [{ id: 't1', name: 'Andrés', code: null, rating: 4.8, numReviews: 5, sessions: 1, hours: 2, ...money(90000, { owed: 72000 }) }]
      : []));
    const res = await service.getPeriodMetrics({ from: day('2026-11-01'), to: day('2026-12-01'), bucket: 'month' }, NOW);
    // Same as above with 4500 less owed to the tutor (72000 instead of 76500).
    expect(res.rankings.tutors[0].calicoNet).toBeCloseTo(14328.85, 2);
  });
});
