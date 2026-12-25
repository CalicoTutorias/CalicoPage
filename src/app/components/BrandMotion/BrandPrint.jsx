import styles from "./BrandPrint.module.css";

/**
 * The Calico print: dots and tilted icons that stamp themselves once behind a
 * coloured surface. Position in % of the surface, size in px, tilt in degrees.
 * `phone`: also on small screens, where the rest would sit under the text.
 * The parent must be positioned and isolated (isolation: isolate).
 */
export default function BrandPrint({ stamps }) {
  return (
    <div className={styles.print} aria-hidden="true">
      {stamps.map(({ Icon, x, y, size, tilt, phone }, index) => (
        <span
          key={index}
          className={styles.stamp}
          data-phone={phone}
          style={{ left: `${x}%`, top: `${y}%`, "--tilt": `${tilt}deg`, "--order": index }}
        >
          <Icon size={size} strokeWidth={1.75} />
        </span>
      ))}
    </div>
  );
}
