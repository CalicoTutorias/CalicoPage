/**
 * From where the tutor clicks or drags on a day of the week grid to the hours
 * of the new block. Everything is in minutes since midnight.
 */

const STEP = 30;
/** The shortest block the server accepts. */
const MIN_BLOCK = 60;
/** 23:50 is the last time a block can end at (there is no 24:00). */
const DAY_END = 23 * 60 + 50;

/**
 * Snaps to half hours, never under one hour, and stays inside the free time
 * around `anchor` so that it does not cross the blocks already there.
 *
 * @param {number} anchor  where the press started
 * @param {number} current where the pointer is now (same as `anchor` for a click)
 * @param {{ start: number, end: number }} grid hours the grid shows
 * @param {Array<{ start: number, end: number }>} busy blocks already in that day
 * @returns {{ start: number, end: number }}
 */
export function dragRange(anchor, current, grid, busy = []) {
  let from = grid.start;
  let to = Math.min(grid.end, DAY_END);
  for (const block of busy) {
    // To the next ten minutes: a Google event may end at any minute.
    if (block.end <= anchor) from = Math.max(from, Math.ceil(block.end / 10) * 10);
    else if (block.start > anchor) to = Math.min(to, Math.floor(block.start / 10) * 10);
  }

  const cell = (minutes) => Math.floor(Math.min(Math.max(minutes, from), to - 1) / STEP) * STEP;
  const a = cell(anchor);
  const b = cell(current);
  let start = Math.max(Math.min(a, b), from);
  let end = Math.min(Math.max(a, b) + STEP, to);

  if (end - start < MIN_BLOCK) {
    // One hour from where it was pressed; upwards if dragged up or there is no room below.
    if (b < a || start + MIN_BLOCK > to) start = Math.max(end - MIN_BLOCK, from);
    end = start + MIN_BLOCK;
  }
  return { start, end };
}
