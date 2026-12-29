import type { KeyboardEvent, RefObject } from "react";

import { Icon } from "@/components/icon";
import { enterPressed } from "@/hooks/use-focus-inside";

type SearchProps = {
  ref: RefObject<HTMLInputElement | null>;
  id: string;
  label: string;
  placeholder?: string;
  value: string;
  onStep?: (by: number) => void;
  /** How many were found; null while nothing is looked for */
  found: number | null;
  onChange: (value: string) => void;
  onEnter: () => void;
};

/** The field to search with, as it stands in a panel's head. */
export function Search({
  ref,
  id,
  label,
  placeholder,
  value,
  found,
  onChange,
  onEnter,
  onStep,
}: SearchProps) {
  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (onStep && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      onStep(event.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (!enterPressed(event)) return;
    event.preventDefault(); // (the focus may go to a button, and the browser would press that with the same key)
    onEnter();
  }

  return (
    <div className="find">
      <label htmlFor={id}>
        <Icon name="loupe" />
      </label>
      <input
        ref={ref}
        type="search"
        id={id}
        aria-label={label}
        placeholder={placeholder ?? label}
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
      {value ? (
        <button
          type="button"
          className="ib clear-search"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            ref.current?.focus();
          }}
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}
