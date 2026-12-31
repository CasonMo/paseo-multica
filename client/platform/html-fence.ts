export type MarkdownHtmlSegment =
  | { kind: "markdown" | "markdownPreview"; text: string }
  | { kind: "html"; source: string };

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

interface Fence {
  char: "`" | "~";
  length: number;
  language: string;
}

function parseFenceOpen(line: string): Fence | null {
  const match = FENCE_OPEN.exec(line);
  if (!match) return null;
  const marker = match[1];
  const char = marker[0] as "`" | "~";
  if (char === "`" && match[2].includes("`")) return null;
  return { char, length: marker.length, language: match[2].trim().toLowerCase() };
}

function isFenceClose(line: string, fence: Fence): boolean {
  const match = FENCE_CLOSE.exec(line);
  if (!match) return false;
  return match[1][0] === fence.char && match[1].length >= fence.length;
}

export function splitHtmlFences(markdown: string): MarkdownHtmlSegment[] {
  if (!markdown) return [];
  const lines = markdown.split(/\r\n|\r|\n/);
  const segments: MarkdownHtmlSegment[] = [];
  let markdownStart = 0;
  let index = 0;

  const flushMarkdown = (end: number) => {
    if (end <= markdownStart) return;
    const text = lines.slice(markdownStart, end).join("\n");
    if (text.length > 0) segments.push({ kind: "markdown", text });
  };

  while (index < lines.length) {
    const fence = parseFenceOpen(lines[index]);
    if (fence) {
      let close = index + 1;
      while (close < lines.length && !isFenceClose(lines[close], fence)) close++;
      if (close >= lines.length) break;
      const { language } = fence;
      if (language === "html" || language === "md" || language === "markdown") {
        flushMarkdown(index);
        const text = lines.slice(index + 1, close).join("\n");
        segments.push(language === "html" ? { kind: "html", source: text } : { kind: "markdownPreview", text });
        markdownStart = close + 1;
      }
      index = close + 1;
      continue;
    }
    index++;
  }

  flushMarkdown(lines.length);
  return segments;
}
