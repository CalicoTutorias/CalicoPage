import styles from "./AnimatedLogo.module.css";

/** Where each letter starts and ends in CalicoLogo.png, in % of its width. */
const LETTERS = [
  { char: "a", from: 38.2, to: 48.2 },
  { char: "l", from: 48.2, to: 53.7 },
  { char: "i", from: 53.7, to: 59.4 },
  { char: "c", from: 59.4, to: 69.6 },
  { char: "o", from: 69.6, to: 81 },
];

/**
 * The Calico logo in motion. Every piece is the same picture cut to one part of
 * it, so the final frame is exactly the logo: the C (a cat's tail) is drawn
 * along its curve and then wags now and then; the letters pop up after it.
 *
 * The caller gives it a width through `className`. `label` names it when no
 * other text on the page says "Calico"; without it the logo is decorative.
 */
export default function AnimatedLogo({ className = "", label }) {
  const naming = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
  return (
    <div className={`${styles.logo} ${className}`} {...naming}>
      <span className={styles.tail}>
        <span className={styles.tailDrawing} />
      </span>
      {LETTERS.map(({ char, from, to }, index) => (
        <span
          key={char}
          className={styles.letter}
          style={{ clipPath: `inset(0 ${100 - to}% 0 ${from}%)`, "--order": index }}
        />
      ))}
    </div>
  );
}
