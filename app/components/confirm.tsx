import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { Icon, IconButton } from "@/components/icon";

type AskProps = {
  /** What the red button does */
  sure: string;
  keep: string;
  /** How many it is about, when it is several */
  count?: number;
  /** What is lost */
  children?: ReactNode;
  onYes: () => void;
  onNo: () => void;
};

/** The question before something goes for good. The focus is on the button that keeps it. */
export function Ask({ sure, keep, count, children, onYes, onNo }: AskProps) {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    box.current?.querySelector<HTMLElement>("button:last-child")?.focus({ preventScroll: true });
    box.current?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div ref={box} className="ask" role="group" aria-label="Are you sure?">
      {children ? <p role="alert">{children}</p> : null}
      <div className="confirm">
        <button type="button" className="btn red" aria-label={sure} title={sure} onClick={onYes}>
          <Icon name="trash" />
          {count === undefined ? null : <b className="count">{count}</b>}
          <Icon name="check" />
        </button>
        <IconButton className="btn" icon="close" name={keep} onClick={onNo} />
      </div>
    </div>
  );
}

type ConfirmProps = Pick<AskProps, "sure" | "keep" | "children" | "onYes"> & {
  act: string;
  name: string;
};

/** A bin that asks before it acts. */
export function Confirm({ act, name, onYes, ...ask }: ConfirmProps) {
  const [asking, setAsking] = useState(false);
  const bin = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);

  // (the question is gone: the focus goes back to the bin)
  useLayoutEffect(() => {
    if (!asking && asked.current) bin.current?.focus({ preventScroll: true });
    asked.current = asking;
  }, [asking]);

  if (asking) return <Ask {...ask} onYes={onYes} onNo={() => setAsking(false)} />;

  return (
    <IconButton
      ref={bin}
      className="btn"
      icon="trash"
      name={name}
      data-act={act}
      onClick={() => setAsking(true)}
    />
  );
}
