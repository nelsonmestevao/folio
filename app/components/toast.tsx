import type { CSSProperties } from "react";

import { SignInPrompt } from "@/components/sign-in-prompt";
import { act } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";

/** A few words at the foot of the screen, with how far something is, or what can be done about it. */
export function Toast() {
  const { on, text, done, action } = useEngine((s) => s.toast);

  return (
    <div
      id="toast"
      role="status"
      aria-live="polite"
      className={[on && "on", action && "offer", done !== null && "going"]
        .filter(Boolean)
        .join(" ")}
      style={{ "--p": (done ?? 0).toFixed(3) } as CSSProperties}
    >
      {action === "sign-in" ? <SignInPrompt why={text} /> : <span>{text}</span>}
      <i />
      {action === "save" ? (
        <button type="button" className="btn" onClick={() => act().takeOffer()}>
          Save
        </button>
      ) : null}
      {action === "uploads" ? (
        <button type="button" className="btn" onClick={() => act().openUploads()}>
          See why
        </button>
      ) : null}
      {action === "undo-note" ? (
        <button type="button" className="btn" onClick={() => act().restoreNote()}>
          Undo
        </button>
      ) : null}
    </div>
  );
}
