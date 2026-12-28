import YarnBall from "./YarnBall";
import styles from "./YarnLoader.module.css";

/**
 * Calico's waiting indicator: a ball of yarn rolling in place. For whole pages
 * and panels; buttons keep their small spinner.
 */
export default function YarnLoader({ label, tone = "student", className = "" }) {
  return (
    <div role="status" className={`${styles.loader} ${className}`} data-tone={tone}>
      <svg className={styles.drawing} viewBox="0 0 120 48" aria-hidden="true">
        <path className={styles.thread} d="M 4 34 C 2 26 14 25 15 33 S 30 44 60 43" />
        <g transform="translate(60 23)">
          <g className={styles.spin}>
            <YarnBall fill="var(--yarn)" />
          </g>
        </g>
      </svg>
      {label && <p className={styles.label}>{label}</p>}
    </div>
  );
}
