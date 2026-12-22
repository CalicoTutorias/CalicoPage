/**
 * The red "your profile is not visible to students" alert (F9.3): it says what
 * is missing (the profile photo, enough free hours, or both) and offers one
 * button per missing piece. The tutor-zone banner shows it even when the
 * traffic light is green, because a photo is missing.
 */

import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';

let mockLocale = 'en';
jest.mock('@/lib/i18n', () => {
  const locales = { en: require('@/lib/i18n/locales/en.json'), es: require('@/lib/i18n/locales/es.json') };
  return {
    useI18n: () => {
      const dict = locales[mockLocale];
      const get = (path) => path.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), dict) ?? path;
      const t = (key, vars = {}) => Object.entries(vars).reduce((s, [k, v]) => s.replace(`{${k}}`, String(v)), get(key));
      return { t, locale: mockLocale };
    },
  };
});

let mockPathname = '/tutor/inicio';
jest.mock('next/navigation', () => ({ usePathname: () => mockPathname }));

const mockUser = { isLoggedIn: true, isTutor: true };
jest.mock('@/app/context/SecureAuthContext', () => ({
  useAuth: () => ({ user: mockUser, loading: false }),
}));

jest.mock('@/app/services/core/AvailabilityService', () => ({
  AvailabilityService: { getMyAvailabilityStatus: jest.fn() },
}));

const { AvailabilityService } = require('@/app/services/core/AvailabilityService');
const {
  default: AvailabilityNudgeBanner,
  HiddenProfileAlert,
} = require('@/app/components/AvailabilityNudgeBanner/AvailabilityNudgeBanner');

const BASE = { minListingHours: 3, windowDays: 7, thresholdHours: 10 };
const ONLY_PHOTO = { ...BASE, status: 'ok', hours: 20, hasAnyBlocks: true, isListed: false, hiddenReasons: ['photo'] };
const ONLY_HOURS = { ...BASE, status: 'low', hours: 2, hasAnyBlocks: true, isListed: false, hiddenReasons: ['availability'] };
const BOTH = { ...BASE, status: 'not_configured', hours: 0, hasAnyBlocks: false, isListed: false, hiddenReasons: ['photo', 'availability'] };

beforeEach(() => {
  mockLocale = 'en';
  mockPathname = '/tutor/inicio';
  AvailabilityService.getMyAvailabilityStatus.mockReset();
});

describe('HiddenProfileAlert', () => {
  it('test_should_ask_only_for_the_photo_when_the_hours_are_fine', () => {
    render(<HiddenProfileAlert availability={ONLY_PHOTO} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Your profile is not visible to students');
    expect(screen.getByText(/Your profile photo is missing/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Upload my photo/ })).toHaveAttribute('href', '/home/profile#profile-photo');
    expect(screen.queryByRole('link', { name: /Publish my schedule/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/free hours/)).not.toBeInTheDocument();
  });

  it('test_should_ask_only_for_the_schedule_when_the_photo_is_there', () => {
    render(<HiddenProfileAlert availability={ONLY_HOURS} />);

    expect(screen.getByText(/You only have 2 free hours in the next 7 days/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Publish my schedule/ })).toHaveAttribute('href', '/tutor/disponibilidad');
    expect(screen.queryByRole('link', { name: /Upload my photo/ })).not.toBeInTheDocument();
  });

  it('test_should_keep_the_old_schedule_alert_for_a_response_without_reasons', () => {
    const { hiddenReasons, ...older } = ONLY_HOURS;
    render(<HiddenProfileAlert availability={older} />);

    expect(screen.getByRole('link', { name: /Publish my schedule/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Upload my photo/ })).not.toBeInTheDocument();
    expect(hiddenReasons).toEqual(['availability']);
  });

  it('test_should_ask_for_both_with_one_button_each', () => {
    mockLocale = 'es';
    render(<HiddenProfileAlert availability={BOTH} />);

    expect(screen.getByText(/Te falta la foto de perfil/)).toBeInTheDocument();
    expect(screen.getByText(/No tienes disponibilidad publicada/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Subir mi foto/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Publicar mi horario/ })).toBeInTheDocument();
  });
});

describe('AvailabilityNudgeBanner', () => {
  it('test_should_show_the_red_alert_for_a_missing_photo_even_with_a_green_light', async () => {
    AvailabilityService.getMyAvailabilityStatus.mockResolvedValue(ONLY_PHOTO);

    render(<AvailabilityNudgeBanner />);

    expect(await screen.findByRole('link', { name: /Upload my photo/ })).toBeInTheDocument();
  });

  it('test_should_stay_quiet_when_the_tutor_is_listed_with_a_green_light', async () => {
    AvailabilityService.getMyAvailabilityStatus.mockResolvedValue({
      ...BASE, status: 'ok', hours: 20, hasAnyBlocks: true, isListed: true, hiddenReasons: [],
    });

    const { container } = render(<AvailabilityNudgeBanner />);

    await waitFor(() => expect(AvailabilityService.getMyAvailabilityStatus).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('test_should_refresh_when_the_profile_page_reports_a_new_photo', async () => {
    AvailabilityService.getMyAvailabilityStatus
      .mockResolvedValueOnce(ONLY_PHOTO)
      .mockResolvedValueOnce({ ...ONLY_PHOTO, isListed: true, hiddenReasons: [] });

    const { container } = render(<AvailabilityNudgeBanner />);
    expect(await screen.findByRole('link', { name: /Upload my photo/ })).toBeInTheDocument();

    window.dispatchEvent(new Event('availability-updated'));

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
