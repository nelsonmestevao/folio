// Adding a book: what of it the server is told, and the way there (FolioWeb.BookUploadController).

import type { BookMeta, Outline, PlaceMap } from "../engine/types.ts";
import { wholeLetters } from "./marks";
import { CHOICE, LOOK, TEXT } from "./queries";
import { buildCSRFHeaders } from "./rpc";

const MB = 1024 * 1024;
/** The server's limits (Folio.Library.BookFile). */
const MAX = { pdf: 200 * MB, cover: 5 * MB, source: 50 * MB, map: 20 * MB };
const WHAT = { pdf: "The PDF", cover: "The cover", source: "The text", map: "The text" };
const MAX_LINES = 400;

export type BookFiles = { pdf: Blob; cover?: Blob | null; source?: Blob | null; map?: Blob | null };

/** Cut by letters as the server counts them, and without the null bytes that some PDFs have in their titles. */
const cut = (text: string | undefined, most: number) =>
  [...wholeLetters(text ?? "").replaceAll("\0", "")].slice(0, most).join("").trim();

/** A file's name, cut before its ending. */
function cutName(name: string) {
  const ending = /\.\w{1,10}$/.exec(name)?.[0] ?? "";
  return cut(name.slice(0, name.length - ending.length), 500 - ending.length) + ending;
}

/** The last page that a line of the contents can lead to */
const MAX_PAGE = 100_000;

/** Only these fields: a backup may have others, from another version or from someone who wrote in it. */
const only = <T extends object>(from: T, fields: readonly unknown[]) =>
  Object.fromEntries(Object.entries(from).filter(([key, v]) => fields.includes(key) && v != null));

/** A book's contents, as the server takes them. They may come from a backup, where anyone can have written anything. */
export function outlineFor(lines: unknown): Outline[] {
  if (!Array.isArray(lines)) return [];
  return lines
    .flatMap((line): Outline[] => {
      if (typeof line?.title !== "string") return [];
      const { title, page, depth } = line;
      const leads = Number.isInteger(page) && page >= 1 && page <= MAX_PAGE;
      return [
        {
          title: cut(title, 1000),
          page: leads ? page : null,
          depth: Number.isInteger(depth) ? Math.min(10, Math.max(0, depth)) : 0,
        },
      ];
    })
    .filter((line) => line.title)
    .slice(0, MAX_LINES);
}

/** What the server keeps of a book. The rest belongs to this browser (local-books.ts), or the server finds it out. */
export function metaFor(meta: BookMeta) {
  const { pages, aspect, pageW, pageH, look, coverV, cut: begins, from, text, rtl } = meta;
  const fileName = cutName(meta.fileName) || "book.pdf";
  return {
    title: cut(meta.title, 1000) || fileName,
    author: cut(meta.author, 1000),
    pages,
    aspect,
    ...(pageW ? { pageW } : {}),
    ...(pageH ? { pageH } : {}),
    fileName,
    outline: outlineFor(meta.outline),
    look: only(look, LOOK),
    ...(coverV != null ? { coverV } : {}),
    ...(begins ? { cut: begins } : {}),
    ...(from ? { from } : {}),
    ...(rtl ? { rtl } : {}),
    ...(text ? { text: textFor(text) } : {}),
  };
}

function textFor(text: NonNullable<BookMeta["text"]>) {
  const { choice, sheet } = text;
  const out: Record<string, unknown> = only(text, TEXT);
  for (const field of ["title", "subtitle", "author"] as const)
    if (text[field] !== undefined) out[field] = cut(text[field], 1000);
  if (text.lang !== undefined) out.lang = cut(text.lang, 40);
  if (choice) out.choice = only(choice, CHOICE);
  if (sheet) out.sheet = { type: sheet.type };
  return out;
}

/** What tells one file from another: the server works out the same. null: only the server can (there is no HTTPS). */
export async function fingerprintOf(file: Blob | ArrayBuffer) {
  if (!crypto.subtle) return null;
  const bytes = file instanceof Blob ? await file.arrayBuffer() : file;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...hash].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Why a book can't be uploaded, or null when it can. */
export function tooLarge(files: BookFiles) {
  for (const name of ["pdf", "source", "map", "cover"] as const)
    if ((files[name]?.size ?? 0) > MAX[name])
      return `${WHAT[name]} is too large: it can have ${MAX[name] / MB} MB.`;
  return null;
}

// ------------------------------------------------------------------ where each line of a text went
/** As plain lists: a Float32Array becomes an object without a length in JSON. */
export const mapToJson = (map: PlaceMap) =>
  JSON.stringify({ places: [...map.places], lines: map.lines.map((line) => [...line]) });

/** The map in a file, or null if it is none. Old backups have objects with numbers for keys in place of lists. */
export function mapFrom(json: string): PlaceMap | null {
  try {
    const { places, lines } = JSON.parse(json);
    if (!Array.isArray(lines)) return null;
    return { places: numbersOf(places), lines: lines.map(numbersOf) };
  } catch {
    return null;
  }
}

function numbersOf(list: unknown) {
  if (!list || typeof list !== "object") throw new Error("not a list");
  // (the keys of such an object are numbers, so its values come in their order)
  const numbers = Array.isArray(list) ? list : Object.values(list);
  if (!numbers.every((n) => typeof n === "number")) throw new Error("not numbers");
  return Float32Array.from(numbers);
}

// ------------------------------------------------------------------ on its way
/** status 0: the server could not be reached. 401: nobody is signed in. */
export class UploadError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "UploadError";
    this.status = status;
  }
}

/**
 * Send a book. `known`: the same file is on the shelf already, as this book. `step` says how much of it has gone, from 0
 * to 1. (With XMLHttpRequest, because fetch doesn't tell that.)
 */
export function uploadBook(
  meta: BookMeta,
  files: BookFiles,
  step: (share: number) => void = () => {},
): Promise<{ id: string; known: boolean }> {
  const problem = tooLarge(files);
  if (problem) return Promise.reject(new UploadError(problem, 413));

  const form = new FormData();
  form.set("meta", JSON.stringify(metaFor(meta)));
  for (const name of ["pdf", "cover", "source", "map"] as const) {
    const file = files[name];
    if (file) form.set(name, file, name);
  }

  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/books");
    request.responseType = "json";
    for (const [name, value] of Object.entries(buildCSRFHeaders({ accept: "application/json" })))
      request.setRequestHeader(name, value);
    request.upload.onprogress = (e) => e.lengthComputable && step(e.loaded / e.total);
    request.onload = () => {
      const { status } = request;
      const answer: { id?: string; errors?: { field: string | null; message: string }[] } | null =
        request.response;
      if ((status === 201 || status === 409) && answer?.id)
        return resolve({ id: answer.id, known: status === 409 });
      if (status === 401 || status === 403)
        return reject(new UploadError("Sign in to add books.", status));
      const why = answer?.errors?.map((e) => [e.field, e.message].filter(Boolean).join(" "));
      reject(new UploadError(why?.join(", ") || `The server answered ${status}.`, status));
    };
    request.onerror = () => reject(new UploadError("The server could not be reached.", 0));
    request.onabort = request.onerror;
    request.send(form);
  });
}
