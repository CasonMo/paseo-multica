import assert from "node:assert/strict";
import "./resolve-ts.mjs";
import {
  captureDocAnchor,
  folderAncestors,
  folderChoices,
  folderSelfAndDescendants,
  locateDocQuote,
  moveDocBody,
  parseDoc,
  reorderDocTree,
  sortDocItems,
  supportsDocVisibility,
  validDocId,
} from "../client/features/docs/docs.ts";
const {
  claimLegacyDraft, clearDraft, docBodyTooLong, draftConflict, draftKey, draftPatch, editDraft, finishDraft, previewLegacyDraft, readDraft, writeDraft,
} = await import("../client/features/docs/drafts.ts");
import { docBacklink, docCollaboration, docWebUrl, quoteSelection } from "../client/features/docs/links.ts";

const workspace = "demo-workspace";
const doc = {
  id: "demo-doc", workspace_id: workspace, visibility: "workspace", folder_id: null,
  title: "Demo 2", content: "Body", revision: 3, position: 2, updated_at: "2024-02-01",
};
const privateDoc = { ...doc, id: "demo-private", title: "Private title", visibility: "private", owner_id: "demo-owner" };
const other = { ...doc, id: "demo-other", title: "Demo 10", position: 1, updated_at: "2024-01-01" };
const folder = { id: "demo-folder", parent_id: null, title: "Folder", visibility: "workspace", position: 1 };
const sibling = { ...folder, id: "demo-sibling", position: 2 };
const child = { ...folder, id: "demo-child", parent_id: folder.id };
const nested = { ...doc, id: "demo-nested", folder_id: child.id };
const folders = [child, sibling, folder];
const docs = [privateDoc, doc, other, nested];
const target = { kind: "doc", item: doc };
const folderTarget = { kind: "folder", item: folder };

assert.equal(parseDoc(doc, doc.id, workspace), doc);
assert.equal(parseDoc(null, doc.id, workspace), null);
assert.equal(parseDoc(doc, doc.id, "demo-elsewhere"), null);
assert.equal(parseDoc({ ...doc, revision: 0 }, doc.id, workspace), null);
assert.equal(parseDoc({ ...doc, visibility: "unexpected" }, doc.id, workspace), null);
assert.equal(validDocId("../search"), false);
assert.equal(validDocId("__root__"), false);
assert.equal(supportsDocVisibility("v0.19.1"), true);
assert.equal(supportsDocVisibility("0.20.0"), true);
assert.equal(supportsDocVisibility(null), false);
assert.equal(supportsDocVisibility("0.18.0"), false);
assert.deepEqual(sortDocItems([other, doc], "name"), [doc, other]);
assert.deepEqual(sortDocItems([doc, other]), [other, doc]);
assert.deepEqual(sortDocItems([other, doc], "updated"), [doc, other]);
assert.deepEqual(folderAncestors(folders, child.id), [folder, child]);
const excluded = folderSelfAndDescendants(folders, folder.id);
assert.deepEqual(folderChoices(folders, excluded, "Root").map((item) => item.value), ["__root__", sibling.id]);
assert.deepEqual(reorderDocTree(target, folders, docs, -1), {
  kind: "doc", visibility: "workspace", parent_id: null, ordered_ids: [doc.id, other.id],
});
assert.equal(reorderDocTree(target, folders, docs, 1), null);
assert.equal(reorderDocTree(target, folders, [...docs, doc], -1), null);
assert.deepEqual(reorderDocTree(folderTarget, folders, docs, 1).ordered_ids, [sibling.id, folder.id]);
assert.equal(reorderDocTree({ kind: "doc", item: privateDoc }, folders, docs, 1), null);
assert.deepEqual(moveDocBody(target, child.id, "workspace"), { folder_id: child.id });
assert.deepEqual(moveDocBody(folderTarget, null, "private"), { parent_id: null, visibility: "private" });

const key = draftKey("demo-host:demo-account:demo-workspace", doc.id);
const draft = { content: "Local", baseRevision: 3, visibility: "workspace" };
assert.deepEqual(editDraft(doc, null, { content: "Local" }), draft);
const masked = { ...doc, content: "Hidden", content_redacted: true };
const rename = editDraft(masked, null, { title: "Renamed" });
assert.equal("content" in rename, false);
assert.deepEqual(draftPatch(masked, rename), { base_revision: 3, title: "Renamed" });
assert.deepEqual(draftPatch(masked, { ...rename, content: masked.content }), { base_revision: 3, title: "Renamed" });
assert.deepEqual(draftPatch({ ...doc, title_redacted: true }, draft), { base_revision: 3, content: "Local" });
assert.equal(draftPatch(masked, draft), null);
assert.deepEqual(draftPatch({ ...doc, content: "原文……" }, { ...draft, content: "未完待续……" }),
  { base_revision: 3, content: "未完待续……" });
