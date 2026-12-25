import { fold } from "../engine/text.ts";

/** The books that have every word of `query` in their title or author. */
export function matching<B extends { title: string; author: string }>(books: B[], query: string) {
  const words = fold(query).f.split(" ").filter(Boolean);
  if (!words.length) return books;
  return books.filter(({ title, author }) => {
    const its = fold(`${title} ${author}`).f;
    return words.every((word) => its.includes(word));
  });
}
