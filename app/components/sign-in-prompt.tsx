import type { ReactNode } from "react";

import { useEngine } from "@/hooks/use-engine";

type SignInLinkProps = { id?: string; className: string; name?: string; children: ReactNode };

/** The way to Google. It leads back here, and to the open book. */
export function SignInLink({ id, className, name, children }: SignInLinkProps) {
  const bookId = useEngine((s) => s.bookId);
  const here = bookId
    ? `/?${new URLSearchParams({ book: bookId })}`
    : location.pathname + location.search;
  const href = `/auth/user/google?${new URLSearchParams({ return_to: here })}`;

  return (
    <a id={id} className={className} href={href} aria-label={name} title={name}>
      {children}
    </a>
  );
}

/** Says why signing in is needed now, with the way there. */
export function SignInPrompt({ why }: { why: string }) {
  return (
    <>
      <span>{why}</span>
      <SignInLink className="btn">Sign in</SignInLink>
    </>
  );
}