assert.equal(draftPatch({ ...doc, content: "Body …", content_redacted: true }, draft), null);
assert.equal(draftPatch({ ...doc, title_redacted: true }, rename), null);
assert.equal(draftPatch(doc, { ...draft, content: doc.content }), null);
assert.deepEqual(editDraft(doc, { ...draft, title: "Renamed" }, { content: doc.content }), rename);
const storageLimit = "😀".repeat(262_144);
assert.equal(docBodyTooLong(storageLimit, ""), false);
assert.equal(docBodyTooLong(storageLimit + "a", ""), true);
assert.equal(docBodyTooLong(storageLimit + "a", storageLimit + "ab"), false);
const remote = { ...doc, revision: 4, content: "Remote" };
assert.equal(draftPatch(remote, rename, true), null);
assert.deepEqual(draftPatch(remote, draft, true), { base_revision: 3, content: "Local" });
assert.equal(draftPatch({ ...remote, content_redacted: true }, draft, true), null);
assert.equal(draftPatch({ ...remote, visibility: "private" }, draft, true), null);
assert.equal(draftPatch(remote, draft), null);
assert.deepEqual(draftPatch(remote, { ...rename, baseRevision: 4 }), { base_revision: 4, title: "Renamed" });
assert.deepEqual(editDraft({ ...doc, revision: 4, content: "Remote", visibility: "private" }, draft, { title: "Local title" }), {
  ...draft, title: "Local title",
});
assert.notEqual(draftKey("demo.host", "item"), draftKey("demo", "host.item"));
assert.equal(draftConflict(draft, doc), false);
assert.equal(draftConflict(draft, { ...doc, revision: 4 }), true);
assert.equal(draftConflict(draft, { ...doc, visibility: "private" }), true);
const storage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
const legacy = "multica.docDraft." + workspace + "." + doc.id;
const values = new Map([[legacy, JSON.stringify({ title: "Legacy", content: "Unscoped" })]]);
const reads = [];
try {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem(name) { reads.push(name); return values.get(name) ?? null; },
      setItem(name, value) { values.set(name, value); },
      removeItem(name) { values.delete(name); },
    },
  });
  assert.equal(readDraft(key), null);
  assert.deepEqual(reads, [key]);
  const preview = previewLegacyDraft(doc);
  assert.deepEqual(preview, { title: "Legacy", content: "Unscoped" });
  assert.equal(values.has(key), false);
  assert.equal(previewLegacyDraft(other), null);
  assert.equal(claimLegacyDraft(key, masked, preview), null);
  const claimed = claimLegacyDraft(key, doc, preview);
  assert.deepEqual(readDraft(key), claimed);
  assert.deepEqual(draftPatch(doc, claimed), { base_revision: 3, title: "Legacy", content: "Unscoped" });
  assert.equal(values.has(legacy), true);
  clearDraft(key, claimed);
  assert.equal(values.has(legacy), true);
  assert.equal(writeDraft(key, draft), true);
  assert.equal(claimLegacyDraft(key, doc, preview), null);
  assert.deepEqual(readDraft(key), draft);
  for (const scope of ["other-host:demo-account:demo-workspace", "demo-host:other-account:demo-workspace", "demo-host:demo-account:other-workspace"]) {
    assert.equal(readDraft(draftKey(scope, doc.id)), null);
  }
  assert.equal(readDraft(draftKey("demo-host:demo-account:demo-workspace", other.id)), null);
  const newer = { ...draft, content: "Edited after navigation" };
  writeDraft(key, newer);
  clearDraft(key, draft);
  assert.deepEqual(readDraft(key), newer);
  clearDraft(key, newer);
  assert.equal(readDraft(key), null);
  assert.equal(values.has(legacy), true);
  const recovered = claimLegacyDraft(key, doc, preview);
  const saved = { ...doc, ...preview, revision: 4 };
  values.set(legacy, JSON.stringify({ ...preview, title: "Another tab" }));
  finishDraft(key, recovered, saved);
  assert.equal(values.has(legacy), true);
  assert.equal(claimLegacyDraft(key, doc, preview), null);
  values.set(legacy, JSON.stringify(preview));
  finishDraft(key, claimLegacyDraft(key, doc, preview), saved);
  assert.equal(values.has(legacy), false);
  assert.equal(readDraft(key), null);
  values.set(legacy, "{");
  assert.equal(previewLegacyDraft(doc), null);
  values.set(legacy, JSON.stringify({ title: "Only" }));
  assert.equal(previewLegacyDraft(doc), null);
  values.set(legacy, JSON.stringify(preview));
  values.set(key, "{");
  assert.equal(readDraft(key), null);
  assert.equal(claimLegacyDraft(key, doc, preview), null);
  assert.equal(values.get(key), "{");
  values.set(key, JSON.stringify({ ...draft, title: doc.title }));
  assert.deepEqual(draftPatch(doc, readDraft(key)), { base_revision: 3, content: "Local" });
  values.set(key, JSON.stringify({ ...draft, baseRevision: null }));
  assert.equal(readDraft(key), null);
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error(); } });
  assert.equal(previewLegacyDraft(doc), null);
  assert.equal(claimLegacyDraft(key, doc, preview), null);
  assert.equal(writeDraft(key, draft), false);
  assert.deepEqual(readDraft(key), draft);
  clearDraft(key, draft);
  assert.equal(readDraft(key), null);
} finally {
  if (storage) Object.defineProperty(globalThis, "localStorage", storage);
  else delete globalThis.localStorage;
}

