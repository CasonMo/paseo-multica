export function logText(value: unknown) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\bmul_[\w.-]+/gi, "•••")
    .replace(/\b(?:authorization|cookie|bearer|[\w-]*(?:token|password|secret|api[_-]?key|private[_-]?key))["']?\s*(?:[:=]|\s)\s*[^\n]*/gi, "•••")
    .replace(/(https?:\/\/)[^/\s@]+@/gi, "$1")
    .replace(/(https?:\/\/[^\s?#]+)\?\S+/gi, "$1");
}
