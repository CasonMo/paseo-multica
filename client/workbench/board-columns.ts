export type BoardBucket = "unstarted" | "started" | "done" | "closed";

export interface BoardStatusLike {
  key: string;
  category?: string;
  is_system?: boolean;
}

export const BUCKET_RANK: Record<BoardBucket, number> = {
  unstarted: 0,
  started: 1,
  done: 2,
  closed: 3,
};

export function bucketOfCategory(category: string): BoardBucket {
  if (category === "backlog" || category === "todo" || category === "unstarted") return "unstarted";
  if (category === "done" || category === "completed") return "done";
  if (category === "cancelled" || category === "closed") return "closed";
  return "started";
}

/**
 * Order board columns: default-workflow steps first, then any workspace statuses
 * missing from the workflow; grouped by category bucket (closed last), and by
 * workspace status order inside each bucket.
 */
export function orderBoardStatuses<T extends BoardStatusLike>(
  statuses: T[],
  steps: Array<{ status_key?: string | null }>,
): T[] {
  const byKey = new Map(statuses.map((entry) => [entry.key, entry]));
  const statusOrder = new Map(statuses.map((entry, index) => [entry.key, index]));
  const stepOrder = new Map<string, number>();
  for (const step of steps) {
    const key = step.status_key;
    if (key && !stepOrder.has(key)) stepOrder.set(key, stepOrder.size);
  }
  const seen = new Set<string>();
  const out: T[] = [];
  const push = (key: string | null | undefined) => {
    if (!key || seen.has(key)) return;
    const entry = byKey.get(key);
    if (!entry) return;
    seen.add(key);
    out.push(entry);
  };
  for (const step of steps) push(step.status_key);
  for (const entry of statuses) push(entry.key);
  out.sort((a, b) => {
    const rank = BUCKET_RANK[bucketOfCategory(String(a.category ?? ""))] - BUCKET_RANK[bucketOfCategory(String(b.category ?? ""))];
    if (rank !== 0) return rank;
    const aStep = stepOrder.get(a.key);
    const bStep = stepOrder.get(b.key);
    if (aStep !== undefined || bStep !== undefined) {
      if (aStep === undefined) return 1;
      if (bStep === undefined) return -1;
      if (aStep !== bStep) return aStep - bStep;
    }
    return (statusOrder.get(a.key) ?? 0) - (statusOrder.get(b.key) ?? 0);
  });
  return out;
}
