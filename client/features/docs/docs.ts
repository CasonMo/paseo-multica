import type { Doc as StoredDoc, DocFolder as StoredFolder, DocSummary as StoredSummary, DocSearchHit as StoredHit } from "../../data/model";

export type DocVisibility = "workspace" | "private";
export type DocSort = "manual" | "name" | "updated" | "created";
type Access = { visibility?: DocVisibility; owner_id?: string | null; title_redacted?: boolean };
export type Doc = StoredDoc & Access & { content_redacted?: boolean };
export type DocFolder = StoredFolder & Access;
export type DocSummary = StoredSummary & Access;
export type DocSearchHit = StoredHit & Access;
export type DocTarget = { kind: "doc"; item: DocSummary } | { kind: "folder"; item: DocFolder };

export function validDocId(value: unknown): value is string {
  return typeof value === "string" && value !== "__root__" && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
}

export function supportsDocVisibility(version?: string | null): boolean {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:\+.*)?$/.exec(version ?? "");
  if (!match) return false;
  const [, major, minor, patch] = match.map(Number);
  return major > 0 || minor > 19 || (minor === 19 && patch >= 1);
}

export function validDocItem(item: DocFolder | DocSummary, workspaceId: string): boolean {
  return validDocId(item?.id) && item.workspace_id === workspaceId && typeof item.title === "string" &&
    (item.visibility === undefined || item.visibility === "workspace" || item.visibility === "private");
}

export function parseDoc(data: unknown, id: string, workspaceId: string): Doc | null {
  const doc = data as Doc;
  return validDocItem(doc, workspaceId) && doc.id === id && typeof doc.content === "string" &&
    Number.isSafeInteger(doc.revision) && doc.revision > 0 ? doc : null;
}

export function sortDocItems<Item extends DocFolder | DocSummary>(items: readonly Item[], sort: DocSort = "manual"): Item[] {
  if (sort === "manual" && items.every((item) => item.position === undefined)) return [...items];
  return [...items].sort((left, right) => {
    if (sort === "manual") {
      const delta = (left.position ?? Infinity) - (right.position ?? Infinity);
      if (delta) return delta;
    }
    if (sort === "created" || sort === "updated") {
      const field = sort === "created" ? "created_at" : "updated_at";
      const delta = (Date.parse(right[field]) || 0) - (Date.parse(left[field]) || 0);
      if (delta) return delta;
    }
    return left.title.localeCompare(right.title, undefined, { numeric: true, sensitivity: "base" });
  });
}

export function childFolders(folders: readonly DocFolder[], parentId: string | null): DocFolder[] {
  return sortDocItems(folders.filter((folder) => (folder.parent_id ?? null) === parentId));
}

export function childDocs(docs: readonly DocSummary[], parentId: string | null): DocSummary[] {
  return sortDocItems(docs.filter((doc) => (doc.folder_id ?? null) === parentId));
}

export function docParent(target: DocTarget): string | null {
  return (target.kind === "doc" ? target.item.folder_id : target.item.parent_id) ?? null;
}

export function reorderDocTree(target: DocTarget, folders: DocFolder[], docs: DocSummary[], step: -1 | 1) {
  const parent = docParent(target);
  const { visibility, owner_id } = target.item;
  const siblings = target.kind === "doc" ? childDocs(docs, parent) : childFolders(folders, parent);
  const ids = siblings.filter((item) => item.visibility === visibility && item.owner_id === owner_id).map((item) => item.id);
  const index = ids.indexOf(target.item.id);
  const next = index + step;
  if (index < 0 || next < 0 || next >= ids.length || ids.length > 2000 || new Set(ids).size !== ids.length) return null;
  [ids[index], ids[next]] = [ids[next], ids[index]];
  return { kind: target.kind, parent_id: parent, visibility: visibility ?? "workspace", ordered_ids: ids };
}

export function moveDocBody(target: DocTarget, parent: string | null, visibility: DocVisibility | undefined) {
  const destination = target.kind === "doc" ? { folder_id: parent } : { parent_id: parent };
  return visibility && target.item.visibility !== visibility ? { ...destination, visibility } : destination;
}

/** 根到目标文件夹的链（含目标自身）；传 null 得到空链。 */
export function folderAncestors(folders: readonly DocFolder[], folderId: string | null): DocFolder[] {
  const chain: DocFolder[] = [];
  const seen = new Set<string>();
  let current = folderId ? folders.find((folder) => folder.id === folderId) ?? null : null;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.unshift(current);
    current = current.parent_id ? folders.find((folder) => folder.id === current!.parent_id) ?? null : null;
  }
  return chain;
}

