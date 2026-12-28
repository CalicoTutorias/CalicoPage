'use client';

import { Check } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

// Data the tutor picks from, not colours of the site. All light: the text on them is dark.
const SWATCHES = {
  recurring: [
    ['#c3e8d0', 'green'], ['#bfdbfe', 'blue'], ['#fde68a', 'yellow'], ['#fca5a5', 'red'],
    ['#d9f99d', 'lime'], ['#f9a8d4', 'pink'], ['#a5b4fc', 'indigo'], ['#99f6e4', 'turquoise'],
  ],
  onetime: [
    ['#c4b5fd', 'purple'], ['#6ee7b7', 'emerald'], ['#fdba74', 'orange'], ['#7dd3fc', 'sky'],
    ['#f0abfc', 'fuchsia'], ['#fda4af', 'coral'], ['#86efac', 'lightGreen'], ['#93c5fd', 'lightBlue'],
  ],
};
const LABELS = { recurring: 'colorRecurringLabel', onetime: 'colorOnetimeLabel' };

/** The colours of the tutor's free hours. Pressing the one in use goes back to Calico's. */
export default function ColorFields({ value, onChange }) {
  const { t } = useI18n();
  return (
    <section>
      <details>
        <summary className="cursor-pointer font-bold">{t('calendarPicker.colorsTitle')}</summary>
        <p className="mt-1 text-[length:var(--type-caption)] text-[var(--calico-body-muted)]">{t('calendarPicker.colorsDesc')}</p>
        {Object.entries(SWATCHES).map(([name, swatches]) => (
          <div key={name} role="group" aria-label={t(`calendarPicker.${LABELS[name]}`)} className="mt-[var(--space-3)]">
            <p className="mb-2 text-[length:var(--type-caption)] font-semibold">{t(`calendarPicker.${LABELS[name]}`)}</p>
            <div className="flex flex-wrap gap-3">
              {swatches.map(([color, key]) => {
                const active = value[name] === color;
                return (
                  // eslint-disable-next-line no-restricted-syntax -- a colour sample that can be marked
                  <button
                    key={color}
                    type="button"
                    aria-label={t(`calendarPicker.colors.${key}`)}
                    aria-pressed={active}
                    title={t(`calendarPicker.colors.${key}`)}
                    style={{ background: color }}
                    onClick={() => onChange({ ...value, [name]: active ? '' : color })}
                    className={cn(
                      'relative grid size-8 cursor-pointer place-items-center rounded-full border border-[var(--calico-slate-300)] text-[var(--calico-ink)] outline-none after:absolute after:-inset-1.5 focus-visible:ring-2 focus-visible:ring-[var(--role-text)] focus-visible:ring-offset-2',
                      active && 'border-2 border-[var(--calico-ink)]',
                    )}
                  >
                    {active && <Check className="size-4" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </details>
    </section>
  );
}
