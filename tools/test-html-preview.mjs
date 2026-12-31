import assert from "node:assert/strict";
import { splitHtmlFences } from "../client/platform/html-fence.ts";
import { buildHtmlPreviewDocument, mountHtmlPreview, sanitizeCss } from "../client/platform/html-preview.ts";

function htmlFenceCases() {
  const multiple = [
    "before",
    "",
    "```html",
    "<div>A</div>",
    "```",
    "",
    "between",
    "",
    "```html",
    "<p>B</p>",
    "```",
    "",
    "after",
  ].join("\n");
  assert.deepEqual(splitHtmlFences(multiple), [
    { kind: "markdown", text: "before\n" },
    { kind: "html", source: "<div>A</div>" },
    { kind: "markdown", text: "\nbetween\n" },
    { kind: "html", source: "<p>B</p>" },
    { kind: "markdown", text: "\nafter" },
  ]);

  assert.deepEqual(splitHtmlFences("intro\r\n```html\r\n<div>crlf</div>\r\n```\r\noutro"), [
    { kind: "markdown", text: "intro" },
    { kind: "html", source: "<div>crlf</div>" },
    { kind: "markdown", text: "outro" },
  ]);

  assert.deepEqual(splitHtmlFences("   ```html\n<div>x</div>\n  ````   "), [
    { kind: "html", source: "<div>x</div>" },
  ]);

  assert.deepEqual(splitHtmlFences("````html\n```\nstill html\n````\n\n## after"), [
    { kind: "html", source: "```\nstill html" },
    { kind: "markdown", text: "\n## after" },
  ]);

  assert.deepEqual(splitHtmlFences("```html\n<div>x</div>\n```"), [
    { kind: "html", source: "<div>x</div>" },
  ]);

  const unclosed = "before\n```html\n<div>open</div>\n\n## after";
  assert.deepEqual(splitHtmlFences(unclosed), [{ kind: "markdown", text: unclosed }]);

  const mixedUnclosed = "```html\n<div>ok</div>\n```\n\ntext\n```html\n<div>open</div>\n\n## after";
  assert.deepEqual(splitHtmlFences(mixedUnclosed), [
    { kind: "html", source: "<div>ok</div>" },
    { kind: "markdown", text: "\ntext\n```html\n<div>open</div>\n\n## after" },
  ]);

  const nestedBackticks = [
    "````md",
    "```html",
    "<div>sample</div>",
    "```",
    "````",
    "",
    "```js",
    "const sample = 1;",
    "```",
    "",
  ].join("\n");
  const nestedBackticksDoc = `${nestedBackticks}\n\`\`\`html\n<div>real</div>\n\`\`\``;
  assert.deepEqual(splitHtmlFences(nestedBackticksDoc), [
    { kind: "markdownPreview", text: "```html\n<div>sample</div>\n```" },
    { kind: "markdown", text: "\n```js\nconst sample = 1;\n```\n" },
    { kind: "html", source: "<div>real</div>" },
  ]);

  const nestedTilde = "~~~md\n```html\n<div>sample</div>\n```\n~~~\n";
  const nestedTildeDoc = `${nestedTilde}\n\`\`\`html\n<div>real</div>\n\`\`\``;
  assert.deepEqual(splitHtmlFences(nestedTildeDoc), [
    { kind: "markdownPreview", text: "```html\n<div>sample</div>\n```" },
    { kind: "html", source: "<div>real</div>" },
  ]);

  const indented = "    ```html\n    <div>x</div>\n    ```";
  assert.deepEqual(splitHtmlFences(indented), [{ kind: "markdown", text: indented }]);

  const shortClose = "```html\n<div>x</div>\n``\n## tail";
  assert.deepEqual(splitHtmlFences(shortClose), [{ kind: "markdown", text: shortClose }]);

  const wrongChar = "```html\n<div>x</div>\n~~~\n## tail";
  assert.deepEqual(splitHtmlFences(wrongChar), [{ kind: "markdown", text: wrongChar }]);

  assert.deepEqual(splitHtmlFences("~~~HTML\n<p>Preview</p>\n~~~"), [{ kind: "html", source: "<p>Preview</p>" }]);
  for (const language of ["markdown", "MD"]) {
    const text = "## Heading\n\n**Bold**\n\n```js\nconst example = 1;\n```";
    const wrapped = `~~~~${language}\n${text}\n~~~~`;
    assert.deepEqual(splitHtmlFences(`before\n${wrapped}\nafter`), [
      { kind: "markdown", text: "before" }, { kind: "markdownPreview", text }, { kind: "markdown", text: "after" },
    ]);
  }
  const prose = "~~~markdown\n## Unclosed";
  assert.deepEqual(splitHtmlFences(prose), [{ kind: "markdown", text: prose }]);
}

