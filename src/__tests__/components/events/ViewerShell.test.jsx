/**
 * ViewerShell — /eventos and /repasos look like the rest of the app for whoever
 * has a session (student or tutor), and like the public pages for visitors.
 */
import React from 'react';
import { act, render, screen } from '@testing-library/react';
import ViewerShell from '@/app/components/ViewerShell/ViewerShell';

let mockAuth;
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@/app/components/Header/Header', () => ({ __esModule: true, default: () => <div>app header</div> }));
jest.mock('@/app/components/PublicShell/PublicHeader', () => ({ __esModule: true, default: () => <div>public header</div> }));
jest.mock('@/app/components/PublicShell/PublicFooter', () => ({ __esModule: true, default: () => <div>public footer</div> }));

const auth = (user, loading = false) => ({ loading, user });
const shell = () => <ViewerShell><p>repasos</p></ViewerShell>;
const zone = (container) => container.firstChild.className;

describe('ViewerShell', () => {
  beforeEach(() => localStorage.clear());

  it('student: the app header in the student zone', () => {
    mockAuth = auth({ isLoggedIn: true, isTutorApproved: false });
    localStorage.setItem('rol', 'tutor'); // left by another account
    const { container } = render(shell());
    expect(screen.getByText('app header')).toBeInTheDocument();
    expect(screen.queryByText('public footer')).toBeNull();
    expect(zone(container)).toContain('student-app-root');
  });

  it('approved tutor: the zone follows the view they are in', () => {
    mockAuth = auth({ isLoggedIn: true, isTutorApproved: true });
    localStorage.setItem('rol', 'tutor');
    const { container } = render(shell());
    expect(zone(container)).toContain('tutor-app-root');
    act(() => {
      localStorage.setItem('rol', 'student');
      window.dispatchEvent(new CustomEvent('role-change', { detail: 'student' }));
    });
    expect(zone(container)).toContain('student-app-root');
  });

  it('visitor: the public header and footer, and no app menu', () => {
    mockAuth = auth({ isLoggedIn: false });
    render(shell());
    expect(screen.getByText('public header')).toBeInTheDocument();
    expect(screen.getByText('public footer')).toBeInTheDocument();
    expect(screen.queryByText('app header')).toBeNull();
  });

  it('keeps the content mounted when the session is known', () => {
    mockAuth = auth({ isLoggedIn: false }, true);
    const { rerender } = render(shell());
    const content = screen.getByText('repasos');
    expect(screen.queryByText('public header')).toBeNull();
    mockAuth = auth({ isLoggedIn: true });
    rerender(shell());
    expect(screen.getByText('repasos')).toBe(content);
  });
});
