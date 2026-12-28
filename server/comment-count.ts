/** Parse a comment count from Multica's array, `{ total }` or `{ comments }` response. */
export function parseCommentCount(data: unknown): number | null {
  if (Array.isArray(data)) return data.length;
  if (!data || typeof data !== "object") return null;
  const payload = data as Record<string, unknown>;
  if (typeof payload.total === "number" && Number.isSafeInteger(payload.total) && payload.total >= 0) {
    return payload.total;
  }
  if (Array.isArray(payload.comments)) return payload.comments.length;
  return null;
}
