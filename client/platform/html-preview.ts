const HTML_PREVIEW_MAX_HEIGHT = 4000;
export const HTML_PREVIEW_MAX_SOURCE = 200_000;

const HTML_PREVIEW_MAX_DEPTH = 48;

export interface HtmlPreviewTheme {
  dark: boolean;
  background: string;
  foreground: string;
}

interface DomNode {
  nodeType: number;
  textContent?: string | null;
  childNodes?: ArrayLike<DomNode>;
}

interface DomAttribute {
  name: string;
  value: string;
}

interface DomElement extends DomNode {
  tagName?: string;
  localName?: string;
  attributes?: ArrayLike<DomAttribute>;
}

interface TemplateElement {
  content?: DomNode;
  innerHTML: string;
}

interface MinimalDocument {
  createElement(tag: "template"): TemplateElement;
}

const HTML_TAGS = new Set(
  "div span p section article header footer main aside h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code br hr strong em b i u s small sub sup mark del ins figure figcaption details summary table thead tbody tfoot tr th td caption colgroup col label input img button".split(
    " ",
  ),
);

const DROP_TAGS = new Set(
  "script iframe frame frameset object embed applet param link meta base head title template textarea select option optgroup source track video audio canvas portal fencedframe math dialog".split(
    " ",
  ),
);

const VOID_TAGS = new Set("br hr img input col".split(" "));
const SVG_TAGS = new Set("svg g path circle rect line polyline polygon ellipse text tspan".split(" "));
const SVG_ATTRS = new Set(
  "viewbox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset opacity transform".split(
    " ",
  ),
);
const GLOBAL_ATTRS = new Set("class id style title lang dir role hidden".split(" "));

const TAG_ATTRS: Record<string, Set<string>> = {
  label: new Set(["for"]),
  input: new Set(["type", "name", "checked", "disabled"]),
  img: new Set(["src", "alt", "width", "height"]),
  details: new Set(["open"]),
  button: new Set(["disabled"]),
  th: new Set(["colspan", "rowspan"]),
  td: new Set(["colspan", "rowspan"]),
  col: new Set(["span"]),
  colgroup: new Set(["span"]),
  ol: new Set(["start", "reversed"]),
  li: new Set(["value"]),
};

const BOOLEAN_ATTRS = new Set("checked disabled open reversed hidden".split(" "));
const STRUCTURED_ATTR = /^(?:aria|data)-[a-z0-9-]+$/;
const DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;
const IDENT_CHAR = /[a-z0-9_-]/;

function tagOf(element: DomElement): string {
  return (element.localName ?? element.tagName ?? "").toLowerCase();
}

function escapeText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function stripCssComments(css: string): string {
  let output = "";
  let index = 0;
  while (index < css.length) {
    const start = css.indexOf("/*", index);
    if (start < 0) return output + css.slice(index);
    output += css.slice(index, start);
    const end = css.indexOf("*/", start + 2);
    if (end < 0) return output;
    index = end + 2;
  }
  return output;
}

function stripCssImports(css: string): string {
  const lower = css.toLowerCase();
  let output = "";
  let index = 0;
  while (index < css.length) {
    const start = lower.indexOf("@import", index);
    if (start < 0) return output + css.slice(index);
    const previous = start > 0 ? lower[start - 1] : "";
    if (previous && IDENT_CHAR.test(previous)) {
      output += css.slice(index, start + 7);
      index = start + 7;
      continue;
    }
    output += css.slice(index, start);
    const end = css.indexOf(";", start + 7);
    if (end < 0) return output;
    index = end + 1;
  }
  return output;
}

