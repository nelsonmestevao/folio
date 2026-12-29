// What the page asks the server for, and under which key the answers are kept.

import type { DataTag, QueryKey, QueryObserverOptions } from "@tanstack/query-core";

import type { Dict } from "../engine/dict/types";
import { sentenceOf } from "./messages";
import type { AshRpcError } from "./rpc";
import { buildCSRFHeaders, currentUser, getBook, listBooks, listDictionaries } from "./rpc";

/** Every key is here, so that whoever changes something finds what to ask for again. */
export const keys = {
  me: ["me"] as const,
  books: ["books"] as const,
  dictionaryList: ["dictionary-list"] as const,
  dictionaries: ["dictionaries"] as const,
  outline: (id: string) => ["outline", id] as const,
  file: (id: string, name: FileName) => ["files", id, name] as const,
};

/** Ties the type of the answer to the key, as React Query's own `queryOptions` does. The engine reads this file too. */
const queryOptions = <T, const K extends QueryKey>(
  options: QueryObserverOptions<T, Error, T, T, K> & { queryKey: K; queryFn: () => Promise<T> },
) => options as typeof options & { queryKey: DataTag<K, T, Error> };

export type FileName = "pdf" | "cover" | "source" | "map";

/** The server said no, or nothing. status 0: it could not be reached. */
export class ServerError extends Error {
  status: number;
  errors: AshRpcError[];

  constructor(message: string, status: number, errors: AshRpcError[] = [], cause?: unknown) {
    super(message, { cause });
    this.name = "ServerError";
    this.status = status;
    this.errors = errors;
  }
}

const AWAY = "The server could not be reached.";

/** Nobody is signed in any more, or someone else is: this page's token is out of date. */
export const signedOut = (error: unknown) =>
  error instanceof Error && "status" in error && [401, 403].includes(error.status as number);

/** Is it worth asking again, without changing anything? */
export const passing = (error: unknown) =>
  !(error instanceof ServerError) || error.status === 0 || error.status >= 500;

export const retry = (count: number, error: unknown) => count < 2 && passing(error);

type Result<T> = { success: true; data: T } | { success: false; errors: AshRpcError[] };

/** An answer's data. Throws a ServerError when it has none. */
export async function dataOf<T>(asked: Promise<Result<T>>): Promise<T> {
  const result = await asked.catch((error) => {
    throw new ServerError(AWAY, 0, [], error);
  });
  if (result.success) return result.data;
  const [first] = result.errors;
  const status: number = first?.details?.statusCode ?? 200;
  throw new ServerError(
    status === 200
      ? first
        ? sentenceOf(first)
        : "The server gave no reason."
      : `The server answered ${status}.`,
    status,
    result.errors,
  );
}

/**
 * Who is signed in, or null. Asked once: it changes only with a new page. Without an answer it is asked again when the
 * network is back or someone comes back to the page.
 */
export const meQuery = queryOptions({
  queryKey: keys.me,
  queryFn: () =>
    dataOf(
      currentUser({ fields: ["id", "name", "email", "avatarUrl"], headers: buildCSRFHeaders() }),
    ),
  staleTime: Infinity,
  gcTime: Infinity,
  refetchOnReconnect: true, // (not the default with `networkMode: "always"`)
});

/** What the server takes of a look, and gives. */
export const LOOK = [
  "cloth",
  "ink",
  "accent",
  "spineStyle",
  "type",
  "motif",
  "coverMode",
  "material",
] as const;
export const CHOICE = [
  "style",
  "type",
  "size",
  "lead",
  "wide",
  "easy",
  "even",
  "spaced",
  "endnotes",
  "head",
  "hyphens",
] as const;
export const TEXT = [
  "kind",
  "title",
  "subtitle",
  "author",
  "year",
  "lang",
  "suits",
  "best",
  "notes",
  "style",
  "front",
  { choice: [...CHOICE] },
  { sheet: ["type"] },
] as const;

const fetchBooks = () =>
  dataOf(
    listBooks({
      // (not the outline, which can be long: see outlineQuery)
      fields: [
        "id",
        "title",
        "author",
        "pages",
        "aspect",
        "pageW",
        "pageH",
        "size",
        "fileName",
        "fingerprint",
        "insertedAt",
        "canEdit",
        "markedPages",
        "bookmarkCount",
        "uploaderId",
        "coverV",
        "cut",
        "from",
        "rtl",
        { look: [...LOOK] },
        { text: [...TEXT] },
      ],
      headers: buildCSRFHeaders(),
    }),
  );
export type ServerBook = Awaited<ReturnType<typeof fetchBooks>>[number];

/** Every book. Always out of date, so that a book of someone else appears when you come back to the page. */
export const booksQuery = queryOptions({
  queryKey: keys.books,
  queryFn: fetchBooks,
  staleTime: 0,
  gcTime: Infinity,
  refetchOnWindowFocus: "always",
  refetchOnReconnect: "always", // (not the default with `networkMode: "always"`)
});

export const outlineQuery = (id: string) =>
  queryOptions({
    queryKey: keys.outline(id),
    queryFn: async () => {
      const fields: [{ outline: ["title", "page", "depth"] }] = [
        { outline: ["title", "page", "depth"] },
      ];
      const book = await dataOf(getBook({ getBy: { id }, fields, headers: buildCSRFHeaders() }));
      return book.outline;
    },
    staleTime: Infinity,
  });

/** A file of a book. It never changes. null: the book has none. */
export const fileQuery = (id: string, name: FileName) =>
  queryOptions({
    queryKey: keys.file(id, name),
    queryFn: async () => {
      const away = (error: unknown) => {
        throw new ServerError(AWAY, 0, [], error);
      };
      const answer = await fetch(`/books/${id}/${name}`).catch(away);
      if (answer.status === 404) return null;
      if (!answer.ok) throw new ServerError(`The server answered ${answer.status}.`, answer.status);
      return answer.blob().catch(away); // (the connection can break off half way)
    },
    staleTime: Infinity,
    // (the browser's own cache has it too, so it need not stay in memory)
    gcTime: 60_000,
  });

/** Every dictionary there is, also those that the server doesn't have yet. */
export const dictionaryListQuery = queryOptions({
  queryKey: keys.dictionaryList,
  queryFn: async (): Promise<Dict[]> => {
    const away = (error: unknown) => {
      throw new ServerError(AWAY, 0, [], error);
    };
    const answer = await fetch("/dictionaries").catch(away);
    if (!answer.ok) throw new ServerError(`The server answered ${answer.status}.`, answer.status);
    const { dicts }: { dicts: Dict[] } = await answer.json().catch(away);
    return dicts;
  },
  staleTime: 3_600_000,
  gcTime: Infinity,
});

const fetchDictionaries = () =>
  dataOf(
    listDictionaries({
      fields: ["id", "edition", "state", "fetched", "size"],
      headers: buildCSRFHeaders(),
    }),
  );
export type ServerDictionary = Awaited<ReturnType<typeof fetchDictionaries>>[number];

/** Those that the server has or is fetching. While one is on its way it is asked again and again. */
export const dictionariesQuery = queryOptions({
  queryKey: keys.dictionaries,
  queryFn: fetchDictionaries,
  staleTime: 30_000,
  gcTime: Infinity,
  refetchInterval: ({ state }) => (state.data?.some((d) => d.state === "fetching") ? 1000 : false),
});
