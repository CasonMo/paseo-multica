export function itemIdOf(item: unknown): string | null {
  if (!item || typeof item !== "object") return null;
  const id = (item as { id?: unknown }).id;
  if (typeof id === "string") return id;
  if (typeof id === "number") return String(id);
  return null;
}

/** Remove duplicate rows by id preserving first-seen order. */
export function dedupeItemsById<T>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const id = itemIdOf(item);
    if (!id) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
