import { logText } from "../../shared/redaction";

export function validPath(path: string) {
  const route = path.split("?")[0];
  if (!route.startsWith("/api/") || path.length > 2000 || /[\\#\s\u0000-\u001f]/.test(route)) return false;
  try {
    return route.slice(5).split("/").every(part => {
      const value = decodeURIComponent(part);
      return !!value && value !== "." && value !== ".." && !/[\\/?#\u0000-\u001f]|%[0-9a-f]{2}/i.test(value);
    });
  } catch {
    return false;
  }
}

export function safeResponse(value: unknown, credential: string, execution = false, depth = 0): unknown {
  if (depth > 50) return null;
  if (typeof value === "string") {
    const masked = credential ? value.replaceAll(credential, "…") : value;
    if (execution) return logText(masked);
    return masked.replace(/\bmul_[A-Za-z0-9_.-]{8,}/g, "…");
  }
  if (Array.isArray(value)) return value.map(item => safeResponse(item, credential, execution, depth + 1));
  if (value && typeof value === "object") {
    const fields = Object.entries(value).filter(([key, field]) =>
      (typeof field === "boolean" && ["has_custom_env", "has_signing_secret"].includes(key)) ||
      !/^(?:.*_)?(?:token|accessToken|refreshToken|apiKey|api_key|secret|password|authorization|cookie|ticket|private_key|custom_env|env|headers|credentials?|signing_secret|webhook_url|webhook_path|clientSecret|accessKey)$/i.test(key));
    const result: Record<string, unknown> = Object.create(null);
    for (const [key, item] of fields) {
      if ((credential && key.includes(credential)) || /\bmul_[\w.-]{8,}/i.test(key)) continue;
      const log = execution || /^(?:tool_)?(?:input|output|command|error|error_message|stdout|stderr|logs?|trigger_summary)$/i.test(key);
      const safe = safeResponse(item, credential, log, depth + 1);
      if (typeof item === "string" && item !== safe) result[key + "_redacted"] = true;
      if (!key.endsWith("_redacted") || result[key] !== true) result[key] = safe;
    }
    return { ...result };
  }
  return value;
}
