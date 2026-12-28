/** Radius of the drawing below, in SVG units. */
export const YARN_BALL_RADIUS = 19;

const R = YARN_BALL_RADIUS;
const round = (n) => Math.round(n * 100) / 100;
/** Half the width of the ball at a height. */
const halfWidth = (y) => round(Math.sqrt(R * R - y * y));

/** One turn of yarn: crosses the ball at height `y`, bent by `bend`. */
const turn = (y, bend) => `M ${-halfWidth(y)} ${y} Q 0 ${y + bend} ${halfWidth(y)} ${y}`;

/**
 * Several turns side by side, as one solid strip from edge to edge of the ball:
 * it hides the turns below it, which is what makes them look crossed.
 */
function Wrap({ angle, from, to, bend, turns }) {
  const inner = Array.from({ length: turns - 1 }, (_, i) => round(from + ((to - from) * (i + 1)) / turns));
  return (
    <g transform={`rotate(${angle})`}>
      <path
        stroke="none"
        d={`${turn(from, bend)} A ${R} ${R} 0 0 1 ${halfWidth(to)} ${to} Q 0 ${to + bend} ${-halfWidth(to)} ${to} A ${R} ${R} 0 0 1 ${-halfWidth(from)} ${from} Z`}
      />
      <path fill="none" d={[from, ...inner, to].map((y) => turn(y, bend)).join(" ")} />
    </g>
  );
}

/**
 * Calico's ball of yarn, centred on 0,0: goes inside an <svg>. The same drawing
 * everywhere: turns that cross each other and a loose end.
 */
export default function YarnBall({ className, fill = "var(--calico-white)" }) {
  return (
    <g className={className} fill={fill} stroke="var(--calico-ink)" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
      <circle r={R} stroke="none" />
      <Wrap angle={100} from={-16} to={15} bend={5} turns={7} />
      <Wrap angle={-38} from={-7} to={12} bend={7} turns={5} />
      <Wrap angle={38} from={-15} to={-1} bend={-6} turns={4} />
      <circle r={R} fill="none" strokeWidth="2" />
      {/* The loose end: an ink outline with the yarn on top of it. */}
      <path d="M 8 9 C 14 13 20 12 22 17 S 17 24 14 20" fill="none" strokeWidth="5" />
      <path d="M 8 9 C 14 13 20 12 22 17 S 17 24 14 20" fill="none" strokeWidth="2.4" style={{ stroke: fill }} />
    </g>
  );
}
