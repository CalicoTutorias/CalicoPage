import Image from "next/image";
import { CAT_POSES, CAT_SCENES } from "./catPoses";
import styles from "./CalicoCat.module.css";

const CONFETTI = 10;

/**
 * Calico, always decorative: the text next to it says what happened.
 * `scene`: where or why it appears; catPoses.js decides the drawing.
 * `move`: "pop" appears with a small hop, "cheer" jumps once with confetti,
 * "none" stays still.
 * Its height is --cat-height (9rem by default). The drawings are 640px on their
 * longest side: sharp up to 20rem.
 */
export default function CalicoCat({ scene, move = "pop", className = "" }) {
  const pose = CAT_SCENES[scene];
  const [width, height] = CAT_POSES[pose];
  return (
    <span className={`${styles.cat} ${className}`} data-move={move} aria-hidden="true">
      {move === "cheer" && Array.from({ length: CONFETTI }, (_, index) => (
        <i key={index} className={styles.confetti} style={{ "--turn": `${(index * 360) / CONFETTI}deg`, "--order": index }} />
      ))}
      <Image className={styles.drawing} src={`/marca/mascota/${pose}.png`} alt="" width={width} height={height} unoptimized />
    </span>
  );
}
