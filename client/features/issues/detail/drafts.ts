import { useCallback, useSyncExternalStore } from "react";
import { localStore } from "../../../platform/storage";
import type { Annotation, Choice } from "./detail";

type Draft = {
  text: string;
  mentions: { id: string; name: string }[];
  files: { id: string; filename: string }[];
  replyId?: string;
  choices?: Record<string, Choice>;
  annotations?: Annotation[];
  requestId?: string;
  uploading?: boolean;
  sending?: boolean;
};

const empty: Draft = { text: "", mentions: [], files: [] };
const drafts = new Map<string, Draft>();
const listeners = new Map<string, Set<() => void>>();
const STORAGE_PREFIX = "multica.commentDraft.v2:";
const MAX_STORED = 100_000;

export function draftKey(scopeKey: string, issueId: string, slot: string) {
  return JSON.stringify([scopeKey, issueId, slot]);
}

function loadDraft(key: string): Draft | null {
  try {
    const raw = localStore()?.getItem(STORAGE_PREFIX + key);
    if (!raw || raw.length > MAX_STORED) return null;
    const value = JSON.parse(raw) as Partial<Draft>;
    if (!value || typeof value.text !== "string" || !Array.isArray(value.mentions) || !Array.isArray(value.files)) return null;
    const mentions = value.mentions.filter((item) => item && typeof item.id === "string" && typeof item.name === "string");
    const files = value.files.filter((item) => item && typeof item.id === "string" && typeof item.filename === "string");
    const annotations = Array.isArray(value.annotations)
      ? value.annotations.filter((item) => item && typeof item.quote === "string" && typeof item.note === "string")
      : undefined;
    const choices = value.choices && typeof value.choices === "object" ? value.choices : undefined;
    const draft: Draft = {
      text: value.text, mentions, files,
      replyId: typeof value.replyId === "string" ? value.replyId : undefined,
      requestId: typeof value.requestId === "string" ? value.requestId : undefined,
      choices, annotations,
    };
    if (!draft.text && !draft.files.length && !draft.replyId && !draft.annotations?.length && !Object.keys(draft.choices ?? {}).length) return null;
    return draft;
  } catch {
    return null;
  }
}

function saveDraft(key: string, draft: Draft | null) {
  try {
    const store = localStore();
    if (!store) return;
    if (!draft) {
      store.removeItem(STORAGE_PREFIX + key);
      return;
    }
    const { sending: _sending, uploading: _uploading, ...persisted } = draft;
    const raw = JSON.stringify(persisted);
    if (raw.length <= MAX_STORED) store.setItem(STORAGE_PREFIX + key, raw);
    else store.removeItem(STORAGE_PREFIX + key);
  } catch {
    // localStorage 不可用或已满时仍保留本次会话内存草稿
  }
}

export function readDraft(key: string) {
  const cached = drafts.get(key);
  if (cached) return cached;
  const stored = loadDraft(key);
  if (stored) {
    drafts.set(key, stored);
    return stored;
  }
  return empty;
}

export function updateDraft(key: string, patch: Partial<Draft> | null) {
  const current = readDraft(key);
  if (current.sending && patch && patch.sending !== false) return;
  const next = { ...current, ...patch };
  if (!patch || (!next.text && !next.files.length && !next.replyId && !next.sending && !next.uploading &&
      !next.annotations?.length && !Object.keys(next.choices ?? {}).length)) {
    drafts.delete(key);
    saveDraft(key, null);
  } else {
    drafts.set(key, next);
    saveDraft(key, next);
  }
  listeners.get(key)?.forEach((notify) => notify());
}

export function useDraft(key: string) {
  const subscribe = useCallback((notify: () => void) => {
    const group = listeners.get(key) ?? new Set();
    group.add(notify);
    listeners.set(key, group);
    return () => {
      group.delete(notify);
      if (!group.size) listeners.delete(key);
    };
  }, [key]);
  return useSyncExternalStore(subscribe, () => readDraft(key));
}

export function quoteText(content: string) {
  const text = content.trim().replace(/\[@([^\]]+)\]\(mention:\/\/[^)]*\)/g, "@$1");
  return text.replace(/\r\n?|\n/g, "\n").split("\n").map((line) => `> ${line}`).join("\n") + "\n\n";
}

export function commentBody(draft: Draft, rootId?: string) {
  const parent = draft.replyId ?? rootId;
  const content = draft.text.trim().split("\n").map((line) => {
    if (/^\s*>/.test(line)) return line;
    return draft.mentions.reduce((text, agent) =>
      text.split(`@${agent.name}`).join(`[@${agent.name}](mention://agent/${agent.id})`), line);
  }).join("\n");
  return {
    content: content || draft.files.map((file) => file.filename).join("\n"),
    ...(parent ? { parent_id: parent } : {}),
    ...(draft.files.length ? { attachment_ids: draft.files.map((file) => file.id) } : {}),
  };
}