function cssSanitizeCases() {
  const cases = [
    {
      name: "escaped url function",
      input: "background: \\75 rl(https://evil.example/a.png)",
      forbidden: [/url\s*\(/i, /evil\.example/i],
    },
    {
      name: "escaped @import",
      input: "@\\69 mport url(https://evil.example/a.css); color: red",
      forbidden: [/@import/i, /evil\.example/i],
    },
    {
      name: "escaped comment hiding url",
      input: "/* \\75 rl(https://evil.example/a.png) */ color: red",
      forbidden: [/url\s*\(/i, /evil\.example/i],
    },
    {
      name: "escaped expression",
      input: "width: \\65 xpression(alert(1))",
      forbidden: [/expression\s*\(/i],
    },
    {
      name: "escaped behavior",
      input: "\\62 ehavior: url(https://evil.example/a.htc)",
      forbidden: [/behavior\s*:/i, /url\s*\(/i],
    },
    {
      name: "escaped javascript url",
      input: "background: \\75 rl(\\6a avascript:alert(1))",
      forbidden: [/javascript\s*:/i, /url\s*\(/i],
    },
    {
      name: "escaped style breakout",
      input: "color: red; \\3c /style><script>alert(1)</script>",
      forbidden: [/<\/style/i],
    },
    {
      name: "double escaped backslash",
      input: "background: \\\\75 rl(https://evil.example/a.png)",
      forbidden: [/url\s*\(/i],
    },
  ];

  for (const item of cases) {
    const output = sanitizeCss(item.input);
    for (const pattern of item.forbidden) {
      assert.ok(!pattern.test(output), `${item.name}: unexpected ${pattern} in ${JSON.stringify(output)}`);
    }
  }

  assert.equal(sanitizeCss("color: \\72 ed"), "color: red");
  const doubleEscaped = sanitizeCss("background: \\\\75 rl(https://evil.example/a.png)");
  assert.ok(doubleEscaped.includes("\\5c 75 rl("), `double escaped backslash not re-encoded: ${doubleEscaped}`);
  assert.equal(sanitizeCss('content: "\\\\2014"'), 'content: "\\5c 2014"');
}

function previewDocumentCase() {
  const block = { nodeType: 1, localName: "p", childNodes: [{ nodeType: 3, textContent: "Preview text" }] };
  const passive = { nodeType: 1, localName: "script", childNodes: [{ nodeType: 3, textContent: "not part of the preview" }] };
  const remoteImage = { nodeType: 1, localName: "img", attributes: [{ name: "src", value: "https://example.com/image.png" }] };
  const template = { content: { childNodes: [block, passive, remoteImage] } };
  const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { configurable: true, value: { createElement: () => template } });
  try {
    const documentHtml = buildHtmlPreviewDocument("<p>Preview text</p>", { dark: false, foreground: "#123", background: "#fff" });
    assert.match(documentHtml, /<p>Preview text<\/p>/);
    assert.match(documentHtml, /script-src 'none'/);
    assert.match(documentHtml, /default-src 'none'/);
    assert.match(documentHtml, /connect-src 'none'/);
    assert.doesNotMatch(documentHtml, /<script\b|not part of the preview|example\.com/);
    const attributes = new Map();
    const listeners = new Map();
    const sizes = [];
    const body = { scrollHeight: 120, getBoundingClientRect: () => ({ height: 125 }) };
    const frame = {
      style: {}, contentDocument: { body, defaultView: { getComputedStyle: () => ({ marginTop: "3", marginBottom: "2" }) } },
      setAttribute: (name, value) => attributes.set(name, value), addEventListener: (type, listener) => listeners.set(type, listener),
      removeEventListener: (type) => listeners.delete(type), remove: () => sizes.push("removed"),
    };
    const host = { ownerDocument: { createElement: () => frame }, appendChild: () => listeners.get("load")() };
    const mounted = mountHtmlPreview(host, documentHtml, height => sizes.push(height));
    assert.equal(attributes.get("sandbox"), "allow-same-origin");
    assert.deepEqual(sizes, [130]);
    mounted.dispose();
    assert.equal(listeners.size, 0);
    assert.deepEqual(sizes, [130, "removed"]);
  } finally {
    if (previous) Object.defineProperty(globalThis, "document", previous);
    else delete globalThis.document;
  }
}

htmlFenceCases();
cssSanitizeCases();
previewDocumentCase();
console.log("html preview regression cases passed");
