import Link from 'next/link';

export const metadata = {
  title: 'Calico - Error conectando calendario',
  description: 'No pudimos completar la conexion con Google Calendar.',
};

export default async function CalendarErrorPage({ searchParams }) {
  const params = await searchParams;
  const error =
    typeof params?.error === 'string'
      ? params.error
      : 'No pudimos completar la conexion con Google Calendar.';

  return (
    <main style={styles.root}>
      <section style={styles.panel}>
        <p style={styles.kicker}>Google Calendar</p>
        <h1 style={styles.title}>No pudimos conectar tu calendario</h1>
        <p style={styles.message}>{error}</p>
        <Link href="/tutor/disponibilidad" style={styles.action}>
          Volver a disponibilidad
        </Link>
      </section>
    </main>
  );
}

const styles = {
  root: {
    minHeight: '100vh',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
  },
  panel: {
    width: '100%',
    maxWidth: '460px',
    background: 'var(--calico-white)',
    border: '1px solid color-mix(in srgb, var(--calico-green) 16%, transparent)',
    borderRadius: '8px',
    boxShadow: '0 18px 50px color-mix(in srgb, var(--calico-ink) 10%, transparent)',
    padding: '28px',
  },
  kicker: {
    color: 'var(--calico-green)',
    fontSize: '13px',
    fontWeight: 700,
    margin: '0 0 10px',
    textTransform: 'uppercase',
  },
  title: {
    color: 'var(--calico-ink)',
    fontSize: '24px',
    lineHeight: 1.2,
    margin: '0 0 12px',
  },
  message: {
    color: 'var(--calico-body-muted)',
    fontSize: '15px',
    lineHeight: 1.55,
    margin: '0 0 22px',
  },
  action: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: '42px',
    padding: '0 16px',
    borderRadius: '8px',
    background: 'var(--calico-green)',
    color: 'var(--calico-white)',
    fontWeight: 700,
    textDecoration: 'none',
  },
};
