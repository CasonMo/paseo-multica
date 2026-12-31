import { Platform } from "react-native";
import { useRef, useState } from "react";

type DragEvent = {
  preventDefault(): void;
  relatedTarget: unknown;
  dataTransfer: { effectAllowed: string; dropEffect: string; setData(type: string, value: string): void };
};
type DragNode = {
  draggable: boolean;
  contains(node: unknown): boolean;
  ondragstart(event: DragEvent): void;
  ondragend(): void;
  ondragover(event: DragEvent): void;
  ondragleave(event: DragEvent): void;
  ondrop(event: DragEvent): void;
};

export function useStatusDrag(allowed: boolean, move: (id: string, from: string, to: string) => void) {
  const dragged = useRef<{ id: string; status: string } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const browser = globalThis as { matchMedia?(query: string): { matches: boolean } };
  const enabled = allowed && Platform.OS === "web" && browser.matchMedia?.("(any-pointer: fine)")?.matches !== false;
  const end = () => {
    dragged.current = null;
    setOver(null);
  };
  const source = (id: string, status: string) => (element: unknown) => {
    if (!element || Platform.OS !== "web") return;
    const node = element as DragNode;
    node.draggable = enabled;
    node.ondragstart = event => {
      if (!enabled) return event.preventDefault();
      dragged.current = { id, status };
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("application/x-multica-issue", "move");
    };
    node.ondragend = end;
  };
  const target = (status: string | undefined) => (element: unknown) => {
    if (!element || Platform.OS !== "web") return;
    const node = element as DragNode;
    node.ondragover = event => {
      if (!enabled || !status || !dragged.current || dragged.current.status === status) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setOver(status);
    };
    node.ondragleave = event => {
      if (!node.contains(event.relatedTarget)) setOver(null);
    };
    node.ondrop = event => {
      const issue = dragged.current;
      end();
      if (!enabled || !status || !issue || issue.status === status) return;
      event.preventDefault();
      move(issue.id, issue.status, status);
    };
  };
  return { source, target, over };
}

type Viewport = {
  height: number;
  offsetTop: number;
  scale: number;
  addEventListener(type: "resize" | "scroll", fn: () => void): void;
  removeEventListener(type: "resize" | "scroll", fn: () => void): void;
};
type WebGlobals = {
  visualViewport?: Viewport;
  getComputedStyle?(node: unknown): { marginBottom: string };
  addEventListener(type: "resize", fn: () => void): void;
  removeEventListener(type: "resize", fn: () => void): void;
};
type DomNode = { getBoundingClientRect(): { bottom: number } };

export interface PickedFile {
  name: string;
  mimeType: string;
  size: number;
  base64: string;
}

export type PickFileRejectionReason = "too_large" | "too_many" | "read_failed";

export interface PickFilesResult {
  supported: boolean;
  files: PickedFile[];
  rejected: { name: string; reason: PickFileRejectionReason }[];
}

const MAX_UPLOAD_FILES = 5;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

type WebFile = {
  name: string;
  type?: string;
  size: number;
};

type WebFileList = ArrayLike<WebFile> & Iterable<WebFile>;

type WebInput = {
  type: string;
  multiple: boolean;
  accept: string;
  style: Record<string, string>;
  files: WebFileList | null;
  onchange: (() => void) | null;
  oncancel: (() => void) | null;
  click(): void;
  remove(): void;
};

type WebDocument = {
  createElement(tag: "input"): WebInput;
  body: { appendChild(node: unknown): void };
};

type WebFileReader = {
  result: string | ArrayBuffer | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  readAsDataURL(file: WebFile): void;
};

export function isFilePickerSupported(): boolean {
  const web = globalThis as { document?: unknown };
  return Platform.OS === "web" && Boolean(web.document);
}

async function readAsBase64(file: WebFile): Promise<string | null> {
  const Reader = (globalThis as unknown as { FileReader?: new () => WebFileReader }).FileReader;
  if (!Reader) return null;
  return new Promise((resolve) => {
    const reader = new Reader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : null);
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export async function pickFilesForUpload(): Promise<PickFilesResult> {
  if (!isFilePickerSupported()) return { supported: false, files: [], rejected: [] };
  const doc = (globalThis as { document?: WebDocument }).document;
  if (!doc) return { supported: false, files: [], rejected: [] };

  return new Promise((resolve) => {
    const input = doc.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = "";
    input.style.position = "fixed";
    input.style.left = "-10000px";
    input.style.top = "0";
    input.style.opacity = "0";

    const finish = (selected: WebFile[]) => {
      input.remove();
      void (async () => {
        const files: PickedFile[] = [];
        const rejected: PickFilesResult["rejected"] = [];
        for (const file of selected.slice(0, MAX_UPLOAD_FILES)) {
          if (file.size > MAX_UPLOAD_BYTES) {
            rejected.push({ name: file.name, reason: "too_large" });
            continue;
          }
          const base64 = await readAsBase64(file);
          if (!base64) {
            rejected.push({ name: file.name, reason: "read_failed" });
            continue;
          }
          files.push({
            name: file.name,
            mimeType: file.type || "application/octet-stream",
            size: file.size,
            base64,
          });
        }
        for (const file of selected.slice(MAX_UPLOAD_FILES)) {
          rejected.push({ name: file.name, reason: "too_many" });
        }
        resolve({ supported: true, files, rejected });
      })();
    };

    input.onchange = () => finish(input.files ? Array.from(input.files) : []);
    input.oncancel = () => {
      input.remove();
      resolve({ supported: true, files: [], rejected: [] });
    };
    doc.body.appendChild(input);
    input.click();
  });
}

/**
 * 触屏 web（iPad Safari 等）的键盘遮挡测量：键盘只收缩 visualViewport，布局视口不变，
 * 所以贴在布局视口底部的输入框会被盖住，这里用可视底边实测被遮了多少。
 * 非 web 平台返回 no-op；原生 iOS 分支见 use-keyboard-inset.ts。
 */
export function observeWebKeyboardInset(
  getNode: () => unknown,
  apply: (inset: number) => void,
): () => void {
  if (Platform.OS !== "web") return () => {};
  const web = globalThis as unknown as WebGlobals;
  const viewport = web.visualViewport;
  const computedStyle = web.getComputedStyle?.bind(web);
  if (!viewport || !computedStyle) return () => {};

  const measure = () => {
    const node = getNode() as DomNode | null;
    if (!node || typeof node.getBoundingClientRect !== "function") return;
    // 双指缩放不是键盘遮挡，不处理。
    if (Math.abs(viewport.scale - 1) > 0.01) {
      apply(0);
      return;
    }
    // 加回已让出的 margin，还原未抬升时的底边，避免「收缩→再测」的正反馈抖动。
    const applied = Number.parseFloat(computedStyle(node).marginBottom) || 0;
    const bottom = node.getBoundingClientRect().bottom + applied;
    apply(Math.max(0, Math.round(bottom - viewport.offsetTop - viewport.height)));
  };

  measure();
  viewport.addEventListener("resize", measure);
  viewport.addEventListener("scroll", measure);
  web.addEventListener("resize", measure);
  return () => {
    viewport.removeEventListener("resize", measure);
    viewport.removeEventListener("scroll", measure);
    web.removeEventListener("resize", measure);
  };
}
