import RebookSession from '@/app/components/RebookSession/RebookSession';

export const metadata = { title: 'Reagendar tutoría · Calico', robots: { index: false, follow: false } };

export default async function RebookSessionPage({ params }) {
  const { id } = await params;
  return <RebookSession sessionId={id} />;
}
