/** @jest-environment node */

jest.mock('@sentry/nextjs', () => ({
  withScope: jest.fn(),
  captureMessage: jest.fn(),
  captureException: jest.fn(),
  addBreadcrumb: jest.fn(),
}));

const user = { email: 'a@uniandes.edu.co', name: 'Ana Perez' };

beforeEach(() => {
  jest.resetModules();
  process.env.BREVO_API_KEY = 'key';
  process.env.BREVO_SENDER_EMAIL = 'no-reply@calico.test';
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
});

describe('sendEventEmail', () => {
  it('rejects with EMAIL_TEMPLATE_NOT_CONFIGURED while the template ID is null', async () => {
    const svc = await import('@/lib/services/email.service');
    svc.__setTemplateIdForTests('EVENT_REMINDER', null);
    expect(svc.isEventEmailConfigured('EVENT_REMINDER')).toBe(false);
    await expect(
      svc.sendEventEmail(svc.EVENT_EMAIL.REMINDER, { to: user, params: {} })
    ).rejects.toMatchObject({ code: 'EMAIL_TEMPLATE_NOT_CONFIGURED' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('sends templateId, params and the attachment when the template is configured', async () => {
    const svc = await import('@/lib/services/email.service');
    svc.__setTemplateIdForTests('EVENT_REMINDER', 99);
    expect(svc.isEventEmailConfigured('EVENT_REMINDER')).toBe(true);
    const attachment = [{ name: 'evento.ics', content: 'QUJD' }];
    await svc.sendEventEmail(svc.EVENT_EMAIL.REMINDER, { to: user, params: { NAME: 'Ana' }, attachment });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.templateId).toBe(99);
    expect(body.params).toEqual({ NAME: 'Ana' });
    expect(body.attachment).toEqual(attachment);
  });

  it('omits the attachment key when none is given', async () => {
    const svc = await import('@/lib/services/email.service');
    svc.__setTemplateIdForTests('EVENT_REMINDER', 99);
    await svc.sendEventEmail(svc.EVENT_EMAIL.REMINDER, { to: user, params: {} });
    expect('attachment' in JSON.parse(global.fetch.mock.calls[0][1].body)).toBe(false);
  });
});

describe('existing senders', () => {
  it('sendSessionConfirmedEmail sends no attachment key', async () => {
    const svc = await import('@/lib/services/email.service');
    await svc.sendSessionConfirmedEmail('a@uniandes.edu.co', {
      recipientName: 'Ana',
      tutorName: 'T',
      studentName: 'S',
      courseName: 'C',
      startTime: new Date(),
      endTime: new Date(),
      meetLink: 'https://meet.google.com/x',
    });
    expect(global.fetch).toHaveBeenCalled();
    expect('attachment' in JSON.parse(global.fetch.mock.calls[0][1].body)).toBe(false);
  });
});

describe('sendPackageExpiring', () => {
  const notice = {
    hoursLeft: 4.5, courseName: 'Cálculo', tutorName: 'Tomás', lastDay: new Date('2027-07-01T04:59:59.999Z'), bookLink: 'https://calico.test/x',
  };

  it('sends every param of the template, with the last day in Bogotá time', async () => {
    const svc = await import('@/lib/services/email.service');
    await svc.sendPackageExpiring(user, notice);
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.templateId).toBe(24);
    const html = require('node:fs').readFileSync('docs/emails/package-expiring.html', 'utf8').replace(/^\s*<!--[\s\S]*?-->/, '');
    const used = [...new Set([...html.matchAll(/params\.([A-Z_]+)/g)].map((m) => m[1]))].sort();
    expect(Object.keys(body.params).sort()).toEqual(used);
    expect(body.params).toMatchObject({ STUDENT_NAME: 'Ana Perez', HOURS_LEFT: '4.5', LAST_DAY: '30 de junio de 2027', BOOK_LINK: 'https://calico.test/x' });
  });

  it('sends nothing without its template', async () => {
    const svc = await import('@/lib/services/email.service');
    svc.__setTemplateIdForTests('PACKAGE_EXPIRING', null);
    expect(await svc.sendPackageExpiring(user, notice)).toBeNull();
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
