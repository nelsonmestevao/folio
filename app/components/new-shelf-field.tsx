import { type KeyboardEvent, type Ref, useEffect, useImperativeHandle, useRef } from "react";

import { enterPressed } from "@/hooks/use-focus-inside";

type NewShelfFieldProps = {
  ref?: Ref<HTMLInputElement>;
  id: string;
  label: string;
  placeholder: string;
  /** Someone has just asked for it: it takes the focus */
  asked?: boolean;
  onMake: (name: string) => void;
};

/** The name of a shelf to make. Only Enter makes it: leaving the field doesn't. */
export function NewShelfField(props: NewShelfFieldProps) {
  const { ref, id, label, placeholder, asked, onMake } = props;
  const field = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => field.current!, []);
  useEffect(() => {
    if (asked) field.current?.focus();
  }, [asked]);

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const name = event.currentTarget.value.trim();
    if (!enterPressed(event) || !name) return;
    event.preventDefault(); // (the focus goes to a button or a list, and must not press it)
    onMake(name);
  }

  return (
    <input
      ref={field}
      id={id}
      aria-label={label}
      placeholder={placeholder}
      autoComplete="off"
      enterKeyHint="done"
      maxLength={40}
      onKeyDown={onKeyDown}
    />
  );
}
