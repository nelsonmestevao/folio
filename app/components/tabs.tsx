import type { CSSProperties, KeyboardEvent, ReactNode } from "react";

import { Icon } from "@/components/icon";
import type { IconName } from "@/engine/icons.ts";

export type Tab<T> = { key: T; icon: IconName; name: string };

type TabsProps<T> = {
  label: string;
  tabs: Tab<T>[];
  tab: T;
  onPick: (tab: T) => void;
  style?: CSSProperties;
  /** Buttons that stand beside the tabs, and are none */
  children?: ReactNode;
};

/** The parts of a panel, one at a time. The arrow keys go from one to the next. */
export function Tabs<T extends string>({
  label,
  tabs,
  tab,
  onPick,
  style,
  children,
}: TabsProps<T>) {
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (tabs.findIndex((t) => t.key === tab) + step + tabs.length) % tabs.length;
    event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
    onPick(tabs[next]!.key);
  }

  return (
    <div className="seg" style={style}>
      <div role="tablist" aria-label={label} style={{ display: "contents" }} onKeyDown={onKeyDown}>
        {tabs.map(({ key, icon, name }) => (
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
            <Icon name={icon} />
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}
