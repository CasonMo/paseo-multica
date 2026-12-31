interface LocalStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function localStore(): LocalStore | null {
  try {
    return (globalThis as { localStorage?: LocalStore }).localStorage ?? null;
  } catch {
    return null;
  }
}
