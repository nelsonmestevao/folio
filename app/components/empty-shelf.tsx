import { Icon } from "@/components/icon";
import { act } from "@/engine/events.ts";

/** What stands in the room while there is no book. */
export function EmptyShelf() {
  return (
    <section id="empty">
      <button
        type="button"
        id="empty-add"
        aria-label="Add books"
        title="Add books"
        onClick={() => act().pickFiles()}
      >
        <Icon name="plus" />
      </button>
      <button type="button" className="btn" id="empty-folder" onClick={() => act().pickFolder()}>
        Add a folder
      </button>
    </section>
  );
}
