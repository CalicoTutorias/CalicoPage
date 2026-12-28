/** WeekCalendar: the hours it shows, blocks at the same time and drawing new ones. */

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { WeekCalendar, layoutLanes } from '@/components/ui/week-calendar';

// The week of Monday 7 September 2026 (the day picked is Wednesday 9).
const DATE = new Date(2026, 8, 9, 12, 0, 0);
const LABELS = { previousWeek: 'antes', nextWeek: 'después', today: 'hoy', add: 'agregar' };
const morning = { key: 'a', day: 1, start: 480, end: 720, kind: 'free', name: 'mañana' };

const renderCalendar = (props = {}) => render(
  <WeekCalendar date={DATE} locale="es" labels={LABELS} blocks={[morning]} {...props} />,
);

describe('layoutLanes', () => {
  it('asigna carriles por grupo de solapamiento y reutiliza carriles libres', () => {
    const lanes = layoutLanes([
      { key: 'a', start: 480, end: 720 },
      { key: 'b', start: 480, end: 720 },
      { key: 'c', start: 600, end: 660 },
      { key: 'd', start: 780, end: 840 }, // aparte
    ]);
    expect(lanes.get('a')).toEqual({ lane: 0, lanes: 3 });
    expect(lanes.get('b')).toEqual({ lane: 1, lanes: 3 });
    expect(lanes.get('c')).toEqual({ lane: 2, lanes: 3 });
    expect(lanes.get('d')).toEqual({ lane: 0, lanes: 1 });
  });
});

describe('WeekCalendar — horas', () => {
  const zone = process.env.TZ;
  afterEach(() => { process.env.TZ = zone; });

  it('la primera fila dice 6:00 también en un navegador en Colombia', () => {
    process.env.TZ = 'America/Bogota';
    const { container } = renderCalendar();
    expect(container.querySelector('.week-calendar__hour-label')).toHaveTextContent('6:00');
    expect(container.querySelectorAll('.week-calendar__hour-label')).toHaveLength(16);
  });

  it('se amplía para que un bloque fuera de 06:00–22:00 no se dibuje fuera', () => {
    const { container } = renderCalendar({
      blocks: [{ ...morning, start: 300, end: 420 }, { ...morning, key: 'b', day: 2, start: 1260, end: 1410 }],
    });
    // 05:00 … 23:00 → 19 rows of 48 px.
    expect(container.querySelectorAll('.week-calendar__hour-label')).toHaveLength(19);
    expect(container.querySelector('.week-calendar__col').style.height).toBe(`${19 * 48}px`);
    expect(screen.getAllByRole('button', { name: 'mañana' })[0].style.top).toBe('0px');
  });
});

describe('WeekCalendar — bloques y días', () => {
  it('dos bloques a la misma hora van lado a lado', () => {
    renderCalendar({ blocks: [morning, { ...morning, key: 'b' }] });
    const [a, b] = screen.getAllByRole('button', { name: 'mañana' });
    expect(a.style.getPropertyValue('--lanes')).toBe('2');
    expect(a.style.getPropertyValue('--lane')).not.toBe(b.style.getPropertyValue('--lane'));
  });

  it('tocar un bloque lo abre, y tocar un día lo elige', () => {
    const onOpen = jest.fn();
    const onDateChange = jest.fn();
    const { container } = renderCalendar({ blocks: [{ ...morning, onOpen }], onDateChange });
    fireEvent.click(screen.getByRole('button', { name: 'mañana' }));
    expect(onOpen).toHaveBeenCalledTimes(1);

    expect(container.querySelectorAll('.week-calendar__col')[3]).toHaveClass('week-calendar__col--picked');
    fireEvent.click(screen.getByRole('button', { name: /viernes/ }));
    expect(onDateChange.mock.calls[0][0].getDate()).toBe(11);
  });
});

describe('WeekCalendar — crear un bloque sobre la cuadrícula', () => {
  // jsdom has no PointerEvent: a MouseEvent with the pointer fields does.
  const pointer = (type, el, y, pointerType = 'mouse') => {
    const event = new MouseEvent(type, { bubbles: true, button: 0, clientY: y });
    Object.assign(event, { pointerType, pointerId: 1 });
    fireEvent(el, event);
  };
  // The grid starts at 6:00 and jsdom puts every column at y = 0.
  const at = (hour) => (hour - 6) * 48;
  const setup = () => {
    const onAdd = jest.fn();
    const { container } = renderCalendar({ blocks: [morning], onAdd });
    const columns = container.querySelectorAll('.week-calendar__col');
    return { onAdd, container, monday: columns[1], tuesday: columns[2] };
  };

  it('arrastrar con el mouse dibuja el bloque y al soltar entrega día y horas', () => {
    const { onAdd, container, tuesday } = setup();
    pointer('pointerdown', tuesday, at(14) + 5);
    pointer('pointermove', tuesday, at(16) - 5);
    expect(container.querySelector('.week-calendar__draft')).toHaveTextContent('14:00–16:00');
    pointer('pointerup', tuesday, at(17) - 5);
    fireEvent.click(tuesday); // the browser sends it after the release

    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onAdd).toHaveBeenCalledWith(2, { start: 840, end: 1020 });
    expect(container.querySelector('.week-calendar__draft')).toBeNull();
  });

  it('un clic crea una hora; un toque también, pero arrastrar con el dedo no dibuja nada', () => {
    const { onAdd, container, tuesday } = setup();
    pointer('pointerdown', tuesday, at(9) + 2);
    pointer('pointerup', tuesday, at(9) + 2);
    expect(onAdd).toHaveBeenLastCalledWith(2, { start: 540, end: 600 });

    pointer('pointerdown', tuesday, at(15), 'touch');
    pointer('pointermove', tuesday, at(18), 'touch');
    expect(container.querySelector('.week-calendar__draft')).toBeNull();
    pointer('pointercancel', tuesday, at(18), 'touch'); // it became a scroll: no click
    expect(onAdd).toHaveBeenCalledTimes(1);

    pointer('pointerdown', tuesday, at(15), 'touch');
    pointer('pointerup', tuesday, at(15), 'touch');
    pointer('click', tuesday, at(15), 'touch');
    expect(onAdd).toHaveBeenLastCalledWith(2, { start: 900, end: 960 });
  });

  it('no pasa por encima de un bloque, ni empieza sobre él, y Escape cancela', () => {
    const { onAdd, monday } = setup(); // lunes 8:00–12:00
    pointer('pointerdown', monday, at(15));
    pointer('pointerup', monday, at(7));
    expect(onAdd).toHaveBeenLastCalledWith(1, { start: 720, end: 930 });

    onAdd.mockClear();
    pointer('pointerdown', screen.getByRole('button', { name: 'mañana' }), at(9));
    pointer('pointerup', monday, at(10));
    pointer('pointerdown', monday, at(13));
    fireEvent.keyDown(window, { key: 'Escape' });
    pointer('pointerup', monday, at(14));
    expect(onAdd).not.toHaveBeenCalled();
  });
});
