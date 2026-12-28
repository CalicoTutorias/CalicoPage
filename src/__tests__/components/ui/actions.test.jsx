import { fireEvent, render, screen } from '@testing-library/react';
import { Button } from '@/components/ui/button';
import { Button as AdminButton } from '@/components/ui/button-admin';
import { BackButton } from '@/components/ui/back-button';
import { PageHeader } from '@/components/ui/page-header';
import { Notice } from '@/components/ui/notice';
import { Tooltip } from '@/components/ui/tooltip';

jest.mock('@/lib/i18n', () => ({ useI18n: () => ({ t: (key) => key, locale: 'es' }) }));

describe('Button', () => {
  it.each(['primary', 'secondary', 'soft', 'text', 'link', 'danger'])('%s is a button named by its text', (variant) => {
    render(<Button variant={variant}>Guardar</Button>);
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('with only an icon it is named by aria-label', () => {
    render(<Button variant="icon" aria-label="Cerrar"><svg /></Button>);
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeInTheDocument();
  });

  it('while loading it keeps its name, says it is busy and ignores a second press', () => {
    const onClick = jest.fn();
    render(<Button loading onClick={onClick}>Guardar</Button>);
    const button = screen.getByRole('button', { name: /Guardar/ });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('disabled does nothing', () => {
    const onClick = jest.fn();
    render(<Button disabled onClick={onClick}>Guardar</Button>);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('asChild gives its look to a link, without a button around it', () => {
    render(<Button asChild><a href="https://calico.test/eventos">Eventos</a></Button>);
    expect(screen.getByRole('link', { name: 'Eventos' })).toHaveAttribute('data-slot', 'button');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('tone sets the colour of a zone', () => {
    render(<Button tone="tutor">Aceptar</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('data-tone', 'tutor');
  });
});

describe('Button of the admin panel', () => {
  it.each(['primary', 'secondary', 'soft', 'text', 'link', 'danger'])('%s takes the same name as in Button', (variant) => {
    render(<AdminButton variant={variant}>Guardar</AdminButton>);
    expect(screen.getByRole('button', { name: 'Guardar' })).toBeEnabled();
  });

  it('keeps the look of the panel: the green approve and the red delete', () => {
    render(<><AdminButton tone="success">Aprobar</AdminButton><AdminButton variant="icon" tone="danger" size="sm" aria-label="Borrar"><svg /></AdminButton></>);
    expect(screen.getByRole('button', { name: 'Aprobar' })).toHaveClass('bg-[var(--calico-green-success)]');
    expect(screen.getByRole('button', { name: 'Borrar' })).toHaveClass('bg-destructive', 'size-8');
  });
});

describe('BackButton', () => {
  it('with a destination it is a link', () => {
    render(<BackButton href="/tutor/materias" />);
    expect(screen.getByRole('link', { name: 'common.goBack' })).toHaveAttribute('href', '/tutor/materias');
  });

  it('without one it is a button, and label says where it goes', () => {
    const onClick = jest.fn();
    render(<BackButton onClick={onClick} label="Volver a tus materias" />);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a tus materias' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(screen.getByText('common.goBack')).toBeInTheDocument();
  });
});

describe('PageHeader', () => {
  it('has one h1, and the way back comes before it', () => {
    render(<PageHeader title="Materias" subtitle="Lo que enseñas" back={{ href: '/tutor/inicio' }} action={<Button>Solicitar</Button>} />);
    const title = screen.getByRole('heading', { level: 1, name: 'Materias' });
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    expect(screen.getByRole('link').compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Solicitar' })).toBeInTheDocument();
  });

  it('leaves out what it is not given', () => {
    const { container } = render(<PageHeader title="Materias" />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.querySelector('p')).toBeNull();
  });
});

describe('Notice', () => {
  it.each([['help', 'note'], ['warning', 'note'], ['error', 'alert']])('%s is announced as %s', (kind, role) => {
    render(<Notice kind={kind} title="Completa tu perfil">Falta tu carrera.</Notice>);
    expect(screen.getByRole(role)).toHaveTextContent('Completa tu perfilFalta tu carrera.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('can be closed only when the screen allows it', () => {
    const onDismiss = jest.fn();
    render(<Notice onDismiss={onDismiss}>Hola</Notice>);
    fireEvent.click(screen.getByRole('button', { name: 'common.close' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('Tooltip', () => {
  const setup = () => {
    const onCard = jest.fn();
    render(<div onClick={onCard}><Tooltip label="Dificultad: Fácil" content="Se aprende rápido"><svg /></Tooltip></div>);
    return { onCard, icon: screen.getByRole('button', { name: 'Dificultad: Fácil' }) };
  };

  it('a tap opens it without reaching the card, and another closes it', () => {
    const { onCard, icon } = setup();
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.click(icon);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Se aprende rápido');
    expect(icon).toHaveAccessibleDescription('Se aprende rápido');
    fireEvent.click(icon);
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(onCard).not.toHaveBeenCalled();
  });

  it('Escape, leaving it and a tap elsewhere close it', () => {
    const { icon } = setup();
    const closings = [
      () => fireEvent.keyDown(window, { key: 'Escape' }),
      () => fireEvent.blur(icon),
      () => fireEvent.pointerDown(document.body),
    ];
    for (const close of closings) {
      fireEvent.click(icon);
      expect(screen.getByRole('tooltip')).toBeInTheDocument();
      close();
      expect(screen.queryByRole('tooltip')).toBeNull();
    }
  });
});
