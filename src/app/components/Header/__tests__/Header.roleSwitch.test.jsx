/**
 * El switch de rol del header: solo lo ve quien puede ser tutor, y la página
 * cambia de rol después de que se alcance a ver el deslizamiento.
 */
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

const mockUser = {
  isLoggedIn: true,
  isAdmin: false,
  isTutorApproved: true,
  tutorApplicationStatus: null,
  name: 'Tina Tutora',
  profilePictureUrl: null,
};

jest.mock('next/image', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../context/SecureAuthContext', () => ({
  useAuth: () => ({ user: mockUser, logout: jest.fn(), loading: false }),
}));
jest.mock('../../NotificationDropdown/NotificationDropdown', () => ({ __esModule: true, default: () => null }));
jest.mock('../../LocaleSwitcher', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../services/core/NotificationService', () => ({ NotificationService: {} }));
// jsdom solo sabe navegar a un hash; con eso basta para ver a dónde va.
jest.mock('../../../../routes', () => {
  const actual = jest.requireActual('../../../../routes');
  return {
    __esModule: true,
    default: { ...(actual.default ?? actual), HOME: '#student-home', TUTOR_INICIO: '#tutor-home' },
  };
});

import Header from '../Header';

const roleSwitch = () => screen.queryByRole('switch');

describe('Header — switch de rol', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    window.location.hash = '';
    mockUser.isTutorApproved = true;
    mockUser.tutorApplicationStatus = null;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('quien solo es estudiante no ve ni switch ni etiqueta', () => {
    mockUser.isTutorApproved = false;
    const { container } = render(<Header />);
    expect(roleSwitch()).toBeNull();
    expect(container.querySelector('.role-badge')).toBeNull();
  });

  it('con la solicitud pendiente se ve la etiqueta, no el switch', () => {
    mockUser.isTutorApproved = false;
    mockUser.tutorApplicationStatus = 'Pending';
    const { container } = render(<Header />);
    expect(roleSwitch()).toBeNull();
    expect(container.querySelector('.role-badge--pending')).not.toBeNull();
  });

  it('un tutor aprobado pasa de estudiante a tutor, y la página cambia al final', () => {
    render(<Header />);
    expect(roleSwitch()).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(roleSwitch());
    expect(roleSwitch()).toHaveAttribute('aria-checked', 'true');
    expect(localStorage.getItem('rol')).toBe('tutor');
    expect(window.location.hash).toBe('');

    act(() => jest.runAllTimers());
    expect(window.location.hash).toBe('#tutor-home');
  });

  it('respeta el rol guardado y vuelve a estudiante', () => {
    localStorage.setItem('rol', 'tutor');
    render(<Header />);
    expect(roleSwitch()).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(roleSwitch());
    act(() => jest.runAllTimers());
    expect(localStorage.getItem('rol')).toBe('student');
    expect(window.location.hash).toBe('#student-home');
  });

  it('dos toques seguidos dejan el rol y la página de acuerdo', () => {
    render(<Header />);
    fireEvent.click(roleSwitch());
    fireEvent.click(roleSwitch());
    act(() => jest.runAllTimers());
    expect(localStorage.getItem('rol')).toBe('student');
    expect(window.location.hash).toBe('#student-home');
  });
});
