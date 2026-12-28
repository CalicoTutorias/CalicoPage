import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { FilterSelect, FilterTabs } from '@/components/ui/filters';
import { HourList } from '@/components/ui/hour-list';
import { MonthCalendar } from '@/components/ui/month-calendar';

jest.mock('@/lib/i18n', () => {
  const t = (key, vars) => (vars?.day ? `${vars.day} (sin horas)` : key);
  return { useI18n: () => ({ t, locale: 'es' }) };
});

const options = [{ value: 'today', label: 'Hoy', count: 0 }, { value: 'next', label: 'Próximas', count: 2 }, { value: 'past', label: 'Historial' }];

function Tabs() {
  const [value, setValue] = useState('today');
  return <FilterTabs label="Mis tutorías" options={options} value={value} onChange={setValue} />;
}

describe('FilterTabs', () => {
  it('is one group, with its name and one option chosen', () => {
    render(<Tabs />);
    expect(screen.getByRole('radiogroup', { name: 'Mis tutorías' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: /Próximas/ }));
    expect(screen.getAllByRole('radio', { checked: true })).toHaveLength(1);
    expect(screen.getByRole('radio', { name: /Próximas/ })).toBeChecked();
  });

  it('the arrows, Home and End move the choice and the focus, around the ends', () => {
    render(<Tabs />);
    const press = (key) => fireEvent.keyDown(document.activeElement, { key });
    screen.getByRole('radio', { checked: true }).focus();
    for (const [key, name] of [['ArrowRight', /Próximas/], ['End', /Historial/], ['ArrowRight', /Hoy/], ['ArrowLeft', /Historial/], ['Home', /Hoy/]]) {
      press(key);
      expect(screen.getByRole('radio', { name })).toHaveFocus();
      expect(screen.getByRole('radio', { name })).toBeChecked();
    }
    expect(screen.getAllByRole('radio').filter((tab) => tab.tabIndex === 0)).toHaveLength(1);
  });
});

it('FilterSelect has its label and tells the chosen value', () => {
  const onChange = jest.fn();
  render(<FilterSelect label="Materia" options={options} value="today" onChange={onChange} />);
  fireEvent.change(screen.getByRole('combobox', { name: 'Materia' }), { target: { value: 'past' } });
  expect(onChange).toHaveBeenCalledWith('past');
});

it('HourList picks an hour and moves with the arrows', () => {
  const onSelect = jest.fn();
  const hours = [{ id: 1, label: '8:00', content: 'Ana', actionLabel: 'Reservar' }, { id: 2, label: '9:00', actionLabel: 'Reservar' }];
  render(<HourList label="Horas" hours={hours} onSelect={onSelect} />);
  const [first, second] = screen.getAllByRole('button');
  expect(first).toHaveAccessibleName(/8:00.*Ana.*Reservar/);
  first.focus();
  fireEvent.keyDown(first, { key: 'ArrowDown' });
  expect(second).toHaveFocus();
  fireEvent.keyDown(second, { key: 'ArrowDown' });
  expect(second).toHaveFocus();
  fireEvent.click(second);
  expect(onSelect).toHaveBeenCalledWith(hours[1]);
});

describe('MonthCalendar', () => {
  const setup = (props) => {
    const onChange = jest.fn();
    render(
      <MonthCalendar label="Elige un día" value={new Date(2027, 1, 10)} min={new Date(2027, 1, 3)} max={new Date(2027, 2, 20)}
        available={new Set(['2027-02-01', '2027-02-10', '2027-02-11', '2027-03-02'])} onChange={onChange} {...props} />,
    );
    return onChange;
  };
  const day = (name) => screen.getByRole('button', { name });

  it('only days with hours can be picked', () => {
    const onChange = setup();
    fireEvent.click(day(/ 12 de febrero \(sin horas\)/));
    fireEvent.click(day(/ 1 de febrero \(sin horas\)/)); // free, but before `min`
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(day(/ 11 de febrero$/));
    expect(onChange.mock.calls[0][0]).toEqual(new Date(2027, 1, 11));
  });

  it('marks the chosen day and has only one stop for the Tab key', () => {
    setup();
    expect(screen.getByRole('gridcell', { selected: true })).toHaveTextContent('10');
    expect(screen.getAllByRole('gridcell').filter((cell) => cell.querySelector('[tabindex="0"]'))).toHaveLength(1);
  });

  it('is walked by day, week and month with the keyboard', () => {
    setup();
    day(/ 10 de febrero$/).focus();
    const press = (key) => fireEvent.keyDown(document.activeElement, { key });
    for (const [key, name] of [
      ['ArrowRight', / 11 de febrero/], ['ArrowDown', / 18 de febrero/], ['Home', / 15 de febrero/], ['End', / 21 de febrero/],
      ['ArrowUp', / 14 de febrero/], ['ArrowLeft', / 13 de febrero/], ['PageDown', / 1 de marzo/], ['PageUp', / 1 de febrero/],
    ]) {
      press(key);
      expect(day(name)).toHaveFocus();
    }
  });

  it('does not leave the months it was given', () => {
    setup();
    expect(day('ui.calendar.previousMonth')).toBeDisabled();
    fireEvent.click(day('ui.calendar.nextMonth'));
    expect(day(/ 2 de marzo$/)).toBeInTheDocument();
    expect(day('ui.calendar.nextMonth')).toBeDisabled();
  });
});
