import { render, screen } from '@testing-library/react';
import TutorBioNudge from '@/app/components/TutorBioNudge/TutorBioNudge';

// Real Spanish strings, with {var} interpolation.
jest.mock('@/lib/i18n', () => {
  const es = jest.requireActual('@/lib/i18n/locales/es.json');
  const get = (key) => key.split('.').reduce((o, k) => o?.[k], es) ?? key;
  return {
    useI18n: () => ({
      t: (key, vars = {}) => String(get(key)).replace(/\{(\w+)\}/g, (_, v) => vars[v] ?? `{${v}}`),
    }),
  };
});

it.each(['', '   \n '])('asks a tutor with no description (%p) to write one', (bio) => {
  render(<TutorBioNudge bio={bio} />);
  expect(screen.getByRole('complementary', { name: 'Escribe tu descripción' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Escribirla ahora/ })).toHaveAttribute('href', '/home/profile#sobre-mi');
});

it.each([null, undefined])('renders nothing while the profile loads (%p)', (bio) => {
  const { container } = render(<TutorBioNudge bio={bio} />);
  expect(container).toBeEmptyDOMElement();
});

it('renders nothing once the tutor has a description', () => {
  const { container } = render(<TutorBioNudge bio="Monitor de IP dos semestres." />);
  expect(container).toBeEmptyDOMElement();
});
