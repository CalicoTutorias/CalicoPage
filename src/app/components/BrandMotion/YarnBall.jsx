/** Radius of the drawing below, in SVG units. */
export const YARN_BALL_RADIUS = 19;

const STRANDS = "M -17 -7 C -6 -15 8 -14 17 -6 M -19 2 C -8 -7 9 -6 19 3 M -15 11 C -6 2 8 3 15 12 M -7 -18 C -13 -6 -12 8 -5 18 M 6 -18 C 13 -6 12 8 5 18";

/** Calico's ball of yarn, centred on 0,0: goes inside an <svg>. */
export default function YarnBall({ className, fill = "#fff" }) {
  return (
    <g className={className} stroke="var(--calico-ink)" strokeLinecap="round">
      <circle r={YARN_BALL_RADIUS} fill={fill} strokeWidth="2" />
      <path d={STRANDS} fill="none" strokeWidth="1.4" />
    </g>
  );
}
