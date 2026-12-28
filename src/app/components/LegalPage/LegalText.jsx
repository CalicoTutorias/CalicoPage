/** Pieces of a legal text. Each one shows nothing when its text does not exist. */

export function Paragraph({ children }) {
  if (typeof children !== "string" || !children.trim()) return null;
  return <p>{children}</p>;
}

export function ListItems({ items }) {
  if (!Array.isArray(items) || items.length === 0) return null;
  return (
    <ul className="flex list-disc flex-col gap-[var(--space-1)] pl-[var(--space-4)] marker:text-[var(--calico-orange-text)]">
      {items.map((item, i) => <li key={i}>{item}</li>)}
    </ul>
  );
}

export function Subtitle({ children }) {
  return <h3 className="mt-[var(--space-1)] font-semibold">{children}</h3>;
}

/** A link inside the text. The ones out of Calico open in another tab. */
export function TextLink({ href, children }) {
  const external = href.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return (
    <a href={href} {...external} className="font-semibold text-[var(--calico-orange-text)] underline underline-offset-4 hover:text-[var(--calico-orange-text-hover)]">
      {children}
    </a>
  );
}
