// What the page changes about a book on the server. Notes go another way (notes.ts).

import type { ServerBook } from "./queries";
import { booksQuery, dataOf, keys } from "./queries";
import { queryClient } from "./query-client";
import { addDictionary, buildCSRFHeaders, deleteBook, updateBook } from "./rpc";

const change = (books: (all: ServerBook[]) => ServerBook[]) =>
  queryClient.setQueryData(booksQuery.queryKey, (all) => all && books(all));

/** Another title or author. Shown at once, and taken back when the server says no. */
export async function renameBook(id: string, names: { title?: string; author?: string }) {
  await queryClient.cancelQueries({ queryKey: keys.books });
  const set = (to: typeof names) =>
    change((all) => all.map((book) => (book.id === id ? { ...book, ...to } : book)));
  const was = queryClient.getQueryData(booksQuery.queryKey)?.find((book) => book.id === id);
  set(names);
  try {
    await dataOf(updateBook({ identity: id, input: names, headers: buildCSRFHeaders() }));
  } catch (error) {
    if (was) set({ title: was.title, author: was.author });
    throw error;
  } finally {
    void queryClient.invalidateQueries({ queryKey: keys.books });
  }
}

/** Take a book off the shelf, for everyone. */
export async function removeBook(id: string) {
  await dataOf(deleteBook({ identity: id, headers: buildCSRFHeaders() }));
  await queryClient.cancelQueries({ queryKey: keys.books });
  change((all) => all.filter((book) => book.id !== id));
}

/** Ask the server to fetch a dictionary, for everyone. It goes on by itself; `dictionariesQuery` says how far it is. */
export async function fetchDictionary(id: string) {
  await dataOf(addDictionary({ input: { id }, fields: ["id"], headers: buildCSRFHeaders() }));
  await queryClient.invalidateQueries({ queryKey: keys.dictionaries });
}
