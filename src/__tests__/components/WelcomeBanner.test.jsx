import { render, screen } from '@testing-library/react';
import WelcomeBanner from '@/app/components/Welcome/Welcome';
import { greetingLine, openSessions } from '@/app/components/Welcome/greetingLine';

jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      locale: 'es',
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
      formatDate: () => 'el lunes',
    }),
  };
});

const NOW = new Date('2027-02-10T15:00:00Z');
const at = (hours) => new Date(NOW.getTime() + hours * 3_600_000).toISOString();
const session = (status, from, course = 'Cálculo') => ({
  status, startTimestamp: at(from), endTimestamp: at(from + 1), course: { name: course },
});

describe('greetingLine', () => {
  const line = (sessions, isTutor = false) => greetingLine(sessions, { isTutor, now: NOW });

  it('test_should_name_the_nearest_accepted_session_before_a_request', () => {
    const next = session('Accepted', 5);
    expect(line([session('Accepted', 9), session('Pending', 2), next], true)).toEqual({ key: 'next', session: next });
  });

  it('test_should_say_when_a_session_is_in_progress', () => {
    expect(line([session('Accepted', -0.5)]).key).toBe('live');
  });

  it('test_should_count_the_requests_a_tutor_has_not_answered', () => {
    expect(line([session('Pending', 2)], true)).toEqual({ key: 'oneRequest', count: 1 });
    expect(line([session('Pending', 2), session('Pending', 3)], true)).toEqual({ key: 'requests', count: 2 });
  });

  it('test_should_tell_a_student_that_the_tutor_has_not_answered', () => {
    expect(line([session('Pending', 2)]).key).toBe('waiting');
  });

  it('test_should_ignore_what_is_over_or_canceled', () => {
    const sessions = [session('Accepted', -5), session('Canceled', 5), session('Completed', -9)];
    expect(openSessions(sessions, NOW)).toEqual([]);
    expect(line(sessions).key).toBe('emptyStudent');
    expect(line(sessions, true).key).toBe('emptyTutor');
  });
});

describe('WelcomeBanner', () => {
  it.each([[false, 'student'], [true, 'tutor']])('test_should_greet_both_roles_with_one_line_and_no_buttons (tutor: %s)', (isTutor, role) => {
    const soon = new Date(Date.now() + 3_600_000);
    const { container } = render(
      <WelcomeBanner
        usuario="Ana María Pérez"
        isTutor={isTutor}
        sessions={[{ status: 'Accepted', startTimestamp: soon, endTimestamp: new Date(+soon + 3_600_000), course: { name: 'Física' } }]}
      />,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Hola, Ana$/);
    expect(screen.getByText(/Física/)).not.toHaveTextContent(/\{\w+\}/);
    expect(container.querySelector('section')).toHaveAttribute('data-role', role);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('test_should_show_the_given_line_instead_of_the_sessions', () => {
    render(<WelcomeBanner usuario="Luis" isTutor sessions={[]} line="Te faltan 3 pasos" />);
    expect(screen.getByText('Te faltan 3 pasos')).toBeInTheDocument();
  });

  it('test_should_greet_without_a_name_when_there_is_none', () => {
    render(<WelcomeBanner usuario="" />);
    expect(screen.getByRole('heading', { level: 1 })).not.toHaveTextContent(/undefined|\{/);
  });
});
