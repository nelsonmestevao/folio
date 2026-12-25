import type { KeyboardEvent, Ref } from "react";

import { Icon } from "@/components/icon";
import { enterPressed } from "@/hooks/use-focus-inside";

type SearchProps = {
  ref?: Ref<HTMLInputElement>;
  id: string;
  label: string;
  value: string;
  /** How many were found; null while nothing is looked for */
  found: number | null;
  onChange: (value: string) => void;
  onEnter: () => void;
};

/** The field to search with, as it stands in a panel's head. */
export function Search({ ref, id, label, value, found, onChange, onEnter }: SearchProps) {
  function onKeyDown(event: KeyboardEvent) {
    if (!enterPressed(event)) return;
    event.preventDefault(); // (the focus may go to a button, and the browser would press that with the same key)
    onEnter();
  }

  return (
    <label className="find">
      <Icon name="loupe" />
      <input
        ref={ref}
        type="search"
        id={id}
        aria-label={label}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <span className="n" aria-live="polite">
        {found}
      </span>
    </label>
  );
}
