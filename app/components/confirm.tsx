import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { IconButton } from "@/components/icon";

type AskProps = {
  /** What the red button does */
  sure: string;
  keep: string;
  question?: string;
  /** What is lost */
  children?: ReactNode;
  onYes: () => void;
  onNo: () => void;
};

/** The question before something goes for good. The focus is on the button that keeps it. */
export function Ask({ sure, keep, question, children, onYes, onNo }: AskProps) {
  const safe = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    safe.current?.focus({ preventScroll: true });
    safe.current?.closest(".ask")?.scrollIntoView({ block: "nearest" });
  }, []);

  return (
    <div className="ask" role="group" aria-label={question ?? "Are you sure?"}>
      {question ? <h2>{question}</h2> : null}
      {children ? <p role="alert">{children}</p> : null}
      <div className="confirm">
        <button
          ref={safe}
          type="button"
          className="btn"
          data-act="keep"
          aria-label={keep}
          onClick={onNo}
        >
          {keep}
        </button>
        <button
          type="button"
          className="btn red"
          data-act="delete"
          aria-label={sure}
          onClick={onYes}
        >
          {sure}
        </button>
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
