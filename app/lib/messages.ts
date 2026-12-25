// What went wrong, in words for a person. The server's own messages are often half a sentence about a field.

/** An error of an RPC call, or of an upload */
type Said = {
  message?: string;
  vars?: Record<string, unknown>;
  fields?: string[];
  field?: string | null;
};

const WHAT: Record<string, string> = {
  title: "The title",
  author: "The author",
  name: "The name",
  page: "The page",
  pages: "The number of pages",
  aspect: "The shape of the pages",
  fileName: "The name of the file",
  look: "The look",
  outline: "The table of contents",
  text: "The text",
  pdf: "The file",
  cover: "The cover",
  source: "The text",
  map: "The text",
  meta: "What is said of the book",
  bookId: "The book",
};

/** A whole sentence: what is wrong, and with what. */
export function sentenceOf({ message = "", vars = {}, fields = [], field }: Said) {
  const words = message.replace(/%\{(\w+)\}/g, (hole, key) => String(vars[key] ?? hole)).trim();
  if (/^\p{Lu}/u.test(words) && !words.includes("%{")) return ended(words);
  // ("look.cloth" and "outline.3.title" are parts of the look and of the outline)
  const [part = ""] = (field ?? fields[0] ?? "").split(".");
  const what = WHAT[part] ?? "Something in it";
  const most = /^length must be less than or equal to (\d+)$/.exec(words)?.[1];
  if (most) return `${what} can have at most ${most} letters.`;
  if (/^(attribute|argument) .* is required$/.test(words)) return `${what} is missing.`;
  if (words.startsWith("must match the pattern"))
    return `${what} has something in it that can’t be kept.`;
  return !words || words.includes("%{") ? `${what} is not valid.` : `${what} ${ended(words)}`;
}

const ended = (words: string) => (/[.!?]$/.test(words) ? words : `${words}.`);

/** A title in a message. It may be of any length, and the rest has to be read too. */
export function shorten(title: string, most = 60) {
  const letters = [...title];
  return letters.length > most
    ? `${letters
        .slice(0, most - 1)
        .join("")
        .trimEnd()}…`
    : title;
}
