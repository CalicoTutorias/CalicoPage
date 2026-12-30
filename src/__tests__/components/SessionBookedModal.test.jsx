/**
 * Component tests — SessionBookedModal
 *
 * Layers:
 *   - Interaction (RTL + userEvent): close button, overlay click, content click,
 *     copy
 *   - DOM snapshot: stable structural pin for the booked-as-student variant
 */

import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SessionBookedModal from '@/app/components/SessionBookedModal/SessionBookedModal';

// i18n: pin only the keys this component reads. Inlined (not from helpers/)
// because jest.mock factories are hoisted above imports.
jest.mock('@/lib/i18n', () => {
  const overrides = {
    'availability.bookedModal.reservedTitle': '¡Recibimos tu reserva!',
    'availability.bookedModal.thanksStudent': 'Gracias por reservar tu tutoría.',
    'availability.bookedModal.statusStudent': 'Ya le pedimos a tu tutor que la confirme.',
    'availability.bookedModal.scheduled':     'Programada para el {date} a las {time}.',
    'availability.bookedModal.ok':             'Entendido',
    'common.tutor':   'tutor',
    'common.student': 'estudiante',
  };
  return {
    useI18n: () => ({
      t: (key, params) => {
        let out = overrides[key] ?? key;
        if (params && typeof out === 'string') {
          for (const [k, v] of Object.entries(params)) {
            out = out.replace(new RegExp(`{${k}}`, 'g'), String(v));
          }
        }
        return out;
      },
      locale: 'es',
    }),
  };
});

// Pin the timezone helpers so date/time strings are deterministic.
jest.mock('@/shared/utils/timezone', () => ({
  formatColombiaDate: () => '15 de abril de 2026',
  formatColombiaTme:  () => '10:00 a. m.',
}));

// next/image: render a plain <img> so jsdom can find it via alt text.
jest.mock('next/image', () => ({
  __esModule: true,
  default: (props) => {
    // eslint-disable-next-line jsx-a11y/alt-text, @next/next/no-img-element
    return <img {...props} />;
  },
}));

// ─── fixtures ───────────────────────────────────────────────────────

function makeSessionData(overrides = {}) {
  return {
    scheduledDateTime: new Date('2026-04-15T15:00:00.000Z'),
    tutorName: 'Carlos Tutor',
    studentName: 'Laura Estudiante',
    studentEmail: 'laura@test.co',
    course: 'Cálculo I',
    location: 'Google Meet',
    googleMeetLink: 'https://meet.google.com/abc-defg-hij',
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

// ─── Visibility ─────────────────────────────────────────────────────

describe('SessionBookedModal — visibility', () => {
  it('test_should_not_render_when_isOpen_is_false', () => {
    const { container } = render(
      <SessionBookedModal isOpen={false} onClose={jest.fn()} sessionData={makeSessionData()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('test_should_not_render_when_sessionData_is_null', () => {
    const { container } = render(
      <SessionBookedModal isOpen={true} onClose={jest.fn()} sessionData={null} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('test_should_render_when_open_with_session_data', () => {
    render(
      <SessionBookedModal isOpen={true} onClose={jest.fn()} sessionData={makeSessionData()} />,
    );
    expect(screen.getByRole('button', { name: /entendido/i })).toBeInTheDocument();
  });
});

// ─── Copy ───────────────────────────────────────────────────────────

describe('SessionBookedModal — copy', () => {
  it('test_should_say_the_tutor_still_has_to_confirm_and_no_error_about_the_missing_link', () => {
    render(
      <SessionBookedModal isOpen={true} onClose={jest.fn()} sessionData={makeSessionData({ location: 'Virtual', googleMeetLink: null })} />,
    );
    expect(screen.getByRole('heading', { name: '¡Recibimos tu reserva!' })).toBeInTheDocument();
    expect(screen.getByText('Ya le pedimos a tu tutor que la confirme.')).toBeInTheDocument();
    expect(screen.queryByText(/hubo un error/i)).not.toBeInTheDocument();
  });
});

// ─── Optional fields ────────────────────────────────────────────────

describe('SessionBookedModal — optional fields', () => {
  it('test_should_not_render_location_section_when_no_location_present', () => {
    render(
      <SessionBookedModal
        isOpen={true}
        onClose={jest.fn()}
        sessionData={makeSessionData({ location: null })}
      />
    );
    expect(screen.queryByText('Ubicación')).not.toBeInTheDocument();
  });

it('test_should_not_render_meet_link_section_when_no_link_present', () => {
    render(
      <SessionBookedModal
        isOpen={true}
        onClose={jest.fn()}
        sessionData={makeSessionData({ googleMeetLink: null })}
      />
    );
    expect(screen.queryByText('Enlace de reunión')).not.toBeInTheDocument();
  });
});

// ─── Interaction — close ────────────────────────────────────────────

describe('SessionBookedModal — close behaviors', () => {
  it('test_should_call_onClose_when_OK_button_clicked', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    render(
      <SessionBookedModal isOpen={true} onClose={onClose} sessionData={makeSessionData()} />,
    );

    await user.click(screen.getByRole('button', { name: /entendido/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('test_should_call_onClose_when_overlay_clicked', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const { container } = render(
      <SessionBookedModal isOpen={true} onClose={onClose} sessionData={makeSessionData()} />,
    );

    await user.click(container.querySelector('.session-booked-overlay'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('test_should_not_call_onClose_when_modal_content_clicked', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const { container } = render(
      <SessionBookedModal isOpen={true} onClose={onClose} sessionData={makeSessionData()} />,
    );

    // Click on a label inside the modal — must not bubble up to the overlay handler
    await user.click(container.querySelector('.session-booked-modal'));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('test_should_call_onClose_when_cat_illustration_clicked', async () => {
    const user = userEvent.setup();
    const onClose = jest.fn();
    const { container } = render(
      <SessionBookedModal isOpen={true} onClose={onClose} sessionData={makeSessionData()} />,
    );

    await user.click(container.querySelector('.cat-illustration'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

// ─── DOM snapshot ───────────────────────────────────────────────────

describe('SessionBookedModal — DOM snapshots', () => {
  it('test_should_match_snapshot_for_student_view', () => {
    const { asFragment } = render(
      <SessionBookedModal isOpen={true} onClose={jest.fn()} sessionData={makeSessionData()} />,
    );
    expect(asFragment()).toMatchSnapshot();
  });

  it('test_should_match_snapshot_for_tutor_view_without_optional_fields', () => {
    const { asFragment } = render(
      <SessionBookedModal
        isOpen={true}
        onClose={jest.fn()}
        sessionData={makeSessionData({ location: null, googleMeetLink: null })}
        userType="tutor"
      />,
    );
    expect(asFragment()).toMatchSnapshot();
  });
});
