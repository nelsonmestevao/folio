import { useState } from "react";

import { SignInLink } from "@/components/sign-in-prompt";
import { act, type RefusedNote } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";

/** The notes that the server does not have: those on their way, and those that it won't take. Nothing when all are saved. */
export function NotesStatus() {
  const { waiting, late, signedOut, refused } = useEngine((s) => s.notes);
  if (!waiting && !refused.length) return null;

  const changes = `${waiting} ${waiting === 1 ? "change" : "changes"} to your notes`;
  const wait = waiting === 1 ? "waits" : "wait";

  return (
    <section id="notes-status" aria-label="Notes that are not saved yet">
      {!waiting ? null : signedOut ? (
        <>
          <p>{`${changes} ${wait} in this browser. Your session has ended.`}</p>
          <SignInLink className="btn">Sign in again to save them</SignInLink>
        </>
      ) : late ? (
        <>
          <p>{`${changes} ${wait} in this browser until the server can be reached.`}</p>
          <button type="button" className="btn" onClick={() => act().sendNotes()}>
            Try now
          </button>
        </>
      ) : (
        <p className="quiet">{`${changes} on the way`}</p>
      )}
      {refused.length ? (
        <ul>
          {refused.map((note) => (
            <Refused key={note.key} note={note} />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

function Refused({ note }: { note: RefusedNote }) {
  const what = note.what === "marks" ? "Your marks" : "A bookmark";
  const where = note.title ? `on page ${note.page} of “${note.title}”` : `on page ${note.page}`;

  return (
    <li>
      <p>
        {`${what} ${where} could not be saved. `}
        <span className="quiet">{note.why}</span>
      </p>
      {note.what === "bookmark" ? (
        <button type="button" className="btn" onClick={() => act().dropNote(note)}>
          Hide this
        </button>
      ) : note.bookGone ? (
        <DropMarks note={note} />
      ) : (
        <>
          <p className="quiet">Erase something there, and the page is saved again.</p>
          <button type="button" className="btn" onClick={() => act().goToNote(note)}>
            Open the page
          </button>
        </>
      )}
    </li>
  );
}

/** They are nowhere else: it takes two taps. */
function DropMarks({ note }: { note: RefusedNote }) {
  const [asking, setAsking] = useState(false);

  return asking ? (
    <div className="confirm">
      <button type="button" className="btn red" onClick={() => act().dropNote(note)}>
        Delete for good
      </button>
      <button type="button" className="btn" onClick={() => setAsking(false)}>
        Keep
      </button>
    </div>
  ) : (
    <button type="button" className="btn" onClick={() => setAsking(true)}>
      Delete these marks
    </button>
  );
}
