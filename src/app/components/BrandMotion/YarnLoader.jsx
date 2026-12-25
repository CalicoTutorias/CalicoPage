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
        <path className={styles.thread} d="M -20 43 C 0 43 6 34 20 38 S 48 43 60 43" />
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
