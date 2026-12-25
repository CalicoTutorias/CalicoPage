/**
 * The route of the yarn through the landing, as pure geometry.
 *
 * Every point after the first goes further down, so a scroll position always
 * matches exactly one spot of the thread. Points are joined with S-curves that
 * leave and arrive vertically: along a margin the thread runs almost straight,
 * and it only crosses the page in the gap between two blocks.
 */

const WAVE = 260;

const round = (n) => Math.round(n * 10) / 10;
const point = ({ x, y }) => `${round(x)} ${round(y)}`;

/** How far from the edge the thread runs, and how much it sways there. */
export function yarnMargin(width) {
  const x = width < 640 ? 9 : Math.max(16, (width - 1200) / 4);
  return { x, sway: Math.min(12, x / 2.5) };
}

/** Points down one side of a block, swaying from edge to edge. */
export function sidePoints({ side, top, bottom, width }) {
  const { x, sway } = yarnMargin(width);
  const count = Math.max(1, Math.round((bottom - top) / WAVE));
  return Array.from({ length: count + 1 }, (_, i) => {
    const offset = x + (i % 2 ? sway : -sway / 2);
    return { x: side === "left" ? offset : width - offset, y: top + ((bottom - top) * i) / count };
  });
}

/** The thread rolling into the hero, from the left edge to where it rests. */
export function introPath(rest) {
  const { x, y } = rest;
  return `M ${point({ x: -40, y: y + 6 })} C ${point({ x: x * 0.2, y: y - 40 })} ${point({ x: x * 0.3, y: y + 34 })} ${point({ x: x * 0.52, y: y + 2 })} S ${point({ x: x * 0.85, y })} ${point(rest)}`;
}

/**
 * From a place down through every point. Drops points that go up. `rolling`: the
 * thread arrives there moving to the right, so the first curve leaves that way.
 */
export function scrollPath(start, points, { rolling = false } = {}) {
  let last = start;
  let leaving = rolling ? 1 : 0;
  let d = "";
  for (const next of points) {
    if (next.y <= last.y + 4) continue;
    if (leaving && next.x < last.x) {
      // It has to go back: half a turn first, instead of a sharp corner.
      const turned = { x: last.x, y: last.y + 34 };
      d += ` C ${point({ x: last.x + 30, y: last.y })} ${point({ x: last.x + 30, y: turned.y })} ${point(turned)}`;
      last = turned;
      leaving = -1;
    }
    const middle = (last.y + next.y) / 2;
    const leave = leaving ? { x: last.x + 90 * leaving, y: last.y } : { x: last.x, y: middle };
    leaving = 0;
    d += ` C ${point(leave)} ${point({ x: next.x, y: middle })} ${point(next)}`;
    last = next;
  }
  return d;
}

/** Length of the thread at a height, from samples [{ y, length }] going down. */
export function lengthAt(samples, y) {
  let low = 0;
  let high = samples.length - 1;
  if (y <= samples[low].y) return samples[low].length;
  if (y >= samples[high].y) return samples[high].length;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (samples[mid].y <= y) low = mid;
    else high = mid;
  }
  const a = samples[low];
  const b = samples[high];
  return a.length + ((b.length - a.length) * (y - a.y)) / (b.y - a.y || 1);
}
