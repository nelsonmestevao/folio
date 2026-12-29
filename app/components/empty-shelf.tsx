import { Icon } from "@/components/icon";
import { SignInLink } from "@/components/sign-in-prompt";
import { act } from "@/engine/events.ts";
import { useAccount } from "@/hooks/use-account";

/** What stands in the room while there is no book. */
export function EmptyShelf() {
  const account = useAccount();
  return (
    <section id="empty">
      <div>
        <h2>The shelf is empty</h2>
        <p>Everyone can read the books you add. Only you can see your notes.</p>
        {account.state === "out" ? (
          <SignInLink className="btn main">Sign in to add books</SignInLink>
        ) : (
          <>
            <button
              type="button"
              id="empty-add"
              className="btn main"
              onClick={() => act().pickFiles()}
            >
              <Icon name="plus" /> Add books
            </button>
            <button
              type="button"
              className="btn"
              id="empty-folder"
              onClick={() => act().pickFolder()}
            >
              Add a folder
            </button>
            <small className="quiet">PDF, EPUB and text</small>
          </>
        )}
      </div>
    </section>
  );
}
