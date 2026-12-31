import { useCallback, useSyncExternalStore } from "react";
import type { ApiFn, QueryParams } from "./api";
import { QueryCache, queryKey, resourceOf } from "./queries";

const caches = new WeakMap<ApiFn, QueryCache>();

export function cacheFor(api: ApiFn) {
  let cache = caches.get(api);
  if (!cache) {
    cache = new QueryCache();
    caches.set(api, cache);
  }
  return cache;
}

export function useResourceVersion(api: ApiFn, path: string | null) {
  const cache = cacheFor(api);
  const resource = resourceOf(path ?? "");
  const listen = useCallback((callback: () => void) => cache.listen(resource, callback), [cache, resource]);
  return useSyncExternalStore(listen, () => cache.version(resource));
}

export function beginQuery(api: ApiFn, path: string, sequence?: { current: number }) {
  const cache = cacheFor(api);
  const resource = resourceOf(path);
  const version = cache.version(resource);
  const ticket = sequence ? ++sequence.current : undefined;
  return () => sequence?.current === ticket && cache.version(resource) === version;
}

export function readQuery(
  api: ApiFn, path: string, query: QueryParams, serverId?: string, workspaceId?: string, fresh = false, source = api,
) {
  const params = Object.fromEntries(Object.entries(query).filter((pair): pair is [string, string | boolean | number] => pair[1] != null));
  const key = JSON.stringify([serverId, workspaceId, queryKey(path, params)]);
  return cacheFor(source).read(resourceOf(path), key, () => api({ method: "GET", path, query: params, serverId, workspaceId }), fresh);
}
