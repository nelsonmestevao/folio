import type { CSSProperties } from "react";

import { Icon } from "@/components/icon";
import type { DictRow } from "@/engine/dictionaries.ts";

type DictionaryRowProps = { row: DictRow; here?: boolean; signedOut: boolean; onTap: () => void };

/** A dictionary to open. One that the server doesn't have yet says how large it is: a tap adds it, for everyone. */
export function DictionaryRow({ row, here, signedOut, onTap }: DictionaryRowProps) {
  const { label, words, mb, state, share } = row;
  const about = {
    ready: `${words.toLocaleString("en")} words`,
    coming: `Adding it, ${share}%`,
    failed: "Could not be added. Try again.",
    none: `${mb} MB · ${signedOut ? "Sign in to add" : "Add for everyone"}`,
  }[state];

  return (
    <button
      type="button"
      data-dictionary={row.id}
      data-state={state}
      className={here ? "here" : undefined}
      aria-current={here || undefined}
      onClick={onTap}
    >
      <span className="w">
        <b>{label}</b>
        <small>{about}</small>
      </span>
      {state === "coming" ? (
        <span className="ring" style={{ "--p": share } as CSSProperties} aria-hidden="true" />
      ) : null}
      {state === "none" || state === "failed" ? <Icon name="plus" /> : null}
    </button>
  );
}
