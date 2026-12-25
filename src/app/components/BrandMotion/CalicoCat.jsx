import Image from "next/image";
import styles from "./CalicoCat.module.css";

/** Size of each drawing in public/marca/mascota. They are small: keep them under ~14rem. */
const POSES = {
  celebrando: [254, 343],
  escribiendo: [181, 182],
  gafas: [150, 182],
  graduado: [138, 186],
  laptop: [177, 185],
  leyendo: [188, 185],
};
const CONFETTI = 10;

/**
 * Calico, always decorative: the text next to it says what happened.
 * `move`: "pop" appears with a small hop, "cheer" jumps once with confetti,
 * "none" stays still.
 * Its height is --cat-height (9rem by default).
 */
export default function CalicoCat({ pose, move = "pop", className = "" }) {
  const [width, height] = POSES[pose];
  return (
    <span className={`${styles.cat} ${className}`} data-move={move} aria-hidden="true">
      {move === "cheer" && Array.from({ length: CONFETTI }, (_, index) => (
        <i key={index} className={styles.confetti} style={{ "--turn": `${(index * 360) / CONFETTI}deg`, "--order": index }} />
      ))}
      <Image className={styles.drawing} src={`/marca/mascota/${pose}.png`} alt="" width={width} height={height} unoptimized />
    </span>
  );
}
