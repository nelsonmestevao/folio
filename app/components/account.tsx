import { useEffect, useState } from "react";

import { buildCSRFHeaders, currentUser, getPhoenixCSRFToken } from "@/lib/rpc";

type Person = { name: string | null; email: string };

/**
 * Signing in and out. It shows only while the keyboard is on it, so the shelf
 * keeps its look until the menus have a place for it.
 */
export function Account() {
  // undefined until the server answers
  const [person, setPerson] = useState<Person | null>();

  useEffect(() => {
    currentUser({ fields: ["name", "email"], headers: buildCSRFHeaders() }).then(
      (result) => {
        if (result.success) return setPerson(result.data);

        // Without an answer, still offer the way to sign in.
        console.error("Could not ask who is signed in.", result.errors);
        setPerson(null);
      },
      (error) => console.error("Could not ask who is signed in.", error),
    );
  }, []);

  if (person === undefined) return null;

  return (
    <nav
      aria-label="Account"
      className="sr-only focus-within:not-sr-only focus-within:fixed focus-within:bottom-4 focus-within:left-4 focus-within:z-50 focus-within:rounded-lg focus-within:bg-white focus-within:px-4 focus-within:py-2 focus-within:text-black"
      // The engine listens on the window, where Enter opens a book.
      onKeyDown={(event) => event.stopPropagation()}
    >
      {person ? <SignOut person={person} /> : <SignIn />}
    </nav>
  );
}

function SignIn() {
  const here = location.pathname + location.search;

  return (
    <a href={`/auth/user/google?return_to=${encodeURIComponent(here)}`}>Sign in with Google</a>
  );
}

function SignOut({ person }: { person: Person }) {
  return (
    <form method="post" action="/sign-out">
      <input type="hidden" name="_method" value="delete" />
      <input type="hidden" name="_csrf_token" value={getPhoenixCSRFToken() ?? ""} />
      <span>{person.name ?? person.email}</span> <button type="submit">Sign out</button>
    </form>
  );
}
