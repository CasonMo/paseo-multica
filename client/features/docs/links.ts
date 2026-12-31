import type { Doc } from "./docs";

export function docWebUrl(base: string, slug: string, docId: string): string | null {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(slug) || !/^[a-zA-Z0-9_-]{1,128}$/.test(docId)) return null;
  if (!/^https?:\/\/[a-zA-Z0-9.:\[\]-]+(?:\/[a-zA-Z0-9_-]+)*\/?$/i.test(base)) return null;
  try {
    const url = new URL(base);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol !== "https:" && !loopback) return null;
    return url.origin + url.pathname.replace(/\/$/, "") + "/" + slug + "/docs/" + docId;
  } catch {
    return null;
  }
}

export function docCollaboration(doc: Doc, base: unknown, slug?: string | null) {
  const link = typeof base === "string" && slug ? docWebUrl(base, slug, doc.id) : null;
  if (!link) return { mode: "unavailable", link: null };
  const overLimit = doc.content.length > 65_536 && Array.from(doc.content).length > 65_536;
  return { mode: overLimit ? "too_large" : "unknown", link };
}

export function docBacklink(doc: Doc, privateLabel: string, untitled: string): string {
  const title = doc.visibility === "workspace" ? doc.title.trim() || untitled : privateLabel;
  const label = title.replace(/[\r\n]/g, " ").replace(/[\\[\]]/g, "\\$&");
  return "[" + label + "](mention://doc/" + doc.id + ")";
}

export function quoteSelection(quote: string): string {
  return quote.trim().split(/\r\n?|\n/).map((line) => "> " + line.replace(/[\\[\]\x60*_<>]/g, "\\$&")).join("\n");
}
