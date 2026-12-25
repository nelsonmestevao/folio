import type { OutlineRow } from "@/engine/views.ts";

type OutlineProps = {
  rows: OutlineRow[];
  /** The line that you are at (-1: none) */
  here: number;
  onGo: (page: number) => void;
};

/** A book's contents. Its titles were written by a stranger: they are only ever text. */
export function Outline({ rows, here, onGo }: OutlineProps) {
  return (
    <ul className="rows">
      {rows.map(({ title, depth, page, label }, i) => (
        // (the lines never change places, and two can be the same)
        // oxlint-disable-next-line react/no-array-index-key
        <li key={i}>
          <button
            type="button"
            className={i === here ? `d${depth} here` : `d${depth}`}
            data-page={page ?? undefined}
            aria-current={i === here || undefined}
            aria-disabled={!page || undefined}
            onClick={() => page && onGo(page)}
          >
            <span>{title}</span>
            <span className="n">{label}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}
