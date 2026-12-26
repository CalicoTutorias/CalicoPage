/**
 * @jest-environment node
 *
 * Syncs nobody asks for: the daily one and the one before charging a booking.
 */

jest.mock('@/lib/repositories/availability.repository', () => ({
  findTutorIdsToSync: jest.fn(),
  findScheduleByUserId: jest.fn(),
}));
jest.mock('@/lib/services/availability.service', () => ({ syncAvailabilityFromCalendar: jest.fn() }));

const repo = require('@/lib/repositories/availability.repository');
const { syncAvailabilityFromCalendar: sync } = require('@/lib/services/availability.service');
const { syncAllTutors, refreshBeforeBooking } = require('@/lib/services/calendar-auto-sync.service');

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  sync.mockResolvedValue({});
});
afterEach(() => jest.restoreAllMocks());

describe('syncAllTutors', () => {
  it('syncs every tutor once; one failing does not stop the rest', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
    repo.findTutorIdsToSync.mockResolvedValue([...ids]);
    sync.mockImplementation(async (id) => { if (id === 'b') throw new Error('revoked'); });

    expect(await syncAllTutors()).toEqual({ found: 6, synced: 5, failed: 1, pending: 0 });
    expect(sync.mock.calls.map(([id]) => id).sort()).toEqual(ids);
  });

  it('stops at the time budget and says how many were left', async () => {
    repo.findTutorIdsToSync.mockResolvedValue(['a', 'b']);
    expect(await syncAllTutors({ budgetMs: 0 })).toEqual({ found: 2, synced: 0, failed: 0, pending: 2 });
  });
});

describe('refreshBeforeBooking', () => {
  const ago = (ms) => new Date(Date.now() - ms);
  const schedule = (overrides) => repo.findScheduleByUserId.mockResolvedValue({
    calendarConnectedAt: ago(1e9), calendarSyncId: 'cal-1', calendarLastSyncOk: true, calendarLastSyncedAt: ago(3_600_000), ...overrides,
  });

  it('syncs a tutor whose last sync is old', async () => {
    schedule();
    await refreshBeforeBooking('t');
    expect(sync).toHaveBeenCalledWith('t');
  });

  it.each([
    ['was synced a moment ago', { calendarLastSyncedAt: ago(10_000) }],
    ['never connected Google', { calendarConnectedAt: null }],
    ['never chose a calendar', { calendarSyncId: null }],
  ])('does nothing when the tutor %s', async (_case, overrides) => {
    schedule(overrides);
    await refreshBeforeBooking('t');
    expect(sync).not.toHaveBeenCalled();
  });

  it('does nothing for a tutor without a schedule', async () => {
    repo.findScheduleByUserId.mockResolvedValue(null);
    await refreshBeforeBooking('t');
    expect(sync).not.toHaveBeenCalled();
  });

  it('retries after a failed sync, even a recent one', async () => {
    schedule({ calendarLastSyncOk: false, calendarLastSyncedAt: ago(1_000) });
    await refreshBeforeBooking('t');
    expect(sync).toHaveBeenCalled();
  });

  it('lets the booking go on when Google fails', async () => {
    schedule();
    sync.mockRejectedValue(new Error('Google down'));
    await expect(refreshBeforeBooking('t')).resolves.toBeUndefined();
  });

  it('lets the booking go on when Google does not answer in 6 s', async () => {
    jest.useFakeTimers();
    schedule();
    sync.mockReturnValue(new Promise(() => {}));
    const waiting = refreshBeforeBooking('t');
    await jest.advanceTimersByTimeAsync(6_000);
    await expect(waiting).resolves.toBeUndefined();
    jest.useRealTimers();
  });
});
