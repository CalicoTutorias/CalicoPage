import { fireEvent, render, screen } from '@testing-library/react';
import CourseLevelDot from '@/app/components/CourseLevelDot/CourseLevelDot';
import CourseCard from '@/app/components/CourseCard/CourseCard';
import TutorSubjectsSection from '@/app/home/buscar-tutores/tutor/[tutorId]/TutorSubjectsSection';
import { COURSE_LEVELS } from '@/shared/payments/course-level-pricing';
import es from '@/lib/i18n/locales/es.json';
import en from '@/lib/i18n/locales/en.json';

jest.mock('@/lib/i18n', () => {
  const messages = jest.requireActual('@/lib/i18n/locales/es.json');
  const t = (key) => key.split('.').reduce((node, part) => node?.[part], messages) ?? key;
  return { useI18n: () => ({ t, locale: 'es' }) };
});
jest.mock('@/app/components/NotifyMeButton/NotifyMeButton', () => ({ __esModule: true, default: () => null }));

describe('CourseLevelDot', () => {
  it.each([
    ['Introductory', 'Fácil'],
    ['Foundational', 'Intermedio'],
    ['Challenging', 'Difícil'],
  ])('%s se muestra como %s', (level, label) => {
    render(<CourseLevelDot level={level} />);
    expect(screen.getByText(`Dificultad: ${label}`)).toBeInTheDocument();
    expect(screen.getByText(label)).toHaveClass('course-level-dot__tooltip');
  });

  it.each([undefined, null, 'Hard'])('sin nivel válido (%s) no muestra nada', (level) => {
    const { container } = render(<CourseLevelDot level={level} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('cada nivel tiene nombre en los dos idiomas', () => {
    for (const level of COURSE_LEVELS) {
      expect(es.courseLevel[level]).toBeTruthy();
      expect(en.courseLevel[level]).toBeTruthy();
    }
  });
});

describe('dónde la ve el estudiante', () => {
  it('en la tarjeta de la búsqueda', () => {
    render(<CourseCard course={{ id: 'c1', name: 'Cálculo', complexity: 'Challenging' }} tutorCount={2} onFindTutor={() => {}} />);
    expect(screen.getByText('Difícil')).toBeInTheDocument();
  });

  it('tocar el punto muestra la dificultad sin abrir la materia', () => {
    const onFindTutor = jest.fn();
    const { container } = render(<CourseCard course={{ id: 'c1', name: 'Cálculo', complexity: 'Challenging' }} tutorCount={2} onFindTutor={onFindTutor} />);
    const dot = container.querySelector('[data-level="Challenging"]');
    fireEvent.click(dot);
    expect(dot).toHaveAttribute('data-open');
    expect(onFindTutor).not.toHaveBeenCalled();
  });

  it('en cada materia del perfil del tutor', () => {
    const subject = { courseCode: 'X', price: 45000, rating: 0, reviewCount: 0 };
    render(
      <TutorSubjectsSection
        subjects={[
          { ...subject, courseId: 'a', courseName: 'Precálculo', complexity: 'Introductory' },
          { ...subject, courseId: 'b', courseName: 'Física', complexity: 'Foundational' },
        ]}
        selectedCourseId={null}
        onSelectSubject={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: /Precálculo/ })).toHaveTextContent('Fácil');
    expect(screen.getByRole('button', { name: /Física/ })).toHaveTextContent('Intermedio');
  });
});
