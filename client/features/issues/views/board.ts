import type { Issue, IssueStatusEntry } from "../../../data/model";
import { resources } from "../../../i18n/i18n-resources";
import { localStore } from "../../../platform/storage";
import { validId } from "../detail/detail";

export const titleOptions = [2, 3, 4, 6, 10, 0];
const titles = new Map<string, number>();
const seen = new Map<string, Map<string, number>>();

export function isAssigneeField(name: string) {
  return Object.values(resources).some(locale => locale.IssueDetail["68"] === name.trim());
}

export function boardTitleLines(scope: string) {
  const current = titles.get(scope);
  if (current !== undefined) return current;
  try {
    const value = localStore()?.getItem("multica.titleLines." + scope);
    return titleOptions.find(lines => String(lines) === value) ?? 2;
  } catch {
    return 2;
  }
}

export function saveTitleLines(scope: string, lines: number) {
  if (!titleOptions.includes(lines)) return;
  titles.set(scope, lines);
  try {
    localStore()?.setItem("multica.titleLines." + scope, String(lines));
  } catch {
    return;
  }
}

function seenCounts(scope: string) {
  const existing = seen.get(scope);
  if (existing) return existing;
  const counts = new Map<string, number>();
  seen.set(scope, counts);
  try {
    const raw = JSON.parse(localStore()?.getItem("multica.seenComments." + scope) || "{}");
    for (const [id, count] of Object.entries(raw).slice(-1000)) {
      if (validId(id) && typeof count === "number" && Number.isSafeInteger(count) && count >= 0) counts.set(id, count);
    }
  } catch {
    return counts;
  }
  return counts;
}

export function markSeen(scope: string, issueId: string, total: number) {
  if (!validId(issueId) || !Number.isSafeInteger(total) || total < 0) return false;
  const counts = seenCounts(scope);
  if (counts.get(issueId) === total) return false;
  counts.delete(issueId);
  counts.set(issueId, total);
  if (counts.size > 1000) counts.delete(counts.keys().next().value!);
  try {
    localStore()?.setItem("multica.seenComments." + scope, JSON.stringify(Object.fromEntries(counts)));
  } catch {
    return true;
  }
  return true;
}

export function commentDelta(scope: string, issueId: string, total: number) {
  return Math.max(0, total - (seenCounts(scope).get(issueId) ?? total));
}

export function moveRequest(issue: Pick<Issue, "id" | "status">, status: string, statuses: IssueStatusEntry[]) {
  if (!validId(issue.id) || !status || status === issue.status || !statuses.some(entry => entry.key === status)) return null;
  return { method: "PUT" as const, path: `/api/issues/${issue.id}`, body: { status } };
}
