/**
 * El acceso directo al panel de administración del header.
 *
 * En el monolito lo ve una cuenta ADMIN. En el sitio público separado
 * (NEXT_PUBLIC_APP_TARGET=front) no lo ve nadie: el panel es otro sitio.
 */
import React from 'react';
import { render } from '@testing-library/react';

const mockUser = {
  isLoggedIn: true,
  isAdmin: true,
  isTutorApproved: false,
  isTutorRequested: false,
  name: 'Ada Admin',
  email: 'ada@example.com',
  profilePictureUrl: null,
};

jest.mock('next/image', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../context/SecureAuthContext', () => ({
  useAuth: () => ({ user: mockUser, logout: jest.fn(), loading: false }),
}));
jest.mock('../../NotificationDropdown/NotificationDropdown', () => ({ __esModule: true, default: () => null }));
jest.mock('../../LocaleSwitcher', () => ({ __esModule: true, default: () => null }));
jest.mock('../../../services/core/NotificationService', () => ({ NotificationService: {} }));

// El valor real sale de NEXT_PUBLIC_APP_TARGET al cargar el módulo; aquí se
// controla por test. Lo que decide ese valor se prueba al final del archivo.
let mockHasAdminPanel = true;
jest.mock('@/config/app-target', () => ({
  get HAS_ADMIN_PANEL() {
    return mockHasAdminPanel;
  },
}));

import Header from '../Header';

function renderHeader({ hasAdminPanel }) {
  mockHasAdminPanel = hasAdminPanel;
  return render(<Header />);
}

const adminLinks = (container) => container.querySelectorAll('a[href^="/home/admin"]');

describe('Header — acceso al panel de administración', () => {
  afterEach(() => {
    mockUser.isAdmin = true;
  });

  it('monolito: una cuenta ADMIN ve el acceso al panel', () => {
    const { container } = renderHeader({ hasAdminPanel: true });
    expect(adminLinks(container)).toHaveLength(1);
  });

  it('monolito: una cuenta que no es ADMIN no lo ve', () => {
    mockUser.isAdmin = false;
    const { container } = renderHeader({ hasAdminPanel: true });
    expect(adminLinks(container)).toHaveLength(0);
  });

  it('sitio público separado: ni una cuenta ADMIN ve el acceso al panel', () => {
    const { container } = renderHeader({ hasAdminPanel: false });
    expect(adminLinks(container)).toHaveLength(0);
    // El resto del header de una sesión iniciada sigue ahí.
    expect(container.querySelector('a.profile-btn--avatar')).not.toBeNull();
  });
});

describe('config/app-target', () => {
  const ORIGINAL = process.env.NEXT_PUBLIC_APP_TARGET;
  const load = (target) => {
    if (target === undefined) delete process.env.NEXT_PUBLIC_APP_TARGET;
    else process.env.NEXT_PUBLIC_APP_TARGET = target;
    let value;
    jest.isolateModules(() => {
      value = jest.requireActual('@/config/app-target').HAS_ADMIN_PANEL;
    });
    return value;
  };

  afterEach(() => {
    if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_APP_TARGET;
    else process.env.NEXT_PUBLIC_APP_TARGET = ORIGINAL;
  });

  it('sin la variable (monolito) el panel es parte de la app', () => {
    expect(load(undefined)).toBe(true);
  });

  it('con NEXT_PUBLIC_APP_TARGET=front no hay panel', () => {
    expect(load('front')).toBe(false);
  });
});
