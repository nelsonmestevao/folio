/** A file's size in words. */
export function bytes(n: number) {
  if (n > 1e9) return `${(n / 1e9).toFixed(1)} GB`;
  if (n > 1e6) return `${(n / 1e6).toFixed(n > 1e7 ? 0 : 1)} MB`;
  return `${Math.max(1, Math.round((n || 0) / 1e3))} KB`;
}
