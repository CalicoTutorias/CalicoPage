/**
 * @jest-environment node
 *
 * Regla "¿este tutor aparece para los estudiantes?" —
 * src/shared/availability/listing-visibility.js
 */

const {
  startOfTodayAsDbDate,
  futureAvailabilityWhere,
  listingCandidateWhere,
  hasBookableFutureBlocks,
  deriveIsListed,
  listingHiddenReasons,
  hasProfilePhoto,
  isHiddenFromStudents,
  isHiddenForMissingPhoto,
  isHiddenForAvailability,
  LISTING_HIDDEN_REASON,
} = require('@/shared/availability/listing-visibility');

describe('startOfTodayAsDbDate', () => {
  it('returns UTC midnight of the civil date in the given timezone', () => {
    // 2026-09-10 02:30 UTC is still 2026-09-09 in Bogotá (UTC-5)
    const now = new Date('2026-09-10T02:30:00.000Z');
    expect(startOfTodayAsDbDate(now, 'America/Bogota').toISOString()).toBe('2026-09-09T00:00:00.000Z');
    expect(startOfTodayAsDbDate(now, 'UTC').toISOString()).toBe('2026-09-10T00:00:00.000Z');
  });
});

describe('futureAvailabilityWhere', () => {
  it('matches recurring blocks or specific dates from today on', () => {
    const today = new Date('2026-09-10T00:00:00.000Z');
    expect(futureAvailabilityWhere(today)).toEqual({
      OR: [
        { recurring: true },
        { specificDate: { gte: today } },
      ],
    });
  });
});

describe('listingCandidateWhere (paso 1, pre-filtro en BD)', () => {
  it('requires approved + active and at least one future block, honouring busy sync mode', () => {
    const today = new Date('2026-09-10T00:00:00.000Z');
    const where = listingCandidateWhere(today);

    expect(where.isTutorApproved).toBe(true);
    expect(where.isActive).toBe(true);
    // F9.3: sin foto no es candidato.
    expect(where.NOT).toEqual([{ profilePictureUrl: null }, { profilePictureUrl: '' }]);
    expect(where.OR).toHaveLength(4);

    // Without a schedule, any future block counts.
    expect(where.OR[0]).toEqual({
      schedule: null,
      availabilities: { some: futureAvailabilityWhere(today) },
    });

    // In "busy" mode only calendar_sync blocks are published.
    const busyBranch = where.OR[3];
    expect(busyBranch.schedule).toEqual({ calendarSyncMode: 'busy' });
    expect(busyBranch.availabilities.some.source).toBe('calendar_sync');
  });
});

describe('hasBookableFutureBlocks', () => {
  it('is false with no future blocks', () => {
    expect(hasBookableFutureBlocks([], null)).toBe(false);
    expect(hasBookableFutureBlocks(undefined, null)).toBe(false);
  });

  it('is true with any block in "available" mode (default)', () => {
    expect(hasBookableFutureBlocks([{ source: 'manual' }], null)).toBe(true);
    expect(hasBookableFutureBlocks([{ source: 'manual' }], { calendarSyncMode: 'available' })).toBe(true);
  });

  it('ignores manual base blocks in "busy" mode', () => {
    const busy = { calendarSyncMode: 'busy' };
    expect(hasBookableFutureBlocks([{ source: 'manual' }], busy)).toBe(false);
    expect(hasBookableFutureBlocks([{ source: 'manual' }, { source: 'calendar_sync' }], busy)).toBe(true);
  });
});

describe('deriveIsListed (paso 2, foto + horas libres mínimas)', () => {
  const minListingMinutes = 180; // 3 h
  const hasPhoto = true;

  it('is false without bookable blocks, whatever the minutes', () => {
    expect(deriveIsListed({ hasBookableBlocks: false, minutes: 600, minListingMinutes, hasPhoto })).toBe(false);
  });

  it('is false with zero or too few free minutes', () => {
    expect(deriveIsListed({ hasBookableBlocks: true, minutes: 0, minListingMinutes, hasPhoto })).toBe(false);
    expect(deriveIsListed({ hasBookableBlocks: true, minutes: 179, minListingMinutes, hasPhoto })).toBe(false);
  });

  it('is true from exactly the minimum upwards', () => {
    expect(deriveIsListed({ hasBookableBlocks: true, minutes: 180, minListingMinutes, hasPhoto })).toBe(true);
    expect(deriveIsListed({ hasBookableBlocks: true, minutes: 600, minListingMinutes, hasPhoto })).toBe(true);
  });

  it('is false without a photo, even with plenty of hours (F9.3)', () => {
    expect(deriveIsListed({ hasBookableBlocks: true, minutes: 600, minListingMinutes, hasPhoto: false })).toBe(false);
    // Missing data is not a photo: the tutor stays hidden.
    expect(deriveIsListed({ hasBookableBlocks: true, minutes: 600, minListingMinutes })).toBe(false);
  });
});

