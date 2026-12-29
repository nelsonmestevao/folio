import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { CSSProperties, ReactNode } from "react";

import { RadioGroup } from "@/components/radio-group";
import { type BindingKind, bindingKind, BINDINGS } from "@/engine/binding.ts";
import { act } from "@/engine/events.ts";
import { SPINES } from "@/engine/stamping.ts";
import { CLOTH_NAMES } from "@/engine/textures.ts";
import type { Look } from "@/engine/types.ts";
import type { BookView } from "@/engine/views.ts";
import { useHung } from "@/hooks/use-hung";

const COVERS = [
  { key: "image", label: "The PDF's first page" },
  { key: "cloth", label: "Stamped" },
] as const;

type PictureProps = { book: BookView; what: "cover" | "spine"; look: Look; height: number };

/** The book's own cover or spine, as `look` would have it. The old one stays until the new one is drawn. */
export function Picture({ book, what, look, height }: PictureProps) {
  const { id, title, author } = book;
  const { data } = useQuery({
    queryKey: ["picture", id, what, height, look, title, author],
    queryFn: () => act().picture(id, what, look, height),
    placeholderData: keepPreviousData,
    networkMode: "always",
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });

  return <span className="hung" ref={useHung(data ?? undefined)} />;
}

/** Its own two covers (the PDF's first page, a stamped one), and its spine in the three ways there are. */
export function Covers({ book }: { book: BookView }) {
  const { id, look } = book;

  return (
    <div className="covers">
      {COVERS.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          data-cover={key}
          aria-pressed={look.coverMode === key}
          aria-label={label}
          title={label}
          onClick={() => act().setLook(id, { coverMode: key })}
        >
          <Picture book={book} what="cover" look={{ ...look, coverMode: key }} height={104} />
        </button>
      ))}
      <span className="gap" />
      {SPINES.map(({ key, label }) => (
        <button
          key={key}
          type="button"
          data-spine={key}
          aria-pressed={look.spineStyle === key}
          aria-label={label}
          title={label}
          onClick={() => act().setLook(id, { spineStyle: key })}
        >
          <Picture book={book} what="spine" look={{ ...look, spineStyle: key }} height={104} />
        </button>
      ))}
    </div>
  );
}

const KINDS = Object.entries(BINDINGS) as [BindingKind, { label: string }][];
const dyed = (cloth: string) => ({ "--c": cloth }) as CSSProperties;

type KindsProps = {
  label: string;
  kind: BindingKind;
  cloth: string;
  onPick: (kind: BindingKind) => void;
  children?: ReactNode;
};

/** Cloth or leather. */
export function Kinds({ label, kind, cloth, onPick, children }: KindsProps) {
  return (
    <RadioGroup
      className="kinds"
      label={label}
      value={kind}
      onPick={onPick}
      options={KINDS.map(([key, { label: name }]) => ({
        value: key,
        name,
        className: "pic cloth",
        kind: key,
        style: dyed(cloth),
      }))}
    >
      {children}
    </RadioGroup>
  );
}

/** How a book is bound: its colour (one of `cloths`), what it is bound in, its cover and spine. */
export function Binding({ book, cloths }: { book: BookView; cloths: string[] }) {
  const { id, look } = book;
  const kind = bindingKind(look);

  return (
    <>
      <section>
        <h3 className="binding-heading">
          Binding <small className="quiet">{CLOTH_NAMES[look.cloth] ?? "Its own colour"}</small>
        </h3>
        <RadioGroup
          className="cloths"
          label="Colour"
          value={look.cloth}
          onPick={(cloth) => act().setLook(id, { cloth })}
          options={cloths.map((cloth) => ({
            value: cloth,
            name: CLOTH_NAMES[cloth] ?? "Its own colour",
            className: "pic cloth",
            kind,
            style: dyed(cloth),
          }))}
        />
      </section>
      <section>
        <Kinds
          label="Bound in"
          kind={kind}
          cloth={look.cloth}
          onPick={(material) => act().setLook(id, { material })}
        >
          <button
            type="button"
            className="btn"
            data-act="material-all"
            onClick={() => act().bindAll(kind)}
          >
            Use for all
          </button>
        </Kinds>
      </section>
      <section>
        <Covers book={book} />
      </section>
    </>
  );
}