assert.equal(docWebUrl("https://example.com/app/", "demo", doc.id), "https://example.com/app/demo/docs/demo-doc");
assert.equal(docWebUrl("http://localhost:3000", "demo", doc.id), "http://localhost:3000/demo/docs/demo-doc");
for (const base of ["javascript:void(0)", "http://example.com", "https://example.com?test", "https://example.com/#other", "https://@example.com", "https://example.com/../"]) {
  assert.equal(docWebUrl(base, "demo", doc.id), null);
}
assert.equal(docWebUrl("https://example.com", "../demo", doc.id), null);
assert.equal(docWebUrl("https://example.com", "demo", "doc?test"), null);
const app = "https://example.com/app/";
const link = docWebUrl(app, "demo", doc.id);
assert.deepEqual(docCollaboration(doc, app, "demo"), { mode: "unknown", link });
assert.deepEqual(docCollaboration(doc, null, "demo"), { mode: "unavailable", link: null });
assert.deepEqual(docCollaboration(doc, "javascript:void(0)", "demo"), { mode: "unavailable", link: null });
assert.deepEqual(docCollaboration(doc, app, undefined), { mode: "unavailable", link: null });
const atLimit = "😀".repeat(65_536);
assert.equal(docCollaboration({ ...doc, content: atLimit }, app, "demo").mode, "unknown");
assert.deepEqual(docCollaboration({ ...doc, content: atLimit + "a" }, app, "demo"), { mode: "too_large", link });
assert.equal(docBacklink(privateDoc, "Private", "Untitled"), "[Private](mention://doc/demo-private)");
assert.equal(docBacklink({ ...doc, visibility: undefined }, "Private", "Untitled"), "[Private](mention://doc/demo-doc)");
assert.equal(docBacklink({ ...doc, title: "A [demo]" }, "Private", "Untitled"), "[A \\[demo\\]](mention://doc/demo-doc)");
assert.equal(quoteSelection("one\r\ntwo [link]"), "> one\n> two \\[link\\]");

const prefix = "one sample two ";
const quote = "sample";
const suffix = " three";
const range = {
  startContainer: {}, endContainer: {}, startOffset: 0, endOffset: 6,
  cloneRange() {
    return {
      selectNodeContents() {},
      setStart() { this.value = suffix; },
      setEnd() { this.value = prefix; },
      toString() { return this.value; },
    };
  },
};
const selection = { rangeCount: 1, isCollapsed: false, getRangeAt: () => range, toString: () => quote };
const body = { contains: () => true, ownerDocument: { getSelection: () => selection } };
const anchor = captureDocAnchor(body);
assert.deepEqual(anchor, { prefix, quote, suffix });
assert.equal(locateDocQuote(prefix + quote + suffix, anchor), prefix.length);
assert.equal(locateDocQuote("sample or sample", anchor), -1);
assert.equal(locateDocQuote("sample or sample", { quote, prefix: "", suffix: "" }), -1);
assert.equal(captureDocAnchor({ ...body, contains: (node) => node !== range.endContainer }), null);
