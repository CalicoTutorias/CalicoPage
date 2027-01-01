import { act, fireEvent, render, screen } from '@testing-library/react';
import CompleteProfilePage from '@/app/home/completar-perfil/page';
import { UserService } from '@/app/services/core/UserService';

jest.mock('next/navigation', () => {
  const router = { push: jest.fn(), replace: jest.fn() };
  const params = new URLSearchParams();
  return { useRouter: () => router, useSearchParams: () => params };
});
const mockAuth = {
  user: { isLoggedIn: true, uid: 'u1', phone: '', careerId: 'c1', university: null },
  loading: false,
  refreshUserData: jest.fn().mockResolvedValue(true),
};
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@/app/services/core/UserService', () => ({ UserService: { updateUser: jest.fn() } }));

it('saves the chosen university with the phone and the career', async () => {
  global.fetch = jest.fn().mockResolvedValue({ json: async () => ({ success: true, majors: [{ id: 'c1', name: 'Física' }] }) });
  UserService.updateUser.mockResolvedValue({ success: true });
  const { container } = render(<CompleteProfilePage />);
  await screen.findByText('Física');
  fireEvent.change(container.querySelector('#complete-university'), { target: { value: 'unal' } });
  fireEvent.change(container.querySelector('input[type="tel"]'), { target: { value: '3001234567' } });
  await act(async () => { fireEvent.submit(container.querySelector('form')); });
  expect(UserService.updateUser).toHaveBeenCalledWith('u1', expect.objectContaining({ careerId: 'c1', university: 'unal' }));
});
