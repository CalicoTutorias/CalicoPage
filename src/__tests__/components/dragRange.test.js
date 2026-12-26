import { dragRange } from '@/app/components/TutorWeekTimeGrid/dragRange';

const GRID = { start: 6 * 60, end: 22 * 60 };
const h = (hours, minutes = 0) => hours * 60 + minutes;
const block = (start, end) => ({ start, end });

it.each([
  ['a click gives one hour from that half hour', h(8, 40), h(8, 40), GRID, [], h(8, 30), h(9, 30)],
  ['dragging down covers every half hour touched', h(8, 5), h(11, 40), GRID, [], h(8), h(12)],
  ['dragging up works the same', h(11, 40), h(8, 5), GRID, [], h(8), h(12)],
  ['a short drag up keeps the hour above', h(10, 10), h(9, 50), GRID, [], h(9, 30), h(10, 30)],
  ['it does not leave the grid', h(21), h(25), GRID, [], h(21), h(22)],
  ['the last hour of the grid gives an hour that fits', h(21, 45), h(21, 45), GRID, [], h(21), h(22)],
  ['it stops at the block below', h(8, 5), h(13), GRID, [block(h(10), h(12))], h(8), h(10)],
  ['it stops at the block above', h(13, 5), h(9), GRID, [block(h(10), h(12))], h(12), h(13, 30)],
  ['a click right before a block still fits', h(8, 40), h(8, 40), GRID, [block(h(9, 30), h(12))], h(8, 30), h(9, 30)],
  ['a click with half an hour left below goes up', h(9, 10), h(9, 10), GRID, [block(h(9, 30), h(12))], h(8, 30), h(9, 30)],
  ['a Google event ending at 9:15 leaves a start the server accepts', h(9, 20), h(10, 40), GRID, [block(h(8), h(9, 15))], h(9, 20), h(11)],
  ['the day ends at 23:50', h(22, 10), h(24), { start: 0, end: h(24) }, [], h(22), h(23, 50)],
  ['a click at the end of the day gives a full hour', h(23, 40), h(23, 40), { start: 0, end: h(24) }, [], h(22, 50), h(23, 50)],
])('%s', (_name, anchor, current, grid, busy, start, end) => {
  expect(dragRange(anchor, current, grid, busy)).toEqual({ start, end });
});

it('always gives at least one hour, at minutes the server accepts, without crossing blocks when they leave room', () => {
  const busy = [block(h(8), h(9, 15)), block(h(12, 5), h(14)), block(h(18), h(19, 45))];
  const gaps = [[h(6), h(8)], [h(9, 20), h(12)], [h(14), h(18)], [h(19, 50), h(22)]];
  for (const [from, to] of gaps) {
    for (let anchor = from; anchor < to; anchor += 7) {
      for (let current = GRID.start - 60; current <= GRID.end + 60; current += 13) {
        const { start, end } = dragRange(anchor, current, GRID, busy);
        expect(end - start).toBeGreaterThanOrEqual(60);
        expect(start).toBeGreaterThanOrEqual(from);
        expect(end).toBeLessThanOrEqual(to);
        expect([start % 10, end % 10]).toEqual([0, 0]);
      }
    }
  }
});
