import fs from 'node:fs';
import path from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { CourseCard } from '@/components/ui/course-card';
import { DifficultyIcon } from '@/components/ui/difficulty-icon';
import { EmptyState } from '@/components/ui/empty-state';
import { MetricCard } from '@/components/ui/metric-card';
import { SessionCard } from '@/components/ui/session-card';
import { StatusBadge } from '@/components/ui/status-badge';
import { TutorChip } from '@/components/ui/tutor-chip';
import { CAT_POSES, CAT_SCENES } from '@/app/components/BrandMotion/catPoses';
import TutorSubjectsSection from '@/app/home/buscar-tutores/tutor/[tutorId]/TutorSubjectsSection';
import { COURSE_LEVELS } from '@/shared/payments/course-level-pricing';
import routes from '@/routes';
import es from '@/lib/i18n/locales/es.json';
import en from '@/lib/i18n/locales/en.json';

jest.mock('@/lib/i18n', () => {
  const messages = jest.requireActual('@/lib/i18n/locales/es.json');
  const t = (key, vars = {}) =>
    String(key.split('.').reduce((node, part) => node?.[part], messages) ?? key).replace(/\{(\w+)\}/g, (_, name) => vars[name]);
  const formatDate = (value, options) => new Date(value).toLocaleDateString('es-CO', options);
  return { useI18n: () => ({ t, locale: 'es', formatDate, formatCurrency: (n) => `$${n}` }) };
});

const course = { id: 'c1', name: 'Cálculo', code: 'MATE1203', complexity: 'Challenging' };