describe('listingHiddenReasons', () => {
  const minListingMinutes = 180;

  it('is empty when the tutor is listed', () => {
    expect(listingHiddenReasons({ hasBookableBlocks: true, minutes: 180, minListingMinutes, hasPhoto: true })).toEqual([]);
  });

  it('names each missing piece, photo first', () => {
    expect(listingHiddenReasons({ hasBookableBlocks: true, minutes: 600, minListingMinutes, hasPhoto: false }))
      .toEqual([LISTING_HIDDEN_REASON.PHOTO]);
    expect(listingHiddenReasons({ hasBookableBlocks: false, minutes: 0, minListingMinutes, hasPhoto: true }))
      .toEqual([LISTING_HIDDEN_REASON.AVAILABILITY]);
    expect(listingHiddenReasons({ hasBookableBlocks: true, minutes: 179, minListingMinutes, hasPhoto: false }))
      .toEqual(['photo', 'availability']);
  });

  it('treats non-numeric minutes as not enough', () => {
    expect(listingHiddenReasons({ hasBookableBlocks: true, minutes: NaN, minListingMinutes, hasPhoto: true }))
      .toEqual(['availability']);
  });
});

describe('hasProfilePhoto', () => {
  it('accepts any stored URL, uploaded or from Google', () => {
    expect(hasProfilePhoto('https://bucket.s3.amazonaws.com/profile-pictures/u/a.webp')).toBe(true);
    expect(hasProfilePhoto('https://lh3.googleusercontent.com/a/abc=s96-c')).toBe(true);
  });

  it('rejects empty values', () => {
    for (const value of [null, undefined, '', '   ', 42, {}]) {
      expect(hasProfilePhoto(value)).toBe(false);
    }
  });
});

describe('isHiddenFromStudents', () => {
  it('is true only when the status object explicitly says isListed === false', () => {
    expect(isHiddenFromStudents({ isListed: false })).toBe(true);
    expect(isHiddenFromStudents({ isListed: true })).toBe(false);
    expect(isHiddenFromStudents({})).toBe(false);
    expect(isHiddenFromStudents(null)).toBe(false);
    expect(isHiddenFromStudents(undefined)).toBe(false);
  });
});

describe('isHiddenForMissingPhoto / isHiddenForAvailability', () => {
  it('reads the reasons of a hidden tutor', () => {
    const onlyPhoto = { isListed: false, hiddenReasons: ['photo'] };
    const onlyHours = { isListed: false, hiddenReasons: ['availability'] };
    const both = { isListed: false, hiddenReasons: ['photo', 'availability'] };

    expect(isHiddenForMissingPhoto(onlyPhoto)).toBe(true);
    expect(isHiddenForAvailability(onlyPhoto)).toBe(false);
    expect(isHiddenForMissingPhoto(onlyHours)).toBe(false);
    expect(isHiddenForAvailability(onlyHours)).toBe(true);
    expect(isHiddenForMissingPhoto(both)).toBe(true);
    expect(isHiddenForAvailability(both)).toBe(true);
  });

  it('is false for a listed tutor, whatever the reasons say', () => {
    const listed = { isListed: true, hiddenReasons: ['photo'] };
    expect(isHiddenForMissingPhoto(listed)).toBe(false);
    expect(isHiddenForAvailability(listed)).toBe(false);
    expect(isHiddenForMissingPhoto(null)).toBe(false);
    expect(isHiddenForAvailability(undefined)).toBe(false);
  });

  it('assumes the schedule when an older response has no reasons', () => {
    expect(isHiddenForAvailability({ isListed: false })).toBe(true);
    expect(isHiddenForMissingPhoto({ isListed: false })).toBe(false);
  });
});

describe('primeros pasos del semestre (F9.8)', () => {
  const { isHiddenForOnboarding, listingHiddenReasons } = require('@/shared/availability/listing-visibility');
  const ready = { hasBookableBlocks: true, minutes: 600, minListingMinutes: 180, hasPhoto: true };

  it('sin terminarlos no aparece; sin el dato no cambia nada', () => {
    expect(listingHiddenReasons({ ...ready, onboardingPending: true })).toEqual(['onboarding']);
    expect(listingHiddenReasons(ready)).toEqual([]);
  });

  it('se distingue de los otros motivos', () => {
    expect(isHiddenForOnboarding({ isListed: false, hiddenReasons: ['onboarding'] })).toBe(true);
    expect(isHiddenForOnboarding({ isListed: false, hiddenReasons: ['photo'] })).toBe(false);
    expect(isHiddenForOnboarding({ isListed: false })).toBe(false);
    expect(isHiddenForOnboarding(null)).toBe(false);
  });
});
