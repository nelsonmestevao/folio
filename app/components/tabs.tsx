import type { CSSProperties, KeyboardEvent } from "react";

export type Tab<T> = { key: T; name: string; short?: string };

type TabsProps<T> = {
  label: string;
  tabs: Tab<T>[];
  tab: T;
  onPick: (tab: T) => void;
  style?: CSSProperties;
};

/** The parts of a panel, one at a time. The arrow keys go from one to the next. */
export function Tabs<T extends string>({ label, tabs, tab, onPick, style }: TabsProps<T>) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (tabs.findIndex((t) => t.key === tab) + step + tabs.length) % tabs.length;
    event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
    onPick(tabs[next]!.key);
  }

  return (
    <div className="seg" style={style} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map(({ key, short, name }) => (
        <button
          key={key}
          type="button"
          role="tab"
          data-tab={key}
          aria-selected={key === tab}
          aria-label={name}
          title={name}
          tabIndex={key === tab ? 0 : -1}
          onClick={() => onPick(key)}
        >
          {short ?? name}
        </button>
      ))}
    </div>
  );
}