describe('DifficultyIcon', () => {
  it.each([['Introductory', 'Fácil', 1], ['Foundational', 'Intermedio', 2], ['Challenging', 'Difícil', 3]])(
    '%s is %s, with %i bars filled and its meaning on tap',
    (level, name, filled) => {
      const { container } = render(<DifficultyIcon level={level} />);
      expect(container.querySelectorAll('rect[fill="currentColor"]')).toHaveLength(filled);
      fireEvent.click(screen.getByRole('button', { name: `Dificultad: ${name}` }));
      expect(screen.getByRole('tooltip')).toHaveTextContent(es.courseLevel.meaning[level]);
    },
  );

  it.each([undefined, null, 'Hard'])('shows nothing without a valid level (%s)', (level) => {
    const { container } = render(<DifficultyIcon level={level} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('every level has a name and a meaning in both languages', () => {
    for (const locale of [es, en]) {
      for (const level of COURSE_LEVELS) {
        expect(locale.courseLevel[level]).toBeTruthy();
        expect(locale.courseLevel.meaning[level]).toBeTruthy();
      }
    }
  });

  it('shows on each course of the tutor profile, apart from the button that opens it', () => {
    const onSelectSubject = jest.fn();
    const subject = { courseCode: 'X', price: 45000, rating: 0, reviewCount: 0 };
    render(
      <TutorSubjectsSection
        subjects={[
          { ...subject, courseId: 'a', courseName: 'Precálculo', complexity: 'Introductory' },
          { ...subject, courseId: 'b', courseName: 'Física', complexity: 'Foundational' },
        ]}
        selectedCourseId={null}
        onSelectSubject={onSelectSubject}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Dificultad: Fácil' }));
    expect(screen.getByRole('button', { name: 'Dificultad: Intermedio' })).toBeInTheDocument();
    expect(onSelectSubject).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Precálculo/ }));
    expect(onSelectSubject).toHaveBeenCalledTimes(1);
  });
});

describe('CourseCard', () => {
  it('to explore: the name opens it, and the difficulty does not', () => {
    const onSelect = jest.fn();
    render(<CourseCard course={{ ...course, description: 'Límites y derivadas' }} tutorCount={2} priceFrom="$ 45.000" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dificultad: Difícil' }));
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cálculo' }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/2 tutores/)).toBeInTheDocument();
    expect(screen.getByText('Límites y derivadas')).toBeInTheDocument();
    expect(screen.getByText(/\$ 45\.000/)).toBeInTheDocument();
  });

  it('says the career and the code apart, so a long career never hides the code', () => {
    render(<CourseCard course={{ ...course, career: { name: 'Ingeniería de Sistemas y Computación' } }} />);
    expect(screen.getByText('Ingeniería de Sistemas y Computación')).toHaveClass('truncate');
    expect(screen.getByText('MATE1203')).toHaveClass('shrink-0');
  });

  it('without tutors it says so and keeps its action, never a zero', () => {
    render(<CourseCard course={course} tutorCount={0} href="/x" action={<button type="button">Avísame</button>} />);
    expect(screen.getByRole('link', { name: 'Cálculo' })).toHaveAttribute('href', '/x');
    expect(screen.getByText(es.courseCard.noTutorsAvailable)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Avísame' })).toBeInTheDocument();
    expect(screen.queryByText(/^0/)).toBeNull();
  });

  it('to manage: state, own price and menu, without the difficulty', () => {
    render(
      <CourseCard mode="manage" course={course} status={{ key: 'paused', label: 'Pausada' }} price="$ 50.000"
        menu={<button type="button">Retirar</button>}>
        <p>Editor</p>
      </CourseCard>,
    );
    expect(screen.getByText('Pausada')).toHaveAttribute('data-status', 'paused');
    expect(screen.getByText(/\$ 50\.000/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retirar' })).toBeInTheDocument();
    expect(screen.getByText('Editor')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dificultad/ })).toBeNull();
  });
});

describe('SessionCard', () => {
  const start = '2027-02-10T15:00:00.000Z';

  it('opens from its title and keeps the action apart', () => {
    const onOpen = jest.fn();
    const onAct = jest.fn();
    render(
      <SessionCard title="Cálculo" start={start} person="Tutor: Ana" status={{ key: 'confirmed', label: 'Programada' }}
        extra={{ key: 'pending', label: 'Falta tu reseña' }} place="Zoom" onOpen={onOpen} openLabel="Ver Cálculo"
        action={<button type="button" onClick={onAct}>Entrar</button>} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(onAct).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ver Cálculo' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    for (const text of ['Programada', 'Falta tu reseña', 'Tutor: Ana', 'Zoom']) expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('with href it is a link; without either it cannot be opened', () => {
    const { rerender } = render(<SessionCard title="Cálculo" start={start} href="/sessions/1" />);
    expect(screen.getByRole('link', { name: 'Cálculo' })).toHaveAttribute('href', '/sessions/1');
    rerender(<SessionCard title="Cálculo" start={start} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says it is an event, and that it is today', () => {
    render(<SessionCard kind="event" title="Repaso" start={new Date()} />);
    expect(screen.getByRole('img', { name: es.ui.session.event })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^${es.ui.session.today} ·`))).toBeInTheDocument();
  });
});

describe('TutorChip', () => {
  it('photo and name are one link to the profile', () => {
    render(<TutorChip tutorId="t1" name="Ana Ruiz" rating={4.75} reviewCount={12} price="$ 45.000" />);
    expect(screen.getByRole('link', { name: 'Ana Ruiz' })).toHaveAttribute('href', routes.TUTOR_DETAIL('t1'));
    expect(screen.getByText(/4,8/)).toHaveTextContent('(12)');
    expect(screen.getByText('$ 45.000')).toBeInTheDocument();
  });

  it('without reviews it says it is new, and with nothing known it says nothing', () => {
    const { rerender } = render(<TutorChip tutorId="t1" name="Ana" rating={0} reviewCount={0} />);
    expect(screen.getByText(es.ui.tutor.new)).toBeInTheDocument();
    rerender(<TutorChip tutorId="t1" name="Ana" />);
    expect(screen.queryByText(es.ui.tutor.new)).toBeNull();
  });
});

describe('MetricCard', () => {
  it('shows the number, what it means and how it moved', () => {
    render(<MetricCard label="Sesiones" value={0} hint="Este mes" change="3 más que en noviembre" />);
    for (const text of ['Sesiones', '0', 'Este mes', '3 más que en noviembre']) expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('without data it says why instead of a zero', () => {
    render(<MetricCard label="Calificación" value={null} empty="Aún sin reseñas" change="algo" />);
    expect(screen.getByText('Aún sin reseñas')).toBeInTheDocument();
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.queryByText('algo')).toBeNull();
  });

  it('while loading it shows neither the number nor the empty text', () => {
    const { container } = render(<MetricCard label="Sesiones" value={null} empty="Nada" loading />);
    expect(container.firstChild).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('Nada')).toBeNull();
  });
});

describe('StatusBadge', () => {
  it.each(['pending', 'review', 'confirmed', 'live', 'completed', 'paused', 'canceled'])('%s has a colour and its name in words', (status) => {
    render(<StatusBadge status={status}>Estado</StatusBadge>);
    expect(screen.getByText('Estado').className).toMatch(/bg-\[var\(--/);
  });
});

describe('EmptyState and the catalogue of the cat', () => {
  it('says what happens and offers one thing to do; the cat is decorative', () => {
    const { container } = render(<EmptyState scene="noResults" title="Nada por aquí" text="Prueba otra" action={<button type="button">Limpiar</button>} />);
    expect(screen.getByText('Nada por aquí')).toBeInTheDocument();
    expect(within(container).getByRole('button', { name: 'Limpiar' })).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('every scene has a drawing, and every drawing is in the repository', () => {
    for (const pose of Object.values(CAT_SCENES)) expect(CAT_POSES).toHaveProperty(pose);
    for (const pose of Object.keys(CAT_POSES)) {
      expect(fs.existsSync(path.join(process.cwd(), 'public/marca/mascota', `${pose}.png`))).toBe(true);
    }
  });
});
