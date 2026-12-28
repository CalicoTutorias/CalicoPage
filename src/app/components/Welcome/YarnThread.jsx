import YarnBall from "../BrandMotion/YarnBall";
import styles from "./WelcomeBanner.module.css";

const THREAD = "M -20 50 C 70 2 150 8 230 44 S 380 86 470 48 S 560 20 596 40";
const TIMING = { dur: "1.9s", fill: "freeze", calcMode: "spline", keyTimes: "0;1", keySplines: "0.3 0 0.25 1" };

/**
 * A ball of yarn that unrolls its thread along the greeting. The thread and the
 * ball share one timing (SMIL), so the ball is always at the tip. With reduced
 * motion the finished drawing is shown instead.
 */
export default function YarnThread() {
  return (
    <svg className={styles.yarn} viewBox="0 0 630 84" preserveAspectRatio="xMaxYMid meet" aria-hidden="true">
      <g className={styles.yarnMoving}>
        <path className={styles.thread} d={THREAD} pathLength="1" strokeDasharray="1 1" strokeDashoffset="1">
          <animate attributeName="stroke-dashoffset" values="1;0" {...TIMING} />
        </path>
        <g>
          <animateMotion path={THREAD} keyPoints="0;1" {...TIMING} />
          <g>
            <animateTransform attributeName="transform" type="rotate" values="0;1080" {...TIMING} />
            <YarnBall className={styles.ball} />
          </g>
        </g>
      </g>
      <g className={styles.yarnStill}>
        <path className={styles.thread} d={THREAD} />
        <g transform="translate(596 40)"><YarnBall className={styles.ball} /></g>
      </g>
    </svg>
  );
}
