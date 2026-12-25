import {
  type ComponentProps,
  type KeyboardEvent,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { enterPressed, leave } from "@/hooks/use-focus-inside";

type TextFieldProps = Omit<ComponentProps<"input">, "value" | "onChange" | "onBlur"> & {
  value: string;
  /** What was typed, once the field is left: with Enter, Escape, or for something else */
  onSave: (value: string) => void;
};

/**
 * A field that saves when it is left, or goes away with what was typed in it. Then it shows what became of it: a name that
 * was not taken goes back.
 */
export function TextField({ value, onSave, ...props }: TextFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);

  // (the same, known at once: a field that is left may go before React draws it again)
  const typed = useRef<string | null>(null);

  function type(text: string | null) {
    typed.current = text;
    setDraft(text);
  }
  function save() {
    const text = typed.current;
    type(null);
    if (text !== null && text !== value) onSave(text);
  }

  // (React tells of no blur when it takes a field away that has the focus)
  const goes = useEffectEvent(save);
  useLayoutEffect(() => () => goes(), []);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (!enterPressed(event)) return;
    event.preventDefault();
    leave(event.currentTarget);
  }

  return (
    <input
      autoComplete="off"
      enterKeyHint="done"
      {...props}
      value={draft ?? value}
      onChange={(event) => type(event.target.value)}
      onBlur={save}
      onKeyDown={onKeyDown}
    />
  );
}
