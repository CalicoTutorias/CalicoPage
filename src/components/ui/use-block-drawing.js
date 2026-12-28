import { useEffect, useRef, useState } from 'react';
import { dragRange } from './week-calendar-drag';

/**
 * Drawing a new block on the free hours of a day. With a mouse, press and drag
 * (a plain click gives one hour) and Escape cancels. With a finger dragging must
 * keep scrolling the page, so only a tap counts.
 *
 * @param {{
 *   grid: { start: number, end: number },
 *   pixelsPerHour: number,
 *   busyOf: (dow: number) => Array<{ start: number, end: number }>,
 *   onDraw: (dow: number, range: { start: number, end: number }) => void,
 * }} options hours in minutes since midnight
 * @returns {{ draft: { dow: number, start: number, end: number }|null, drawHandlers: (dow: number) => object }}
 */
export function useBlockDrawing({ grid, pixelsPerHour, busyOf, onDraw }) {
  const [draft, setDraft] = useState(null);
  const pointerType = useRef('mouse');
  const drawing = draft !== null;

  useEffect(() => {
    if (!drawing) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDraft(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawing]);

  /** `anchor`: where the press started; none = it starts at this event. */
  const draftAt = (e, dow, anchor) => {
    const top = e.currentTarget.getBoundingClientRect().top;
    const current = grid.start + ((e.clientY - top) / pixelsPerHour) * 60;
    const from = anchor ?? current;
    return { dow, anchor: from, ...dragRange(from, current, grid, busyOf(dow)) };
  };

  const finish = ({ dow, start, end }) => {
    setDraft(null);
    onDraw(dow, { start, end });
  };

  const drawHandlers = (dow) => ({
    onPointerDown: (e) => {
      pointerType.current = e.pointerType;
      // On a block (or its buttons) the press is for that block.
      if (e.pointerType === 'touch' || e.button !== 0 || e.target !== e.currentTarget) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDraft(draftAt(e, dow));
    },
    onPointerMove: (e) => {
      if (draft?.dow !== dow) return;
      const next = draftAt(e, dow, draft.anchor);
      if (next.start !== draft.start || next.end !== draft.end) setDraft(next);
    },
    onPointerUp: (e) => {
      if (draft?.dow === dow) finish(draftAt(e, dow, draft.anchor));
    },
    onPointerCancel: () => setDraft(null),
    onClick: (e) => {
      if (pointerType.current === 'touch' && e.target === e.currentTarget) finish(draftAt(e, dow));
    },
  });

  return { draft, drawHandlers };
}
