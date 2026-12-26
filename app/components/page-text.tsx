import { useEngine } from "@/hooks/use-engine";

/**
 * The words of the open pages, out of sight, for screen readers: the pages themselves are drawn on a canvas, which says
 * nothing. They come from a stranger's book, so they are only ever text.
 */
export function PageText() {
  const { reading, pages } = useEngine((s) => ({ reading: s.mode === "reading", pages: s.pages }));
  if (!reading) return null;
  const names = pages.map((p) => p.name).join(" and ");

  return (
    <section className="unseen" id="page-text" aria-label="The open pages">
      <p role="status">{names ? `${pages.length > 1 ? "Pages" : "Page"} ${names}` : ""}</p>
      {pages.map(({ page, name, words }) => (
        <article key={page} aria-label={`Page ${name}`} aria-busy={!words}>
          {words?.length === 0 ? <p>No words can be read on this page.</p> : null}
          {words?.map((words, i) => (
            // oxlint-disable-next-line react/no-array-index-key -- a page's paragraphs keep their order
            <p key={i}>{words}</p>
          ))}
        </article>
      ))}
    </section>
  );
}
