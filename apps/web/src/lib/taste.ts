/** Keep the first spelling and position of each distinct name. */
export function uniqueNames(values: string[]): string[] {
  const seen = new Set<string>();
  return values.map(v => v.trim()).filter(value => {
    const key = value.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const MIN_ARTISTS = 10;
export const MAX_ARTISTS = 50;
export const MIN_TAGS = 3;

export function mergeArtists(existing: string[], incoming: string[]) {
  const combined = uniqueNames([...existing, ...incoming]);
  // Never discard a user's manual entries, even when already over the limit.
  const result = combined.slice(0, Math.max(MAX_ARTISTS, existing.length));
  return { result, added: result.length - existing.length, skipped: combined.length - result.length };
}
