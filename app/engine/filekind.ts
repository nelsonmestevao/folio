// What kind of file a book comes in, by its name or by what the browser says of it.

type Named = { name: string; type: string };

export const isPdf = (f: Named) => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);
/** A text or an EPUB: it is set as a book first (textbook.ts). */
export const isText = (f: Named) =>
  /\.(?:epub|txt|text|md|markdown)$/i.test(f.name) ||
  /^(?:application\/epub\+zip|text\/(?:plain|markdown))$/i.test(f.type);
