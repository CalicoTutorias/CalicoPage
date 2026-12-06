import EventDetailView from './EventDetailView';
import { apiOrigin } from '@/config/api';

const FALLBACK = { title: 'Evento · Calico' };

// Las etiquetas se arman en el servidor para la vista previa del enlace
// (WhatsApp, Instagram). Los datos salen de la API como cualquier otro: el
// front no importa servicios ni toca la base. Next guarda la respuesta 5 min.
async function fetchEventMeta(slug) {
  const res = await fetch(`${apiOrigin()}/api/events/${encodeURIComponent(slug)}/meta`, {
    next: { revalidate: 300 },
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.meta ?? null;
}

export async function generateMetadata({ params }) {
  const { slug } = await params;
  try {
    const meta = await fetchEventMeta(slug);
    if (!meta) return FALLBACK;
    const images = meta.coverImageUrl ? [meta.coverImageUrl] : ['/CalicoLogo.png'];
    return {
      title: `${meta.title} · Calico`,
      description: meta.description,
      openGraph: { title: meta.title, description: meta.description, images, type: 'website' },
      twitter: { card: 'summary_large_image', title: meta.title, description: meta.description, images },
    };
  } catch {
    return FALLBACK;
  }
}

export default async function EventPage({ params }) {
  const { slug } = await params;
  return <EventDetailView slug={slug} />;
}
