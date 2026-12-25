import { IconButton } from "@/components/icon";
import { act } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";

/** What was found, to step through, in the middle of the bar. */
export function Finder() {
  const finder = useEngine((s) => s.finder);
  if (!finder) return null;
  const { q, at, count } = finder;

  function end() {
    document.getElementById("find-btn")?.focus({ preventScroll: true }); // (the button goes)
    act().endSearch();
  }

  return (
    <div id="finder" role="group" aria-label="What was found">
      <IconButton
        id="find-prev"
        icon="left"
        name="The one before"
        disabled={!count}
        onClick={() => act().stepFinds(-1)}
      />
      <button
        type="button"
        id="find-what"
        aria-label={`${q}: ${at >= 0 ? `${at + 1} of ` : ""}${count}`}
        title={q}
        onClick={() => act().search()}
      >
        <span>{q}</span>
        <small>
          {at >= 0 ? `${at + 1} / ` : ""}
          {count}
        </small>
      </button>
      <IconButton
        id="find-next"
        icon="right"
        name="The next one"
        disabled={!count}
        onClick={() => act().stepFinds(1)}
      />
      <IconButton id="find-end" icon="close" name="End the search" onClick={end} />
    </div>
  );
}