function stripCssUrls(css: string): string {
  const lower = css.toLowerCase();
  let output = "";
  let index = 0;
  while (index < css.length) {
    const start = lower.indexOf("url", index);
    if (start < 0) return output + css.slice(index);
    const previous = start > 0 ? lower[start - 1] : "";
    if (previous && IDENT_CHAR.test(previous)) {
      output += css.slice(index, start + 3);
      index = start + 3;
      continue;
    }
    let cursor = start + 3;
    while (cursor < css.length && /\s/.test(css[cursor])) cursor++;
    if (css[cursor] !== "(") {
      output += css.slice(index, cursor);
      index = cursor;
      continue;
    }
    output += css.slice(index, start);
    cursor++;
    let quote = "";
    while (cursor < css.length) {
      const current = css[cursor];
      if (quote) {
        if (current === "\\") cursor += 2;
        else if (current === quote) {
          quote = "";
          cursor++;
        } else cursor++;
        continue;
      }
      if (current === '"' || current === "'") {
        quote = current;
        cursor++;
        continue;
      }
      if (current === ")") {
        cursor++;
        break;
      }
      cursor++;
    }
    output += "none";
    index = cursor;
  }
  return output;
}

/** 按 CSS 规范解码转义后再扫描，堵住 `\75 rl()`、`\40 import` 这类绕过。 */
function decodeCssEscapes(css: string): string {
  let output = "";
  let index = 0;
  while (index < css.length) {
    const current = css[index];
    if (current !== "\\") {
      output += current;
      index++;
      continue;
    }
    index++;
    if (index >= css.length) {
      output += "\\";
      break;
    }
    const next = css[index];
    if (next === "\r" || next === "\n" || next === "\f") {
      if (next === "\r" && css[index + 1] === "\n") index += 2;
      else index++;
      continue;
    }
    const hex = /^[0-9a-fA-F]{1,6}/.exec(css.slice(index));
    if (hex) {
      const codePoint = Number.parseInt(hex[0], 16);
      index += hex[0].length;
      if (index < css.length && /[ \t\r\n\f]/.test(css[index])) {
        if (css[index] === "\r" && css[index + 1] === "\n") index += 2;
        else index++;
      }
      const invalid =
        codePoint === 0 ||
        codePoint > 0x10ffff ||
        (codePoint >= 0xd800 && codePoint <= 0xdfff);
      output += invalid ? "\ufffd" : String.fromCodePoint(codePoint);
      continue;
    }
    output += next;
    index++;
  }
  return output;
}

/**
 * 解码后残留的反斜杠只代表 CSS 字面反斜杠；原样输出会被浏览器再次当成转义序列，
 * 因此统一重编码为 `\5c `，避免 `\\75 rl()` 这类二次解码绕过。
 */
function escapeCssBackslashes(css: string): string {
  return css.replace(/\\/g, "\\5c ");
}

