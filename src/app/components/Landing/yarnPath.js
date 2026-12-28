/**
 * The route of the yarn through the landing, as pure geometry.
 *
 * Every point after the first goes further down, so a scroll position always
 * matches exactly one spot of the thread. The thread passes every point going
 * straight down, so two curves always meet without a corner: along a margin it
 * sways in wide waves, and it crosses the page in the gap between two blocks.
 */

/** Height of half a wave. */
const WAVE = 210;
/** How much of a block's side is left for the turns before and after it. */
const TURN = 130;
/** On a phone the text reaches the margin: the thread is beside it before it starts. */
const NARROW_TURN = 24;
/** How far a curve leans into its points: level when it crosses the page, soft in a wave. */
const reachFor = (across) => 0.5 + 0.35 * Math.min(1, Math.abs(across) / 400);
/** Radius of the half turn when the ball has to go back to the left. */
const LOOP = 46;

const round = (n) => Math.round(n * 10) / 10;
const point = ({ x, y }) => `${round(x)} ${round(y)}`;

/** Between which distances from the edge the thread sways, given the free `room` there. */
export function yarnMargin(width, room = 0) {
  const near = width < 640 ? 4 : Math.min(24, Math.max(14, room / 3));
  return { near, far: Math.max(near + 9, Math.min(76, room - 14)) };
}

/** Points down one side of a block, swaying in the free space next to it. */
export function sidePoints({ side, top, bottom, width, room }) {
  const { near, far } = yarnMargin(width, room);
  const turn = Math.min(width < 640 ? NARROW_TURN : TURN, (bottom - top) / 3);
  const from = top + turn;
  const count = Math.round((bottom - turn - from) / WAVE);
  // Too short for a wave: one point halfway, so the thread only bends once.
  if (count < 1) return [{ x: side === "left" ? near : width - near, y: (top + bottom) / 2 }];
  return Array.from({ length: count + 1 }, (_, i) => {
    const offset = i % 2 ? far : near;
    return { x: side === "left" ? offset : width - offset, y: from + ((bottom - turn - from) * i) / count };
  });
}

/** The thread rolling into the hero, from the left edge to where it rests. */
export function introPath(rest) {
  const { x, y } = rest;
  return `M ${point({ x: -40, y: y - 10 })} C ${point({ x: x * 0.16, y: y - 84 })} ${point({ x: x * 0.3, y: y + 40 })} ${point({ x: x * 0.52, y: y - 14 })} S ${point({ x: x * 0.84, y })} ${point(rest)}`;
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
      // It has to go back: a round half turn first.
      if (next.y <= last.y + 2 * LOOP + 4) continue;
      const bulge = last.x + (LOOP * 4) / 3;
      const turned = { x: last.x, y: last.y + 2 * LOOP };
      d += ` C ${point({ x: bulge, y: last.y })} ${point({ x: bulge, y: turned.y })} ${point(turned)}`;
      last = turned;
      leaving = -1;
    }
    const reach = (next.y - last.y) * reachFor(next.x - last.x);
    const leave = leaving
      ? { x: last.x + Math.max(60, Math.abs(next.x - last.x) * 0.6) * leaving, y: last.y }
      : { x: last.x, y: last.y + reach };
    leaving = 0;
    d += ` C ${point(leave)} ${point({ x: next.x, y: next.y - reach })} ${point(next)}`;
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
