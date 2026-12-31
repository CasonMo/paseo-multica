import { useSubscription } from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { multicaEvents } from "../../shared/contracts/live";
import type { ApiFn } from "./api";
import type { SessionScope } from "../../shared/contracts/rpc";
import { refreshInboxBadge } from "./badge";
import { cacheFor } from "./cache";
import { affectedResources } from "./queries";

export function WorkspaceFeed({ target, api, setLive, setOffline }: {
  target: SessionScope; api: ApiFn; setLive(value: boolean): void; setOffline(value: boolean): void;
}) {
  const pending = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnect = useRef(false);
  const state = useSubscription(multicaEvents, target, event => {
    if (event.type === "connected") {
      setLive(true);
      setOffline(false);
      if (reconnect.current) {
        cacheFor(api).invalidate();
        refreshInboxBadge();
      }
      reconnect.current = true;
      return;
    }
    if (event.type === "offline") {
      setLive(false);
      setOffline(true);
      reconnect.current = true;
      return;
    }
    if (!event.resource) return;
    for (const resource of affectedResources(event.resource)) pending.current.add(resource);
    if (timer.current) return;
    timer.current = setTimeout(() => {
      const keys = [...pending.current];
      pending.current.clear();
      timer.current = null;
      cacheFor(api).invalidate(keys);
      if (keys.includes("inbox")) refreshInboxBadge();
    }, 300);
  });
  useEffect(() => {
    if (state.status === "live") setOffline(false);
    else if (state.status === "closed" || state.status === "error") {
      setLive(false);
      setOffline(true);
    }
  }, [state.status, setLive, setOffline]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    pending.current.clear();
    setLive(false);
  }, [setLive]);
  return null;
}

export function TaskFeed({ target, taskId, refresh }: { target: SessionScope; taskId: string; refresh(): void }) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useSubscription(multicaEvents, { ...target, taskId }, event => {
    if (event.type !== "invalidate" || timer.current) return;
    if (event.id !== taskId) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      refresh();
    }, 650);
  });
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, [taskId, target]);
  return null;
}
