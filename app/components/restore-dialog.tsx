import { Sheet } from "@/components/sheet";
import { act, type RestoreAsk } from "@/engine/events.ts";

const books = (n: number) => `${n} ${n === 1 ? "book" : "books"}`;

/** Before the books of a backup go onto the shelf, where everyone sees them. */
export function RestoreDialog({ ask }: { ask: RestoreAsk }) {
  const { adds, others, here, fresh } = ask;
  const one = adds === 1;

  return (
    <Sheet id="restore" title="Bring a backup back" onClose={() => act().answerRestore(null)}>
      <div className="sheet-body">
        <p className="everyone">
          Everyone who opens Folio will see {books(adds)} that {one ? "is" : "are"} not on the shelf
          now, and can read {one ? "it" : "them"}. Your notes stay yours.
        </p>
        {others ? (
          <p>
            {one ? "It" : `${others} of them`} {others === 1 ? "was" : "were"} added by someone
            else, who may have taken {others === 1 ? "it" : "them"} off the shelf.
          </p>
        ) : null}
        {fresh ? (
          <p>
            You can also bring back only what is yours: your settings, your shelves, and your notes
            in books that are here already.
          </p>
        ) : here ? (
          <p>You can also bring back only your notes in the books that are here already.</p>
        ) : null}
      </div>
      <div className="sheet-foot">
        {fresh || here ? (
          <button type="button" className="btn" onClick={() => act().answerRestore("mine")}>
            Only what is mine
          </button>
        ) : null}
        <button type="button" className="btn main" onClick={() => act().answerRestore("all")}>
          Add {books(adds)}
        </button>
      </div>
    </Sheet>
  );
}
