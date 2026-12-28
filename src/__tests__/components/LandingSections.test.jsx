import { act, fireEvent, render, screen } from '@testing-library/react';
import SessionExample from '@/app/components/Landing/SessionExample';
import Benefits from '@/app/components/Landing/Benefits';
import SubjectsExplorer from '@/app/components/Landing/SubjectsExplorer';
import CourseSearch from '@/app/components/Landing/CourseSearch';
import { LandingService } from '@/app/services/core/LandingService';
import es from '@/lib/i18n/locales/es.json';
import en from '@/lib/i18n/locales/en.json';

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/lib/i18n', () => ({
  useI18n: () => ({
    locale: 'es',
    t: (key, vars) => [key, ...Object.values(vars ?? {})].join(' '),
    formatCurrency: (value) => `$${value}`,
    formatDate: (value) => value,
  }),
}));
jest.mock('@/app/services/core/LandingService', () => ({ LandingService: { getExample: jest.fn() } }));

const course = (n, overrides = {}) => ({
  id: `c${n}`, name: `Materia ${n}`, code: `ISIS10${n}`, basePrice: '35000', approvedTutorCount: n, availableTutorCount: 0,
  career: { id: 'isis', code: 'ISIS', name: 'Sistemas' }, ...overrides,
});

beforeEach(() => jest.clearAllMocks());

describe('SessionExample', () => {
  it('test_should_open_the_times_of_the_course_of_the_real_hour', async () => {
    LandingService.getExample.mockResolvedValue({
      course: { id: 'c1', name: 'Cálculo', code: 'MATE1203', career: { name: 'Matemáticas' } },
      tutor: { firstName: 'Laura', photoUrl: null, rating: 4.8, reviewCount: 12 },
      startTimestamp: '2026-12-30T14:00:00.000Z', durationMinutes: 60, price: 45000,
    });
    render(<SessionExample courses={[]} />);
    expect(await screen.findByText('Laura')).toBeInTheDocument();
    expect(screen.getByText('$45000')).toBeInTheDocument();
    expect(screen.getByRole('link')).toHaveAttribute('href', '/home/buscar-tutores?courseId=c1');
  });

  it('test_should_label_the_sample_and_name_no_tutor_when_there_is_no_hour', async () => {
    LandingService.getExample.mockResolvedValue(null);
    render(<SessionExample courses={[course(1), course(3), course(2)]} />);
    expect(await screen.findByText('landing.example.sample')).toBeInTheDocument();
    expect(screen.getByText('Materia 3')).toBeInTheDocument();
    expect(screen.getByText('landing.example.sampleTutor')).toBeInTheDocument();
    expect(screen.queryByText('landing.example.available')).toBeNull();
  });

  it('test_should_show_nothing_when_neither_the_hour_nor_the_catalogue_load', async () => {
    LandingService.getExample.mockResolvedValue(null);
    const { container } = render(<SessionExample courses={[]} />);
    await act(async () => {});
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Benefits', () => {
  const lit = () => screen.getAllByRole('button').findIndex((card) => card.getAttribute('aria-pressed') === 'true');
  const wait = (ms) => act(() => { jest.advanceTimersByTime(ms); });
  const reduceMotion = (matches) => { window.matchMedia = jest.fn(() => ({ matches })); };

  beforeEach(() => { jest.useFakeTimers(); reduceMotion(false); });
  afterEach(() => jest.useRealTimers());

  it('test_should_move_every_five_seconds_and_go_round', () => {
    render(<Benefits view="student" />);
    expect(lit()).toBe(0);
    wait(5000);
    expect(lit()).toBe(1);
    wait(15000);
    expect(lit()).toBe(0);
  });

  it('test_should_wait_while_the_focus_is_inside', () => {
    render(<Benefits view="student" />);
    const [card] = screen.getAllByRole('button');
    fireEvent.focus(card);
    wait(20000);
    expect(lit()).toBe(0);
    fireEvent.blur(card);
    wait(5000);
    expect(lit()).toBe(1);
  });

  it('test_should_stay_on_the_one_that_was_picked', () => {
    render(<Benefits view="tutor" />);
    fireEvent.click(screen.getAllByRole('button')[2]);
    wait(20000);
    expect(lit()).toBe(2);
  });

  it('test_should_not_move_with_reduced_motion_but_can_be_picked', () => {
    reduceMotion(true);
    render(<Benefits view="student" />);
    wait(20000);
    expect(lit()).toBe(0);
    fireEvent.click(screen.getAllByRole('button')[3]);
    expect(lit()).toBe(3);
  });
});

describe('SubjectsExplorer', () => {
  const nine = Array.from({ length: 9 }, (_, i) => course(i + 1));

  it('test_should_show_eight_courses_of_the_career_and_a_link_to_all', () => {
    render(<SubjectsExplorer courses={nine} />);
    fireEvent.click(screen.getByRole('button', { name: /Sistemas/ }));
    expect(screen.getByRole('heading', { name: 'Sistemas' })).toHaveFocus();
    expect(screen.getAllByRole('link', { name: /^Materia/ })).toHaveLength(8);
    expect(screen.getByRole('link', { name: 'landing.subjects.showAll 9' }))
      .toHaveAttribute('href', '/home/buscar-tutores?career=ISIS');

    fireEvent.click(screen.getByRole('button', { name: 'landing.subjects.back' }));
    expect(screen.getByRole('button', { name: /Sistemas/ })).toHaveFocus();
  });

  it('test_should_not_link_to_all_when_every_course_is_there', () => {
    render(<SubjectsExplorer courses={nine.slice(1)} />);
    fireEvent.click(screen.getByRole('button', { name: /Sistemas/ }));
    expect(screen.queryByRole('link', { name: /showAll/ })).toBeNull();
  });
});

describe('CourseSearch', () => {
  it.each([
    ['  cálculo & más ', '/home/buscar-tutores?search=c%C3%A1lculo%20%26%20m%C3%A1s'],
    ['   ', '/home/buscar-tutores'],
  ])('test_should_go_to_the_search_with_the_text: "%s"', (text, url) => {
    render(<CourseSearch />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: text } });
    fireEvent.submit(screen.getByRole('search'));
    expect(mockPush).toHaveBeenCalledWith(url);
  });
});

it('test_should_not_sell_calico_as_peer_support_in_either_language', () => {
  const texts = JSON.stringify([es.landing, es.auth.brand, en.landing, en.auth.brand]);
  expect(texts).not.toMatch(/pares|compañeros|estudiantes destacados|entre estudiantes|\bpeers?\b|outstanding/i);
});
