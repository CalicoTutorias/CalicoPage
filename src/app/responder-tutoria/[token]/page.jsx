import TutorResponseView from './TutorResponseView';

// The link carries a signed token: keep it out of search engines and out of the
// Referer header of anything the page links to.
export const metadata = {
  title: 'Responder tutoría · Calico',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function TutorResponsePage({ params, searchParams }) {
  const [{ token }, { respuesta }] = await Promise.all([params, searchParams]);
  return <TutorResponseView token={token} startDeclining={respuesta === 'denegar'} />;
}
