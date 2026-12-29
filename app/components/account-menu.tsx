import { type ReactNode, useLayoutEffect, useState } from "react";

import { Icon } from "@/components/icon";
import { NotesStatus } from "@/components/notes-status";
import { Popover } from "@/components/popover";
import { SignInLink } from "@/components/sign-in-prompt";
import { act, engineState } from "@/engine/events.ts";
import { useAccount } from "@/hooks/use-account";
import { useEngine } from "@/hooks/use-engine";
import { useNarrow } from "@/hooks/use-phone-shelf";
import { initialsOf } from "@/lib/initials";
import { getPhoenixCSRFToken } from "@/lib/rpc";

type Person = { name: string | null; email: string; avatarUrl: string | null };

function useMore() {
  const reading = useEngine((s) => s.mode === "reading");
  return useNarrow() && reading;
}

/** Who is signed in, at the end of the bar: the way to sign in, or a button for the menu. */
export function AccountControl() {
  const account = useAccount();
  const more = useMore();

  return (
    <nav id="account" aria-label={more ? "Settings and account" : "Account"}>
      {more ? (
        <AccountButton name="More" guest={account.state === "out"}>
          <Icon name="more" />
        </AccountButton>
      ) : account.state === "in" ? (
        <AccountButton name={`Account: ${account.person.name ?? account.person.email}`}>
          <Avatar person={account.person} />
        </AccountButton>
      ) : account.state === "out" ? (
        <SignIn />
      ) : account.state === "unknown" ? (
        <AccountButton name="Account: not known">
          <span className="avatar unknown">?</span>
        </AccountButton>
      ) : (
        // (it takes the room that it will need, so that the bar does not move)
        <span className="ib" aria-busy="true" aria-label="Asking who is signed in" role="img">
          <span className="avatar unknown" />
        </span>
      )}
    </nav>
  );
}

/** The way to sign in. Notes that wait in this browser may be anyone's: it says how many, and nothing else of them. */
function SignIn() {
  const waiting = useEngine((s) => s.notes.waiting);
  const changes = `${waiting} ${waiting === 1 ? "change" : "changes"}`;

  // (the menu was open, and it turned out that there is nobody to show in it)
  useLayoutEffect(() => {
    if (engineState.get().menu !== "account-menu") return;
    act().toggleMenu(null);
    document.getElementById("sign-in")?.focus({ preventScroll: true });
  }, []);

  return (
    <SignInLink
      id="sign-in"
      className="ib text"
      name={
        waiting
          ? `Sign in with Google. ${changes} not saved: only in this browser, until whoever made them signs in`
          : "Sign in with Google"
      }
    >
      Sign in
      {waiting ? <small>{changes} not saved</small> : null}
    </SignInLink>
  );
}

function AccountButton({
  name,
  children,
  guest,
}: {
  name: string;
  children: ReactNode;
  guest?: boolean;
}) {
  const { ready, open, stuck } = useEngine(({ ready, menu, notes }) => ({
    ready,
    open: menu === "account-menu",
    stuck:
      notes.late || notes.signedOut || notes.refused.length > 0 || (guest && notes.waiting > 0),
  }));
  const label = `${name}${stuck ? ". Some of your notes are not saved yet" : ""}`;

  return (
    <button
      type="button"
      className="ib"
      id="account-btn"
      aria-label={label}
      title={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      disabled={!ready}
      onClick={() => act().toggleMenu("account-menu")}
    >
      {children}
      {stuck ? <i className="stuck" /> : null}
    </button>
  );
}

/** Their picture from Google, or their initials when there is none, or it does not come. */
function Avatar({ person }: { person: Person }) {
  const { avatarUrl } = person;
  const [broken, setBroken] = useState(false);

  return avatarUrl && !broken ? (
    <img
      className="avatar"
      src={avatarUrl}
      alt=""
      // (Google need not know which page it is shown on)
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  ) : (
    <span className="avatar" aria-hidden="true">
      {initialsOf(person.name || person.email)}
    </span>
  );
}

export function AccountMenu() {
  const account = useAccount();
  const more = useMore();
  const waiting = useEngine((s) => s.notes.waiting);
  // Outside the reader on a phone, SignIn replaces the button and closes the menu.
  if (!more && account.state !== "in" && account.state !== "unknown") return null;

  return (
    <Popover id="account-menu" by="account-btn" label={more ? "Settings and account" : "Account"}>
      {more ? (
        <button
          type="button"
          id="settings-btn"
          className="btn"
          onClick={() => act().toggleSettings()}
        >
          <Icon name="settings" /> Settings
        </button>
      ) : null}
      {account.state === "in" ? (
        <SignedIn person={account.person} />
      ) : account.state === "unknown" ? (
        <Unknown asking={account.asking} onAsk={account.ask} />
      ) : account.state === "out" ? (
        <>
          {waiting ? (
            <p>
              {waiting} {waiting === 1 ? "change" : "changes"} not saved. They stay in this browser
              until whoever made them signs in.
            </p>
          ) : null}
          <SignInLink className="btn" id="sign-in">
            Sign in with Google
          </SignInLink>
        </>
      ) : (
        <p role="status">Checking who is signed in…</p>
      )}
    </Popover>
  );
}

function SignedIn({ person }: { person: Person }) {
  return (
    <>
      <div className="who">
        <Avatar person={person} />
        <div>
          <b>{person.name ?? person.email}</b>
          {person.name ? <small>{person.email}</small> : null}
        </div>
      </div>
      <NotesStatus />
      <form method="post" action="/sign-out">
        <input type="hidden" name="_method" value="delete" />
        <input type="hidden" name="_csrf_token" value={getPhoenixCSRFToken() ?? ""} />
        <button type="submit" className="btn">
          Sign out
        </button>
      </form>
    </>
  );
}

function Unknown({ asking, onAsk }: { asking: boolean; onAsk: () => void }) {
  return (
    <>
      <p>Folio can’t find out who is signed in: the server does not say.</p>
      <p className="quiet">It asks again by itself. Your notes come once there is an answer.</p>
      <button type="button" className="btn" aria-disabled={asking} onClick={onAsk}>
        <Icon name="reset" />
        Ask again
      </button>
      <p className="quiet">If that does not help, your session may have ended.</p>
      <SignInLink className="btn">Sign in</SignInLink>
    </>
  );
}
