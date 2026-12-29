export const readingLabel = (at: string | null) =>
  at === null ? "Read" : `Continue on page ${at}`;
