/** The text of a legal document. The pages and the window of the sign-up form show this same one. */
export default function LegalArticle({ intro, sections }) {
  return (
    <article className="flex min-w-0 max-w-[var(--form-wide)] flex-col gap-[var(--space-5)] text-[length:var(--type-body)] leading-relaxed text-[var(--calico-ink)] [overflow-wrap:anywhere]">
      {intro}
      {sections.map(({ id, title, body }) => (
        <section key={id} id={id} className="flex scroll-mt-20 flex-col gap-[var(--space-2)] lg:scroll-mt-[var(--space-4)]">
          <h2 className="text-[length:var(--type-h3)] font-bold leading-[var(--leading-snug)]">{title}</h2>
          {body}
        </section>
      ))}
    </article>
  );
}
