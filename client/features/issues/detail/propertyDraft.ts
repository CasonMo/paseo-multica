import type { IssuePropertyValue } from "../../../data/model";

export type PropertyDraftResult =
  | { ok: true; value: IssuePropertyValue | undefined }
  | { ok: false; errorKey: string };

export function validDateOnly(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function validHttpUrl(value: string) {
  try {
    const parsed = new URL(value);
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.host);
  } catch {
    return false;
  }
}

export function parsePropertyDraft(type: string, raw: string): PropertyDraftResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: undefined };
  if (type === "text") return trimmed.length <= 2000 ? { ok: true, value: raw } : { ok: false, errorKey: "Detail.valueTooLong" };
  if (type === "number") {
    const value = Number(trimmed);
    return Number.isFinite(value) ? { ok: true, value } : { ok: false, errorKey: "Detail.invalidNumber" };
  }
  if (type === "url") {
    if (trimmed.length > 2048) return { ok: false, errorKey: "Detail.valueTooLong" };
    return validHttpUrl(trimmed) ? { ok: true, value: trimmed } : { ok: false, errorKey: "Detail.invalidUrl" };
  }
  if (type === "multi_text" || type === "multi_url") {
    const limit = type === "multi_url" ? 2048 : 2000;
    const entries = [...new Set(raw.split(/\r?\n/).map(item => item.trim()).filter(Boolean))];
    if (entries.length > 20) return { ok: false, errorKey: "Detail.listLimit" };
    if (entries.some(item => item.length > limit)) return { ok: false, errorKey: "Detail.valueTooLong" };
    if (type === "multi_url" && entries.some(item => !validHttpUrl(item))) {
      return { ok: false, errorKey: "Detail.invalidUrl" };
    }
    return { ok: true, value: entries };
  }
  return { ok: false, errorKey: "Detail.unsupportedProperty" };
}
