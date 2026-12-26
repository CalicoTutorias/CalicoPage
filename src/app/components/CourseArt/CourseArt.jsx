import { cn } from '@/lib/utils';
import { courseSubject } from './courseSubject';

const INK = 'var(--calico-ink)';
const ORANGE = 'var(--calico-orange)';
const BLUE = 'var(--calico-blue-tutor)';
const GREEN = 'var(--calico-green-success)';
const PAPER = 'var(--card)';

const TONE = {
  orange: 'bg-[var(--calico-orange-soft)]',
  blue: 'bg-[var(--calico-info-soft)]',
  green: 'bg-[var(--calico-green-success-soft)]',
  yellow: 'bg-[var(--calico-warning-soft)]',
};

const gearTeeth = (cx, cy, r, step) =>
  Array.from({ length: 360 / step }, (_, i) => (
    <rect key={i} x={cx - 3} y={cy - r - 4} width="6" height="8" rx="1" transform={`rotate(${i * step} ${cx} ${cy})`} />
  ));

/** Each drawing is 64 × 64, outlined in the ink of the Calico cat. */
const DRAWINGS = {
  math: { tone: 'orange', art: (
    <>
      <path d="M12 8v44h44" />
      <path d="M16 46c8 0 9-32 18-32s9 24 20 24" stroke={ORANGE} strokeWidth="4" />
      <circle cx="34" cy="14" r="4" fill={BLUE} />
    </>
  ) },
  statistics: { tone: 'blue', art: (
    <>
      <path d="M8 50c14 0 13-36 24-36s10 36 24 36z" fill={ORANGE} />
      <path d="M32 14v36" strokeDasharray="4 4" />
      <path d="M6 50h52" />
    </>
  ) },
  physics: { tone: 'blue', art: (
    <>
      <ellipse cx="32" cy="32" rx="25" ry="10" />
      <ellipse cx="32" cy="32" rx="25" ry="10" transform="rotate(60 32 32)" />
      <ellipse cx="32" cy="32" rx="25" ry="10" transform="rotate(120 32 32)" />
      <circle cx="32" cy="32" r="6" fill={ORANGE} />
      <circle cx="57" cy="32" r="3.5" fill={BLUE} />
    </>
  ) },
  code: { tone: 'orange', art: (
    <>
      <rect x="7" y="11" width="50" height="42" rx="6" fill={PAPER} />
      <path d="M7 23h50V17a6 6 0 0 0-6-6H13a6 6 0 0 0-6 6z" fill={BLUE} />
      <path d="m23 31-7 7 7 7M41 31l7 7-7 7" />
      <path d="m35 30-6 16" stroke={ORANGE} />
    </>
  ) },
  data: { tone: 'green', art: (
    <>
      <path d="M13 15v34c0 4 8 8 19 8s19-4 19-8V15" fill={PAPER} />
      <path d="M13 27c0 4 8 8 19 8s19-4 19-8v11c0 4-8 8-19 8s-19-4-19-8z" fill={ORANGE} />
      <ellipse cx="32" cy="15" rx="19" ry="8" fill={GREEN} />
    </>
  ) },
  network: { tone: 'yellow', art: (
    <>
      <path d="M32 32 14 15M32 32l19-15M32 32 15 50M32 32l18 18" />
      <circle cx="32" cy="32" r="9" fill={ORANGE} />
      <circle cx="14" cy="15" r="6" fill={BLUE} />
      <circle cx="51" cy="17" r="6" fill={PAPER} />
      <circle cx="15" cy="50" r="6" fill={PAPER} />
      <circle cx="50" cy="50" r="6" fill={GREEN} />
    </>
  ) },
  gears: { tone: 'yellow', art: (
    <>
      <g fill={ORANGE}>{gearTeeth(25, 27, 15, 45)}</g>
      <circle cx="25" cy="27" r="15" fill={ORANGE} />
      <circle cx="25" cy="27" r="5" fill={PAPER} />
      <g fill={BLUE}>{gearTeeth(47, 47, 9, 60)}</g>
      <circle cx="47" cy="47" r="9" fill={BLUE} />
      <circle cx="47" cy="47" r="3" fill={PAPER} />
    </>
  ) },
  bridge: { tone: 'blue', art: (
    <>
      <path d="M4 26c8 0 12-4 14-12 4 16 24 16 28 0 2 8 6 12 14 12" stroke={ORANGE} />
      <path d="M26 24v16M32 26v14M38 24v16" />
      <path d="M15 12h6v42h-6zM43 12h6v42h-6z" fill={ORANGE} />
      <path d="M3 40h58" strokeWidth="4" />
      <path d="M4 55q5-4 10 0t10 0 10 0 10 0 10 0" stroke={BLUE} />
    </>
  ) },
  business: { tone: 'green', art: (
    <>
      <path d="M10 38h10v14H10z" fill={PAPER} />
      <path d="M27 29h10v23H27z" fill={GREEN} />
      <path d="M44 20h10v32H44z" fill={ORANGE} />
      <path d="M6 52h52" />
      <path d="m9 26 14-10 8 5L46 8M38 8h8v8" />
    </>
  ) },
  money: { tone: 'yellow', art: (
    <>
      <path d="M8 38v10c0 3 6 6 14 6s14-3 14-6V38" fill={ORANGE} />
      <ellipse cx="22" cy="38" rx="14" ry="6" fill={ORANGE} />
      <path d="M8 43c0 3 6 6 14 6s14-3 14-6" />
      <circle cx="42" cy="23" r="15" fill={ORANGE} />
      <path d="M47 18c-1-2-3-3-5-3-3 0-5 2-5 4 0 5 10 3 10 8 0 2-2 4-5 4s-5-1-5-3M42 12v3M42 31v3" />
    </>
  ) },
  health: { tone: 'orange', art: (
    <>
      <path d="M32 54C14 42 8 33 8 24c0-7 5-13 12-13 5 0 9 3 12 7 3-4 7-7 12-7 7 0 12 6 12 13 0 9-6 18-24 30z" fill={ORANGE} />
      <path d="M8 32h14l4-9 7 17 5-8h18" stroke={PAPER} strokeWidth="4" />
    </>
  ) },
  lab: { tone: 'green', art: (
    <>
      <path d="M25 8v17L11 49c-2 4 0 7 4 7h34c4 0 6-3 4-7L39 25V8" fill={PAPER} />
      <path d="M18 38h28l7 11c2 4 0 7-4 7H15c-4 0-6-3-4-7z" fill={GREEN} />
      <path d="M21 8h22" />
      <circle cx="28" cy="47" r="3" fill={PAPER} />
      <circle cx="38" cy="44" r="2" fill={PAPER} />
    </>
  ) },
  law: { tone: 'yellow', art: (
    <>
      <path d="M32 9v44M20 54h24M12 18h40" />
      <path d="M12 18 5 37M12 18l7 19M52 18l-7 19M52 18l7 19" />
      <path d="M4 37h16c0 5-4 8-8 8s-8-3-8-8zM44 37h16c0 5-4 8-8 8s-8-3-8-8z" fill={ORANGE} />
      <circle cx="32" cy="12" r="4" fill={BLUE} />
    </>
  ) },
  language: { tone: 'blue', art: (
    <>
      <path d="M12 8h26c3 0 6 3 6 6v14c0 3-3 6-6 6H22l-9 8v-8h-1c-3 0-6-3-6-6V14c0-3 3-6 6-6z" fill={PAPER} />
      <path d="M31 26h21c3 0 6 3 6 6v12c0 3-3 6-6 6h-1v7l-8-7H31c-3 0-6-3-6-6V32c0-3 3-6 6-6z" fill={ORANGE} />
      <path d="M14 17h20M33 38h.1M41 38h.1M49 38h.1" />
    </>
  ) },
  art: { tone: 'orange', art: (
    <>
      <path d="M32 9C18 9 7 19 7 32s11 23 24 23c5 0 6-3 4-6-3-5 0-9 6-9h7c6 0 9-4 9-9C57 18 46 9 32 9z" fill={PAPER} />
      <circle cx="19" cy="31" r="4" fill={ORANGE} />
      <circle cx="26" cy="20" r="4" fill={BLUE} />
      <circle cx="39" cy="19" r="4" fill={GREEN} />
      <circle cx="48" cy="28" r="4" fill={ORANGE} />
    </>
  ) },
  general: { tone: 'orange', art: (
    <>
      <path d="M16 29v14c0 4 7 8 16 8s16-4 16-8V29" fill={ORANGE} />
      <path d="M32 12 4 25l28 13 28-13z" fill={BLUE} />
      <path d="M55 28v16" />
      <circle cx="55" cy="47" r="3" fill={ORANGE} />
    </>
  ) },
};

/**
 * Drawing of what a course is about (a curve for maths, an atom for physics…).
 * Always decorative: the course name is next to it. `className` sets its size and shape.
 */
export default function CourseArt({ name, code, className }) {
  const subject = courseSubject({ name, code });
  const { tone, art } = DRAWINGS[subject];
  return (
    <span
      aria-hidden="true"
      data-subject={subject}
      className={cn('flex shrink-0 items-center justify-center', TONE[tone], className)}
    >
      <svg viewBox="0 0 64 64" className="h-3/4 w-auto" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        {art}
      </svg>
    </span>
  );
}
