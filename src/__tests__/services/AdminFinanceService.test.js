/** The refunds screen shows the 4x1000 of the transfer: its rate must reach it. */
import { AdminFinanceService } from '@/app/services/core/AdminFinanceService';
import { authFetch } from '@/app/services/authFetch';

jest.mock('@/app/services/authFetch', () => ({ authFetch: jest.fn(), authFetchBlob: jest.fn() }));

it('listSessionRefunds hands over everything the screen reads', async () => {
  const data = { success: true, pending: [], refunded: [], events: [], gmfRate: 0.004 };
  authFetch.mockResolvedValue({ ok: true, status: 200, data });
  expect(await AdminFinanceService.listSessionRefunds()).toEqual(data);
});
