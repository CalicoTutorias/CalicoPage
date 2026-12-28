import Landing from './components/Landing/Landing';

const title = 'Calico: tutores especializados en tus materias';
const description = 'Encuentra tutores verificados y especializados en tu materia. Compara horarios, precios y reseñas reales, agenda a la hora que te sirva y paga seguro.';

// Always in Spanish: the visitor's language is only known in the browser.
export const metadata = {
  title,
  description,
  openGraph: { title, description, siteName: 'Calico', locale: 'es_CO', type: 'website' },
};

export default function Index() {
  return <Landing />;
}
