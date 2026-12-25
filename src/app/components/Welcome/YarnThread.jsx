import styles from "./WelcomeBanner.module.css";

const THREAD = "M -20 70 C 120 20 210 104 330 66 S 520 18 640 62 S 800 96 880 58";
const TIMING = { dur: "1.9s", fill: "freeze", calcMode: "spline", keyTimes: "0;1", keySplines: "0.3 0 0.25 1" };

function Ball() {
  return (
    <g className={styles.ball}>
      <circle r="19" />
      <path d="M -17 -7 C -6 -15 8 -14 17 -6 M -19 2 C -8 -7 9 -6 19 3 M -15 11 C -6 2 8 3 15 12 M -7 -18 C -13 -6 -12 8 -5 18 M 6 -18 C 13 -6 12 8 5 18" />
    </g>
  );
}

/**
 * A ball of yarn that unrolls its thread along the bottom of the banner. The
 * thread and the ball share one timing (SMIL), so the ball is always at the tip.
 * With reduced motion the finished drawing is shown instead.
 */
export default function YarnThread() {
  return (
    <svg className={styles.yarn} viewBox="0 0 900 110" aria-hidden="true">
      <g className={styles.yarnMoving}>
        <path className={styles.thread} d={THREAD} pathLength="1" strokeDasharray="1 1" strokeDashoffset="1">
          <animate attributeName="stroke-dashoffset" values="1;0" {...TIMING} />
        </path>
        <g>
          <animateMotion path={THREAD} keyPoints="0;1" {...TIMING} />
          <g>
            <animateTransform attributeName="transform" type="rotate" values="0;1080" {...TIMING} />
            <Ball />
          </g>
        </g>
      </g>
      <g className={styles.yarnStill}>
        <path className={styles.thread} d={THREAD} />
        <g transform="translate(880 58)"><Ball /></g>
      </g>
    </svg>
  );
}
