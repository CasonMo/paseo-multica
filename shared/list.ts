export function asList<T = Record<string, unknown>>(data: unknown, ...keys: string[]): T[] {
  if (Array.isArray(data)) return data as T[];
  if (data && typeof data === "object") {
    for (const key of keys) {
      const value = (data as Record<string, unknown>)[key];
      if (Array.isArray(value)) return value as T[];
    }
    for (const fallback of ["items", "list", "results", "data"]) {
      const value = (data as Record<string, unknown>)[fallback];
      if (Array.isArray(value)) return value as T[];
    }
  }
  return [];
}
