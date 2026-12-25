import type { CSSProperties, KeyboardEvent, ReactNode } from "react";

export type Option<T> = {
  value: T;
  /** What it is called, when what it shows doesn't say all */
  name?: string;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  /** What a piece of cloth is made of: its look follows from it */
  kind?: string;
};

type RadioGroupProps<T> = {
  id?: string;
  className: string;
  label: string;
  value: T | undefined;
  options: Option<T>[];
  /** Also called for the one that is chosen already */
  onPick: (value: T) => void;
  /** Before the options, and after them */
  heading?: ReactNode;
  children?: ReactNode;
  style?: CSSProperties;
};

const STEPS: Record<string, number | undefined> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

/** One of several. The Tab key stops at the chosen one, and the arrow keys choose the next. */
export function RadioGroup<T extends string>({
  id,
  className,
  label,
  value,
  options,
  onPick,
  heading,
  children: after,
  style: around,
}: RadioGroupProps<T>) {
  const chosen = options.findIndex((o) => o.value === value);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = STEPS[event.key];
    const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=radio]")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (!step || at < 0) return; // (a button beside the options is none of them)
    event.preventDefault();
    event.stopPropagation(); // (they would move along the shelf)
    const next = (at + step + options.length) % options.length;
    all[next]?.focus();
    onPick(options[next]!.value);
  }

  return (
    <div
      id={id}
      className={className}
      style={around}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {heading}
      {options.map(({ value: its, name, children, className: look, style, kind }, i) => (
        <button
          key={its}
          type="button"
          role="radio"
          className={look}
          style={style}
          data-value={its}
          data-kind={kind}
          aria-checked={i === chosen}
          aria-label={name}
          title={name}
          tabIndex={i === Math.max(chosen, 0) ? 0 : -1}
          onClick={() => onPick(its)}
        >
          {children}
        </button>
      ))}
      {after}
    </div>
  );
}
