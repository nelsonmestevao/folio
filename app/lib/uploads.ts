import type { UploadItem, UploadStage } from "@/engine/events.ts";

/** How the files went, in a few words. Empty before any was sent. */
export function summaryOf(items: UploadItem[]) {
  const of = (...stages: UploadStage[]) => items.filter((x) => stages.includes(x.stage)).length;
  const [added, known, failed, unfit] = [of("added"), of("known"), of("failed"), of("unfit")];
  const left = of("waiting", "going");
  const done = added + known + failed;
  if (left) return `Adding: ${done} of ${done + left} done`;
  return [
    added && `${added} added`,
    known && `${known} already here`,
    failed && `${failed} not added`,
    unfit && (unfit === 1 ? "1 is not a book" : `${unfit} are not books`),
  ]
    .filter(Boolean)
    .join(", ");
}

export const sizeOf = (bytes: number) =>
  bytes > 1e6
    ? `${(bytes / 1e6).toFixed(bytes > 1e7 ? 0 : 1)} MB`
    : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