export function sanitizeCss(css: string): string {
  let cleaned = decodeCssEscapes(css);
  cleaned = stripCssComments(cleaned);
  cleaned = stripCssImports(cleaned);
  cleaned = stripCssUrls(cleaned);
  cleaned = cleaned
    .replace(/expression\s*\(/gi, "(")
    .replace(/(?:behavior|-moz-binding)\s*:/gi, "-multica-blocked:")
    .replace(/javascript\s*:/gi, "")
    .replace(/vbscript\s*:/gi, "")
    .replace(/<\/style/gi, "\\3c /style");
  return escapeCssBackslashes(cleaned);
}

function readAttributeMap(element: DomElement): Map<string, string> {
  const attributes = new Map<string, string>();
  const source = element.attributes;
  if (!source) return attributes;
  for (let index = 0; index < source.length; index++) {
    const attribute = source[index];
    if (attribute) attributes.set(attribute.name.toLowerCase(), attribute.value);
  }
  return attributes;
}

function serializeAttributes(
  element: DomElement,
  tag: string,
  inSvg: boolean,
  forced: Record<string, string> = {},
): string {
  const source = readAttributeMap(element);
  const tagAttributes = TAG_ATTRS[tag];
  const forcedNames = new Set(Object.keys(forced));
  const parts: string[] = [];

  const push = (name: string, value: string) => {
    if (BOOLEAN_ATTRS.has(name)) parts.push(` ${name}`);
    else parts.push(` ${name}="${escapeAttribute(value)}"`);
  };

  for (const [name, value] of Object.entries(forced)) push(name, value);

  for (const [name, value] of source) {
    if (forcedNames.has(name)) continue;
    const allowed =
      GLOBAL_ATTRS.has(name) ||
      tagAttributes?.has(name) ||
      (inSvg && SVG_ATTRS.has(name)) ||
      STRUCTURED_ATTR.test(name);
    if (!allowed) continue;
    if (name === "style") {
      const css = sanitizeCss(value).trim();
      if (css) push("style", css);
      continue;
    }
    if (inSvg && (name === "fill" || name === "stroke")) {
      push(name, sanitizeCss(value).trim());
      continue;
    }
    push(name, value);
  }

  return parts.join("");
}

function serializeNode(node: DomNode, inSvg: boolean, depth: number): string | null {
  if (depth > HTML_PREVIEW_MAX_DEPTH) return null;
  if (node.nodeType === 3 || node.nodeType === 4) return escapeText(node.textContent ?? "");
  if (node.nodeType !== 1) return "";
  const element = node as DomElement;
  const tag = tagOf(element);
  if (!tag) return "";

  if (tag === "style") {
    const css = sanitizeCss(node.textContent ?? "");
    return css ? `<style>${css}</style>` : "";
  }
  if (DROP_TAGS.has(tag)) return "";
  if (inSvg && !SVG_TAGS.has(tag)) return "";

  if (tag === "input") {
    const type = (readAttributeMap(element).get("type") ?? "").trim().toLowerCase();
    if (type !== "checkbox" && type !== "radio") return "";
    return `<input${serializeAttributes(element, tag, false, { type })}>`;
  }

  if (tag === "img") {
    const src = readAttributeMap(element).get("src");
    if (!src || src.length > 2_000_000 || !DATA_IMAGE.test(src)) return "";
    return `<img${serializeAttributes(element, tag, false, { src })}>`;
  }

  if (tag === "button") {
    const children = serializeChildren(element, false, depth + 1);
    if (children === null) return null;
    return `<button${serializeAttributes(element, tag, false, { type: "button" })}>${children}</button>`;
  }

  if (tag === "svg" || inSvg) {
    if (!SVG_TAGS.has(tag)) return "";
    const children = serializeChildren(element, true, depth + 1);
    if (children === null) return null;
    return `<${tag}${serializeAttributes(element, tag, true)}>${children}</${tag}>`;
  }

  if (HTML_TAGS.has(tag)) {
    const attributes = serializeAttributes(element, tag, false);
    if (VOID_TAGS.has(tag)) return `<${tag}${attributes}>`;
    const children = serializeChildren(element, false, depth + 1);
    if (children === null) return null;
    return `<${tag}${attributes}>${children}</${tag}>`;
  }

  return serializeChildren(element, false, depth + 1);
}

function serializeChildren(node: DomNode, inSvg: boolean, depth: number): string | null {
  if (depth > HTML_PREVIEW_MAX_DEPTH) return null;
  const children = node.childNodes;
  if (!children) return "";
  let html = "";
  for (let index = 0; index < children.length; index++) {
    const child = children[index];
    if (!child) continue;
    const serialized = serializeNode(child, inSvg, depth);
    if (serialized === null) return null;
    html += serialized;
  }
  return html;
}

export function sanitizeHtmlPreview(source: string): string | null {
  if (source.length > HTML_PREVIEW_MAX_SOURCE) return null;
  const targetDocument = (globalThis as { document?: MinimalDocument }).document;
  if (!targetDocument) return null;
  try {
    const template = targetDocument.createElement("template");
    if (!template || !template.content) return null;
    template.innerHTML = source;
    return serializeChildren(template.content, false, 0);
  } catch {
    return null;
  }
}

function safeCssValue(value: string): string {
  return value.replace(/[^#a-zA-Z0-9(),.%\s-]/g, "");
}

export function buildHtmlPreviewDocument(source: string, theme: HtmlPreviewTheme): string | null {
  const sanitized = sanitizeHtmlPreview(source);
  if (sanitized === null) return null;

  const csp = [
    "default-src 'none'",
    "img-src data:",
    "style-src 'unsafe-inline'",
    "script-src 'none'",
    "connect-src 'none'",
    "font-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "worker-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "manifest-src 'none'",
  ].join("; ");

  const background = safeCssValue(theme.background);
  const foreground = safeCssValue(theme.foreground);
  const colorScheme = theme.dark ? "dark" : "light";
  const baseCss = `
:root { color-scheme: ${colorScheme}; --color-scheme: ${colorScheme}; }
html, body { margin: 0; padding: 0; }
body {
  padding: 12px;
  background: ${background};
  color: ${foreground};
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 14px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
*, *::before, *::after { box-sizing: border-box; }
img { max-width: 100%; height: auto; }
pre { white-space: pre-wrap; }
`;

  return [
    "<!doctype html>",
    "<html>",
    "<head>",
    `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">`,
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<style>${baseCss}</style>`,
    "</head>",
    "<body>",
    sanitized,
    "</body>",
    "</html>",
  ].join("\n");
}

interface FrameBody {
  scrollHeight: number;
  getBoundingClientRect(): { height: number };
}

interface PreviewFrame {
  contentDocument: {
    body: FrameBody | null;
    defaultView: { getComputedStyle(element: FrameBody): { marginTop: string; marginBottom: string } } | null;
  } | null;
  style: Record<string, string>;
  setAttribute(name: string, value: string): void;
  addEventListener(type: "load", listener: () => void): void;
  removeEventListener(type: "load", listener: () => void): void;
  remove(): void;
}

interface PreviewHost {
  ownerDocument?: { createElement(tag: "iframe"): PreviewFrame };
  appendChild(frame: PreviewFrame): void;
}

interface PreviewObserver {
  observe(element: FrameBody): void;
  disconnect(): void;
}

export function mountHtmlPreview(host: unknown, documentHtml: string, onHeight: (height: number) => void) {
  const container = host as PreviewHost | null;
  if (!container?.ownerDocument || typeof container.appendChild !== "function") return null;
  const frame = container.ownerDocument.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.setAttribute("referrerpolicy", "no-referrer");
  Object.assign(frame.style, { display: "block", width: "100%", height: "100%", border: "0", background: "transparent" });
  const Observer = (globalThis as { ResizeObserver?: new (measure: () => void) => PreviewObserver }).ResizeObserver;
  let observer: PreviewObserver | undefined;
  const onLoad = () => {
    observer?.disconnect();
    const doc = frame.contentDocument;
    const body = doc?.body;
    if (!body) return;
    const measure = () => {
      const style = doc.defaultView?.getComputedStyle(body);
      const margin = (parseFloat(style?.marginTop ?? "") || 0) + (parseFloat(style?.marginBottom ?? "") || 0);
      const height = Math.max(body.getBoundingClientRect().height, body.scrollHeight) + Math.max(0, margin);
      if (Number.isFinite(height) && height > 0) onHeight(Math.min(HTML_PREVIEW_MAX_HEIGHT, Math.ceil(height)));
    };
    measure();
    if (Observer) {
      observer = new Observer(measure);
      observer.observe(body);
    }
  };
  frame.addEventListener("load", onLoad);
  frame.setAttribute("srcdoc", documentHtml);
  container.appendChild(frame);
  return {
    frame,
    dispose: () => {
      observer?.disconnect();
      frame.removeEventListener("load", onLoad);
      frame.remove();
    },
  };
}
