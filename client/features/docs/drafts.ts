import { localStore } from "../../platform/storage";
import { logText } from "../../../shared/redaction";
import { validDocId, type Doc, type DocVisibility } from "./docs";

type LegacyDraft = Pick<Doc, "title" | "content">;

export interface DocDraft extends Partial<LegacyDraft> {
  baseRevision: number;
  visibility: DocVisibility | null;
  legacy?: true;
}

const volatileDrafts = new Map<string, DocDraft | null>();

export function editDraft(doc: Doc, prior: DocDraft | null, change: Partial<LegacyDraft>): DocDraft {
  const base = prior ?? { baseRevision: doc.revision, visibility: doc.visibility ?? null };
  const next = { ...base, ...change };
  if (!draftConflict(next, doc)) {
    if (next.title === doc.title) delete next.title;
    if (next.content === doc.content) delete next.content;
  }
  return next;
}

export function docBodyTooLong(content: string, original: string) {
  return content.length > 262_144 && Array.from(content).length > Math.max(262_144, Array.from(original).length);
}

export function draftPatch(doc: Doc, draft: DocDraft, merge = false) {
  const title = draft.title === doc.title ? undefined : draft.title;
  const content = draft.content === doc.content ? undefined : draft.content;
  if (title === undefined && content === undefined) return null;
  if (merge) {
    if (title !== undefined || doc.revision <= draft.baseRevision || (doc.visibility ?? null) !== draft.visibility) return null;
  } else if (draftConflict(draft, doc)) return null;
  if (title !== undefined && doc.title_redacted) return null;
  if (content !== undefined && doc.content_redacted) return null;
  return { base_revision: draft.baseRevision, ...(title !== undefined && { title }), ...(content !== undefined && { content }) };
}

export function draftKey(scopeKey: string, docId: string): string {
  return `multica.docDraft.v2:${JSON.stringify([scopeKey, docId])}`;
}

export function readDraft(key: string): DocDraft | null {
  if (volatileDrafts.has(key)) return volatileDrafts.get(key) ?? null;
  try {
    const raw = localStore()?.getItem(key);
    if (!raw) return null;
    const draft = JSON.parse(raw) as DocDraft;
    if (!draft || (draft.title !== undefined && typeof draft.title !== "string") ||
        (draft.content !== undefined && typeof draft.content !== "string")) return null;
    if (draft.title === undefined && draft.content === undefined) return null;
    if (!Number.isSafeInteger(draft.baseRevision) || draft.baseRevision < 1) return null;
    if (draft.visibility !== null && draft.visibility !== "workspace" && draft.visibility !== "private") return null;
    return draft;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, draft: DocDraft | null): boolean {
  try {
    const store = localStore();
    if (!store) throw new Error();
    if (draft) store.setItem(key, JSON.stringify(draft));
    else store.removeItem(key);
    volatileDrafts.delete(key);
    return true;
  } catch {
    volatileDrafts.set(key, draft);
    return false;
  }
}

export function clearDraft(key: string, expected: DocDraft): boolean {
  const stored = readDraft(key);
  if (stored && stored.title === expected.title && stored.content === expected.content &&
      stored.baseRevision === expected.baseRevision && stored.visibility === expected.visibility && stored.legacy === expected.legacy) {
    return writeDraft(key, null);
  }
  return false;
}

export function draftConflict(draft: DocDraft, doc: Doc): boolean {
  return draft.baseRevision !== doc.revision || draft.visibility !== (doc.visibility ?? null);
}

function legacyKey(doc: Doc) {
  return `multica.docDraft.${doc.workspace_id}.${doc.id}`;
}

export function previewLegacyDraft(doc: Doc): LegacyDraft | null {
  if (!validDocId(doc.workspace_id) || !validDocId(doc.id)) return null;
  try {
    const raw = localStore()?.getItem(legacyKey(doc));
    if (!raw) return null;
    const value = JSON.parse(raw);
    if (typeof value?.title !== "string" || typeof value.content !== "string") return null;
    if (logText(value.title) !== value.title || logText(value.content) !== value.content) return null;
    return { title: value.title, content: value.content };
  } catch {
    return null;
  }
}

export function claimLegacyDraft(key: string, doc: Doc, preview: LegacyDraft): DocDraft | null {
  const source = previewLegacyDraft(doc);
  if (!source || source.title !== preview.title || source.content !== preview.content || readDraft(key)) return null;
  const draft = { ...editDraft(doc, null, source), legacy: true as const };
  if (!draftPatch(doc, draft)) return null;
  try {
    const store = localStore();
    if (!store || store.getItem(key) !== null) return null;
    store.setItem(key, JSON.stringify(draft));
    volatileDrafts.delete(key);
    return draft;
  } catch {
    return null;
  }
}

export function finishDraft(key: string, draft: DocDraft, saved: Doc) {
  if (!clearDraft(key, draft) || draft.legacy !== true) return;
  const source = previewLegacyDraft(saved);
  if (source && source.title === saved.title && source.content === saved.content) {
    try {
      localStore()?.removeItem(legacyKey(saved));
    } catch {
      return;
    }
  }
}