/** 目标文件夹自身及全部后代，用于禁止把文件夹移进自己的子树。 */
export function folderSelfAndDescendants(folders: readonly DocFolder[], folderId: string): Set<string> {
  const ids = new Set<string>([folderId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const folder of folders) {
      if (folder.parent_id && ids.has(folder.parent_id) && !ids.has(folder.id)) {
        ids.add(folder.id);
        grew = true;
      }
    }
  }
  return ids;
}

export interface FolderChoice {
  value: string;
  label: string;
}

/** 移动目标：顶层 + 全部文件夹（可排除自身与后代）。 */
export function folderChoices(
  folders: readonly DocFolder[],
  exclude: ReadonlySet<string> | undefined,
  rootLabel: string,
): FolderChoice[] {
  const out: FolderChoice[] = [{ value: "__root__", label: rootLabel }];
  const seen = new Set<string>();
  const walk = (parentId: string | null, depth: number) => {
    for (const folder of childFolders(folders, parentId)) {
      if (exclude?.has(folder.id) || seen.has(folder.id)) continue;
      seen.add(folder.id);
      out.push({ value: folder.id, label: `${"  ".repeat(Math.min(depth, 10))}${folder.title}` });
      walk(folder.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}

export interface DocAnchor {
  quote: string;
  prefix: string;
  suffix: string;
}

interface DocNode {
  textContent?: string | null;
  parentElement?: { scrollIntoView(options: { block: string }): void } | null;
}

interface DocRange {
  startContainer: DocNode;
  endContainer: DocNode;
  startOffset: number;
  endOffset: number;
  cloneRange(): DocRange;
  selectNodeContents(root: DocBody): void;
  setStart(node: DocNode, offset: number): void;
  setEnd(node: DocNode, offset: number): void;
  toString(): string;
}

export interface DocBody extends DocNode {
  contains(node: unknown): boolean;
  ownerDocument: {
    createRange(): DocRange;
    createTreeWalker(root: DocBody, mask: number): { nextNode(): DocNode | null };
    getSelection(): {
      isCollapsed: boolean;
      rangeCount: number;
      getRangeAt(index: number): DocRange;
      toString(): string;
      removeAllRanges(): void;
      addRange(range: DocRange): void;
    } | null;
  };
}

export function captureDocAnchor(root: DocBody | null): DocAnchor | null {
  const selection = root?.ownerDocument?.getSelection();
  if (!root || !selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const quote = selection.toString();
  if (!quote.trim()) return null;
  const context = range.cloneRange();
  context.selectNodeContents(root);
  context.setEnd(range.startContainer, range.startOffset);
  const prefix = Array.from(context.toString().slice(-128)).slice(-64).join("");
  context.selectNodeContents(root);
  context.setStart(range.endContainer, range.endOffset);
  return { quote, prefix, suffix: Array.from(context.toString().slice(0, 128)).slice(0, 64).join("") };
}

export function locateDocQuote(text: string, anchor: DocAnchor): number {
  const { quote, prefix, suffix } = anchor;
  if (!quote.trim()) return -1;
  const phrase = prefix + quote + suffix;
  const exact = text.indexOf(phrase);
  if (exact >= 0 && exact === text.lastIndexOf(phrase)) return exact + prefix.length;
  const first = text.indexOf(quote);
  return first === text.lastIndexOf(quote) ? first : -1;
}

export function revealDocQuote(root: DocBody | null, anchor: DocAnchor): boolean {
  const selection = root?.ownerDocument?.getSelection();
  if (!root || !selection) return false;
  const start = locateDocQuote(root.textContent ?? "", anchor);
  if (start < 0) return false;
  const end = start + anchor.quote.length;
  const walker = root.ownerDocument.createTreeWalker(root, 4);
  const range = root.ownerDocument.createRange();
  let offset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const next = offset + (node.textContent?.length ?? 0);
    if (offset <= start && start < next) range.setStart(node, start - offset);
    if (next >= end) {
      range.setEnd(node, end - offset);
      selection.removeAllRanges();
      selection.addRange(range);
      range.startContainer.parentElement?.scrollIntoView({ block: "center" });
      return true;
    }
    offset = next;
  }
  return false;
}
