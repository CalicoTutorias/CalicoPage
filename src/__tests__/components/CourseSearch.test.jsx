/**
 * "Agendar": the course list and what it keeps in the URL. The history calls
 * are the real ones of jsdom; useSearchParams follows them, as in Next.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import BuscarTutores from '@/app/home/buscar-tutores/page';
import { TutorSearchService } from '@/app/services/utils/TutorSearchService';

jest.mock('next/navigation', () => {
  const { useMemo, useSyncExternalStore } = jest.requireActual('react');
  const listeners = new Set();
  const notify = () => listeners.forEach((listener) => listener());
  for (const method of ['pushState', 'replaceState']) {
    const original = window.history[method].bind(window.history);
    window.history[method] = (...args) => { original(...args); notify(); };
  }
  window.addEventListener('popstate', notify);
  const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
  return {
    useSearchParams: () => {
      const query = useSyncExternalStore(subscribe, () => window.location.search);
      return useMemo(() => new URLSearchParams(query), [query]);
    },
  };
});
jest.mock('@/lib/i18n', () => {
  const messages = jest.requireActual('@/lib/i18n/locales/es.json');
  const t = (key, vars = {}) =>
    String(key.split('.').reduce((node, part) => node?.[part], messages) ?? key).replace(/\{(\w+)\}/g, (_, name) => vars[name]);
  return { useI18n: () => ({ t, locale: 'es', formatCurrency: (n) => `$${n}` }) };
});
let mockAuth;
jest.mock('@/app/context/SecureAuthContext', () => ({ useAuth: () => mockAuth }));
jest.mock('@/app/services/utils/TutorSearchService', () => ({ TutorSearchService: { getMaterias: jest.fn() } }));
jest.mock('@/app/components/CourseAvailability/CourseAvailability', () => ({
  __esModule: true, default: ({ courseName }) => <p>Horarios de {courseName}</p>,
}));

const MATE = { id: 'k-mate', code: 'MATE', name: 'Matemáticas' };
const ISIS = { id: 'k-isis', code: 'ISIS', name: 'Sistemas' };
const course = (id, name, career, availableTutorCount, extra = {}) => ({
  id, name, code: `${career.code}${id}`, career, careerId: career.id, complexity: 'Foundational',
  availableTutorCount, priceFrom: availableTutorCount ? 38000 : null, ...extra,
});
const COURSES = [
  course('1001', 'Álgebra', MATE, 3),
  course('1002', 'Bases de Datos', ISIS, 1, { complexity: 'Challenging' }),
  course('1003', 'Compiladores', ISIS, 0),
  course('1004', 'Derivadas', MATE, 0),
];

const names = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
const query = () => Object.fromEntries(new URLSearchParams(window.location.search));
const filterButton = () => screen.getByRole('button', { name: /^Filtrar/ });
const select = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function open(search = '', { user = null } = {}) {
  window.history.replaceState(null, '', `/home/buscar-tutores${search}`);
  mockAuth = { user, loading: false };
  render(<BuscarTutores />);
  await waitFor(() => expect(screen.queryByRole('status')).toBeNull());
}

beforeEach(() => {
  TutorSearchService.getMaterias.mockReset().mockResolvedValue(COURSES);
  window.scrollTo = jest.fn();
});

describe('the order', () => {
  it('with no session: courses with tutors first', async () => {
    await open();
    expect(names()).toEqual(['Álgebra', 'Bases de Datos', 'Compiladores', 'Derivadas']);
  });

  it("puts the student's career first, among the courses with tutors and among the rest", async () => {
    await open('', { user: { careerId: 'k-isis' } });
    expect(names()).toEqual(['Bases de Datos', 'Álgebra', 'Compiladores', 'Derivadas']);
  });

  it('waits to know who is looking instead of moving the cards afterwards', async () => {
    window.history.replaceState(null, '', '/home/buscar-tutores');
    mockAuth = { user: null, loading: true };
    await act(async () => { render(<BuscarTutores />); });
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  });
});

describe('the card', () => {
  it('shows the price from, and "Avísame" instead on a course without tutors', async () => {
    await open();
    const card = (name) => within(screen.getByRole('button', { name }).closest('article'));
    expect(card('Álgebra').getByText('Desde $38000/h')).toBeInTheDocument();
    expect(card('Álgebra').queryByRole('button', { name: 'Avísame' })).toBeNull();
    expect(card('Compiladores').getByRole('button', { name: 'Avísame' })).toBeInTheDocument();
    expect(card('Compiladores').queryByText(/Desde/)).toBeNull();
  });
});

it('keeps the filters closed until "Filtrar" is pressed', async () => {
  await open();
  expect(filterButton()).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByRole('group', { name: 'Filtros de materias' })).toBeNull();
  fireEvent.click(filterButton());
  expect(screen.getByRole('group', { name: 'Filtros de materias' })).toBeInTheDocument();
  fireEvent.click(filterButton());
  expect(screen.queryByRole('group', { name: 'Filtros de materias' })).toBeNull();
});

describe('filters in the URL', () => {
  it('reads them on arrival and writes them on change', async () => {
    await open('?career=ISIS&tab=tutors');
    expect(names()).toEqual(['Bases de Datos', 'Compiladores']);
    expect(filterButton()).toHaveTextContent('Filtrar(1)');
    fireEvent.click(filterButton());
    expect(screen.getByLabelText('Carrera')).toHaveValue('ISIS');

    select('Dificultad', 'Challenging');
    expect(names()).toEqual(['Bases de Datos']);
    select('Ordenar', 'name');
    expect(query()).toEqual({ career: 'ISIS', complexity: 'Challenging', sort: 'name' });

    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(query()).toEqual({});
    expect(names()).toHaveLength(4);
  });

  it('ignores values nobody knows', async () => {
    await open('?career=ZZZ&complexity=Hard&sort=price&courseId=gone');
    expect(names()).toHaveLength(4);
    expect(screen.getByLabelText('Carrera')).toHaveValue('all');
    expect(screen.queryByRole('button', { name: 'Limpiar filtros' })).toBeNull();
    expect(query().courseId).toBeUndefined();
  });

  it('writes the search after a pause and combines it with the filters', async () => {
    await open('?career=ISIS');
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'ISIS1003 ' } });
    expect(screen.getByRole('status')).toBeInTheDocument();
    await waitFor(() => expect(query()).toEqual({ career: 'ISIS', search: 'ISIS1003' }));
    expect(names()[0]).toBe('Compiladores');
    expect(names()).not.toContain('Álgebra');
    expect(input).toHaveValue('ISIS1003 ');
  });
});

describe('opening a course and coming back', () => {
  it.each([
    ['"Volver"', () => fireEvent.click(screen.getByRole('button', { name: 'Volver' }))],
    ["the browser's back button", () => window.history.back()],
  ])('with %s: same filters, same place', async (_, goBack) => {
    await open('?career=ISIS&sort=name');
    window.scrollY = 640;
    fireEvent.click(screen.getByRole('button', { name: 'Compiladores' }));
    expect(screen.getByText('Horarios de Compiladores')).toBeInTheDocument();
    expect(screen.getAllByText('Compiladores')).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Compiladores' })).toBeInTheDocument();
    expect(query()).toEqual({ career: 'ISIS', sort: 'name', courseId: '1003' });
    expect(window.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }));

    goBack();

    await waitFor(() => expect(names()).toEqual(['Bases de Datos', 'Compiladores']));
    expect(query()).toEqual({ career: 'ISIS', sort: 'name' });
    expect(window.scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 640 }));
  });

  it('a course that came in the link goes to the list without leaving the page', async () => {
    await open('?courseId=1001');
    const back = jest.spyOn(window.history, 'back');
    expect(screen.getByText('Horarios de Álgebra')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Volver' }));
    expect(names()).toHaveLength(4);
    expect(query()).toEqual({});
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });
});

it('signing in from an open course keeps it on screen while the session is read again', async () => {
  window.history.replaceState(null, '', '/home/buscar-tutores?courseId=1001');
  mockAuth = { user: null, loading: false };
  const { rerender } = render(<BuscarTutores />);
  const calendar = await screen.findByText('Horarios de Álgebra');
  mockAuth = { user: null, loading: true };
  rerender(<BuscarTutores />);
  expect(calendar).toBeInTheDocument();
  mockAuth = { user: { careerId: 'k-isis' }, loading: false };
  rerender(<BuscarTutores />);
  expect(calendar).toBeInTheDocument();
});

it('asks for the test courses only for an admin', async () => {
  await open('', { user: { isAdmin: true } });
  expect(TutorSearchService.getMaterias.mock.calls).toEqual([[{ includeTest: true }]]);
  TutorSearchService.getMaterias.mockClear();
  document.body.innerHTML = '';
  await open('', { user: { isAdmin: false } });
  expect(TutorSearchService.getMaterias.mock.calls).toEqual([[{ includeTest: false }]]);
});

it('a catalogue that fails to load shows an empty list, not an endless wait', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  TutorSearchService.getMaterias.mockRejectedValue(new Error('offline'));
  await open();
  expect(screen.getByText('Busca una materia para ver sus horarios.')).toBeInTheDocument();
  console.error.mockRestore();
});

it('the line to suggest a missing course opens its window', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Sugerir materia' }));
  expect(screen.getByRole('dialog', { name: 'Sugerir materia' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});
