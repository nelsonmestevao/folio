import { type ReactNode, useLayoutEffect, useRef } from "react";

import { IconButton } from "@/components/icon";

type SheetProps = { id: string; title: string; onClose: () => void; children: ReactNode };

/** A dialog over everything else. Its children are a `sheet-body` and a `sheet-foot`. */
export function Sheet({ id, title, onClose, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const at = dialog.current;
    at?.showModal();
    heading.current?.focus();
    return () => at?.close(); // (this puts the focus back to where it was)
  }, []);

  return (
    <dialog
      ref={dialog}
      id={id}
      className="sheet"
      aria-labelledby={`${id}-title`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="panel-head">
        <h2 ref={heading} id={`${id}-title`} tabIndex={-1}>
          {title}
        </h2>
        <IconButton icon="close" name="Close" onClick={onClose} />
      </div>
      {children}
    </dialog>
  );
}
